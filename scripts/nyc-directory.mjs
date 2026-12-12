// NYC DOHMH restaurant inspection results. Select only public venue fields,
// one record per permit. Refresh manually so builds never depend on Socrata.
import { readFile, writeFile } from 'node:fs/promises'
import { isDiningVenue } from '../web/venue-filter.js'
// Preserve approved links only for unchanged branches.
import approved from '../web/nyc.json' with { type: 'json' }
import { retainReservations } from '../web/venue-filter.js'
const url = new URL('https://data.cityofnewyork.us/resource/43nn-pn8j.json')
url.searchParams.set(
  '$select',
  'distinct camis,dba,boro,building,street,zipcode,cuisine_description,latitude,longitude',
)
url.searchParams.set('$limit', '50000')
const rows = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], 'utf8'))
  : await fetch(url, { signal: AbortSignal.timeout(90000) }).then((r) => r.json())
if (!Array.isArray(rows) || rows.length < 25000 || rows.length >= 50000)
  throw Error('Incomplete NYC directory')
const tidy = (s) => (s || '').replace(/\s+/g, ' ').trim()
function display(s) {
  s = tidy(s)
  return /[a-z]/.test(s)
    ? s
    : s
        .toLowerCase()
        .replace(/(^|[ (/&-])([a-z])/g, (m) => m.toUpperCase())
        .replace(/\b(nyc|bbq|usa|kfc|ihop|jfk|ny)\b/gi, (m) => m.toUpperCase())
        .replace(/Mcdonald/g, 'McDonald')
}
const addressKey = (r) =>
  r.zipcode && r.street && r.building
    ? [r.zipcode, tidy(r.building), tidy(r.street).toUpperCase()].join('|')
    : null
const coords = new Map()
for (const r of rows) {
  const lat = Number(r.latitude),
    lon = Number(r.longitude)
  if (lat > 40.48 && lat < 40.93 && lon > -74.27 && lon < -73.69) {
    r.point = [+lat.toFixed(6), +lon.toFixed(6)]
    if (addressKey(r)) coords.set(addressKey(r), r.point)
  }
}
const directory = new Map()
for (const r of rows.sort((a, b) => a.camis.localeCompare(b.camis))) {
  const name = display(r.dba)
  if (!isDiningVenue(name) || !/^\d{8}$/.test(r.camis)) continue
  const street = tidy([r.building, display(r.street)].join(' '))
  const borough = r.boro === '0' ? '' : r.boro
  const [lat, lon] = r.point || coords.get(addressKey(r)) || [null, null]
  const entry = [
    r.camis,
    name,
    street,
    borough,
    r.zipcode || '',
    r.cuisine_description || 'Restaurant',
    lat,
    lon,
  ]
  directory.set(r.camis, entry)
}
const data = retainReservations([...directory.values()], approved)
// Match only a full address in the same borough or postal code. Never use
// a neighborhood centroid for an individual establishment.
const boroughs = ['', 'Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island']
const standard = (text) =>
  tidy(text)
    .toUpperCase()
    .replace(/[.,]/g, '')
    .replace(/(\d) ?(?:ST|ND|RD|TH)(?= )/g, '$1')
    .replace(
      /\b(STREET|AVENUE|ROAD|PLACE|BOULEVARD|PARKWAY|WEST|EAST|NORTH|SOUTH)\b/g,
      (word) =>
        ({
          STREET: 'ST',
          AVENUE: 'AVE',
          ROAD: 'RD',
          PLACE: 'PL',
          BOULEVARD: 'BLVD',
          PARKWAY: 'PKWY',
          WEST: 'W',
          EAST: 'E',
          NORTH: 'N',
          SOUTH: 'S',
        })[word],
    )
const missing = data.filter(
  (row) => !row[6] && /^\d+[A-Za-z0-9-]* .+/.test(row[2]) && (row[3] || row[4]),
)
let points = []
if (process.argv[3]) points = JSON.parse(await readFile(process.argv[3], 'utf8'))
else {
  const numbers = [...new Set(missing.map((row) => row[2].split(' ')[0]))]
  for (let i = 0; i < numbers.length; i += 70) {
    const query = new URL('https://data.cityofnewyork.us/resource/uf93-f8nk.json')
    query.searchParams.set('$select', 'the_geom,zipcode,boroughcode,house_number,full_street_name')
    query.searchParams.set('$limit', '50000')
    query.searchParams.set(
      '$where',
      'house_number in (' +
        numbers
          .slice(i, i + 70)
          .map((n) => "'" + n + "'")
          .join(',') +
        ') AND house_number_suffix is null',
    )
    const response = await fetch(query, { signal: AbortSignal.timeout(60000) })
    if (!response.ok) throw Error('NYC address lookup failed: ' + response.status)
    const matches = await response.json()
    if (matches.length >= 50000) throw Error('Too many address points')
    points.push(...matches)
  }
}
const addresses = new Map()
for (const point of points) {
  const key = standard(point.house_number + ' ' + point.full_street_name)
  if (!addresses.has(key)) addresses.set(key, [])
  addresses.get(key).push(point)
}
for (const row of missing) {
  const matches = (addresses.get(standard(row[2])) || []).filter(
    (p) => (!row[3] || row[3] === boroughs[p.boroughcode]) && (!row[4] || row[4] === p.zipcode),
  )
  if (matches.length !== 1) continue
  const point = matches[0],
    [lon, lat] = point.the_geom.coordinates
  row[3] ||= boroughs[point.boroughcode]
  row[4] ||= point.zipcode || ''
  row[6] = +lat.toFixed(6)
  row[7] = +lon.toFixed(6)
}
console.log(data.length, 'named,', data.filter((row) => row[6]).length, 'mapped')
await writeFile(
  new URL('../web/nyc.json', import.meta.url),
  '[\n' + data.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n',
)
