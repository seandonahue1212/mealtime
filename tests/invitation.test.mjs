import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceRevision, create, getView, hash, id, member, mutate } from '../netlify/server/meal.mjs'
import { dashboard } from '../netlify/server/accounts.mjs'

function invitation(invite = false) {
  const host = id(), guest = id()
  const plan = { title: 'Dinner', time: 1170, area: 'Tribeca', date: '2099-12-19', start: 1110, end: 1200 }
  const meal = create({ ...plan, name: 'Host', places: [{ id: 'gran' }], invite }, host)
  const act = (key, action, body) => mutate(meal, key, { action, ...body })
  const { code } = act(host, 'link')
  const yes = { name: 'Sam', start: 1140, end: 1170 }
  const agenda = async key => (await dashboard({ key, meals: [meal.id], profile: {} },
    async () => ({ data: structuredClone(meal) }))).meals[0]
  return { host, guest, meal, plan, act, code, yes, agenda }
}

test('a restricted decline stays private across reload and a later yes waits for admission', async () => {
  const { host, guest, meal, act, code, yes, agenda } = invitation()
  act(host, 'message', { text: 'Members only' })
  act(host, 'slots', { pid: 'gran', count: 1, date: meal.date, times: [1170] })
  const before = getView(meal, host)
  act(guest, 'join', { code, declined: true, ...yes, diet: 'Kiwi allergy', shareAllergies: true })
  assert.deepEqual(getView(meal, host), before)
  advanceRevision(meal, 'decline')
  assert.equal(getView(meal, host).bookingRev, before.bookingRev)
  assert.deepEqual(meal.pending, {})
  assert.equal(member(meal, guest), undefined)
  assert.equal((await agenda(host)).approvals, 0)
  assert.equal((await agenda(guest)).declined, true)
  const view = getView(structuredClone(meal), guest)
  assert.equal(view.me.declined, true)
  assert.equal(view.needsAdmission, true)
  assert.deepEqual(view.guests, [])
  for (const field of ['messages', 'places', 'open', 'ask', 'booked', 'pending']) assert.equal(view[field], undefined)
  assert.throws(() => act(guest, 'message', { text: 'Hello' }))
  assert.throws(() => act(guest, 'link'))
  act(guest, 'reply', yes)
  assert.equal(getView(meal, guest).pending, true)
  assert.equal((await agenda(host)).approvals, 1)
  assert.equal(getView(meal, host).guests.length, 1)
  assert.throws(() => act(guest, 'reply', yes))
  act(host, 'permit', { uid: getView(meal, host).requests[0].id, ok: true })
  assert.equal(getView(meal, guest).guests.length, 2)
  assert.equal(getView(meal, guest).messages[0].text, 'Members only')
})

test('old pending declines cannot be approved, even from an outdated host screen', () => {
  const { host, guest, meal, act, yes } = invitation()
  const uid = id()
  meal.pending[hash(guest)] = { ...yes, id: uid, declined: true }
  assert.deepEqual(getView(meal, host).requests, [])
  assert.equal(getView(meal, guest).me.declined, true)
  assert.throws(() => act(host, 'permit', { uid, ok: true }))
  act(guest, 'reply', yes)
  assert.equal(getView(meal, guest).pending, true)
  assert.notEqual(getView(meal, host).requests[0].id, uid)
})

test('changing a decline respects the current date, permissions and revoked guest links', async () => {
  const { host, guest, meal, plan, act, code, yes, agenda } = invitation(true)
  const friend = id(), other = id()
  act(friend, 'join', { code, ...yes, name: 'Friend' })
  const link = act(friend, 'link')
  act(other, 'join', { ...link, declined: true })
  act(guest, 'join', { code, declined: true })
  assert.equal(getView(meal, guest).needsAdmission, false)
  act(host, 'settings', { invite: false })
  assert.equal(getView(meal, other).closed, true)
  assert.equal(await agenda(other), undefined)
  assert.throws(() => act(other, 'reply', yes), /closed/)
  act(host, 'edit', { ...plan, date: '2099-12-20' })
  assert.throws(() => act(guest, 'reply', yes), /date changed/)
  assert.equal(getView(meal, guest).needsAdmission, true)
  act(guest, 'reply', { ...yes, dateVersion: 1 })
  assert.equal(getView(meal, guest).pending, true)
})

test('declining releases a pending request, hides a later booking and never allows joining it', () => {
  const { host, guest, meal, act, code, yes } = invitation()
  act(guest, 'join', { code, ...yes })
  const uid = getView(meal, host).requests[0].id
  act(guest, 'join', { code, declined: true })
  assert.throws(() => act(host, 'permit', { uid, ok: true }))
  act(host, 'slots', { pid: 'gran', count: 1, date: meal.date, times: [1170] })
  act(host, 'confirm', { pid: 'gran', time: 1170, count: 1, confirmed: true, rev: meal.rev })
  assert.equal(getView(meal, guest).closedForMe, true)
  assert.equal(getView(meal, guest).booked, undefined)
  assert.throws(() => act(guest, 'reply', yes), /closed/)
})

test('invites and agendas follow the time question, approvals, new party and final booking', async () => {
  const { host, guest, meal, act, code, yes, agenda } = invitation(true)
  const second = id(), newcomer = id()
  const invite = () => getView(meal, newcomer, code)
  const table = () => getView(meal, host)
  const slots = count => act(host, 'slots', { pid:'gran', count, date:meal.date, times:[1185] })
  assert.equal(invite().timing.state, 'planning')
  for (const key of [guest, second]) act(key, 'join', { code, ...yes, diet:'Private', budget:75 })
  slots(3)
  const checkedAt = meal.places[0].checked
  const timing = { original:1170, current:1185, state:'waiting', checkedAt, expiresAt:checkedAt + 900000 }
  for (const key of [guest, second]) {
    assert.deepEqual(invite().timing, timing)
    assert.deepEqual(table().timing, timing)
    assert.equal(invite().ask, undefined)
    assert.equal(invite().open, undefined)
    assert(!JSON.stringify(invite()).includes('Private'))
    assert.equal((await agenda(host)).time, 1185)
    const { ask } = getView(meal, key)
    act(key, 'respond', { keyReply:ask.key, yes:true })
  }
  assert.deepEqual(invite().timing, { ...timing, state:'proposed' })
  assert.equal((await agenda(guest)).done, false)
  assert.throws(() => act(newcomer, 'join', { code, ...yes, replyTime:1170 }), /proposed time changed/)
  act(newcomer, 'join', { code, name:'Jo', start:1140, end:1215, replyTime:1185 })
  assert.equal(table().timing.state, 'planning')
  assert.equal(table().timing.checkedAt, null)
  assert.equal(table().proposal, undefined)
  slots(4)
  assert.equal(table().timing.state, 'proposed')
  assert.deepEqual(getView(meal, guest).acceptedTimes, [1185])
  act(host, 'confirm', { pid:'gran', time:1185, count:4, rev:meal.rev, confirmed:true })
  assert.equal(table().timing.state, 'booked')
  assert.equal(table().timing.expiresAt, null)
  assert.equal(table().proposal, undefined)
  assert.equal((await agenda(guest)).time, 1185)
  assert.equal((await agenda(guest)).done, true)
  assert.throws(() => getView(meal, id(), code), /closed/)
})

test('an expired check withdraws the question even without a revision, and a refreshed check needs a new key', () => {
  const { host, guest, meal, act, code, yes } = invitation(true)
  act(guest, 'join', { code, ...yes })
  act(host, 'slots', { pid:'gran', count:2, date:meal.date, times:[1185] })
  const p = meal.places[0]
  p.source = 'Bilt'
  p.checked -= 1000
  const question = getView(meal, guest)
  assert.equal(question.timing.expiresAt, p.checked + 300000)
  p.checked -= 300000
  assert.equal(getView(meal, id(), code).timing.state, 'planning')
  assert.equal(getView(meal, guest).ask, null)
  act(host, 'slots', { pid:'gran', count:2, date:meal.date, times:[1185] })
  assert.throws(() => act(guest, 'respond', { keyReply:question.ask.key, yes:true }), /proposal has changed/)
})

test('changing a decline restores only that diner’s previous private hours and preferences', () => {
  const { host, guest, meal, act, code, yes } = invitation(true)
  act(guest, 'join', { code, ...yes, diet:'Personal', budget:75, cuisine:'Thai' })
  act(guest, 'reply', { declined:true, start:1200, end:1200, budget:0 })
  const { me } = getView(meal, guest)
  assert.equal(me.start, yes.start)
  assert.equal(me.end, yes.end)
  assert.equal(me.budget, 75)
  assert.equal(me.diet, 'Personal')
  assert.equal(me.cuisine, 'Thai')
  assert(!JSON.stringify(getView(meal, host)).includes('Personal'))
  act(guest, 'reply', { start:yes.start, end:yes.end })
  act(guest, 'reply', { budget:90 })
  const saved = getView(meal, guest).me
  assert.equal(saved.budget, 90)
  assert.equal(saved.start, yes.start)
  assert.equal(saved.diet, 'Personal')
  assert.equal(saved.cuisine, 'Thai')
})
