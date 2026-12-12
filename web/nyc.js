import { localCatalog } from './neighborhoods.js'
import { distance } from './area.js'

export function nycPlace([permit, name, street, borough, zip, kind, lat, lon]) {
  return {
    id: 'nyc-' + permit,
    name,
    kind,
    lat,
    lon,
    img: 13,
    area: borough ? borough + ', NY' : 'New York, NY',
    address: [street, borough, 'NY ' + zip].filter(Boolean).join(', ').trim(),
  }
}
const normalize = (text) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}|['’‘.]/gu, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const compact = (text) => normalize(text).replaceAll(' ', '')

// Prefer reviewed photos, menus and group rules at the same branch.
export function cityPlaces(rows, catalog) {
  const reviewed = localCatalog(catalog).map((p) => ({ ...p, id: p.id || 'featured-' + p.photo }))
  const keys = reviewed.map((p) => compact(p.name).replace(/^the/, ''))
  const places = [...reviewed]
  const seen = new Set()
  for (const row of rows) {
    const p = nycPlace(row)
    const key = compact(p.name).replace(/^the/, '')
    const branch = key + '|' + p.address
    if (seen.has(branch)) continue
    seen.add(branch)
    if (keys.some((k, i) => key === k && (distance(reviewed[i], p) ?? Infinity) < 0.18)) continue
    places.push(p)
  }
  return places
}
let pending
export function directory(catalog) {
  return (pending ??= fetch('/nyc.json?v=2')
    .then(async (response) => {
      if (!response.ok) throw Error('Directory unavailable')
      return cityPlaces(await response.json(), catalog)
    })
    .catch((error) => {
      pending = null
      throw error
    }))
}

const addressText = (text) =>
  normalize(text)
    .replace(/(\d+)(?:st|nd|rd|th)\b/g, '$1')
    .replace(
      /\b(west|east|north|south|avenue|street|road|boulevard)\b/g,
      (word) =>
        ({
          west: 'w',
          east: 'e',
          north: 'n',
          south: 's',
          avenue: 'ave',
          street: 'st',
          road: 'rd',
          boulevard: 'blvd',
        })[word],
    )
const searchIndex = new WeakMap()
export function searchCity(places, text, zone) {
  const q = normalize(text)
  if (!q) return []
  const address = addressText(q)
  const words = address.split(' ')
  const needle = compact(q)
  const hits = []
  for (const place of places) {
    let entry = searchIndex.get(place)
    if (!entry) {
      const name = compact(place.name)
      const location = addressText(place.address + ' ' + place.area + ' ' + place.kind)
      entry = { name, location, fields: name + ' ' + location }
      searchIndex.set(place, entry)
    }
    const { name, location, fields } = entry
    const rank =
      name === needle
        ? 0
        : name.startsWith(needle)
          ? 1
          : name.includes(needle)
            ? 2
            : location.startsWith(address)
              ? 3
              : words.every((w) =>
                    /^\d+$/.test(w) ? fields.split(' ').includes(w) : fields.includes(w),
                  )
                ? 4
                : -1
    if (rank >= 0) hits.push({ place, rank, miles: distance(zone, place) ?? Infinity })
  }
  return hits
    .sort(
      (a, b) => a.rank - b.rank || a.miles - b.miles || a.place.name.localeCompare(b.place.name),
    )
    .map((hit) => hit.place)
}
