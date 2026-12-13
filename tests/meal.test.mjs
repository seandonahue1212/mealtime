import test from 'node:test'
import assert from 'node:assert/strict'
import { create, mutate, getView, match, id, member, reservationNote } from '../netlify/server/meal.mjs'
import { areaLabel, distance, nearby, radiusAtZoomZero } from '../web/area.js'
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
      date: '2099-12-19',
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
test('booking notes follow the picker without exposing old private allergies or unrelated preferences', () => {
  const { m, act, join } = setup({
    diet:'Vegan, Peanut allergy, Tree nut allergy', bookingDiet:'Peanut, Tree nut, Vegan, bogus',
  })
  const note = () => reservationNote(m)
  join({ diet:'Egg allergy', shareAllergies:false, bookingDiet:'Egg' })
  assert.equal(note(), 'Food allergies: Peanut, Tree nut. Please discuss with diners before serving.')
  assert.doesNotMatch(JSON.stringify(getView(m, g)), /Tree nut|reservationNote/)
  act(g, 'reply', { diet:'Egg allergy, Peanut allergy, Kiwi', bookingDiet:'Peanut, Kiwi' })
  assert.equal(note(), 'Food allergies: Peanut (2 diners), Tree nut, Kiwi. Please discuss with diners before serving.')
  act(g, 'reply', { budget:25 })
  assert.match(note(), /Kiwi/)
  assert.doesNotMatch(JSON.stringify(getView(m, h)), /Kiwi|Egg allergy|reservationNote/)
  act(g, 'reply', { diet:'Egg allergy', bookingDiet:'' })
  act(h, 'reply', { diet:'Vegan', bookingDiet:'Peanut, Tree nut' })
  assert.ok(!note())
})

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
  act(h, 'edit', { title: 'Lunch', area: 'Tribeca', time: 710, date: '2099-12-20' })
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
test('requests are automatic up to 30 minutes, including for legacy replies', () => {
  const { m, join } = setup()
  join({ end: 1155 })
  assert.equal(match(m).ask.delta, 30)
  member(m, g).flex = false
  assert.equal(match(m).ask.delta, 30)
  assert.deepEqual(match(m).open, [])
  member(m, g).end = 1154
  assert.equal(match(m).ask, null)
})
test('a vote outranks a table tie and stays private', () => {
  const { m, act, join } = setup()
  join({ end: 1200 })
  const open = match(m).open
  assert.equal(open.length, 2)
  assert.equal(open[0].pref, open[1].pref)
  const other = open[1].pid
  act(g, 'vote', { vote: 1, pid: other })
  assert.equal(match(m).open[0].pid, other)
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

test('a new date needs fresh replies, including guests admitted after rescheduling', () => {
  for (const invite of [true, false]) {
    const { m, act, join } = setup({ times: false, invite })
    join()
    act(h, 'edit', {title:'Sunday', date:'2099-12-20', time:m.time, area:m.area})
    if (!invite) act(h, 'permit', {uid:getView(m,h).requests[0].id, ok:true})
    const slots = () => act(h, 'slots', {pid:'gran', count:2, date:m.date, times:[1170]})
    const v = getView(m,g)
    assert.equal(v.me.needsReply,true)
    assert.equal(v.guests.length,1)
    assert.equal(getView(m,h).awaiting,1)
    assert.throws(slots, /Wait for replies/)
    const old = {name:'Sam', start:1110, end:1170, dateVersion:0}
    assert.throws(() => act(g,'reply',old),/date changed/)
    act(g,'reply',{...old,dateVersion:v.dateVersion})
    slots()
    assert.equal(match(m).open.length,1)
    assert.equal(getView(m,h).guests.length,2)
  }
})

test('unchanged replies, budget, diet and title edits preserve a private yes or no', () => {
  for (const yes of [true,false]) {
    const { m, act, join } = setup()
    join()
    act(g,'respond',{keyReply:getView(m,g).ask.key,yes})
    const previous = {...member(m,g)}
    act(g,'reply',previous)
    act(g,'reply',{...previous,diet:'vegan',budget:30})
    act(h,'edit',{date:m.date,area:m.area,time:m.time,title:'Updated title'})
    assert.equal(match(m).ask,null)
    assert.equal(match(m).open.length,yes ? 2 : 0)
    assert.deepEqual(getView(m,g).acceptedTimes, yes ? [1185] : [])
    assert.deepEqual(getView(m,h).acceptedTimes, [])
    act(g,'reply',{...previous,end:1160})
    assert.equal(match(m).ask?.time,1185)
  }
})

test('NYC wall time rejects stale, impossible and skipped times independent of browser zone', async () => {
  const {futureSeating} = await import('../web/meal-time.js')
  const now = Date.parse('2026-12-12T19:20:20Z')
  assert.equal(futureSeating('2026-12-12',860,now),false)
  assert.equal(futureSeating('2026-12-12',861,now),true)
  assert.equal(futureSeating('2027-02-29',780,now),false)
  assert.equal(futureSeating('2027-03-14',150,now),false)
  assert.equal(futureSeating('2027-03-14',180,now),true)
  assert.throws(() => setup({date:'2000-01-01'}),/future/)
  const {m,act} = setup()
  assert.throws(() => act(h,'edit',{area:m.area,title:m.title,date:'2000-01-01',time:600}), /future/)
  m.date = '2000-01-01'
  assert.throws(() => act(h,'slots',{date:m.date,count:1,pid:'gran',times:[600]}),/future/)
})

test('chat advances the stream cursor without invalidating a review', async () => {
  const {advanceRevision} = await import('../netlify/server/meal.mjs')
  const { m, act, join } = setup()
  join({end:1200})
  const before=getView(m,h)
  const choice={pid:'gran',time:1185,count:2,rev:before.bookingRev,confirmed:true}
  for (const text of ['Hey', 'Thanks']) {
    act(g,'message',{text})
    advanceRevision(m,'message')
  }
  const after=getView(m,h)
  assert.equal(after.rev,before.rev+2)
  assert.equal(after.bookingRev,before.bookingRev)
  assert.equal(after.messages.length,2)
  mutate(structuredClone(m),h,{action:'confirm',...choice})
  advanceRevision(m,'slots')
  assert.throws(()=>act(h,'confirm',choice),/group or table changed/)
})

test('Two people each consent privately, choosing the least group movement', () => {
  const {m,act,join} = setup({end:1170})
  join()
  act(h,'slots',{pid:'gran',count:2,date:m.date,times:[1190,1180]})
  const a = getView(m,h), b = getView(m,g)
  assert.equal(a.ask.time,1180)
  assert.equal(b.ask.time,1180)
  assert.notEqual(a.ask.id,b.ask.id)
  assert.equal(a.ask.requests,undefined)
  act(g,'respond',{keyReply:b.ask.key,yes:true})
  assert.equal(getView(m,g).ask,null)
  assert.deepEqual(match(m).open,[])
  act(h,'respond',{keyReply:a.ask.key,yes:true})
  assert.equal(match(m).open[0].time,1180)
})

test('New-date exclusions, declines and pending seats cannot contribute to booking notes or confirmations', () => {
  const {m,act,join} = setup()
  join({diet:'Egg allergy',shareAllergies:true})
  assert.match(reservationNote(m),/Egg/)
  act(h,'edit',{title:'Later',area:m.area,time:m.time,date:'2099-12-22'})
  assert.equal(reservationNote(m),'')
  assert.throws(()=>act(g,'proceed',{rev:m.rev,count:1}))
  assert.throws(()=>act(h,'proceed',{rev:m.rev,count:2}))
  act(h,'proceed',{rev:m.rev,count:1})
  assert.equal(getView(m,h).awaiting,0)
  act(h,'settings',{invite:false})
  act(friend,'join',{...act(h,'link'),start:1100,end:1200,diet:'Kiwi',shareAllergies:true,dateVersion:1})
  assert.equal(reservationNote(m),'')
  act(h,'slots',{pid:'gran',count:1,date:m.date,times:[1170]})
  act(h,'confirm',{pid:'gran',count:1,time:1170,confirmed:true,rev:m.rev})
  assert.equal(getView(m,g).booked,undefined)
  assert.equal(getView(m,g).closedForMe,true)
})

test('Votes preserve reviewed terms, RSVP changes invalidate them', async () => {
  const {advanceRevision, bookingRevision} = await import('../netlify/server/meal.mjs')
  const {m,act,join} = setup()
  join({end:1200})
  const rev = bookingRevision(m)
  act(g,'vote',{pid:'gran',vote:1})
  advanceRevision(m,'vote')
  assert.equal(bookingRevision(m),rev)
  act(g,'reply',{...member(m,g),diet:'Milk allergy',shareAllergies:true})
  advanceRevision(m,'reply')
  assert.notEqual(bookingRevision(m),rev)
})

test('Calendar instants and branch-only menu prices handle uncertainty', async () => {
  const {seatingInstant} = await import('../web/meal-time.js')
  const {pricedItems} = await import('../web/menu-guide.js')
  assert.equal(new Date(seatingInstant('2026-12-19',1170)).toISOString(),'2026-12-20T00:30:00.000Z')
  assert.equal(new Date(seatingInstant('2026-07-19',1170)).toISOString(),'2026-07-19T23:30:00.000Z')
  const menu = {sections:[{title:'Lunch',items:[{name:'Vegan noodles',price:'$12'}, {name:'Pizza',price:'$10–30'}]}]}
  assert.equal(pricedItems(menu).length,1)
  assert.deepEqual(pricedItems({...menu,shared:true}),[])
  assert.equal(pricedItems(menu)[0].amount,12)
})
