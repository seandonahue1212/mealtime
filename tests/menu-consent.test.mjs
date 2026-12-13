import test from 'node:test'
import { termsVersion } from '../netlify/server/terms.mjs'
import assert from 'node:assert/strict'
import { advanceRevision, bookingRevision, create, getView, hash, menuParty, mutate, people, quoteKey } from '../netlify/server/meal.mjs'
import { cartFor, previewBooking } from '../netlify/server/bilt.mjs'
import { notices } from '../netlify/server/alerts.mjs'
import { recordTermsCheck } from '../netlify/server/recovery.mjs'

function dinner(count = 12) {
  const reply = { name:'Alex', start:1100, end:1220, budget:100 }
  const seat = { pid:'gran', time:1170, date:'2099-12-19' }
  const m = create({ ...reply, ...seat, area:'Tribeca', invite:true, places:[{id:'gran'}] }, '0')
  function act(n, action, data) {
    const result = mutate(m, String(n), { action, rev:bookingRevision(m), ...data })
    advanceRevision(m, action)
    return result
  }
  const {code} = act(0,'link')
  const join = i => act(i,'join',{code,...reply})
  for (let i = 1; i < count; i++) join(i)
  const slots = () => act(0,'slots',{...seat, times:[seat.time], count:people(m).length})
  slots()
  const view = (n = 0) => getView(m, String(n))
  const approve = n => act(n,'menu',{...view(n).menuQuote, ok:true})
  const leave = n => act(n,'reply',{...reply, declined:true})
  const confirm = extra => act(0,'confirm',{...seat, count:people(m).length, confirmed:true, ...extra})
  return { m, seat, act, join, leave, slots, view, approve, confirm }
}

test('host reporting an existing reservation keeps all required decisions, including after inventory expiry', async () => {
  const {m, view, approve, act, confirm} = dinner()
  assert.equal(view().open.length, 1, 'a $100 budget excludes automatic gratuity')
  confirm()
  const initial = notices(m)
  assert.equal(initial.size, 12)
  for (const event of initial.values()) assert.match(event, /^menu-/)
  m.places[0].checked -= 16 * 60000
  assert.equal(view(2).booked.source, 'Host')
  assert.equal(view(2).menuPending, true)
  assert.equal(view().menuAgree, 0)
  const checkout = () => cartFor(m, { action:'biltPrepare', rev:m.rev, count:12 }, async () => {}, {})
  await assert.rejects(checkout(), /everyone/)
  for (let n = 0; n < 12; n++) approve(n)
  assert.equal(view().menuPending, false)
  assert.equal(view(2).menuRequired, true)
  assert.equal(view().menuAgree, 12)
  assert.equal(view().menuQuote.price * 12, 1368)
  for (const event of notices(m).values()) assert.match(event, /^booked-/)
  assert.ok(view().guests.every(g => !('menu' in g)))
  m.staging = { count:12, party:menuParty(m), quote:quoteKey(m), date:m.date }
  assert.equal(view().checkout.partyChanged, false)
  act(3, 'menu', {ok:false})
  await assert.rejects(checkout(), /everyone/)
  assert.equal(view().menuAgree, 11)
  assert.equal(view().checkout.partyChanged, true)
  assert.match(notices(m).get(hash('3')), /^menu-/)
  assert.notEqual(notices(m).get(hash('3')), initial.get(hash('3')))
  assert.match(notices(m).get(hash('1')), /^reserved-pending-/)
  approve(3)
  assert.equal(view().checkout.partyChanged, true)
  act(0,'reopen',{ cancelled:true })
  assert.equal(view().booked, undefined)
  assert.equal(view().menuAgree, 0)
  assert.equal(notices(m).size, 12)
  for (const event of notices(m).values()) assert.match(event, /^reopened-/)
})

test('an expired table stops unbooked prompts, an existing booking restores them', () => {
  const { m, view, confirm } = dinner()
  m.places[0].checked -= 16 * 60000
  assert.equal(notices(m).size, 0)
  assert.equal(view().menuPending, false)
  confirm({recordExisting:true, checked:m.places[0].checked})
  assert.equal(view().menuPending, true)
  assert.equal(notices(m).size, 12)
})

test('crossing either side of the required threshold clears choices and protects against stale quotes', () => {
  const { view, act, approve, join, leave, slots } = dinner(11)
  approve(0)
  const optional = view().menuQuote
  join(11)
  assert.equal(view().menuAgree, 0)
  approve(0)
  const required = view().menuQuote
  assert.equal(required.price, 114)
  leave(11)
  slots()
  assert.equal(view().menuAgree, 0)
  assert.equal(view().menuRequired, false)
  assert.throws(() => act(0,'menu',{ok:true,...optional}), /current menu/)
  assert.throws(() => act(0,'menu',{ok:true,...required}), /current menu/)
})

test('same-count replacements inherit neither the old consent nor its checkout', () => {
  const { m, view, approve, join, leave, slots } = dinner(13)
  for (let n = 0; n < 13; n++) approve(n)
  const previous = quoteKey(m)
  leave(12)
  join(13)
  slots()
  assert.equal(view().menuAgree, 12)
  assert.equal(view(13).me.menu, false)
  assert.equal(view().menuPending, true)
  approve(13)
  assert.equal(view().menuPending, false)
  assert.notEqual(quoteKey(m), previous)
})

test('a changed mandatory amount, rule or unresolved gratuity prevents reuse and in-app booking', async () => {
  const { m, seat, view, approve, act } = dinner()
  for (let n = 0; n < 12; n++) approve(n)
  const place = m.places[0]
  Object.assign(place, { source:'Bilt', biltId:'test' })
  const first = view().menuQuote
  place.price = 100
  assert.equal(view().menuAgree, 0)
  assert.equal(view().menuQuote.price, 120)
  assert.throws(() => act(0,'menu',{ok:true,...first}), /current menu/)
  await assert.rejects(previewBooking({},'test',m,{...seat,rev:m.rev}), /Everyone/)
  approve(0)
  m.menuVersion++
  assert.equal(view().menuAgree, 0)
  place.termsData = { version:termsVersion, checkedAt:Date.now(), rules:[{type:'fee', value:22}] }
  assert.equal(view().menuQuote.unavailable, true)
  assert.throws(() => approve(0), /current menu/)
})

test('a corrected group price never resurrects approvals after an intervening dispute', () => {
  const { m, view, approve, confirm } = dinner()
  confirm()
  for (let n = 0; n < 12; n++) approve(n)
  const prior = quoteKey(m)
  const update = (value, age) => recordTermsCheck(m.places[0], {
    version:termsVersion, checkedAt:Date.now()-age, rules:[{type:'each',value,from:12}],
  },m)
  assert.ok(update(95,200))
  assert.equal(view().menuAgree,12)
  assert.ok(update(125,100))
  assert.equal(view().menuQuote.unavailable,true)
  assert.ok(update(95,0))
  assert.equal(view().menuQuote.unavailable,false)
  assert.equal(view().menuAgree,0)
  assert.equal(view().booked.source,'Host')
  for (let n = 0; n < 12; n++) approve(n)
  assert.notEqual(quoteKey(m),prior)
})
