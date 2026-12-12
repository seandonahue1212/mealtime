// Times are serving styles used for ranking, never a claim that a place is open.
export const areas = [
  ['Tribeca', 40.717, -74.007],
  ['SoHo', 40.7233, -74.0013],
  ['Greenwich Village', 40.731, -74.0001],
  ['Chinatown', 40.7156, -73.997],
  ['East Village', 40.727, -73.9856],
  ['West Village', 40.735, -74.003],
  ['Chelsea', 40.7465, -74.0014],
  ['Financial District', 40.7075, -74.009],
  ['Williamsburg', 40.714, -73.958],
].map(([label, lat, lon]) => ({ label, lat, lon }))
const service = {
  gran: 'ld',
  pep: 'ld',
  white: 'd',
  bubby: 'bld',
  odeon: 'bldn',
  nobu: 'ld',
  tamarind: 'ld',
}
export const featured = [
  [
    'french',
    'Frenchette',
    'French',
    '241 W Broadway',
    'Tribeca',
    40.71965,
    -74.00576,
    'ld',
    'www.frenchettenyc.com',
  ],
  [
    'locanda',
    'Locanda Verde',
    'Italian',
    '377 Greenwich St',
    'Tribeca',
    40.7198,
    -74.0098,
    'bld',
    'www.locandaverdenyc.com',
  ],
  [
    'dante',
    'Dante',
    'Cocktail bar',
    '79–81 MacDougal St',
    'Greenwich Village',
    40.72873,
    -74.00161,
    'ldn',
    'www.dante-nyc.com',
  ],
  [
    'ale',
    'McSorley’s Old Ale House',
    'Irish pub',
    '15 E 7th St',
    'East Village',
    40.72876,
    -73.9897,
    'ldn',
    'mcsorleysoldalehouse.nyc',
  ],
  [
    'lafayette',
    'Lafayette Grand Café & Bakery',
    'French café',
    '380 Lafayette St',
    'NoHo',
    40.72758,
    -73.9937,
    'bl',
    'www.lafayetteny.com',
  ],
  [
    'tyger',
    'The Tyger',
    'Southeast Asian',
    '1 Howard St',
    'Chinatown',
    40.71879,
    -73.9994,
    'ld',
    'www.thetygernyc.com',
  ],
  [
    'tuxedo',
    'Chinese Tuxedo',
    'Chinese',
    '5 Doyers St',
    'Chinatown',
    40.71433,
    -73.99804,
    'dn',
    'www.chinesetuxedo.com',
  ],
  [
    'pastis',
    'Pastis',
    'French',
    '52 Gansevoort St',
    'Meatpacking District',
    40.73923,
    -74.00695,
    'bldn',
    'pastisnyc.com',
  ],
  [
    'lure',
    'Lure Fishbar',
    'Seafood',
    '142 Mercer St',
    'SoHo',
    40.72467,
    -73.99835,
    'ld',
    'www.lurefishbar.com',
  ],
  [
    'mermaid',
    'The Mermaid Inn',
    'Oyster bar',
    '227 10th Ave',
    'Chelsea',
    40.74808,
    -74.00416,
    'd',
    'www.themermaidnyc.com',
  ],
  [
    'freda',
    'Jack’s Wife Freda',
    'Mediterranean',
    '226 Lafayette St',
    'SoHo',
    40.72229,
    -73.99737,
    'bl',
    'jackswifefreda.com',
  ],
  [
    'balthazar',
    'Balthazar',
    'French',
    '80 Spring St',
    'SoHo',
    40.72266,
    -73.99817,
    'bld',
    'balthazarny.com',
  ],
  [
    'russ',
    'Russ & Daughters Cafe',
    'Jewish café',
    '127 Orchard St',
    'Lower East Side',
    40.71964,
    -73.98956,
    'bl',
    'russanddaughters.com',
  ],
  [
    'gramercy',
    'Gramercy Tavern',
    'American',
    '42 E 20th St',
    'Flatiron',
    40.73839,
    -73.98841,
    'ld',
    'www.gramercytavern.com',
  ],
  [
    'rosemary',
    'Rosemary’s',
    'Italian',
    '18 Greenwich Ave',
    'West Village',
    40.73479,
    -73.99986,
    'bld',
    'www.rosemarysnyc.com',
  ],
].map(([photo, name, kind, street, area, lat, lon, periods, site]) => ({
  photo,
  name,
  kind,
  address: street + ', New York',
  area,
  lat,
  lon,
  periods,
  book: 'https://' + site + '/',
  img: 13,
}))
export function localCatalog(catalog) {
  return [
    ...catalog.map((p) => ({
      ...p,
      area: p.id === 'nobu' ? 'Financial District' : 'Tribeca',
      periods: service[p.id],
      photo: ['pep', 'gran', 'white', 'odeon', 'bubby'].includes(p.id) ? p.id : null,
    })),
    ...featured,
  ]
}
export function period(hour) {
  if (hour >= 5 && hour < 11) return ['b', 'Breakfast']
  if (hour >= 11 && hour < 16) return ['l', 'Lunch']
  if (hour >= 16 && hour < 21) return ['d', 'Dinner']
  return ['n', 'Late night']
}
export function serviceScore(p, slot) {
  const bar = /bar|pub/i.test(p.kind)
  const periods = p.periods || (bar ? 'dn' : /café|coffee|bakery/i.test(p.kind) ? 'bl' : 'ld')
  const specialty = {
    b: ['bubby', 'lafayette', 'russ', 'freda'],
    l: ['gran', 'tyger', 'locanda'],
    d: ['white', 'pep', 'gramercy', 'rosemary'],
    n: ['dante', 'ale', 'tuxedo'],
  }
  const focus = specialty[slot]?.includes(p.photo) ? 1.15 : 0
  return (
    (periods.includes(slot) ? 2 : -2) +
    focus +
    (slot === 'n' && bar ? 2 : slot === 'b' && /café|bakery/i.test(p.kind) ? 1 : 0)
  )
}
export function* cells({ lat, lon }) {
  const w = 16384
  const x = ((180 + lon) / 360) * w,
    y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * w) / 2
  const col = Math.floor(x),
    row = Math.floor(y)
  for (let r = 0; r < 16; r++) {
    const ring = []
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r || row + j < 0 || row + j >= w) continue
        ring.push({
          x: (col + i + w) % w,
          y: row + j,
          d: Math.hypot(col + i + 0.5 - x, row + j + 0.5 - y),
        })
      }
    yield* ring.sort((a, b) => a.d - b.d)
  }
}
