import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'

// Only accept integer cells of OpenFreeMap's z14 grid. Precise GPS and
// personal ranking signals never enter the server's discovery cache.
const world = 2 ** 14
let template,
  expires = 0
const cache = new Map()
const allowed = new Set([
  'restaurant',
  'bar',
  'pub',
  'biergarten',
  'cafe',
  'coffee',
  'cocktail_bar',
])
async function endpoint() {
  if (template && expires > Date.now()) return template
  const r = await fetch('https://tiles.openfreemap.org/planet', {
    signal: AbortSignal.timeout(4500),
  })
  const src = (await r.json()).tiles[0]
  if (!/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(src))
    throw Error()
  expires = Date.now() + 3600000
  return (template = src)
}
async function load(x, y) {
  const url = (await endpoint()).replace('{z}', 14).replace('{x}', x).replace('{y}', y)
  const r = await fetch(url, { signal: AbortSignal.timeout(7500) })
  if (r.status === 204 || r.status === 404) return { places: [], streets: [] }
  if (!r.ok) throw Error()
  const layers = new VectorTile(new Pbf(new Uint8Array(await r.arrayBuffer()))).layers
  const streets = []
  const roads = layers.transportation_name
  for (let i = 0; i < (roads?.length || 0); i++) {
    const f = roads.feature(i),
      p = f.properties
    if (
      f.type !== 2 ||
      !p.name ||
      !/^(minor|primary|secondary|tertiary|residential|pedestrian|living_street|service)$/.test(
        p.class,
      )
    )
      continue
    for (const line of f.loadGeometry()) {
      const pts = line.flatMap((v) => [
        Math.round((v.x * 4096) / f.extent),
        Math.round((v.y * 4096) / f.extent),
      ])
      if (pts.length >= 4) streets.push([String(p.name).slice(0, 55), ...pts])
    }
  }
  const places = []
  const layer = layers.poi
  for (let i = 0; i < (layer?.length || 0); i++) {
    const f = layer.feature(i),
      p = f.properties
    const group = allowed.has(p.subclass) ? p.subclass : p.class
    const name = (p.name || p.name_en || '').toString().trim()
    if (!allowed.has(group) || !name || name.length > 60 || f.type !== 1) continue
    const [lon, lat] = f.toGeoJSON(x, y, 14).geometry.coordinates
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    const kind = group === 'restaurant' ? 'Restaurant' : /coffee|cafe/.test(group) ? 'Café' : 'Bar'
    places.push([name, kind, +lat.toFixed(5), +lon.toFixed(5)])
  }
  return { places, streets }
}
export async function cell(x, y) {
  if (![x, y].every((n) => Number.isInteger(n) && n >= 0 && n < world)) throw Error('Invalid cell')
  const key = x + '-' + y,
    old = cache.get(key)
  if (old?.until > Date.now()) return old.value
  if (cache.size >= 120) cache.delete(cache.keys().next().value)
  const value = load(x, y).catch((err) => {
    cache.delete(key)
    throw err
  })
  cache.set(key, { until: Date.now() + 3600000, value })
  return value
}
export async function discovery(req, res, url, rate) {
  const key = 'tiles:' + (req.headers['x-nf-client-connection-ip'] || req.socket.remoteAddress)
  const n = rate.get(key) || 0
  if (n >= 40) {
    res.writeHead(429)
    return res.end('[]')
  }
  rate.set(key, n + 1)
  const raw = ['x', 'y'].map((k) => url.searchParams.get(k))
  if (raw.some((v) => !/^\d{1,5}$/.test(v) || Number(v) >= world)) {
    res.writeHead(400)
    return res.end('[]')
  }
  try {
    const result = await cell(...raw.map(Number))
    res.setHeader('Cache-Control', 'public,max-age=1800,stale-while-revalidate=3600')
    return res.end(JSON.stringify(result))
  } catch {
    res.writeHead(503)
    return res.end('[]')
  }
}
