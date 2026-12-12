import test from 'node:test'
import assert from 'node:assert/strict'
import { create, mutate, getView, match, id, member } from '../netlify/server/meal.mjs'
import { areaLabel, distance, nearby, radiusAtZoomZero } from '../web/area.js'
import { rank, tied } from '../web/rank.js'
import { purpose, start } from '../scripts/member.mjs'
const h = id(),
  g = id(),
  friend = id()
const setup = (opts = {}) => {
  const m = create(
    {
      name: 'Mia',
      start: 1080,
      end: 1210,
      time: 1170,
      date: '2026-12-19',
      area: 'Tribeca',
      places: [{ id: 'gran' }, { id: 'pep' }, { id: 'white' }],
      invite: true,
      suggest: true,
      ...opts,
    },
    h,
  )
  const act = (key, action, x = {}) => mutate(m, key, { ...x, action })
  const join = (data = {}) => {
    act(g, 'join', {
      ...act(h, 'link'),
      name: 'Sam',
      start: 1130,
      end: 1170,
      flex: true,
      diet: 'private',
      ...data,
    })
    if (opts.times !== false && m.invite) {
      for (const p of m.places)
        act(h, 'slots', {
          pid: p.id,
          times: p.id === 'white' ? [] : [1185],
          count: 2,
          date: m.date,
        })
    }
  }
  return { m, act, join }
}
test('only Sam can see and answer the time question', () => {
  const { m, act, join } = setup()
  join()
  const v = getView(m, g),
    host = getView(m, h)
  assert.equal(v.ask.time, 1185)
  assert.equal(host.ask, null)
  assert.equal(host.open.length, 0)
  assert.equal(JSON.stringify(host).includes('private'), false)
  const reply = { keyReply: v.ask.key, yes: true }
  assert.throws(() => act(h, 'respond', reply))
  act(g, 'respond', reply)
  assert.equal(match(m).open.length, 2)
  const conf = { count: 2, confirmed: true, time: 1185, rev: m.rev, pid: 'gran' }
  assert.throws(() => act(g, 'confirm', conf))
  assert.throws(() => act(h, 'confirm', { ...conf, rev: -1 }))
  act(h, 'confirm', conf)
  assert.equal(getView(m, g).booked.count, 2)
  assert.throws(() => act(h, 'edit'))
})
test('saying no closes both proposals at the same time', () => {
  const { m, act, join } = setup()
  join()
  act(g, 'respond', { keyReply: match(m).ask.key, yes: false })
  assert.equal(match(m).ask, null)
  assert.deepEqual(match(m).open, [])
})
test('closed invites need admission and suggestion permission is independent', () => {
  const { m, act, join } = setup({ invite: false, suggest: false })
  join()
  assert.equal(getView(m, g).pending, true)
  assert.equal(getView(m, g).messages, undefined)
  act(h, 'permit', { uid: getView(m, h).requests[0].id, ok: true })
  assert.throws(() => act(g, 'link'))
  assert.throws(() => act(g, 'add', { place: { name: 'New' } }))
  act(h, 'settings', { suggest: true })
  act(g, 'add', { place: { name: 'New', book: 'javascript:foo' } })
  assert.equal(m.places.at(-1).book, '')
  act(h, 'settings', { invite: true })
  const { code } = act(g, 'link')
  assert.equal(getView(m, friend, code).invited, true)
  act(h, 'settings', { invite: false })
  assert.throws(() => getView(m, friend, code))
})
test('check times expire and are specific to party size and date', () => {
  const { m, act, join } = setup({ times: false })
  const save = (count) => act(h, 'slots', { date: m.date, pid: 'gran', count, times: [1170] })
  save(1)
  assert.equal(match(m).open.length, 1)
  m.places[0].checked -= 901000
  assert.equal(match(m).open.length, 0)
  save(1)
  join()
  assert.equal(match(m).open.length, 0)
  assert.throws(() => save(1))
  save(2)
  assert.equal(match(m).open.length, 1)
  act(h, 'edit', { title: 'Lunch', area: 'Tribeca', time: 710, date: '2026-12-20' })
  assert.equal(match(m).open.length, 0)
})
test('a hard budget blocks a required menu but allows an optional menu', () => {
  const { m, join } = setup()
  join({ budget: 80, end: 1200 })
  m.places[2].threshold = 2
  assert.equal(match(m).statuses.white, 'review')
  assert.equal(match(m).statuses.gran, 'fit')
  m.places[0].threshold = 2
  assert.equal(match(m).statuses.gran, 'review')
})
test('a large shift or an inflexible guest never triggers a request', () => {
  const { m, join } = setup()
  join({ flex: false })
  assert.equal(match(m).ask, null)
  Object.assign(member(m, g), { flex: true, end: 1130 })
  assert.equal(match(m).ask, null)
})
test('only group ties use history and only verified matching offers can break a tie', () => {
  const { m, act, join } = setup()
  join({ end: 1200 })
  const options = () => tied(match(m).open, m.places, m.time)
  const h1 = { amount: 123, merchantName: 'Gran Morsi' },
    h2 = { amount: 79, merchantName: 'Pepolino' }
  const o = [{ merchantName: 'Pepolino' }]
  assert.equal(rank(options(), [h1], o, ['pep'])[0].id, 'gran')
  assert.equal(rank(options(), [h1, h2], o, [])[0].id, 'gran')
  assert.equal(rank(options(), [h1, h2], o, ['pep'])[0].id, 'pep')
  assert.equal(rank(options(), [h1, h2], [{ merchantName: 'Other' }], ['pep'])[0].id, 'gran')
  act(g, 'vote', { vote: 1, pid: 'pep' })
  assert.equal(options().length, 1)
  assert.deepEqual(getView(m, h).votes, {})
})
test('Bilt connector uses S256 and excludes booking and payment actions', () => {
  assert.equal(new URL(start().url).searchParams.get('code_challenge_method'), 'S256')
  assert.equal(purpose('get_offers'), 'offers')
  assert.equal(purpose('get_card_transactions'), 'history')
  for (const name of [
    'make_reservation',
    'cancel_dining_reservation',
    'get_payment_transactions',
    'lock_card',
  ])
    assert.equal(purpose(name), undefined)
})
test('a declined join request closes without exposing meal details', () => {
  const { m, act, join } = setup({ invite: false })
  join()
  act(h, 'permit', { uid: getView(m, h).requests[0].id, ok: false })
  assert.equal(getView(m, g).closed, true)
  assert.equal(getView(m, g).guests, undefined)
  assert.throws(join)
})
test('only a host can remove a place, including the last one', () => {
  const { m, act, join } = setup({})
  join()
  assert.throws(() => act(g, 'remove', { pid: 'gran' }))
  act(h, 'remove', { pid: 'pep' })
  act(h, 'remove', { pid: 'white' })
  act(h, 'remove', { pid: 'gran' })
  assert.equal(m.places.length, 0)
  assert.deepEqual(getView(m, g).open, [])
})
test('new invitations use gingham and changing guest permissions preserves existing artwork', () => {
  const { m, act } = setup({ style: 'photo' })
  assert.equal(m.style, 'card')
  act(h, 'settings', { style: 'photo', invite: false, suggest: true })
  assert.equal(m.style, 'card')
  m.style = 'photo'
  act(h, 'settings', { invite: true, suggest: false })
  assert.equal(m.style, 'photo')
})

test('no request can seed a meal with guests or sample times', () => {
  const { m } = setup({ demo: true })
  const v = getView(m, h)
  assert.deepEqual(
    v.guests.map((p) => p.name),
    ['Mia'],
  )
  assert.deepEqual(v.open, [])
  assert.ok(v.places.every((p) => p.times === null))
  assert.equal(v.demo, undefined)
  assert.throws(() => getView({ ...m, demo: true }, h))
})

test('editing the plan still clears previous table checks', () => {
  const { m, act } = setup()
  act(h, 'slots', { date: m.date, pid: 'gran', count: 1, times: [1170] })
  assert.equal(getView(m, h).open[0].time, 1170)
  act(h, 'edit', { title: m.title, date: m.date, area: m.area, time: m.time + 15 })
  assert.equal(m.places[0].checked, undefined)
  assert.deepEqual(getView(m, h).open, [])
})

test('an area is enough to invite and collect replies, while suggestions follow host settings', () => {
  const { m, act, join } = setup({ places: undefined, suggest: false })
  join()
  assert.deepEqual(getView(m, g).places, [])
  assert.throws(() => act(h, 'confirm', { pid: 'gran', time: m.time }))
  assert.throws(() => act(g, 'add', { place: { id: 'pep' } }), /closed/)
  act(h, 'settings', { suggest: true })
  act(g, 'add', { place: { id: 'pep' } })
  assert.equal(getView(m, h).places[0].name, 'Pepolino')
})
test('a map circle alone is shared, editable only by the host and removable', () => {
  const zone = { lat: 40.72, lon: -74, radius: 0.4 }
  const { m, act, join } = setup({ area: '', zone, places: [] })
  assert.deepEqual(getView(m, g, act(h, 'link').code).zone, zone)
  join()
  const edit = {
    title: m.title,
    date: m.date,
    time: m.time,
    area: 'Downtown',
    zone: { ...zone, radius: 1.5 },
  }
  assert.throws(() => act(g, 'edit', edit), /Host only/)
  act(h, 'edit', edit)
  assert.deepEqual(getView(m, g).zone, edit.zone)
  act(h, 'edit', { ...edit, zone: null })
  assert.equal(getView(m, g).zone, null)
  assert.equal(m.area, 'Downtown')
  assert.throws(() => setup({ area: '  ', places: [] }), /location/)
  for (const change of [
    { lat: 86 },
    { lon: -185 },
    { radius: 0.04999 },
    { radius: 1.50001 },
    { radius: '4' },
    { lon: NaN },
  ]) {
    assert.throws(() => setup({ zone: { ...zone, ...change } }), /valid map/)
  }
})

test('map scale matches the radius at different latitudes and zooms', () => {
  for (const lat of [0, 40.72, 65, -32]) {
    for (const radius of [0.05, 0.15, 0.60321, 1.5]) {
      const pixels = 187.5
      const zoom = Math.log2(radiusAtZoomZero(lat, pixels) / radius)
      const lon = (360 * pixels) / (512 * 2 ** zoom)
      const miles = distance({ lat, lon: 0 }, { lat, lon })
      assert.ok(Math.abs(miles - radius) < 0.00001)
    }
  }
})

test('radius keeps precision for filtering and displays hundredths', () => {
  for (const [radius, text] of [
    [0.05, '0.05'],
    [0.50731, '0.51'],
    [1.5, '1.50'],
  ]) {
    const { m } = setup({ zone: { lat: 40.72, lon: -74, radius } })
    const view = getView(m, h)
    assert.equal(view.zone.radius, radius)
    assert.equal(areaLabel(view), 'Tribeca · ' + text + ' mi radius')
  }
})

test('older large circles use the new maximum without changing storage on read', () => {
  const { m, act } = setup()
  m.zone = { lat: 40.72, lon: -74, radius: 4 }
  const view = getView(m, h)
  assert.equal(view.zone.radius, 1.5)
  assert.equal(m.zone.radius, 4)
  act(h, 'edit', view)
  assert.equal(m.zone.radius, 1.5)
})

test('the radius filters and orders known places by straight-line miles', () => {
  const center = { lat: 40.717, lon: -74.007, radius: 0.5 }
  const close = { lat: 40.722, lon: -74.007 }
  const far = { lat: 40.73, lon: -74.007 }
  const list = [far, {}, close, center]
  assert.ok(Math.abs(distance(center, close) - 0.3455) < 0.001)
  assert.deepEqual(nearby(list, center), [center, close])
  assert.deepEqual(nearby(list, { ...center, radius: 1 }), [center, close, far])
  assert.equal(nearby(list, null), list)
})
