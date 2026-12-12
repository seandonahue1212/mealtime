import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceRevision, bookingRevision, create, getView, id, match, mutate } from '../netlify/server/meal.mjs'
import { reservation } from '../web/reservations.js'

function dinner(answer = true) {
  const host = id(), guest = id()
  const m = create({
    area: 'Tribeca', date: '2099-12-19', time: 1170, start: 1110, end: 1230, invite: true,
    places: [{ id: 'gran' }, { id: 'pep' }],
  }, host)
  const act = (key, action, data) => {
    const result = mutate(m, key, { ...data, action })
    advanceRevision(m, action)
    return result
  }
  const reply = { name: 'Guest', start: 1125, end: 1170, diet: 'Egg allergy', shareAllergies: true }
  act(guest, 'join', { ...act(host, 'link'), ...reply })
  const seat = { pid: 'gran', time: 1185 }
  act(host, 'slots', { pid: seat.pid, times: [seat.time], count: 2, date: m.date })
  if (answer !== null) act(guest, 'respond', { keyReply: getView(m, guest).ask.key, yes: answer })
  const place = m.places[0]
  const record = () => ({
    ...seat, count: 2, rev: bookingRevision(m), date: m.date, checked: place.checked,
    recordExisting: true, confirmed: true, relayed: true,
  })
  return { m, host, guest, place, seat, act, record, reply }
}

test('only the host can record an existing booking after a manual check expires', () => {
  const { m, host, guest, place, seat, act, record } = dinner()
  assert.equal(reservation(getView(m, host).places[0]), 'https://www.opentable.com/r/gran-morsi-new-york')
  assert.deepEqual(getView(m, host).recoverable, [])
  assert.throws(() => act(host, 'confirm', record()), /changed/)
  const approved = structuredClone(m.accept)
  place.checked -= 15 * 60000
  const view = getView(m, host)
  assert.deepEqual(view.recoverable, [seat])
  assert.deepEqual(view.open, [])
  assert.equal(view.places[0].times, null)
  assert.equal(view.statuses.gran, 'unknown')
  assert.equal(getView(m, guest).recoverable, undefined)
  assert.throws(() => act(guest, 'confirm', record()), /Host only/)
  const request = record()
  for (const change of [
    { recordExisting: false }, { confirmed: false }, { relayed: false }, { rev: -1 },
    { pid: 'pep' }, { time: 1170 }, { count: 3 }, { date: '2099-12-20' }, { checked: 0 },
  ]) assert.throws(() => act(host, 'confirm', { ...request, ...change }))
  act(guest, 'message', { text: 'See you there!' })
  act(host, 'confirm', request)
  assert.deepEqual(m.accept, approved)
  assert.equal(getView(m, guest).booked.time, seat.time)
  assert.deepEqual(getView(m, host).recoverable, [])
  assert.throws(() => act(host, 'confirm', request), /already been confirmed/)
})

test('an expired check cannot ask again or override a missing, denied or withdrawn time agreement', () => {
  for (const answer of [null, false, true]) {
    const { m, host, guest, place, act, record, reply } = dinner(answer)
    place.checked -= 16 * 60000
    if (answer) act(guest, 'reply', { ...reply, end: 1160 })
    assert.deepEqual(getView(m, host).recoverable, [])
    assert.equal(getView(m, guest).ask, null)
    assert.throws(() => act(host, 'confirm', record()), /changed/)
    assert.equal(m.booked, undefined)
  }
})

test('recovery rechecks the current party, date and latest replies', () => {
  const { m, host, guest, place, act, record, reply } = dinner()
  place.checked -= 16 * 60000
  const previous = record()
  act(guest, 'reply', { ...reply, budget: 80 })
  assert.throws(() => act(host, 'confirm', previous), /changed/)
  act(guest, 'reply', { ...reply, declined: true })
  assert.throws(() => act(host, 'confirm', { ...record(), count: 1 }), /changed/)
  act(guest, 'reply', { ...reply, end: 1190 })
  act(host, 'edit', { title: 'Dinner', area: m.area, date: '2099-12-20', time: m.time })
  assert.deepEqual(getView(m, host).recoverable, [])
  act(guest, 'reply', { ...reply, dateVersion: 1, end: 1190 })
  assert.throws(() => act(host, 'confirm', record()), /changed/)
})

test('an expired confirmation must still fit every budget when the group menu is required', () => {
  const { m, host, place, act, record, reply } = dinner()
  const { code } = act(host, 'link')
  for (let i = 0; i < 10; i++) {
    act(id(), 'join', { ...reply, code, end: 1190, budget: i === 0 ? 80 : 0 })
  }
  act(host, 'slots', { pid: place.id, date: m.date, count: 12, times: [1185] })
  place.checked -= 16 * 60000
  assert.deepEqual(getView(m, host).recoverable, [])
  assert.throws(() => act(host, 'confirm', { ...record(), count: 12 }), /changed/)
})

test('a past seating or a superseded check cannot be recorded', t => {
  const { m, host, place, act, record } = dinner()
  place.checked -= 16 * 60000
  const previous = record()
  act(host, 'slots', { pid: place.id, date: m.date, count: 2, times: [1170] })
  place.checked -= 16 * 60000
  assert.throws(() => act(host, 'confirm', previous), /changed/)
  assert.throws(() => act(host, 'confirm', record()), /changed/)
  assert.deepEqual(getView(m, host).recoverable, [{ pid: place.id, time: 1170 }])
  t.mock.method(Date, 'now', () => Date.parse('2099-12-19T19:31:00-05:00'))
  assert.deepEqual(getView(m, host).recoverable, [])
  assert.throws(() => act(host, 'confirm', { ...record(), time: 1170 }), /changed/)
})

test('expired Bilt checks offer no inventory, no provider route and no way around a reservation lock', () => {
  const { m, host, place, seat, act, record } = dinner()
  Object.assign(place, { source: 'Bilt', routes: { [seat.time]: { method: 'redirect' } } })
  place.checked -= 5 * 60000
  assert.deepEqual(match(m).open, [])
  assert.deepEqual(getView(m, host).recoverable, [seat])
  assert.equal(getView(m, host).places[0].routes, undefined)
  m.reserving = { ...seat, count: 2, at: Date.now() }
  assert.deepEqual(getView(m, host).recoverable, [])
  assert.throws(() => act(host, 'confirm', record()), /Check the reservation/)
  assert.equal(m.booked, undefined)
})
