import test from 'node:test'
import assert from 'node:assert/strict'
import rows from '../web/us-cities.json' with {type:'json'}
import { cityIndex } from '../web/cities.js'
import { addSearchScope, combineBranches, restaurantLookup, searchScope } from '../web/restaurant-search.js'
import { cityDirectory, cityForArea } from '../netlify/server/cities.mjs'
import { listingPhoto } from '../web/listing-photo.js'
import { hasPhoto } from '../web/explore.js'

const boston = cityForArea('Boston, MA')
const site = 'https://bluecafe.com/'
const schema = (name, city, country = 'US') => ({
  '@type': 'Restaurant', name, address: {
    addressCountry: country, streetAddress:'11 Main St', addressLocality:city.name, addressRegion:city.state,
  },
})
const html = (data) => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>'
const cache = () => {
  const db = new Map()
  return {
    async write(k,v) { db.set(k, structuredClone(v)) },
    async read(k) { return structuredClone(db.get(k)) },
  }
}
test('both Search fields recognize exact cities and states, leaving partial names and neighborhoods intact', () => {
  const cities = cityIndex(rows)
  assert.deepEqual(searchScope(cities, 'Boston', ''), {city:boston, name:'', area:''})
  assert.equal(searchScope(cities, 'Portland, Maine', '').city.label, 'Portland, ME')
  assert.equal(searchScope(cities, 'Blue Cafe', 'Portland OR').city.label, 'Portland, OR')
  assert.deepEqual(searchScope(cities, 'Blue Cafe', 'Boston, MA'), {city:boston, name:'Blue Cafe', area:''})
  assert.deepEqual(searchScope(cities, 'Bos', ''), {name:'Bos', area:''})
  assert.deepEqual(searchScope(cities, 'Cafe', "Hell's Kitchen"), {name:'Cafe', area:"hell's kitchen"})
  assert.equal(searchScope(cities, '', 'Brooklyn').city.label, 'New York, NY')
  assert.equal(searchScope(cities, '', 'Brooklyn CT').city.label, 'Brooklyn, CT')
})

test('Search and Add keep NYC borough filters across state spellings and comma spacing', () => {
  const cities = cityIndex(rows)
  const city = cityForArea('New York, NY')
  for (const [location, area] of [
    ['Brooklyn,NY', 'brooklyn'],
    ['Manhattan, New York', 'manhattan'],
    ['Queens,  NY', 'queens'],
    ['The Bronx, N.Y.', 'bronx'],
    ['Staten Island New York', 'staten island'],
  ]) {
    const expected = {city, name:'Blue Cafe', area}
    assert.deepEqual(searchScope(cities, 'Blue Cafe', location), expected)
    assert.deepEqual(addSearchScope(cities, 'Blue Cafe in ' + location), expected)
    assert.deepEqual(addSearchScope(cities, location), {city, name:'', area})
  }
  assert.equal(addSearchScope(cities, 'Brooklyn,CT').city.label, 'Brooklyn, CT')
})

test('Add uses one field for restaurants, addresses, NYC neighborhoods and US cities', () => {
  const cities = cityIndex(rows)
  for (const text of ['Pepolino', '155 W 51st St']) {
    assert.deepEqual(addSearchScope(cities, text), {name:text,area:''})
  }
  assert.deepEqual(addSearchScope(cities,'Boston, MA'), {city:boston,name:'',area:''})
  for (const text of ['Blue Cafe in Boston', 'Blue Cafe, Boston, MA']) {
    assert.deepEqual(addSearchScope(cities,text), {city:boston,name:'Blue Cafe',area:''})
  }
  assert.equal(addSearchScope(cities,'Chelsea, MA').city.label, 'Chelsea, MA')
  for (const text of ['SoHo','Greenwich Village','Tribeca','Chelsea']) {
    const scope = addSearchScope(cities,text)
    assert.equal(scope.city.label,'New York, NY')
    assert.equal(scope.area,text.toLowerCase())
  }
})

test('String name lookups share work by query and city, and save verified photo-free restaurants for meals', async () => {
  const db = cache()
  const calls = []
  const directory = cityDirectory(db, async (label, signal, nearby, name) => {
    calls.push([label, name])
    return []
  }, async () => html(schema('Blue Cafe', boston)), {officialSearch:async () => [{url:site}]})
  async function find(name, city) {
    const rows = []
    await directory.stream(city, row => rows.push(row.place), undefined, undefined, name)
    return rows
  }
  const [first, second] = await Promise.all([find('Blue Cafe'), find('BLUE CAFÉ')])
  assert.equal(first.length, 1)
  assert.equal(first[0].area, 'Boston, MA')
  assert.equal(hasPhoto(first[0]), false)
  assert.equal(first[0].lat, null)
  assert.deepEqual(first, second)
  assert.deepEqual(await find('blue cafe'), first)
  assert.deepEqual(await find('Blue Cafe', cityForArea('Seattle, WA').cityId), [])
  assert.deepEqual(await find('Unrelated'), [])
  assert.deepEqual(calls, [[undefined,'blue cafe'],['Seattle, WA','blue cafe'],[undefined,'unrelated']])
  const saved = await cityDirectory(db).resolve(first)
  assert.equal(saved.get(first[0].id).address, '11 Main St, Boston, MA')
  assert.deepEqual(combineBranches(first, second), first)
  assert.equal(combineBranches(first, [{...first[0], id:'us-other', area:'Seattle, WA'}]).length, 2)
})

test('national lookup uses each restaurant’s own US address and rejects unrelated and foreign hits', async () => {
  const seattle = cityForArea('Seattle, WA')
  const records = [['Blue Cafe', boston], ['Blue Cafe', seattle], ['Other', seattle], ['Blue Cafe', boston, 'CA']]
  const pages = new Map(records.map(([name, city, country], i) => {
    const url = 'https://www.opentable.com/r/cafe-' + i
    return [url, html({...schema(name, city, country), acceptsReservations:url,
      geo:{latitude:city.lat, longitude:city.lon}})]
  }))
  const directory = cityDirectory(cache(), async () => [...pages.keys()].map(url => ({url})), async url => pages.get(url))
  const results = []
  await directory.stream(null, row => results.push(row.place), null, null, 'Blue Cafe')
  assert.deepEqual(results.map(p => p.area).sort(), ['Boston, MA', 'Seattle, WA'])
  assert.ok(results.every(p => !hasPhoto(p)))
})

test('changing a name cancels stale lookups and sends no implicit city or coordinates', async t => {
  const original = globalThis.Image
  t.after(() => { globalThis.Image = original })
  globalThis.Image = class { naturalWidth = 600; naturalHeight = 400; async decode() {} }
  const requests = []
  const pending = Promise.withResolvers()
  const finished = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({url, options})
    if (options.body === 'First') return pending.promise
    return new Response('{"place":{"name":"Second","reviewed":true,"photos":["123-1"]}}\n{"done":true}\n')
  })
  const search = restaurantLookup(() => { if (!active.loading) finished.resolve() }, () => {})
  const first = search.lookup({name:'First'})
  await new Promise(resolve => setTimeout(resolve, 500))
  const active = search.lookup({name:'Second'})
  assert.equal(requests[0].options.signal.aborted, true)
  pending.resolve(new Response('{"place":{"name":"First","reviewed":true}}\n{"done":true}\n'))
  await finished.promise
  assert.deepEqual(first.places, [])
  assert.equal(active.places[0].name, 'Second')
  assert.equal(requests[1].url, '/city-restaurants')
  assert.equal(requests[1].options.credentials, 'omit')
  assert.equal(requests[1].options.method, 'POST')
  assert.equal(search.lookup({name:'Second'}), active)
})

test('Search keeps verified rows without waiting for photos, including broken, small and repeated images', async t => {
  const original = globalThis.Image
  t.after(() => { globalThis.Image = original })
  const slow = Promise.withResolvers()
  globalThis.Image = class {
    naturalWidth = 600
    naturalHeight = 400
    async decode() {
      if (this.src.includes('/100-1?')) await slow.promise
      if (this.src.includes('/101-1?')) throw Error('broken')
      if (this.src.includes('/102-1?')) this.naturalWidth = 10
    }
  }
  const entries = [['100-1'], [], ['101-1'], ['102-1'], ['101-1','103-1'], ['100-1']].map((photos, i) => ({
    place:{id:'us-'+i, name:'Cafe '+i, reviewed:true, photos},
  }))
  const menu = {sections:[{title:'Lunch'}]}
  const extra = [{place:{name:'Unverified', photos:[]}}, {place:entries[1].place, menuFor:'us-1', menu}]
  t.mock.method(globalThis, 'fetch', async () =>
    new Response([...entries, ...extra, {done:true}].map(x => JSON.stringify(x)).join('\n') + '\n'))
  const warmed = []
  const fallback = Promise.withResolvers()
  const done = Promise.withResolvers()
  const photo = Promise.withResolvers()
  const lookup = restaurantLookup(() => {
    if (state.places.some(p => p.picture === '103-1')) fallback.resolve()
    if (state.places.some(p => p.picture === '100-1')) photo.resolve()
    if (!state.loading) done.resolve()
  }, (p, menu) => warmed.push([p.id, menu]))
  const state = lookup.lookup({name:'Cafe'})
  await Promise.all([done.promise, fallback.promise])
  const ids = entries.map(e => e.place.id)
  assert.deepEqual(state.places.map(p => p.id), ids)
  assert.deepEqual(warmed, [['us-1', menu]])
  assert.deepEqual(state.places.filter(hasPhoto).map(p => p.picture), ['103-1'])
  slow.resolve()
  await photo.promise
  assert.deepEqual(state.places.map(p => p.id), ids)
  assert.deepEqual(state.places.filter(hasPhoto).map(p => p.picture), ['100-1','103-1'])
  const local = {...state.places[0], id:'nyc-1', photos:[], picture:undefined}
  assert.deepEqual(combineBranches([local], state.places), state.places)
})

test('national name search recognizes a raw bar with a multiline address and no gallery', async () => {
  const data = {'@type':'LocalBusiness', name:'Blue Cafe', address:'11 Main St\nBoston, MA, 02113\nUnited States'}
  const directory = cityDirectory(cache(), async () => [], async () => html(data) + '<p>Raw Bar until 10 PM</p>',
    {officialSearch:async () => [{url:site}]})
  const results = []
  await directory.stream(null, row => results.push(row.place), null, null, 'Blue Cafe')
  assert.deepEqual(results.map(p => p.address), ['11 Main St, Boston, MA'])
  assert.equal(hasPhoto(results[0]), false)
})

test('a verified homepage can supply a missing photo after a menu page for the same branch', async () => {
  const image = 'https://images.squarespace-cdn.com/content/v1/venue/dining-room.jpeg'
  const url = 'https://www.opentable.com/r/blue-cafe-boston'
  const listing = html({...schema('Blue Cafe', boston), url:site, acceptsReservations:url,
    geo:{latitude:boston.lat, longitude:boston.lon}})
  const pages = new Map([
    [url, listing], [site+'menu', html(schema('Blue Cafe', boston))],
    [site, html(schema('Blue Cafe', boston)) +
      '<img alt="Blue Cafe" src="https://images.squarespace-cdn.com/logo.jpg">' +
      '<img alt="Blue Cafe tables" src="' + image + '?format=200w">'],
  ])
  const directory = cityDirectory(cache(), async () => [{url}], async u => pages.get(u),
    {officialSearch:async () => [{url:site+'menu'}, {url:site}]})
  const results = []
  await directory.stream(null, row => results.push(row.place), null, null, 'Blue Cafe')
  assert.equal(results.length, 1)
  assert.deepEqual(results[0].photos, [image])
  assert.equal(listingPhoto(image), image + '?format=1000w')
  assert.equal(listingPhoto('https://images.squarespace-cdn.com.example/room.jpg'), undefined)
  assert.equal(listingPhoto('https://images.squarespace-cdn.com/room.jpg" onerror="x.jpg'), undefined)
})

test('photo results retain the reviewed cuisine only for the matching NYC branch', async () => {
  const nyc = cityForArea('New York, NY')
  const url = 'https://www.opentable.com/r/isle-of-capri-new-york'
  const data = schema('Isle of Capri', nyc)
  data.address.streetAddress = '1028 3rd Ave'
  const db = cache()
  const directory = cityDirectory(db, async () => [{url}], async () => html({
    ...data, servesCuisine:'American', acceptsReservations:url,
    geo:{latitude:40.76281,longitude:-73.966},
    image:'https://resizer.otstatic.com/v4/photos/456-1',
  }))
  for (const street of ['1028 3rd Ave', '1029 Third Ave']) {
    data.address.streetAddress = street
    const results = []
    const query = street.startsWith('1028') ? 'Isle of Capri' : 'Capri'
    await directory.stream(null, row => results.push(row.place), null, null, query)
    const [place] = results
    assert.equal(place.kind, query === 'Capri' ? 'American' : 'Italian')
    assert.equal((await directory.read(place.id)).place.kind, place.kind)
    assert.ok(hasPhoto(place))
  }
})
