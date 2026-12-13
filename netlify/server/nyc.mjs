import rows from '../../web/nyc.json' with { type: 'json' }
import { newYork } from '../../web/cities.js'
import { normalize, nycPlace, sameVenue } from '../../web/nyc.js'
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

// A live photo listing may use a different cuisine than the reviewed
// directory. Keep filters consistent only for the same NYC branch.
const byName = new Map()
export function reviewedCuisine(place) {
  if (place.cityId !== newYork) return
  const branches = byName.get(normalize(place.name))
  return branches?.find(row => sameVenue(nycPlace(row), place))?.[5]
}

// Use the existing discovery grid to keep the full directory off the feed.
const tiles = new Map()
for (const row of rows) {
  const keyName = normalize(row[1])
  if (!byName.has(keyName)) byName.set(keyName, [])
  byName.get(keyName).push(row)
  const [, , , , , , lat, lon] = row
  if (lat === null || lon === null) continue
  const { x, y } = cells({ lat, lon }).next().value
  const key = x + '-' + y
  if (!tiles.has(key)) tiles.set(key, [])
  tiles.get(key).push(row)
}
export const cityTile = (x, y) => tiles.get(x + '-' + y) || []
