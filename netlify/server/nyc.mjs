import rows from '../../web/nyc.json' with { type: 'json' }
import { nycPlace } from '../../web/nyc.js'
import { cells, featured } from '../../web/neighborhoods.js'

// Only trust the public ID. Discard client-supplied names, coordinates and URLs.
const permits = new Map(rows.map((row) => ['nyc-' + row[0], row]))
export function directoryVenue(id) {
  const row = permits.get(id)
  if (row) return nycPlace(row)
  if (typeof id !== 'string' || !id.startsWith('featured-')) return
  const place = featured.find((p) => 'featured-' + p.photo === id)
  if (place) return { ...place, id }
}

// Use the existing discovery grid to keep the full directory off the feed.
const tiles = new Map()
for (const row of rows) {
  const [, , , , , , lat, lon] = row
  if (lat === null || lon === null) continue
  const { x, y } = cells({ lat, lon }).next().value
  const key = x + '-' + y
  if (!tiles.has(key)) tiles.set(key, [])
  tiles.get(key).push(row)
}
export const cityTile = (x, y) => tiles.get(x + '-' + y) || []
