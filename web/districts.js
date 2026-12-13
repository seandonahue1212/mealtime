import polygons from './nyc-boundaries.js'
import { cells } from './neighborhoods.js'

export const districtNames = new Set(polygons.map(([name]) => name.toLowerCase()))

const regions = polygons.map(([name, rings]) => {
  const xs = [], ys = []
  for (let i = 0; i < rings[0].length; i += 2) {
    xs.push(rings[0][i])
    ys.push(rings[0][i + 1])
  }
  return { name, rings, west: Math.min(...xs), east: Math.max(...xs),
    south: Math.min(...ys), north: Math.max(...ys) }
})

function inside(ring, x, y) {
  let hit = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const a = ring[i + 1], b = ring[j + 1]
    if ((a > y) !== (b > y) && x < ring[i] + (y - a) * (ring[j] - ring[i]) / (b - a))
      hit = !hit
  }
  return hit
}

export function neighborhood({ lat, lon }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
  const x = (lon + 74) * 1e5, y = (lat - 40) * 1e5
  for (const r of regions) {
    if (x < r.west || x > r.east || y < r.south || y > r.north) continue
    if (inside(r.rings[0], x, y) && !r.rings.slice(1).some(hole => inside(hole, x, y)))
      return r.name
  }
}

// Limit discovery to tiles overlapping the neighborhood's bounds. Each
// restaurant in those tiles still needs its own point-in-polygon check.
export function* neighborhoodCells(center, name) {
  const tile = (x, y) => cells({ lon: x / 1e5 - 74, lat: y / 1e5 + 40 }).next().value
  const keys = new Set()
  for (const r of regions) {
    if (r.name !== name) continue
    const start = tile(r.west, r.north), end = tile(r.east, r.south)
    for (let x = start.x; x <= end.x; x++)
      for (let y = start.y; y <= end.y; y++) keys.add(x + ',' + y)
  }
  for (const cell of cells(center)) {
    if (!keys.size) return
    if (keys.delete(cell.x + ',' + cell.y)) yield cell
  }
}
