import { discovery } from './discover.mjs'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { getStore } from '@netlify/blobs'
import { WebSocketServer } from 'ws'
import QR from 'qrcode'
import { id, create, check, getView, mutate, venues, member, hash } from './meal.mjs'
import { inspectRule } from './string.mjs'
const cloud = !!process.env.PORT && !process.env.MEAL_LOCAL
const active = new Map(),
  queues = new Map(),
  rate = new Map()
async function read(k) {
  if (cloud)
    return await getStore({ name: 'meals', consistency: 'strong' }).getWithMetadata(k, {
      type: 'json',
    })
  try {
    return { data: JSON.parse(await readFile('.data/' + k)) }
  } catch {
    return null
  }
}
async function save(k, m, etag) {
  m.rev++
  m.seen = Date.now()
  if (cloud) {
    const result = await getStore({ name: 'meals', consistency: 'strong' }).setJSON(
      k,
      m,
      etag ? { onlyIfMatch: etag } : { onlyIfNew: true },
    )
    check(result.modified, 'Meal just changed. Try again.')
    return
  }
  await mkdir('.data', { recursive: true })
  await writeFile('.data/' + k + '.new', JSON.stringify(m))
  await rename('.data/' + k + '.new', '.data/' + k)
}
function notify(m) {
  for (const c of active.get(m.id) || [])
    if (c.readyState === 1) c.send(JSON.stringify({ revision: m.rev }))
}
// Only explicit map searches go to Photon. Never forward the meal, invite or identity.
const searches = new Map()
async function locations(input, ip) {
  const q = typeof input === 'string' && input.trim()
  check(q && q.length <= 140, 'Enter a location.')
  const key = q.toLowerCase()
  if (searches.has(key)) return searches.get(key)
  const perIp = 'search:' + ip
  const count = rate.get(perIp) || 0
  check(count < 12 && (rate.get('search') || 0) < 45, 'Please wait a minute.')
  rate.set(perIp, count + 1)
  rate.set('search', (rate.get('search') || 0) + 1)
  const query = new URLSearchParams({ q, limit: 4, lang: 'en' })
  const response = await fetch('https://photon.komoot.io/api/?' + query, {
    headers: { 'User-Agent': 'Mealtime/1.0 (+https://mealtime-supper.netlify.app/)' },
    signal: AbortSignal.timeout(7000),
  })
  check(response.ok, 'Location search unavailable.')
  const { features } = await response.json()
  check(Array.isArray(features))
  const result = { features: features.slice(0, 4) }
  if (searches.size >= 150) searches.delete(searches.keys().next().value)
  searches.set(key, result)
  return result
}
setInterval(() => searches.clear(), 900000).unref()
// Single-use encrypted handoff. No keys, account identifiers or meals.
const transfers = new Map()
setInterval(() => {
  for (const [k, v] of transfers) if (v.until <= Date.now()) transfers.delete(k)
}, 30000).unref()
function transfer({ action, handle, box }, ip) {
  check(typeof handle === 'string' && /^[0-9a-f]{64}$/.test(handle))
  const bucket = 'transfer:' + ip
  const n = rate.get(bucket) || 0
  check(n < 20, 'Please wait a minute.')
  rate.set(bucket, n + 1)
  if (action === 'publishPicks') {
    check(
      transfers.size < 300 &&
        !transfers.has(handle) &&
        typeof box === 'string' &&
        /^[A-Za-z0-9+/=]{40,21000}$/.test(box),
    )
    transfers.set(handle, { box, until: Date.now() + 300000 })
    return { ok: true }
  }
  const packet = transfers.get(handle)
  check(packet && packet.until > Date.now(), 'Code unavailable. Get a fresh code on your laptop.')
  transfers.delete(handle)
  return { box: packet.box }
}
async function api(x) {
  check(/^[a-f0-9]{40}$/.test(x.key), 'Open the invitation again.')
  if (x.action === 'create') {
    const m = create(x, x.key)
    await save(m.id, m)
    return getView(m, x.key)
  }
  check(/^[a-f0-9]{40}$/.test(x.mid), 'Invalid meal code.')
  const snap = await read(x.mid),
    m = snap?.data
  check(m && !m.demo, 'Meal unavailable or expired.')
  if (x.action === 'read') return getView(m, x.key, x.code)
  if (x.action === 'rule') {
    check(member(m, x.key) && m.places.some((v) => v.id === x.pid))
    return await inspectRule(x.pid)
  }
  let extra = mutate(m, x.key, x)
  const view = getView(m, x.key, x.code)
  await save(m.id, m, snap.etag)
  notify(m)
  return { ...view, rev: m.rev, ...extra }
}
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'),
    path = url.pathname
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  try {
    if (path === '/health') {
      // Exercise the configured store. Netlify Server need not set a global context flag.
      if (cloud) await read('health-probe')
      res.end(
        JSON.stringify({
          status: 'ok',
          blobs: cloud,
          store: cloud ? 'netlify' : 'disk',
          live: 'websockets',
        }),
      )
      return
    }
    if (path === '/discover' && req.method === 'GET') return discovery(req, res, url, rate)
    if (path === '/places') {
      res.end(JSON.stringify(venues))
      return
    }
    if (path === '/qr') {
      let link = url.searchParams.get('url') || ''
      check(/^https?:\/\/[a-zA-Z0-9.:-]+\/#join\/[a-f0-9]{40}\/[a-f0-9]{40}$/.test(link))
      res.setHeader('Content-Type', 'image/png')
      res.end(await QR.toBuffer(link, { width: 400, margin: 2 }))
      return
    }
    if (path === '/api' && req.method === 'POST') {
      check(req.headers['content-type']?.startsWith('application/json'))
      const ip = req.headers['x-nf-client-connection-ip'] || req.socket.remoteAddress
      const count = rate.get(ip) || 0
      check(count < 450, 'Please wait a minute.')
      rate.set(ip, count + 1)
      let raw = ''
      for await (const b of req) {
        raw += b
        check(raw.length < 24000)
      }
      let x = JSON.parse(raw)
      if (x.action === 'publishPicks' || x.action === 'takePicks') {
        res.end(JSON.stringify(transfer(x, ip)))
        return
      }
      if (x.action === 'locations') {
        res.end(JSON.stringify(await locations(x.q, ip)))
        return
      }
      const k = x.mid || id()
      const task = (queues.get(k) || Promise.resolve()).catch(() => {}).then(() => api(x))
      queues.set(k, task)
      try {
        res.end(JSON.stringify(await task))
      } finally {
        if (queues.get(k) === task) queues.delete(k)
      }
      return
    }
    if (!cloud && /^\/(?:fonts\/)?[a-zA-Z0-9_.-]*$/.test(path) && !path.includes('..')) {
      let file = path === '/' ? 'index.html' : path.slice(1)
      const root = /^maplibre-gl\.(js|css)$/.test(file) ? 'node_modules/maplibre-gl/dist/' : 'web/'
      const data = await readFile(root + file)
      res.setHeader(
        'Content-Type',
        {
          html: 'text/html; charset=utf-8',
          css: 'text/css',
          js: 'text/javascript',
          jpg: 'image/jpeg',
          webp: 'image/webp',
          png: 'image/png',
          svg: 'image/svg+xml',
          woff2: 'font/woff2',
          webmanifest: 'application/manifest+json',
        }[file.split('.').pop()] || 'text/plain',
      )
      res.end(data)
      return
    }
    res.writeHead(404)
    res.end()
  } catch (e) {
    let msg = e.message
    const internal = !/meal\.mjs.*check|at check \(/.test(e.stack)
    if (internal) {
      console.error(
        'request error',
        e.name,
        String(e.message)
          .split('\n')[0]
          .replace(/[\w-]{25,}/g, '…')
          .slice(0, 100),
      )
      msg = 'Service unavailable. Please retry.'
    }
    res.writeHead(internal ? 503 : 400)
    res.end(JSON.stringify({ error: msg }))
  }
})
const sockets = new WebSocketServer({ server, path: '/live', maxPayload: 1024 })
sockets.on('connection', (s) => {
  const timer = setTimeout(() => s.close(), 7000)
  s.once('message', async (raw) => {
    try {
      const { mid, key, code } = JSON.parse(raw.toString())
      check(/^[a-f0-9]{40}$/.test(mid))
      const m = (await read(mid))?.data
      getView(m, key, code)
      clearTimeout(timer)
      if (!active.has(mid)) active.set(mid, new Set())
      active.get(mid).add(s)
      s.send(JSON.stringify({ revision: m.rev }))
      s.on('close', () => {
        const a = active.get(mid)
        a?.delete(s)
        if (!a?.size) active.delete(mid)
      })
    } catch {
      s.close()
    }
  })
})
setInterval(() => rate.clear(), 60000).unref()
setInterval(() => {
  for (const c of sockets.clients) if (c.readyState === 1) c.ping()
}, 18000).unref()
server.listen(Number(process.env.PORT) || 4130)
