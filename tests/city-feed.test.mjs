import test from 'node:test'
import assert from 'node:assert/strict'
import { cityFeed } from '../web/city-feed.js'
import { cityForArea } from '../netlify/server/cities.mjs'
import rows from '../web/us-cities.json' with { type: 'json' }

test('city pages keep the original results and finish the nearest towns before widening', async t => {
  const center = cityForArea('Cockrell Hill, TX')
  const calls = []
  const listing = (n, photo = n) => ({
    id: 'us-' + n, name: 'Table ' + n, address: n + ' Main St',
    lat: center.lat + n / 100, lon: center.lon, photos: [photo + '-1'],
  })
  const data = {
    [center.cityId]: [listing(1), listing(2), listing(3), { ...listing(7), name: 'Sessions by the Bay' }],
    [cityForArea('Duncanville, TX').cityId]: [listing(2), listing(5), listing(99)],
    [cityForArea('Dallas, TX').cityId]: [listing(4), listing(6, 3), {...listing(1), id:'us-copy', photos:['7-1']}],
    [cityForArea('Grand Prairie, TX').cityId]: [listing(8)],
  }
  const fetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = fetch
    delete globalThis.document
    delete globalThis.Image
  })
  globalThis.document = { querySelector: () => true }
  const slowPhoto = Promise.withResolvers()
  globalThis.Image = class {
    naturalWidth = 640
    naturalHeight = 480
    async decode() {
      if (this.src.includes('/photos/5-1?')) await slowPhoto.promise
    }
  }
  globalThis.fetch = async url => {
    if (url === '/us-cities.bin') return Response.json(rows)
    const id = new URL(url, 'http://localhost').searchParams.get('city')
    calls.push(id)
    const entries = (data[id] || []).map(place => JSON.stringify({
      place, menu:place.id === 'us-3' ? {sections:[{title:'Soups'}]} : undefined,
    }))
    return new Response([...entries, '{"done":true}', ''].join('\n'))
  }
  const menus = []
  const feed = cityFeed(center, place => menus.push(place.id))
  const ids = () => feed.places.map(p => p.id)
  await feed.ready
  assert.deepEqual(calls, [center.cityId])
  assert.equal(feed.localCount, 3)
  const partial = Promise.withResolvers()
  const stop = feed.subscribe(() => {
    if (ids().includes('us-4')) partial.resolve()
  })
  const more = Promise.all([feed.more(center), feed.more(center)])
  await partial.promise
  stop()
  assert.equal(feed.loading, true)
  assert.deepEqual(ids(), ['us-1', 'us-2', 'us-3', 'us-4'])
  slowPhoto.resolve()
  await more
  assert.deepEqual(ids(), ['us-1', 'us-2', 'us-3', 'us-4', 'us-5'])
  assert.equal(calls.length, 3)
  await feed.more(center)
  assert.equal(feed.hasMore, true)
  assert.equal(feed.places.length, 5)
  await feed.more(center)
  assert.equal(ids().at(-1), 'us-8')
  for (let i = 0; i < 10 && !feed.atBoundary; i++) await feed.more(center)
  assert.equal(feed.atBoundary, true)
  assert.equal(feed.hasMore, true)
  assert.equal(calls.length, 10)
  assert.equal(new Set(calls).size, calls.length)
  assert.equal(feed.localCount, 3)
  assert.deepEqual(menus, ['us-3'], 'only embedded menus should warm during city discovery')
})

test('Royal Pines follows Asheville addresses, retries limits and reaches beyond the picker list', async t => {
  const center = cityForArea('Royal Pines, NC')
  const asheville = cityForArea('Asheville, NC')
  const fletcher = cityForArea('Fletcher, NC')
  const hendersonville = cityForArea('Hendersonville, NC')
  const calls = []
  const fetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = fetch
    delete globalThis.document
    delete globalThis.Image
  })
  globalThis.document = { querySelector: () => true }
  globalThis.Image = class {
    naturalWidth = 640
    naturalHeight = 480
    async decode() {}
  }
  globalThis.fetch = async url => {
    if (url === '/us-cities.bin') return Response.json(rows)
    const id = new URL(url, 'http://localhost').searchParams.get('city')
    const retry = calls.includes(id)
    calls.push(id)
    if (id === asheville.cityId && !retry)
      return new Response('', {status: 429, headers: {'Retry-After': '0.01'}})
    const town = id === hendersonville.cityId ? hendersonville : asheville
    const entries = [fletcher.cityId, asheville.cityId, hendersonville.cityId].includes(id)
      ? [JSON.stringify({place: {cityId:id, id:'us-'+id, name:'Cafe '+id, area:town.label,
          lat:town.lat, lon:town.lon, photos:[id+'-1']}})] : []
    return new Response([...entries, '{"done":true}', ''].join('\n'))
  }
  const feed = cityFeed(center, () => {})
  await feed.ready
  await feed.more(center)
  await feed.more(center)
  assert.deepEqual(calls.slice(3), [asheville.cityId, asheville.cityId])
  assert.equal(feed.places.length, 2)
  for (let i = 0; i < 20 && !feed.atBoundary; i++) await feed.more(center)
  assert.equal(feed.atBoundary, true)
  assert.ok(calls.indexOf(hendersonville.cityId) > 10)
  assert.equal(feed.places.at(-1).cityId, hendersonville.cityId)
  assert.equal(cityFeed(center, () => {}), feed)
})

test('Carrollwood continues past 19 nearby towns, reusing more distant photos before fetching new towns', async t => {
  const center = cityForArea('Carrollwood, FL')
  const tampa = cityForArea('Tampa, FL')
  const palmRiver = cityForArea('Palm River-Clair Mel, FL')
  const savannah = cityForArea('Savannah, GA')
  const outside = cityForArea('Hamlet, NC') // 500.02 miles from Carrollwood
  const calls = []
  const listing = (n, town) => ({
    id: 'us-fl-' + n, name: 'Kitchen ' + n, area: town.label,
    lat: town.lat, lon: town.lon, photos: [n + '-1'],
  })
  const outer = listing(3, palmRiver)
  const data = {
    [center.cityId]: [listing(1, center)],
    [tampa.cityId]: [listing(2, tampa), outer, listing(5, cityForArea('Miami, FL'))],
    [palmRiver.cityId]: [outer, listing(4, palmRiver)],
    [savannah.cityId]: [listing(6, savannah), listing(7, outside)],
  }
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === '/us-cities.bin') return Response.json(rows)
    const id = new URL(url, 'http://localhost').searchParams.get('city')
    calls.push(id)
    const entries = (data[id] || []).map(place => JSON.stringify({place}))
    return new Response([...entries, '{"done":true}', ''].join('\n'))
  })
  globalThis.document = { querySelector: () => true }
  globalThis.Image = class {
    naturalWidth = 640
    naturalHeight = 480
    async decode() {}
  }
  t.after(() => {
    delete globalThis.document
    delete globalThis.Image
  })
  const feed = cityFeed(center, () => {})
  await feed.ready
  const ids = () => feed.places.map(p => p.id)
  for (let i = 0; i < 20 && !feed.atBoundary; i++) await feed.more(center)
  assert.equal(calls.length, 20)
  assert.equal(feed.hasMore, true)
  assert.deepEqual(ids(), ['us-fl-1','us-fl-2'])
  await feed.more(center)
  assert.equal(calls.length, 20)
  assert.deepEqual(ids(), ['us-fl-1','us-fl-2','us-fl-3'])
  await feed.more(center)
  assert.equal(calls.at(-1), palmRiver.cityId)
  assert.deepEqual(ids(), ['us-fl-1','us-fl-2','us-fl-3','us-fl-4'])
  for (let i = 0; i < 3000 && feed.hasMore; i++) await feed.more(center)
  assert.equal(feed.hasMore, false)
  assert.ok(calls.includes(savannah.cityId))
  assert.ok(!calls.includes(outside.cityId))
  assert.equal(new Set(calls).size, calls.length)
  assert.equal(feed.localCount, 1)
  assert.deepEqual(ids(), ['us-fl-1','us-fl-2','us-fl-3','us-fl-4','us-fl-5','us-fl-6'])
})

test('switching cities can reuse an exact locality while new results are pending', async t => {
  const from = cityForArea('Cambridge, MA'), to = cityForArea('Boston, MA')
  const gate = Promise.withResolvers()
  const restaurant = {
    cityId: from.cityId, area: to.label, id: 'us-boston', name: 'Boston Kitchen',
    lat: to.lat, lon: to.lon, photos: ['10-1'],
  }
  const fetch = globalThis.fetch
  t.after(() => {
    globalThis.fetch = fetch
    delete globalThis.document
    delete globalThis.Image
  })
  globalThis.document = { querySelector: () => true }
  globalThis.Image = class {
    naturalWidth = 640
    naturalHeight = 480
    async decode() {}
  }
  globalThis.fetch = async url => {
    const next = url.includes(to.cityId)
    if (next) await gate.promise
    const places = next ? [{ ...restaurant, cityId: to.cityId }] : [
      restaurant, { ...restaurant, id:'us-cambridge', name:'Cafe', area:from.label, photos:['11-1'] },
    ]
    return new Response(places.map(place => JSON.stringify({ place }) + '\n').join('') + '{"done":true}\n')
  }
  await cityFeed(from, () => {}).ready
  const feed = cityFeed(to, () => {})
  assert.equal(feed.loading, true)
  assert.deepEqual(feed.places.map(p => p.id), ['us-boston'])
  gate.resolve()
  await feed.ready
  assert.equal(feed.localCount, 1)
})
