import test from 'node:test'
import assert from 'node:assert/strict'
import { sharedMenus } from '../netlify/server/menu-cache.mjs'
import { menuService } from '../netlify/server/string.mjs'
import { savedMenu } from '../netlify/server/menus.mjs'

const place = { id:'cafe', name:'Cafe', address:'1 Main Street' }
const menu = updatedAt => ({ sections:savedMenu('gran').sections, updatedAt })
function cluster(initial) {
  const rows = new Map()
  let revision = 0, clock = Date.now()
  const store = {
    async getWithMetadata(key) {
      assert.match(key, /^[a-f0-9]{64}$/)
      if (initial && !rows.has(key)) rows.set(key, { data: initial, etag:'old' })
      return structuredClone(rows.get(key)) || null
    },
    async setJSON(key, data, conditions) {
      const old = rows.get(key)
      if (old ? old.etag !== conditions.onlyIfMatch : !conditions.onlyIfNew) return { modified:false }
      const etag = 'revision-' + ++revision
      rows.set(key, { data:structuredClone(data), etag })
      return { modified:true, etag }
    },
  }
  const now = () => clock
  const worker = (load, options) => menuService(load, now, sharedMenus(() => store, options))
  return { worker, now, rows, advance:ms => { clock += ms } }
}

test('simultaneous cold instances coalesce one branch and followers see the published menu', async () => {
  const { worker, now, rows } = cluster()
  let calls = 0
  const load = async () => { calls++; return menu(now()) }
  const services = [worker(load), worker(load), worker(load)]
  const results = await Promise.all(services.map((lookup, i) => lookup({ ...place, id:'meal-' + i })))
  assert.equal(calls, 1)
  assert(results.every(m => m.updatedAt === now()))
  assert.equal(rows.size, 1)
  assert.equal(services.reduce((n, lookup) => n + lookup.stats().hits, 0), 2)
  assert.doesNotMatch(JSON.stringify([...rows]), /Main Street|meal-|owner/)
  assert.deepEqual(await worker(load)(place), menu(now()))
  assert.equal(calls, 1)
})

test('a stalled worker keeps a stale menu available, with bounded waits and one takeover', async () => {
  const stale = menu(Date.now() - 13 * 3600000)
  const { worker, advance, now } = cluster(stale)
  const started = Promise.withResolvers(), stalled = Promise.withResolvers()
  let calls = 0, waits = 0
  const old = worker(async () => { started.resolve(); return stalled.promise })
  const load = async () => { calls++; return menu(now()) }
  const other = worker(load, { wait:async () => { waits++ } })
  const pending = old(place)
  await started.promise
  assert.deepEqual(await other(place, true), stale)
  assert.equal(waits, 0)
  assert.deepEqual(await other(place), stale)
  assert.equal(waits, 5)
  assert.equal(calls, 0)
  advance(20001)
  const fresh = menu(now())
  const replaced = await Promise.all([other(place), worker(load)(place)])
  assert.deepEqual(replaced, [fresh, fresh])
  assert.equal(calls, 1)
  stalled.resolve(menu(now() + 100))
  await pending
  assert.deepEqual(await old(place), fresh)
  assert.deepEqual(await worker(load)(place), fresh)
  assert.equal(calls, 1)
})

test('a foreground request can retry an in-flight preview miss without a second preview scrape', async () => {
  const { worker, now } = cluster()
  const started = Promise.withResolvers(), paused = Promise.withResolvers()
  let calls = 0
  const load = async () => {
    if (++calls === 1) { started.resolve(); return paused.promise }
    return menu(now())
  }
  const first = worker(load), next = worker(load)
  const preview = first(place, true)
  await started.promise
  const taps = [first(place), next(place)]
  paused.resolve({ sections:[], source:'https://example.com/menu', updatedAt:now() - 1 })
  await preview
  assert.deepEqual(await Promise.all(taps), [menu(now()),menu(now())])
  assert.equal(calls, 2)
})

test('negative results are shared within the minute but a preview cannot suppress a tap', async () => {
  const { worker, now, advance } = cluster()
  let calls = 0
  const load = async () => { if (++calls < 3) throw Error('offline'); return menu(now()) }
  await worker(load)(place, true)
  await worker(load)(place, true)
  assert.equal(calls, 1)
  await worker(load)(place)
  await worker(load)(place)
  assert.equal(calls, 2)
  advance(61000)
  assert.deepEqual(await worker(load)(place), menu(now()))
  assert.equal(calls, 3)
})

test('aggregate counters count outbound requests separately from previews and cache hits', async t => {
  const seen = t.mock.method(globalThis, 'fetch', async (_, {body}) => {
    const { query } = JSON.parse(body)
    return Response.json(query ? { results:[] } : { data:'## Dinner\nSoup $9' })
  })
  const service = menuService()
  service.recordShortlist()
  await service(place, true)
  await service(place, true)
  await service({ id:'new', book:'https://example.com/menu' })
  const stats = service.stats()
  assert.equal(stats.shortlists, 1)
  assert.equal(stats.previews, 2)
  assert.equal(stats.hits, 1)
  assert.equal(stats.foreground, 1)
  assert.equal(stats.fetchAttempts, 1)
  assert.equal(stats.searchAttempts, 2)
  assert.equal(stats.fetchAttempts + stats.searchAttempts, seen.mock.callCount())
  assert(Object.values(stats).every(Number.isSafeInteger))
})

test('a stalled cache read times out without starting an unowned String request', async () => {
  let calls = 0
  const store = sharedMenus(() => ({
    getWithMetadata: () => new Promise(() => {}),
  }), { budgetMs:10 })
  const service = menuService(async () => { calls++ }, Date.now, store)
  assert.deepEqual(await service(place), savedMenu(place.id))
  assert.equal(calls, 0)
  assert.equal(service.stats().deferred, 1)
})

test('a concurrent write during a lookup fences its result from both local and shared caches', async () => {
  const { now, worker, rows } = cluster()
  const winner = menu(now())
  const service = worker(async () => {
    const key = [...rows.keys()][0]
    rows.set(key, { data:winner, etag:'other-worker' })
    return menu(now() - 100)
  })
  assert.deepEqual(await service(place), savedMenu(place.id))
  assert.deepEqual(await service(place), winner)
  assert.equal(service.stats().loads, 1)
})
