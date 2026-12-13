import { normalize } from './nyc.js'
import { distance } from './area.js'

export const newYork = '3651000'
const cityZone = (zone) => (zone === 'Pacific/Honolulu' ? zone : 'America/' + zone)
export function cityPlace([cityId, name, state, lat, lon, zone]) {
  return { cityId, name, state, label: name + ', ' + state, lat, lon, timeZone: cityZone(zone) }
}
const states = Object.fromEntries(
  `AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|PR Puerto Rico|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming`
    .toLowerCase()
    .split('|')
    .map((s) => [s.slice(0, 2), s.slice(3)]),
)
// Prefer familiar destinations for short prefixes without hiding smaller namesakes.
const priority =
  'New York NY|Los Angeles CA|Chicago IL|Houston TX|Phoenix AZ|Philadelphia PA|San Antonio TX|San Diego CA|Dallas TX|San Jose CA|Austin TX|Jacksonville FL|Fort Worth TX|Columbus OH|Indianapolis IN|San Francisco CA|Seattle WA|Denver CO|Washington DC|Boston MA|Portland OR|Portland ME|Las Vegas NV|Detroit MI|Nashville TN|Atlanta GA|Miami FL|Minneapolis MN|Kansas City MO|Charlotte NC|Orlando FL|Buffalo NY|Cleveland OH|Raleigh NC|Richmond VA|Savannah GA|Charleston SC|New Orleans LA|Honolulu HI|St. Louis MO|Baltimore MD|Pittsburgh PA|Salt Lake City UT|Memphis TN|Louisville KY|Birmingham AL|Springfield IL|Springfield MA|Springfield MO|Madison WI|Boise ID|Vancouver WA|Cambridge MA|Boulder CO|Providence RI|Burlington VT|Newark NJ|Oakland CA|Pasadena CA|Sacramento CA|Tampa FL|Columbia SC|Brooklyn NY'.split(
    '|',
  )
const aliases = {
  nyc: 'new york ny',
  'new york city': 'new york ny',
  sf: 'san francisco ca',
  la: 'los angeles ca',
  dc: 'washington dc',
  philly: 'philadelphia pa',
}
const key = (s) =>
  normalize(s)
    .replace(/\bsaint\b/g, 'st')
    .replace(/\bfort\b/g, 'ft')
    .replace(/\bmount\b/g, 'mt')
export function cityIndex(rows) {
  const preferred = new Map(priority.map((name, i) => [key(name), i]))
  const entries = rows
    .map((row) => {
      const name = key(row[1]),
        state = row[2].toLowerCase()
      const label = name + ' ' + state
      return {
        row,
        name,
        label,
        full: name + ' ' + states[state],
        rank: preferred.get(label) ?? priority.length,
      }
    })
    .sort((a, b) => a.rank - b.rank || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
  return {
    search(text, limit = 12, exactOnly = false) {
      const q = key(text)
      if (!q) return []
      const alias = Object.hasOwn(aliases, q) && aliases[q]
      const exact = [],
        names = [],
        prefix = []
      for (const item of entries) {
        if (item.label === alias || item.label === q || item.full === q) exact.push(item.row)
        else if (item.name === q) names.push(item.row)
        else if (!exactOnly && prefix.length < limit && (item.label.startsWith(q) || item.full.startsWith(q)))
          prefix.push(item.row)
      }
      return [...exact, ...names, ...prefix].slice(0, limit).map(cityPlace)
    },
    nearby(p, limit = 10, { after = -1, radius = 70 } = {}) {
      const closest = []
      for (const row of rows) {
        const [, , , lat, lon] = row
        // One degree of latitude spans just over 69 miles. Longitude varies
        // with latitude, so use the actual distance for the east-west cutoff.
        if (Math.abs(lat - p.lat) * 69 > radius) continue
        const d = distance(p, { lat, lon })
        if (d > after && d <= radius) closest.push({ row, d })
      }
      return closest
        .sort((a, b) => a.d - b.d)
        .slice(0, limit)
        .map((v) => cityPlace(v.row))
    },
    near(p) {
      const first = this.nearby(p)[0]
      if (first && distance(p, first) <= 20) return first
    },
  }
}
let pending
async function cityRows(path) {
  const response = await fetch(path)
  if (!response.ok) throw Error('City list unavailable')
  return response.json()
}
export function loadCities() {
  return (pending ??= cityRows('/us-cities.bin')
    .catch(() => cityRows('/us-cities.json'))
    .then(cityIndex)
    .catch((error) => {
      pending = null
      throw error
    }))
}
