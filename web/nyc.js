import { localCatalog } from './neighborhoods.js'
import { distance } from './area.js'

export function nycPlace([permit, name, street, borough, zip, kind, lat, lon]) {
  return {
    id: 'nyc-' + permit,
    name,
    kind,
    reviewed: true,
    lat,
    lon,
    img: 13,
    area: borough ? borough + ', NY' : 'New York, NY',
    address: [street, borough, 'NY ' + zip].filter(Boolean).join(', ').trim(),
  }
}
export const normalize = (text) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}|['’‘.]/gu, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const compact = (text) => normalize(text).replaceAll(' ', '')

// Match only the same branch. The directory calls Nobu Downtown "Nobu".
const nameKey = p => compact(p.name || '').replace(/^the/, '').replace(/^nobudowntown$/, 'nobu')
const streetKey = p => addressText((p.address || '').split(',')[0].replace(/\s*\([^)]+\)$/, ''))
export function sameVenue(a, b) {
  if (a.id && a.id === b.id) return true
  const name = nameKey(a)
  if (!name || name !== nameKey(b)) return false
  const miles = Number.isFinite(a.lat) && Number.isFinite(a.lon) ? distance(a, b) : null
  const left = streetKey(a), right = streetKey(b)
  if (left && right) {
    if (left === right) return miles == null || miles < 0.25
    // Even next-door venues may be two separate branches.
    if (/^\d/.test(left) && /^\d/.test(right)) return false
  }
  return miles == null ? !left || !right : miles < 0.08
}

// Prefer reviewed photos, menus and group rules at the same branch.
export function cityPlaces(rows, catalog) {
  const reviewed = localCatalog(catalog).map((p) => ({ ...p, id: p.id || 'featured-' + p.photo }))
  const byName = new Map()
  for (const p of reviewed) {
    const key = nameKey(p)
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push(p)
  }
  const places = [...reviewed]
  for (const row of rows) {
    if (row.length !== 8) continue
    const p = nycPlace(row)
    const key = nameKey(p)
    const branches = byName.get(key) || []
    if (branches.some(v => sameVenue(v, p))) continue
    branches.push(p)
    byName.set(key, branches)
    places.push(p)
  }
  return places
}
let pending
export function directory(catalog) {
  return (pending ??= fetch('/nyc.json?v=5')
    .then(async (response) => {
      if (!response.ok) throw Error('Directory unavailable')
      return cityPlaces(await response.json(), catalog)
    })
    .catch((error) => {
      pending = null
      throw error
    }))
}

const ordinals = ['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth']
export const addressText = (text) =>
  normalize(text)
    .replace(/(\d+)(?:st|nd|rd|th)\b/g, '$1')
    .replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?= (?:ave|avenue|st|street)\b)/g,
      word => String(ordinals.indexOf(word) + 1))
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
