import { reviewedBranches } from './booking-links.js'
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
const original = [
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
  ['1803', '1803', 'Creole', '82 Reade St', 'Tribeca', 40.71543, -74.00724, 'ldn', '1803nyc.com'],
  [
    'matto',
    'Matto Espresso',
    'Café',
    '299 Broadway',
    'Tribeca',
    40.71516,
    -74.00569,
    'bl',
    'www.matto.com',
  ],
  [
    'duane',
    'Duane Park Patisserie',
    'Bakery',
    '179 Duane St',
    'Tribeca',
    40.7175,
    -74.01005,
    'bl',
    'duaneparkpatisserie.com',
  ],
  [
    'monk',
    'Monk McGinns',
    'Irish pub',
    '57 Murray St',
    'Tribeca',
    40.71433,
    -74.00971,
    'ldn',
    'monkmcginnsnyc.com',
  ],
  [
    'm15',
    'M1-5 Bar and Lounge',
    'Bar',
    '52 Walker St',
    'Tribeca',
    40.71912,
    -74.00328,
    'dn',
    'm1-5.com',
  ],
  [
    'spaniard',
    'The Spaniard',
    'Pub',
    '190 W 4th St',
    'West Village',
    40.73276,
    -74.00217,
    'ldn',
    'www.thespaniardnyc.com',
  ],
  [
    'bobo',
    'Bobo',
    'French',
    '181 W 10th St',
    'West Village',
    40.73441,
    -74.0026,
    'ld',
    'www.bobonyc.com',
  ],
  [
    'jeffreys',
    "Jeffrey's Grocery",
    'Seafood',
    '172 Waverly Pl',
    'West Village',
    40.73391,
    -74.00134,
    'bld',
    'www.jeffreysgrocery.com',
  ],
  [
    'joseph',
    'Joseph Leonard',
    'American',
    '170 Waverly Pl',
    'West Village',
    40.73359,
    -74.00165,
    'bld',
    'www.josephleonard.com',
  ],
  [
    'tinys',
    'Tiny’s and The Bar Upstairs',
    'American',
    '135 W Broadway',
    'Tribeca',
    40.71682,
    -74.00801,
    'ld',
    'www.tinysnyc.com',
  ],
  [
    'anejo',
    'Añejo Tribeca',
    'Mexican',
    '301 Church St',
    'Tribeca',
    40.71931,
    -74.00425,
    'ldn',
    'anejotribeca.com',
  ],
  [
    'grey',
    'The Grey Dog',
    'Café',
    '49 Carmine St',
    'West Village',
    40.73,
    -74.00392,
    'bld',
    'www.thegreydog.com',
  ],
  [
    'emmett',
    "Emmett's",
    'Pizza',
    '50 MacDougal St',
    'SoHo',
    40.72737,
    -74.00254,
    'ld',
    'www.emmettsnyc.com',
  ],
  [
    'minetta',
    'Minetta Tavern Restaurant',
    'French',
    '113 MacDougal St',
    'Greenwich Village',
    40.72997,
    -74.00063,
    'ld',
    'www.minettatavernny.com',
  ],
  [
    'warren',
    'The Warren',
    'American',
    '131 Christopher St',
    'West Village',
    40.73309,
    -74.00671,
    'dn',
    'thewarrennyc.com',
  ],
  [
    'olio',
    'Olio e Più',
    'Italian',
    '3 Greenwich Ave',
    'Greenwich Village',
    40.7338,
    -73.99978,
    'ld',
    'www.olioepiu.com',
  ],
  [
    'oyster',
    'Mermaid Oyster Bar',
    'Seafood',
    '89 MacDougal St',
    'Greenwich Village',
    40.72915,
    -74.00137,
    'ld',
    'www.themermaidnyc.com',
  ],
  [
    'boucherie',
    'Boucherie',
    'French',
    '99 7th Ave S',
    'West Village',
    40.73306,
    -74.0029,
    'bld',
    'www.boucherieus.com',
  ],
  [
    'coucou',
    'Le Coucou',
    'French',
    '138 Lafayette St',
    'SoHo',
    40.71908,
    -74.00014,
    'ld',
    'lecoucou.com',
  ],
  [
    'gratin',
    'Le Gratin',
    'French',
    '5 Beekman St',
    'Financial District',
    40.71126,
    -74.00666,
    'ld',
    'legratinnyc.com',
  ],
  [
    'johns',
    "John's of Bleecker Street",
    'Pizza',
    '278 Bleecker St',
    'Greenwich Village',
    40.73161,
    -74.00334,
    'ld',
    'johnsofbleecker.com',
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
export const featured = original.filter(p => reviewedBranches.has(p.photo))
// A featured venue gets a different ID when it becomes a meal suggestion.
export function featuredKey(p) {
  return featured.find((v) => v.name === p.name && v.address === p.address)?.photo
}
export function localCatalog(catalog) {
  return [
    ...catalog.filter(p => reviewedBranches.has(p.id)).map((p) => ({
      ...p,
      area: p.id === 'nobu' ? 'Financial District' : 'Tribeca',
      periods: service[p.id],
      photo: p.id,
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
export function streetPlan(p, { x, y, streets }) {
  const u = (((180 + p.lon) / 360) * 16384 - x) * 4096
  const v = ((1 - Math.asinh(Math.tan((p.lat * Math.PI) / 180)) / Math.PI) * 8192 - y) * 4096
  let d = '',
    nearest = Infinity,
    name = ''
  for (const pts of streets) {
    const road = pts[0]
    for (let j = 1; j + 3 < pts.length; j += 2) {
      const ax = pts[j] - u,
        ay = pts[j + 1] - v,
        bx = pts[j + 2] - u,
        by = pts[j + 3] - v
      if (
        Math.min(ax, bx) > 310 ||
        Math.max(ax, bx) < -310 ||
        Math.min(ay, by) > 310 ||
        Math.max(ay, by) < -310
      )
        continue
      const dx = bx - ax,
        dy = by - ay
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
      const r = Math.hypot(ax + t * dx, ay + t * dy)
      if (r < nearest) {
        nearest = r
        name = road
      }
      d += 'M' + Math.round(ax) + ' ' + Math.round(ay) + 'L' + Math.round(bx) + ' ' + Math.round(by)
    }
  }
  return { path: d, name }
}
