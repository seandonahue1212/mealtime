// node scripts/build-cities.mjs [places.zip subdivisions.zip]
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import tz from 'tz-lookup'

const root = 'https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/'
const dir = mkdtempSync(tmpdir() + '/mealtime-')
const cities = new Map()
// The Census internal point can be on an island or well outside downtown.
const centers = {
  'New York, NY': [40.728, -73.995],
  'San Francisco, CA': [37.787, -122.407],
  'Anchorage, AK': [61.218, -149.9],
  'Juneau, AK': [58.3, -134.42],
  'Sitka, AK': [57.05, -135.33],
  'New Orleans, LA': [29.953, -90.07],
  'Los Angeles, CA': [34.05, -118.25],
  'Seattle, WA': [47.61, -122.335],
  'Chicago, IL': [41.883, -87.63],
  'Boston, MA': [42.36, -71.058],
  'Houston, TX': [29.76, -95.37],
}
for (const [i, type] of ['place', 'cousubs'].entries()) {
  const zip = process.argv[2 + i] || dir + '/' + type + '.zip'
  if (!process.argv[2 + i])
    execFileSync('curl', ['-fsSL', root + '2025_Gaz_' + type + '_national.zip', '-o', zip])
  const rows = execFileSync('unzip', ['-p', zip], { encoding: 'utf8', maxBuffer: 12000000 })
  for (const line of rows.trim().split('\n').slice(1)) {
    const [state, id, , , raw, status, ...fields] = line.split('|')
    if (i && !(status === 'A' && / (town|township)$/.test(raw))) continue
    if (i && raw.endsWith(' township') && !['NJ', 'PA', 'MI'].includes(state)) continue
    const name = raw
      .replace(/ \(balance\)$/, '')
      .replace(
        / (city and borough|city|town|township|village|borough|municipality|corporation|CDP|comunidad|zona urbana|unified government|consolidated government)$/,
        '',
      )
      .replace(
        /(-Clarke County|-Richmond County|-Chattahoochee County|-Quitman County|-Bibb County|-Fayette urban county|\/Jefferson County|-Deer Lodge County|-Silver Bow|\/Trousdale County|, Moore County|-Davidson metropolitan government).*$/,
        '',
      )
      .replace(/^Urban Honolulu$/, 'Honolulu')
    const label = name + ', ' + state
    if (cities.has(label)) continue
    const [lat, lon] = centers[label] || fields.slice(-2).map((n) => +Number(n).toFixed(4))
    const zone = tz(lat, lon).replace(/^America\//, '')
    const border = {
      'Asia/Anadyr': 'Nome',
      Moncton: 'New_York',
      Hermosillo: 'Phoenix',
      Regina: 'Chicago',
      Matamoros: 'Chicago',
      Monterrey: 'Chicago',
      Ojinaga: 'Denver',
      Edmonton: 'Denver',
      Tijuana: 'Los_Angeles',
      Toronto: 'New_York',
      Vancouver: 'Los_Angeles',
      Winnipeg: 'Chicago',
    }
    cities.set(label, [id, name, state, lat, lon, border[zone] || zone])
  }
}
writeFileSync(
  'web/us-cities.json',
  '[\n' + Array.from(cities.values(), (row) => JSON.stringify(row)).join(',\n') + '\n]\n',
)
console.log(cities.size, 'city and state pairs')
