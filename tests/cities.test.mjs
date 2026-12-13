import test from 'node:test'
import assert from 'node:assert/strict'
import rows from '../web/us-cities.json' with { type: 'json' }
import { cityIndex } from '../web/cities.js'
import { listingPhoto } from '../web/city-feed.js'
import { cityDirectory, cityForArea, parseListing } from '../netlify/server/cities.mjs'
import { create, getView, mutate } from '../netlify/server/meal.mjs'
import { seatingInstant } from '../web/meal-time.js'
import { reservation } from '../web/reservations.js'

const boston = cityForArea('Boston, MA')
test('US city search distinguishes states, accepts common spellings, and covers every state', () => {
  const cities = cityIndex(rows)
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length)
  assert.equal(new Set(rows.map((r) => r[2])).size, 52)
  for (const [, name, state] of rows) assert.ok(cityForArea(name + ', ' + state))
  for (const [text, label] of [
    ['Portland, Maine', 'Portland, ME'],
    ['Portland OR', 'Portland, OR'],
    ['Springfield il', 'Springfield, IL'],
    ['san fran', 'San Francisco, CA'],
    ['Saint Louis MO', 'St. Louis, MO'],
    ['Honolulu', 'Honolulu, HI'],
    ['nyc', 'New York, NY'],
    ['boston', 'Boston, MA'],
    ['Edison NJ', 'Edison, NJ'],
    ['Washington D.C.', 'Washington, DC'],
    ['San José', 'San Jose, CA'],
    ['Juneau', 'Juneau, AK'],
  ])
    assert.equal(cities.search(text)[0]?.label, label)
  assert.deepEqual(cities.search('imaginary unmatched city'), [])
  assert.deepEqual(cities.near(boston), boston)
})
const url = 'https://www.opentable.com/r/sample-boston'
const restaurant = {
  '@type': 'Restaurant',
  name: 'Sample',
  servesCuisine: 'Italian, Mediterranean',
  acceptsReservations: url,
  address: {
    addressLocality: 'Boston',
    addressRegion: 'MA',
    addressCountry: 'US',
    streetAddress: '1 Main St',
  },
  geo: { latitude: 42.36, longitude: -71.058 },
  image: ['https://resizer.otstatic.com/v4/photos/1234-1?width=640'],
}
const page = (changes = {}) =>
  '<script type="application/ld+json">' +
  JSON.stringify({ ...restaurant, ...changes }) +
  '</script><div data-test="menu-section"><h3>Starters</h3><ul><li><h4><span data-test="item-title">Salad</span>' +
  '<span data-test="item-price">$13.00</span></h4><p>Local greens</p></li></ul></div>'

test('only the verified restaurant picker supplies a lower party limit', () => {
  const picker = '<select id="restaurantProfileDtpPartySizePicker"><option value="1">1</option>' +
    '<option value="9">9</option><option disabled value="12">12</option></select>'
  const parse = changes => parseListing(page(changes) + picker, boston, 'sample-boston').place
  assert.equal(parse().maxDiners, 9)
  assert.equal(parse({acceptsReservations:false, '@id':url, url:'https://sample.example/'}).maxDiners, undefined)
})

test('city discovery verifies the branch and location, keeping missing or invalid photos out of Explore', () => {
  const parse = (overrides) => parseListing(page(overrides), boston, 'sample-boston')
  const { place, menu } = parse()
  assert.equal(place.address, '1 Main St, Boston, MA')
  assert.equal(reservation(place), undefined)
  assert.equal(place.reviewed, true)
  assert.equal(reservation(parse({url:'https://sample.example/'}).place), 'https://sample.example/')
  assert.deepEqual(menu.sections[0].items, [
    { name: 'Salad', price: '$13', description: 'Local greens' },
  ])
  assert.equal(listingPhoto('bad" onerror="bad'), undefined)
  for (const data of [
    { image: [] },
    { image: ['https://other.example/v4/photos/123-1'] },
    { image: ['https://resizer.otstatic.com/placeholder'] },
  ]) assert.deepEqual(parse(data).place.photos, [])
  for (const data of [
    { acceptsReservations: false },
    { address: { ...restaurant.address, streetAddress:'Boston' } },
    { geo: { latitude:42.6, longitude:-71.058 } },
    { acceptsReservations: url + '-other' },
    { geo: { latitude: 43.55, longitude: -71 } },
    { address: { ...restaurant.address, addressRegion: 'NY' } },
    { address: { ...restaurant.address, streetAddress: '' } },
  ])
    assert.equal(parse(data), undefined)
})

test('dispensaries and cannabis lounges stay out even when listed as restaurants', () => {
  const parse = (changes) => parseListing(page(changes), boston, 'sample-boston')
  for (const listing of [
    { name: 'Sessions by the Bay', servesCuisine: 'American' },
    { name: 'SESSIONS BY THE BAY – Lounge' },
    { name: 'Green Leaf Dispensary & Cafe' },
    { name: 'Downtown Cannabis Bar' },
    { servesCuisine: ['American', 'Cannabis Lounge'] },
    { description: 'Our cannabis consumption lounge serves dinner nightly.' },
  ]) assert.equal(parse(listing), undefined)
  assert.ok(parse({ name: 'Sessions Kitchen', description: 'No cannabis allowed.' }))
  assert.ok(parse({ name: 'Seaweed Cafe', address: { ...restaurant.address, streetAddress: '1 Dispensary Lane' } }))
})

test('current and fallback city caches exclude dispensaries, including direct meal lookups', async () => {
  const cafe = parseListing(page(), boston, 'sample-boston')
  const blocked = { place: { ...cafe.place, name: 'Sessions by the Bay', id: 'us-23a52313b81efe169344' } }
  for (const until of [Date.now() + 60000, 0]) {
    const directory = cityDirectory({
      async read(key) {
        if (key === blocked.place.id) return blocked
        return { until, entries: [blocked, cafe] }
      },
    }, async () => { throw Error('offline') })
    const results = []
    await directory.stream(boston.cityId, entry => results.push(entry))
    assert.deepEqual(results, [cafe])
    assert.equal((await directory.resolve([blocked.place])).size, 0)
  }
})

test('a recently expired city sends verified starters during refresh without repeating them', async () => {
  const cafe = parseListing(page(), boston, 'sample-boston')
  const removed = { place: { ...cafe.place, name: 'Sessions by the Bay' } }
  const results = [], writes = []
  const gate = Promise.withResolvers()
  const directory = cityDirectory({
    async read() { return { until: Date.now() - 1000, entries: [removed, cafe] } },
    async write(key, value) { writes.push(value) },
  }, () => gate.promise, async () => page())
  const done = directory.stream(boston.cityId, entry => results.push(entry))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(results, [cafe])
  gate.resolve([{ url }])
  await done
  assert.deepEqual(results, [cafe])
  assert.deepEqual(writes.at(-1).entries.map(entry => entry.place), [cafe.place])
})

test('a sparse city looks nearby before a slow page finishes and checks each link once', async () => {
  const pageGate = Promise.withResolvers()
  const events = []
  const directory = cityDirectory({ async read() {}, async write() {} }, async (_, signal, nearby) => {
    events.push(nearby ? 'nearby' : 'city')
    return [{ url }]
  }, async () => {
    events.push('page')
    return pageGate.promise
  })
  const done = directory.stream(boston.cityId, () => events.push('sent'))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events, ['city', 'page', 'nearby'])
  pageGate.resolve(page())
  await done
  assert.deepEqual(events, ['city', 'page', 'nearby', 'sent'])
})

test('cache hits and coalesced requests do not consume fresh city searches', async () => {
  const cache = new Map()
  const directory = cityDirectory({
    async read(key) { return cache.get(key) },
    async write(key, value) { cache.set(key, value) },
  }, async () => [{ url }], async () => page())
  let starts = 0
  const read = () => directory.stream(boston.cityId, () => {}, undefined, () => { starts++ })
  await Promise.all([read(), read()])
  await read()
  assert.equal(starts, 1)
  const saved = cache.get('city-' + boston.cityId)
  saved.until = Date.now() - 1000
  const sent = []
  await assert.rejects(directory.stream(boston.cityId, row => sent.push(row), undefined,
    () => { throw Error('limited') }), /limited/)
  assert.deepEqual(sent, [])
})

test('overlapping city requests share work, retry sparse results and resolve only server records for meals', async () => {
  const cache = new Map()
  const store = {
    async read(key) {
      return cache.get(key)
    },
    async write(key, value) {
      cache.set(key, value)
    },
  }
  let searches = 0,
    reads = 0
  const directory = cityDirectory(
    store,
    async (label) => {
      searches++
      assert.equal(label, boston.label)
      return [{ url }, { url: url + '?tracking' }, { url: 'https://other.example/r/not-valid' }]
    },
    async (link) => {
      reads++
      assert.equal(link, url)
      return page()
    },
  )
  await assert.rejects(
    directory.stream('Boston, MA', () => {}),
    /Unknown city/,
  )
  const a = [],
    b = []
  await Promise.all([
    directory.stream(boston.cityId, (v) => a.push(v)),
    directory.stream(boston.cityId, (v) => b.push(v)),
  ])
  assert.deepEqual(a, b)
  assert.equal(a.length, 1)
  const cold = cityDirectory(store, async () => assert.fail('unexpected network request'))
  await cold.stream(boston.cityId, (v) => assert.deepEqual(v, a[0]))
  assert.equal(searches, 2)
  assert.equal(reads, 1)
  const { id } = a[0].place
  const fake = { id, name: 'Forged name', reservation: 'https://other.example/' }
  const verified = await cold.resolve([fake])
  const plan = {
    places: [fake],
    area: 'Boston, MA',
    date: '2099-03-15',
    time: 1140,
    start: 1100,
    end: 1200,
  }
  assert.throws(() => create(plan, 'key'), /Restaurant unavailable/)
  const meal = create(plan, 'key', verified)
  assert.equal(meal.places[0].name, 'Sample')
  assert.equal(meal.places[0].reservation, undefined)
  assert.equal(meal.places[0].reviewed, true)
  assert.equal(getView(meal, 'key').city.cityId, boston.cityId)
  mutate(meal, 'key', { action: 'edit', title: 'Dinner', ...plan, area: 'Seattle, WA' })
  assert.equal(getView(meal, 'key').timeZone, 'America/Los_Angeles')
})

test('photo hints precede persistence but only saved branches become selectable', async () => {
  const events = []
  const directory = cityDirectory({
    async read() {},
    async write(key) {
      if (key.startsWith('us-')) events.push('saved')
    },
  }, async () => [{url}], async () => page())
  await directory.stream(boston.cityId, () => events.push('ready'), token => events.push(token))
  assert.deepEqual(events, ['1234-1', 'saved', 'ready'])
})
test('reservations and calendar exports follow city local time across daylight saving changes', () => {
  const local = (label, date, time) => seatingInstant(date, time, cityForArea(label).timeZone)
  assert.equal(local('Seattle, WA', '2027-03-14', 150), false)
  assert.equal(local('Seattle, WA', '2027-11-07', 90), Date.parse('2027-11-07T08:30Z'))
  assert.equal(local('Honolulu, HI', '2027-06-12', 1140), Date.parse('2027-06-13T05:00Z'))
  assert.equal(local('Chicago, IL', '2027-06-12', 1140), Date.parse('2027-06-13T00:00Z'))
})

test('cached city listings lose direct provider links while keeping the same public branch', async () => {
  const { place } = parseListing(page(), boston, 'sample-boston')
  const legacy = { place:{ ...place, book:'https://resy.com/cafe', reservation:url } }
  delete legacy.place.reviewed
  const directory = cityDirectory({
    async read(key) {
      return key === place.id ? legacy : { until: Date.now() + 60000, entries:[legacy] }
    },
  }, async () => assert.fail('unexpected network request'))
  const entries = []
  await directory.stream(boston.cityId, entry => entries.push(entry))
  assert.deepEqual(entries, [{place}])
  assert.deepEqual((await directory.read(place.id)).place, place)
})
