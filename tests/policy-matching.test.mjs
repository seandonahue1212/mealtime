import test from 'node:test'
import assert from 'node:assert/strict'
import { create, getView, match, mutate } from '../netlify/server/meal.mjs'
import { applyTerms } from '../netlify/server/recovery.mjs'
import { termsVersion } from '../netlify/server/terms.mjs'
import { partyPricing } from '../web/party-terms.js'
import { checkPolicy, termsFromHtml } from '../netlify/server/string.mjs'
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
  assert.ok(!('evidence' in unavailable.policy))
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

test('a retired parser cannot reject a seat, sign off on terms, or restore an exclusion from a late job', async () => {
  const m = dinner(), p = m.places[0]
  mutate(m, 'guest5', { action:'reply', ...reply, declined:true })
  mutate(m, 'host', { action:'slots', pid:'white', date:m.date, count:5, times:[1170] })
  Object.assign(p, {source:'Bilt', biltId:'branch'})
  const old = p.termsData = { checkedAt:Date.now(), rules:[{ type:'max', value:4, text:'Private obsolete passage' }] }
  assert.equal(getView(m, 'guest2').statuses.white, 'fit')
  assert.equal(getView(m, 'host').places[0].termsUnclear, true)
  await assert.rejects(previewBooking({}, 'test', m, {pid:'white',time:1170,rev:m.rev}), /terms/)
  const current = { version:termsVersion, checkedAt:old.checkedAt, rules:[] }
  assert.equal(applyTerms(p, current), true)
  assert.equal(applyTerms(p, {...old, checkedAt:Date.now()}), false)
  assert.equal(getView(m, 'host').places[0].termsUnclear, false)
  assert.equal(getView(m, 'host').statuses.white, 'fit')
})

test('conflicting group prices disable commitments without excluding a table or leaking the raw page', async () => {
  const m = dinner(), p = m.places[0]
  p.termsData = { version:termsVersion, checkedAt:Date.now(), rules:[
    { type:'minimum', value:3000, from:6, url:'https://example.org/private-page', heading:'Private heading', text:'Private page text' },
  ] }
  assert.equal(match(m).statuses.white, 'fit')
  const view = getView(m, 'guest2')
  assert.equal(view.places[0].termsUnclear, true)
  assert.equal(partyPricing(view.places[0], 6).detail, undefined)
  assert.doesNotMatch(JSON.stringify(view), /Private page text|Private heading|private-page|termsData|evidence/)
  Object.assign(p, {source:'Bilt', biltId:'branch'})
  await assert.rejects(previewBooking({}, 'test', m, {pid:'white',time:1170,rev:m.rev}), /terms/)
  p.termsData.rules[0].value = 2500
  assert.equal(match(m).statuses.white, 'review')
})

test('service-scoped uncertainty is attached only to the affected slot', async () => {
  const m = dinner(), p = m.places[1]
  mutate(m, 'host', {action:'slots',pid:'gran',date:m.date,count:6,times:[1170,1185]})
  p.termsData = { version:termsVersion, checkedAt:Date.now(),
    rules:[{type:'ambiguous',value:true,window:[1180,1200]}] }
  const view = getView(m, 'host')
  assert.equal(view.places[1].termsUnclear, false)
  assert.deepEqual(view.places[1].slotUnclear, [1185])
  assert.equal(getView(m,'guest1').places[1].slotUnclear, undefined)
  Object.assign(p, {source:'Bilt', biltId:'branch'})
  await assert.rejects(previewBooking({}, 'test',m,{pid:'gran',time:1185,rev:m.rev}), /terms/)
})

test('current corkage evidence keeps five seats and leaves just the group minimum for six', () => {
  const m = dinner(), p = m.places[0]
  const rules = termsFromHtml('<h2>Corkage</h2><p>$75 per 750mL bottle, with a maximum of four bottles.</p>' +
    '<h2>Large parties</h2><p>' + white + '</p>', p.url)
  assert.ok(applyTerms(p,{version:termsVersion,checkedAt:Date.now(),rules}))
  const six = getView(m,'guest1')
  assert.equal(six.statuses.white, 'review')
  assert.match(six.places[0].terms, /\$2,500.*\$416\.67/)
  assert.doesNotMatch(six.places[0].terms, /up to 4|bottle|corkage/i)
  assert.equal(six.places[0].termsUnclear, false)
  mutate(m, 'guest1', { ...reply, action:'reply', budget:417 })
  assert.equal(match(m).statuses.white, 'fit')
  mutate(m, 'guest5', { ...reply, action:'reply', declined:true })
  mutate(m, 'host', { action:'slots', pid:'white', date:m.date, count:5, times:[1170] })
  const five = getView(m,'host')
  assert.equal(five.statuses.white, 'fit')
  assert.doesNotMatch(five.places[0].terms, /minimum|up to 4|bottle/i)
})

test('a direct-contact rule preserves the restaurant after an empty online result without inventing a booking', async () => {
  const m = dinner(), p = m.places[1]
  const info = { version:termsVersion, checkedAt:Date.now(), rules:
    termsFromHtml('<p>For parties of 6 or more please email us.</p>', p.url) }
  assert.ok(applyTerms(p, info))
  const inventory = times => applyLookup(m, {pid:'gran',times,date:m.date,plan:m.plan,
    count:6,checked:Date.now(),restaurant:'branch',routes:{}})
  inventory([])
  for (const key of ['host','guest1']) {
    const view = getView(m,key)
    assert.equal(view.statuses.gran,'contact')
    assert.equal(view.places[1].contactRequired,true)
    assert.equal(view.places[1].termsUnclear,true)
    assert.equal(view.open.length,0)
  }
  inventory([1170])
  assert.equal(match(m).statuses.gran,'fit')
  await assert.rejects(previewBooking({},'test',m,{pid:'gran',time:1170,rev:m.rev}), /terms/)
  mutate(m,'host',{action:'slots',pid:'gran',date:m.date,count:6,times:[1170]})
  mutate(m,'host',{action:'confirm',pid:'gran',time:1170,count:6,rev:m.rev,confirmed:true})
  assert.equal(getView(m,'guest1').booked.source,'Host')
})

test('a mandatory private buyout above the threshold rules out a normal table', () => {
  const m = dinner(), p = m.places[1]
  const rules = termsFromHtml('<p>Parties of six or more require a buyout.</p>',p.url)
  assert.ok(applyTerms(p,{ version:termsVersion, checkedAt:Date.now(), rules }))
  const slots = count => mutate(m,'host',{action:'slots',pid:'gran',date:m.date,count,times:[1170]})
  slots(6)
  assert.equal(match(m).statuses.gran,'terms')
  assert.match(getView(m,'guest1').places[1].terms,/buyout/i)
  mutate(m,'guest5',{action:'reply',...reply,declined:true})
  slots(5)
  assert.equal(match(m).statuses.gran,'fit')
})
