import test from 'node:test'
import assert from 'node:assert/strict'
import { feedOrder, order, photo, publicPlace, hasPhoto } from '../web/explore.js'
import { distance } from '../web/area.js'
import { cityPriority } from '../web/city-feed.js'
import { areas, cells, localCatalog, period } from '../web/neighborhoods.js'
import { neighborhood, neighborhoodCells } from '../web/districts.js'
import { cityTile } from '../netlify/server/nyc.mjs'
import { venues } from '../netlify/server/meal.mjs'
import { cell } from '../netlify/server/discover.mjs'
import { sources } from '../scripts/venue-photos.mjs'
import { diningProfile, recommend } from '../netlify/server/dining.mjs'
import { entreeTier } from '../web/menu-guide.js'
import { nearbyCycle, wheelGlide } from '../web/neighborhood-wheel.js'

test('wheel flicks coast in either direction, with precise stops after a pause', () => {
  for (const sign of [-1, 1]) {
    const flick = (dy, speed, reduced = false) =>
      wheelGlide(27 + sign * dy / 60, sign * dy, sign * speed, 60, 9, reduced)
    assert.equal(flick(20, .4).to, 27 + sign)
    assert.equal(flick(20, .01).to, 27)
    assert.equal(flick(100, .01).to, 27 + sign * 2)
    assert.equal(flick(120, 1, true).to, 27 + sign * 2)
    assert.ok(sign * (flick(120, 1).to - flick(120, .5).to) >= 2)
    assert.equal(flick(120, 10).to, 27 + sign * 20)
    assert.ok(sign * (flick(120, -1).to - 27) < 0)
  }
})

test('the neighborhood wheel starts with the four nearest alternatives', () => {
  for (const center of areas) {
    const cycle = nearbyCycle(center, center.label)
    assert.equal(cycle[0], center)
    assert.deepEqual(new Set(cycle), new Set(areas))
    const closest = areas.filter(a => a !== center)
      .sort((a, b) => distance(center, a) - distance(center, b)).slice(0, 4)
    assert.deepEqual([cycle[1], cycle.at(-1), cycle[2], cycle.at(-2)], closest)
  }
})

test('price tiers use the median individual entrée, including the $35 and $100 boundaries', () => {
  const menu = (...prices) => ({sections: [
    { title: 'Entrées', items: [
      ...prices.map(price => ({name:'Main',price})),
      {name: 'Roast for two', price: '$140'}, {name:'Catch',price:'$40–$90'},
    ] },
    { title: 'Sides', items: [{name:'Fries',price:'$8'}] },
    { title: 'Cocktails', items: [{name:'Spritz',price:'$20'}] },
  ]})
  assert.equal(entreeTier(menu('$1', '$34.99')), '$')
  assert.equal(entreeTier(menu(10, 60)), '$$')
  assert.equal(entreeTier(menu(100)), '$$')
  assert.equal(entreeTier(menu('$115', '$40', '$100.01')), '$$$')
  assert.equal(entreeTier(menu(0)), '')
  assert.equal(entreeTier({...menu(60), shared:true}), '')
})

const all = localCatalog(venues)
const day = '2026-12-12'
test('only dedicated venue photos qualify for recommendations', () => {
  assert.ok(all.every(hasPhoto))
  assert.equal(hasPhoto({id:'nyc-50112529', name:'At 43 Bayard', img:13}), false)
  assert.equal(hasPhoto({name:'Unreviewed', photo:'unknown', img:12}), false)
  assert.equal(hasPhoto({...all.at(-1), address:'Another branch'}), false)
})
test('time of day changes the opening picks and favors bars late at night', () => {
  assert.deepEqual(
    [4, 5, 10, 11, 15, 16, 20, 21].map((h) => period(h)[0]),
    ['n', 'b', 'b', 'l', 'l', 'd', 'd', 'n'],
  )
  const top = (h) => order(all, areas[0], h, null, day, '', 3)
  assert.notDeepEqual(top(8), top(19))
  assert.ok(top(23).some((p) => /pub|bar/i.test(p.kind)))
  assert.ok(!top(8).some((p) => /pub|bar/i.test(p.kind)))
})
test('closer places win and a page does not repeat or exceed its limit', () => {
  const places = areas.map((a) => ({ ...a, kind: 'Restaurant', name: a.label }))
  for (const a of [areas[0], areas[8]]) {
    const result = order(places, a, 12, null, day, '', 4)
    assert.equal(result[0].name, a.label)
    assert.equal(new Set(result).size, 4)
    assert.equal(result.length, 4)
  }
})
test('private visit and benefit caps also apply to the opening feed', () => {
  const picks = all.slice(0, 4)
  const profile = diningProfile(
    all,
    picks.map((p) => ({ ...p, amount: 50, category: 'restaurant' })),
    picks.map((p) => ({ restaurant: p, eligible: true, title: 'Private perk' })),
    [],
  )
  assert.equal(profile.benefits.length, 4)
  const day = new Date().toISOString().slice(0, 10)
  const ids = recommend(all, profile, day).map(p => p.id || 'featured-' + p.photo)
  const result = order(all, areas[0], 13, ids, day, '', 3)
  assert.ok(!picks.includes(result[0]))
  assert.ok(result.filter((p) => picks.includes(p)).length <= 1)
  assert.ok(!JSON.stringify(result).includes('Private perk'))
})
test('photo sources cover the marked venues and shared places omit map and ranking data', () => {
  const photos = all.filter((p) => p.photo)
  for (const p of photos) assert.ok(sources[p.photo], p.name)
  for (const p of photos) assert.equal(photo(p), 'venue-' + p.photo + '.webp')
  const pub = publicPlace({
    name: 'Café',
    kind: 'Café',
    address: 'Near 1st St',
    coordinates: '40,-74',
    path: 'internal',
    area: 'Current location',
    profile: 'private',
  })
  assert.equal(pub.address, 'Near 1st St (40,-74)')
  assert.ok(!JSON.stringify(pub).match(/internal|location|private/))
})
test('discovery requests use unique, bounded grid cells', async () => {
  const grid = Array.from(cells(areas[0]))
  assert.equal(new Set(grid.map(({ x, y }) => [x, y].join())).size, grid.length)
  for (const x of [-1, 1.5, 16384, NaN, '0']) await assert.rejects(cell(x, 0), /Invalid cell/)
})

test('each picker neighborhood recognizes its center and has a finite local discovery grid', () => {
  for (const a of areas) {
    assert.equal(neighborhood(a), a.label)
    const tiles = [...neighborhoodCells(a, a.label)]
    assert.ok(tiles.length > 0 && tiles.length < 20)
    assert.deepEqual(tiles[0], cells(a).next().value)
    assert.ok(tiles.some(({ x, y }) => cityTile(x,y).some(([, , , , , , lat, lon]) =>
      neighborhood({ lat, lon }) === a.label)))
  }
  assert.equal(neighborhood({ lat: 40.722, lon: -73.999 }), 'SoHo')
  assert.equal(neighborhood({ lat: 42.36, lon: -71.06 }), undefined)
  assert.equal(neighborhood({ lat: null, lon: null }), undefined)
})

test('Neighborhood boundaries distinguish Chinatown from Tribeca on a shared discovery tile', () => {
  const center = areas.find(a => a.label === 'Chinatown')
  const branches = [...neighborhoodCells(center, center.label)]
    .flatMap(({x, y}) => cityTile(x, y))
    .map(([, name, , , , , lat, lon]) => ({ name, lat, lon }))
  assert.ok(branches.some(p => neighborhood(p) === 'Tribeca'))
  const local = branches.filter(p => neighborhood(p) === 'Chinatown')
  assert.ok(local.some(p => p.name === 'Nakaji'))
  assert.ok(!local.some(p => /Gran Morsi|Tamarind Tribeca/i.test(p.name)))
})

test('saved places lead within a neighborhood without moving other neighborhoods ahead', () => {
  const center = areas[0]
  const local = all.filter(p => p.area === center.label)
  const favorite = local.find(p => p.id === 'pep')
  const other = all.find(p => p.id === 'nobu')
  const order = feedOrder(all, center, center.label, 12, null, day, '', [other, favorite])
  assert.equal(order[0], favorite)
  assert.ok(order.indexOf(other) >= local.length)
})

test('device proximity takes priority over distant favorites, then saved places and cuisine', () => {
  const center = { gps: true, lat: 35.9651, lon: -83.9207 }
  const place = (id, offset, kind) => ({ id, lat: center.lat + offset, lon: center.lon, kind })
  const far = place('far', .02, 'Italian'), close = place('close', .001, 'French')
  const liked = place('liked', .002, 'Tuscan'), saved = place('saved', .003, 'Mexican')
  const priority = cityPriority(center, { favorites: [far, saved], cuisine: 'Italian' })
  assert.deepEqual([far, close, liked, saved].sort(priority), [saved, liked, close, far])
})

test('Explore exhausts local matches before expanding to nearby photo listings once each', () => {
  for (const center of areas) {
    const ranked = feedOrder(all, center, center.label, 12, null, day, 'Italian')
    const local = all.filter(p => p.area === center.label)
    const nearby = all.filter(p => p.area !== center.label && distance(center, p) < 3.2)
    assert.deepEqual(ranked.slice(0, local.length), order(local, center, 12, null, day, 'Italian', local.length))
    const overflow = ranked.slice(local.length)
    assert.ok(overflow.length > 0)
    assert.deepEqual(new Set(overflow), new Set(nearby))
    assert.equal(overflow.length, nearby.length)
    const bands = overflow.map(p => Math.floor(distance(center, p) * 2))
    assert.deepEqual(bands, bands.toSorted((a, b) => a - b))
    assert.ok(overflow.every(p => p.area && hasPhoto(p)))
  }
})
test('Explore never substitutes distant restaurants or generic photos for empty areas', () => {
  const boston = { lat: 42.36, lon: -71.06 }
  const missing = { ...boston, name: 'No photo', img: 13 }
  assert.deepEqual(feedOrder([...all, missing], boston, undefined, 12, null, day, ''), [])
})

test('every picker area starts with distinct reservable local venues before nearby results', async () => {
  const { exploreCatalog } = await import('../web/explore.js')
  const { directoryVenue } = await import('../netlify/server/nyc.mjs')
  const { readFile } = await import('node:fs/promises')
  const { createHash } = await import('node:crypto')
  const sharp = (await import('sharp')).default
  const catalog = exploreCatalog(venues)
  const photos = new Set()
  for (const p of catalog) {
    assert.ok(hasPhoto(p), p.name)
    if (p.id?.startsWith('nyc-')) {
      const original = directoryVenue(p.id)
      assert.equal(original.address, p.address)
      assert.equal(neighborhood(original), p.area)
      assert.equal(photo(original), photo(p))
    }
    const bytes = await readFile(new URL('../web/' + photo(p), import.meta.url))
    const hash = createHash('sha256').update(bytes).digest('hex')
    assert.ok(!photos.has(hash), 'Duplicate photo at ' + p.name)
    photos.add(hash)
    const { format, width, height } = await sharp(bytes).metadata()
    assert.deepEqual([format, width, height], ['webp', 864, 560])
    assert.ok(bytes.length <= 150 * 1024, p.name)
  }
  for (const area of areas) {
    const local = catalog.filter(p => p.area === area.label)
    assert.ok(local.length > 0 && local.every(p => p.photo && hasPhoto(p)), area.label)
    assert.equal(new Set(local.map(p => p.name.toLowerCase())).size, local.length)
    for (const hour of [8, 12, 18, 23]) {
      const feed = feedOrder(catalog, area, area.label, hour, null, day, 'Italian')
      assert.deepEqual(new Set(feed.slice(0, local.length)), new Set(local))
      assert.ok(feed.length > local.length)
      assert.ok(feed.slice(local.length).every(p => p.area !== area.label))
    }
  }
})
