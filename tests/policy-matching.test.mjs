import test from 'node:test'
import assert from 'node:assert/strict'
import { create, getView, match, mutate } from '../netlify/server/meal.mjs'
import { checkPolicy } from '../netlify/server/string.mjs'
import { policyCache } from '../netlify/server/policy-cache.mjs'
import { sources } from '../netlify/server/menus.mjs'
import { applyLookup, lookup, previewBooking } from '../netlify/server/bilt.mjs'
import { purpose } from '../netlify/server/member.mjs'

const white = 'Parties of 6 or more are considered a large group reservation which has a food and beverage minimum spend of $2,500'
const revision = white.replace('$2,500', '$3,000')
const reply = { start: 1100, end: 1200 }
function dinner() {
  const meal = create({
    ...reply, date: '2099-12-19', time: 1170, area: 'Tribeca', invite: true,
    places: [{id:'white'}, {id:'gran'}],
  }, 'host')
  const { code } = mutate(meal, 'host', { action:'link' })
  for (let i = 1; i <= 5; i++) {
    mutate(meal, 'guest' + i, { ...reply, action:'join', code, budget: i === 1 ? 100 : 0 })
  }
  mutate(meal, 'host', { action:'slots', date:meal.date, pid:'white', times:[1170], count:6 })
  return meal
}

test('a changed minimum suspends only that price until verified, even across failed rechecks', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const meal = dinner()
  const p = meal.places[0]
  let text = revision
  let finish
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!text) throw Error('offline')
    if (url === p.url) return new Response(null, {status:503})
    if (text === revision) await new Promise(resolve => { finish = resolve })
    if (url.includes('browser.usestring.ai')) return new Response('<p>' + text + '</p>', {
      headers: {'Content-Type':'text/html', 'String-Page-Status':'200', 'String-Page-Url':p.url},
    })
    return Response.json({data:text})
  })
  const pending = checkPolicy(p)
  mutate(meal, 'guest2', {...reply, action:'reply'})
  const before = getView(meal, 'host')
  assert.equal(before.statuses.white, 'review')
  assert.equal(before.places[0].policy, undefined)
  finish()
  assert.equal((await pending).status, 'changed')
  for (const key of ['host','guest1']) {
    const view = getView(meal, key)
    assert.equal(view.places[0].policy.status, 'changed')
    assert.equal(view.places[0].policyReview, true)
    assert.equal(view.statuses.white, 'fit')
    assert.deepEqual(view.open.map(s => s.pid), ['white'])
    assert.equal(view.places[1].policyReview, undefined)
  }
  assert.equal(p.minimum, 2500)
  assert.equal(p.policy, undefined)
  now += 301000
  assert.equal(getView(meal, 'host').places[0].policy, undefined)
  text = ''
  assert.equal((await checkPolicy(p)).status, 'unavailable')
  const unavailable = getView(meal, 'host').places[0]
  assert.equal(unavailable.policyReview, true)
  assert.equal(unavailable.policy.checkedAt, null)
  assert.deepEqual(unavailable.policy.evidence, [])
  assert.equal(match(meal).statuses.white, 'fit')

  // An API review cannot turn a newly verified, over-budget table into a booking.
  const tool = (name, ...fields) => ({
    name, purpose: purpose(name),
    inputSchema:{properties:Object.fromEntries(fields.map(k => [k, {}])), required:fields},
  })
  const member = {
    tools:[tool('search_restaurants','query'),tool('get_restaurant_availability','restaurant_id','date','party_size')],
    booking:tool('make_reservation','slot_id'),
    async read(name) {
      if (name === 'search_restaurants') return {restaurants:[{id:'branch',name:p.name,address:p.address}]}
      return {slots:[{time:'7:30 pm',slot_id:'slot'}]}
    },
  }
  applyLookup(meal, await lookup(member, meal, p.id))
  const preview = () => previewBooking(member, 'test', meal, {pid:p.id,time:1170,rev:meal.rev})
  await assert.rejects(preview(), /group terms/)
  now += 16000
  text = white
  await assert.rejects(preview(), /latest table/)
  const recovered = getView(meal, 'host')
  assert.equal(recovered.places[0].policy.status, 'verified')
  assert.equal(recovered.places[0].policyReview, undefined)
  assert.equal(recovered.statuses.white, 'review')
  assert.deepEqual(recovered.open, [])
  now += 301000
  text = ''
  await checkPolicy(p)
  const failed = getView(meal, 'host')
  assert.equal(failed.places[0].policy.status, 'unavailable')
  assert.equal(failed.places[0].policyReview, undefined)
  assert.equal(failed.statuses.white, 'review')
})

test('a direct-site fallback can dispute a minimum but cannot restore an unconfirmed one', async t => {
  const { checkPolicy, cachedPolicy } = await import('../netlify/server/string.mjs?fallback-dispute')
  const p = dinner().places[0]
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let html = '<p>' + revision + '</p>'
  t.mock.method(globalThis, 'fetch', async url => {
    if (url !== p.url) throw Error('String offline')
    return new Response(html, {headers:{'Content-Type':'text/html'}})
  })
  const direct = await checkPolicy(p)
  assert.equal(direct.mode, 'restaurant')
  assert.equal(direct.status, 'changed')
  now += 30000
  html = '<p>Access denied</p>'
  assert.equal((await checkPolicy(p)).status, 'unavailable')
  assert.equal(cachedPolicy(p.id).policyReview, true)
  now += 15000
  html = '<p>' + white + '</p>'
  assert.equal((await checkPolicy(p)).status, 'verified')
  assert.equal(cachedPolicy(p.id).policyReview, undefined)
})

test('expiry during persistence never extends a booking verification', async t => {
  const { checkPolicy, syncPolicies } = await import('../netlify/server/string.mjs?slow-policy-store')
  const p = dinner().places[0]
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async url => {
    if (url !== p.url) throw Error('String offline')
    return new Response('<p>' + white + '</p>', {headers:{'Content-Type':'text/html'}})
  })
  await syncPolicies({
    async getWithMetadata() { return null },
    async setJSON() {
      now += 30001
      return {modified:true}
    },
  })
  const expired = await checkPolicy(p)
  assert.equal(expired.status, 'unavailable')
  assert.equal(expired.checkedAt, null)
  assert.deepEqual(expired.evidence, [])
})

test('separate servers merge simultaneous public checks, retain disputes on restart and recover together', async t => {
  let snapshot, version = 0, reads = 0
  const store = {
    async getWithMetadata() {
      reads++
      return structuredClone(snapshot)
    },
    async setJSON(_, data, condition) {
      if (snapshot ? condition.onlyIfMatch !== snapshot.etag : !condition.onlyIfNew) return {modified:false}
      snapshot = {data:structuredClone(data), etag:String(++version)}
      return {modified:true}
    },
  }
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const a = policyCache(), b = policyCache()
  await Promise.all([a.sync(store), a.sync(store), b.sync(store)])
  assert.equal(reads, 2)
  const outcome = (id, status, evidence = []) => ({
    status, url:sources.get(id).policy.url, evidence,
    mode:status === 'unavailable' ? null : 'browser',
    checkedAt:status === 'unavailable' ? null : now,
  })
  await Promise.all([
    a.record('white', outcome('white','changed')),
    b.record('gran', outcome('gran','changed')),
  ])
  const restarted = policyCache()
  await restarted.sync(store)
  assert.equal(restarted.current('white').policy.status, 'changed')
  assert.equal(restarted.current('gran').policyReview, true)
  now += 300000
  assert.deepEqual(restarted.current('white'), {policyReview:true})
  await restarted.record('white', outcome('white','unavailable'))
  await a.sync(store)
  assert.equal(a.current('white').policy.status, 'unavailable')
  assert.equal(a.current('white').policyReview, true)
  now += 15000
  await b.record('white', outcome('white','verified',[white]))
  await a.sync(store)
  assert.equal(a.current('white').policyReview, undefined)
  assert.equal(a.current('white').policy.checkedAt, now)
  assert.equal(a.current('gran').policyReview, true)
  now += 300000
  assert.deepEqual(a.current('white'), {})
})
