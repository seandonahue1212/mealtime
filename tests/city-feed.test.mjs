import test from 'node:test'
import assert from 'node:assert/strict'
import { cityFeed } from '../web/city-feed.js'
import { cityForArea } from '../netlify/server/cities.mjs'
import rows from '../web/us-cities.json' with { type: 'json' }

test('city pages keep the original results, expand once per request and stop at the search boundary', async t => {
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
  globalThis.Image = class {
    naturalWidth = 640
    naturalHeight = 480
    async decode() {}
  }
  globalThis.fetch = async url => {
    if (url === '/us-cities.json') return Response.json(rows)
    const id = new URL(url, 'http://localhost').searchParams.get('city')
    calls.push(id)
    const entries = (data[id] || []).map(place => JSON.stringify({place}))
    return new Response([...entries, '{"done":true}', ''].join('\n'))
  }
  const feed = cityFeed(center.cityId, () => {})
  const ids = () => feed.places.map(p => p.id)
  await feed.ready
  assert.deepEqual(calls, [center.cityId])
  assert.equal(feed.localCount, 3)
  await Promise.all([feed.more(center), feed.more(center)])
  assert.deepEqual(ids(), ['us-1', 'us-2', 'us-3', 'us-4', 'us-5'])
  assert.equal(calls.length, 3)
  await feed.more(center)
  assert.equal(feed.hasMore, true)
  assert.equal(feed.places.length, 5)
  await feed.more(center)
  assert.equal(ids().at(-1), 'us-8')
  for (let i = 0; i < 10; i++) await feed.more(center)
  assert.equal(feed.hasMore, false)
  assert.equal(calls.length, 10)
  assert.equal(new Set(calls).size, calls.length)
  assert.equal(feed.localCount, 3)
})
