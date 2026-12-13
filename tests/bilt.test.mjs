import test from 'node:test'
import assert from 'node:assert/strict'
import { applyLookup, lookup, previewBooking as previewWithPolicy, reserve as reserveWithPolicy, cartFor, readReservationDecline } from '../netlify/server/bilt.mjs'
import { argumentsFor, bookingResult, inventory, rejectionDetails, restaurant } from '../netlify/server/tables.mjs'
import { create, getView, id, mutate, venues } from '../netlify/server/meal.mjs'
import { verifySession } from '../netlify/server/checkout.mjs'
import { purpose } from '../netlify/server/member.mjs'
import { collect } from '../scripts/personalize.mjs'

const verified = async () => ({status:'verified'})
const previewBooking = (...args) => previewWithPolicy(...args, verified)
const reserve = (...args) => reserveWithPolicy(...args, verified)
const plan = { date: '2099-12-19', time: 1185, count: 2 }
const place = venues.find((p) => p.id === 'gran')
const restaurantRow = { id: 'branch', name: place.name, address: '22 Warren Street, New York, NY' }
function tool(name, ...args) {
  return {
    name,
    purpose: purpose(name),
    inputSchema: { properties: Object.fromEntries(args.map((k) => [k, {}])), required: args },
  }
}
async function group() {
  const host = id(),
    guest = id(),
    token = id()
  const m = create(
    {
      ...plan,
      area: 'Tribeca',
      start: 1080,
      end: 1220,
      name: 'Pat',
      places: [{ id: 'gran' }],
      invite: true,
    },
    host,
  )
  const invite = mutate(m, host, { action: 'link' })
  mutate(m, guest, { ...invite, action: 'join', name: 'Taylor', start: 1100, end: 1220 })
  for (const u of Object.values(m.members)) u.menu = true
  const calls = []
  const member = {
    tools: [
      tool('search_restaurants', 'query'),
      tool('get_restaurant_availability', 'restaurant_id', 'date', 'party_size'),
    ],
    booking: tool('make_reservation', 'slot_id'),
    slots: [{ time: '7:45 pm', slot_id: 'slot1', policy: 'Check in early' }],
    async read(name, args) {
      if (name === 'search_restaurants') return { restaurants: [restaurantRow] }
      assert.deepEqual(args, { restaurant_id: 'branch', date: m.date, party_size: 2 })
      return { slots: this.slots }
    },
    async reserve(args) {
      calls.push(args)
      return { success: true, reservation: { status: 'confirmed', confirmationNumber: 'private' } }
    },
  }
  applyLookup(m, await lookup(member, m, 'gran'))
  const review = { pid: 'gran', time: 1185, count: 2, rev: m.rev }
  const preview = async () => previewBooking(member, token, m, review)
  const submit = (ticket) =>
    reserve(member, token, m, { confirmed: true, ticket }, async () => {
      m.rev++
    })
  return { m, member, host, guest, calls, preview, submit, token }
}

test('Nobu at 195 Broadway matches the Downtown branch only', () => {
  const downtown = venues.find(v=>v.id==='nobu')
  const row = {id:'downtown',name:'Nobu',address:'195 Broadway, Manhattan, NY'}
  assert.equal(restaurant([row],downtown).id,'downtown')
  assert.equal(restaurant([{...row,address:'40 W 57th St, New York'}],downtown),undefined)
  assert.equal(restaurant([{...row,name:'Nobu Downtown Bar and Lounge'}],downtown),undefined)
  assert.equal(restaurant([row,{...row,id:'other',name:'Nobu Downtown'}],downtown),undefined)
})

test('Exact location required. Unknown responses differ from confirmed empty inventory', () => {
  assert.equal(restaurant([restaurantRow], place).id, 'branch')
  for (const address of ['22 Warren St', '22 Warren St, Boston', '23 Warren St, New York'])
    assert.equal(restaurant([{ ...restaurantRow, address }], place), undefined)
  assert.equal(restaurant([restaurantRow, { ...restaurantRow, id: 'second' }], place), undefined)
  assert.equal(inventory({ suggestedTime: '19:45' }, plan, restaurantRow), null)
  assert.equal(inventory({ slots: [] }, plan, restaurantRow).size, 0)
  const slots = inventory(
    {
      slots: [
        { time: '19:30', partySize: 3 },
        { time: '19:45', status: 'wait_list' },
        { time: '19:55', isAvailable: false },
        { time: '19:00', restaurantId: 'wrong' },
        { time: '2026-12-20T19:30:00' },
        { time: '18:00' },
        { time: '18:00' },
      ],
    },
    plan,
    restaurantRow,
  )
  assert.deepEqual([...slots.keys()], [1080])
  assert.equal(slots.get(1080).ambiguous, true)
  assert.equal(
    argumentsFor(
      tool('get_restaurant_availability', 'date', 'restaurant_id'),
      plan,
      place,
      restaurantRow,
    ),
    undefined,
  )
  assert.equal(
    argumentsFor(tool('make_reservation', 'slot_id'), plan, place, restaurantRow, {
      row: { slot_id: {} },
    }),
    undefined,
  )
})
test('Live data is short lived, host-only provider ids stay out of meal views', async () => {
  const { m, host, guest, preview } = await group()
  assert.equal(getView(m, guest).places[0].source, 'Bilt')
  assert.equal(getView(m, host).places[0].biltId, undefined)
  m.places[0].times.push(850)
  assert.deepEqual(getView(m, host).places[0].times, [1185,850])
  assert.deepEqual(getView(m, guest).places[0].times, [1185])
  assert.equal(getView(m, guest).places[0].routes, undefined)
  const view = await preview()
  assert.deepEqual(view.terms, ['Check in early'])
  assert.doesNotMatch(JSON.stringify(view), /branch|slot1/)
  m.places[0].checked -= 301000
  assert.equal(getView(m, guest).open.length, 0)
  assert.equal(getView(m, host).places[0].times, null)
  assert.equal(getView(m, host).places[0].routes, undefined)
  await assert.rejects(preview())
})
test('Only a one-time review can book. Re-query binds a fresh slot token', async () => {
  const { m, member, preview, submit, calls, guest } = await group()
  const { ticket } = await preview()
  member.slots[0].slot_id = 'new'
  await submit(ticket)
  assert.equal(m.booked.source, 'Bilt')
  assert.deepEqual(calls, [{ slot_id: 'new' }])
  await assert.rejects(submit(ticket))
  assert.doesNotMatch(JSON.stringify(getView(m, guest)), /confirmationNumber|slot_id|private/)
})
test('An inventory check expiring during policy verification cannot authorize review', async t => {
  const { m, member, token } = await group()
  const now = Date.now()
  let elapsed = 0
  t.mock.method(Date, 'now', () => now + elapsed)
  const request = { pid: 'gran', time: 1185, rev: m.rev }
  await assert.rejects(previewWithPolicy(member, token, m, request, async () => {
    elapsed = 301000
    return { status: 'verified' }
  }), /latest table/)
})
test('Stale reviews, changed terms, paid seating and missing tables prevent writes', async () => {
  for (const change of [
    (m) => m.rev++,
    (m, member) => (member.slots = []),
    (m, member) => (member.slots[0].policy = 'Changed terms'),
    (m, member) => (member.slots[0].deposit = 30),
    (m, member) => (member.slots[0].policy = 'Cancellation fee applies'),
    (m, member) =>
      (member.read = async (name) =>
        name === 'search_restaurants'
          ? [restaurantRow]
          : { requiresCreditCard: true, slots: member.slots }),
  ]) {
    const { m, member, preview, submit, calls } = await group()
    const { ticket } = await preview()
    change(m, member)
    await assert.rejects(submit(ticket))
    assert.equal(calls.length, 0)
  }
})
test('Bilt declines stay encrypted across a reload and out of all meal views', async t => {
  const original = process.env.MEAL_RECOVERY_KEY
  t.after(() => {
    if (original === undefined) delete process.env.MEAL_RECOVERY_KEY
    else process.env.MEAL_RECOVERY_KEY = original
  })
  process.env.MEAL_RECOVERY_KEY = 'ab'.repeat(32)
  const { m, member, preview, submit, host, guest } = await group()
  const { code } = mutate(m, host, { action: 'link' })
  member.reserve = async () => [{
    success: false,
    data: { error: { code: 'SEAT_BLOCKED', message: 'Provider limit for pat@example.org' } },
    access_token: 'never-store', request: { slot_id: 'slot1' },
  }]
  const { ticket } = await preview()
  await assert.rejects(submit(ticket), { message: 'Bilt declined this reservation. Check available times again.' })
  const saved = JSON.parse(JSON.stringify(m))
  assert.ok(!saved.reserving && !saved.booked && !saved.places[0].checked)
  assert.doesNotMatch(JSON.stringify(saved), /SEAT_BLOCKED|Provider limit|pat@example|never-store/)
  const detail = readReservationDecline(saved)
  assert.ok(detail.at > 0)
  assert.deepEqual(detail, {
    at: detail.at, pid: 'gran', date: plan.date, time: plan.time, count: 2,
    code: 'SEAT_BLOCKED', reason: 'Provider limit for [redacted]',
  })
  for (const key of [host, guest, id()]) {
    const view = getView(saved, key, code)
    assert.equal(view.planIssue, 'Bilt declined the reservation. Check available times again.')
    assert.ok(!JSON.stringify(view).includes(saved.biltDecline))
    assert.doesNotMatch(JSON.stringify(view), /biltDecline|SEAT_BLOCKED|Provider limit/)
  }
  assert.throws(() => readReservationDecline({ ...saved, id: id() }))
  process.env.MEAL_RECOVERY_KEY = 'cd'.repeat(32)
  assert.throws(() => readReservationDecline(saved))
  delete process.env.MEAL_RECOVERY_KEY
  const next = await group()
  next.member.reserve = member.reserve
  await assert.rejects(next.submit((await next.preview()).ticket), /Bilt declined/)
  assert.ok(!next.m.biltDecline && !next.m.reserving)
  assert.doesNotMatch(JSON.stringify(next.m), /SEAT_BLOCKED|Provider limit/)
})
test('Bilt decline diagnostics accept bounded provider fields only', () => {
  const detail = rejectionDetails({success:false, error_code:429,
    error_message:'Blocked\nBearer private-token https://example.com/key +1 (212) 555-0100 Food allergies: sesame'})
  assert.equal(detail.code, '429')
  assert.equal(detail.reason, 'Blocked [redacted] [redacted] [redacted] [redacted]')
  assert.equal(rejectionDetails({success:false, error:'x'.repeat(5000)}).reason.length, 400)
  assert.equal(rejectionDetails({success:false, data:{errors:[{reason:'No seats'}]}}).reason, 'No seats')
})
test('An uncertain provider outcome stays locked across reload and requires host resolution', async () => {
  const { m, member, preview, submit, guest, host } = await group()
  member.reserve = async () => {
    assert.ok(m.reserving)
    throw Error('timeout')
  }
  const { ticket } = await preview()
  await submit(ticket)
  await assert.rejects(submit(ticket))
  await assert.rejects(preview())
  const saved = JSON.parse(JSON.stringify(m))
  const answer = { action: 'resolveBooking', exists: true, rev: saved.rev }
  assert.throws(() => mutate(saved, host, answer))
  saved.reserving.at -= 61000
  assert.throws(() => mutate(saved, guest, answer))
  mutate(saved, host, answer)
  assert.equal(saved.booked.source, 'Host')
})
test('A provider success must identify the booking and match the reviewed table', () => {
  for (const obj of [
    { status: 'pending' },
    { partySize: 1 },
    { restaurantId: 'wrong' },
    { time: '18:00' },
    { date: '2026-12-20' },
  ])
    assert.equal(
      bookingResult({ success: true, confirmationCode: '123', ...obj }, plan, 'branch'),
      'unknown',
    )
  assert.equal(bookingResult({ success: true }, plan, 'branch'), 'unknown')
  assert.equal(bookingResult({ success: false }, plan, 'branch'), 'rejected')
})
test('Text and failed MCP reads cannot report personal data success', async () => {
  const { succeeded } = await collect({
    tools: [tool('get_transactions'), tool('get_offers')],
    read: async () => ['failed', { success: false }],
  })
  assert.deepEqual(succeeded, [])
})
test('Checkout ignores redirect claims, reuses open order and verifies amount and payment id', async () => {
  const { m, guest } = await group()
  const orders = []
  const data = {
    sessionId: 'test-session',
    status: 'OPEN',
    amounts: { subtotalCents: 19000, currency: 'USD' },
  }
  const provider = {
    hostedAccess: async () => 'available',
    checkout: async (count, order) => {
      orders.push(order)
      return { sessionId: data.sessionId, url: 'launch' }
    },
    sessionInfo: async () => data,
  }
  const act = (action = 'biltCheckout') =>
    cartFor(
      m,
      { count: 2, rev: m.rev, action, status: 'COMPLETED' },
      async () => {
        m.rev++
      },
      provider,
    )
  assert.equal((await act()).status, 'OPEN')
  assert.equal((await act()).url, 'launch')
  assert.equal(orders[0], orders[1])
  assert.equal(getView(m, guest).checkout, undefined)
  assert.equal((await act('biltStatus')).status, 'OPEN')
  for (const patch of [
    { sessionId: 'other' },
    { orderId: 'wrong' },
    { mode: 'headless' },
    { amounts: { currency: 'USD', subtotalCents: 99 } },
    { amounts: { currency: 'EUR', subtotalCents: 19000 } },
  ])
    assert.throws(() => verifySession({ ...data, ...patch }, m.staging))
  data.status = 'COMPLETED'
  assert.equal((await act('biltStatus')).status, 'PROCESSING')
  data.checkoutPaymentId = 'payment'
  assert.equal((await act()).status, 'COMPLETED')
  assert.equal(orders.length, 2)
  assert.equal(m.booked, undefined)
})

function biltDining() {
  const calls = []
  const search = tool('get_restaurant_by_name', 'name', 'location_name', 'result_limit')
  const availability = tool(
    'get_reservation_availability',
    'merchant_catalog_id',
    'party_size',
    'start_time',
    'end_time',
  )
  const booking = tool(
    'make_reservation',
    'platform',
    'party_size',
    'reservation_date',
    'reservation_time',
    'merchant_catalog_id',
    'type_id',
    'reservation_attribute',
  )
  booking.inputSchema.required = ['platform', 'party_size', 'reservation_date', 'reservation_time']
  const slot = {
    time: '7:45 PM',
    raw_time: '19:45:00',
    raw_date: plan.date,
    platform: 'open_table',
    type_id: 'dinner',
    reservation_attributes: ['indoor', 'bar', 'highTop'],
  }
  const data = {
    available_reservations: [slot],
    has_availability: true,
    platform_info: { open_table: { booking_method: 'api' }, resy: { booking_method: 'redirect' } },
  }
  return {
    calls,
    data,
    slot,
    tools: [search, availability],
    booking,
    async read(name, args) {
      calls.push([name, args])
      if (name === search.name)
        return {
          success: true,
          data: {
            merchants: [
              {
                merchant_catalog_id: 'catalog-1',
                markdown_link: '[Gran Morsi](https://www.bilt.com/rewards/merchant/example)',
                address: { street: '22 Warren Street', city: 'New York', state: 'NY' },
              },
            ],
          },
        }
      return { success: true, data }
    },
    async reserve(args) {
      calls.push(['make_reservation', args])
      return { success: true, data: { reservation_id: 'test-only' } }
    },
  }
}

test('Bilt merchant catalog and wall times bind the host-selected OpenTable seat', async () => {
  const { m, token, host } = await group()
  const member = biltDining()
  const p = m.places[0]
  delete p.biltId
  applyLookup(m, await lookup(member, m, p.id))
  assert.deepEqual(member.calls, [
    ['get_restaurant_by_name', { name: 'Gran Morsi', location_name: 'New York', result_limit: 5 }],
    [
      'get_reservation_availability',
      {
        merchant_catalog_id: 'catalog-1',
        party_size: 2,
        start_time: plan.date + 'T17:45:00',
        end_time: plan.date + 'T21:45:00',
      },
    ],
  ])
  assert.deepEqual(getView(m, host).places[0].routes[1185], { platform: 'OpenTable', method: 'api' })
  const review = { pid: p.id, time: 1185, rev: m.rev }
  const preview = () => previewBooking(member, token, m, review)
  const first = await preview()
  assert.deepEqual(first.seats, ['indoor', 'bar', 'highTop'])
  await assert.rejects(
    reserve(
      member,
      token,
      m,
      { ticket: first.ticket, confirmed: true, seat: 'outdoor' },
      async () => {},
    ),
  )
  const second = await preview()
  await reserve(
    member,
    token,
    m,
    { ticket: second.ticket, confirmed: true, seat: 'indoor' },
    async () => {},
  )
  assert.equal(member.calls.filter(([name]) => name === 'get_restaurant_by_name').length, 1)
  assert.deepEqual(member.calls.at(-1), [
    'make_reservation',
    {
      platform: 'open_table',
      party_size: 2,
      reservation_date: plan.date,
      reservation_time: '19:45:00',
      merchant_catalog_id: 'catalog-1',
      type_id: 'dinner',
      reservation_attribute: 'indoor',
    },
  ])
  assert.equal(m.booked.source, 'Bilt')
})

test('A required seat is chosen during review and never submitted by default', async () => {
  const { m, token } = await group()
  const member = biltDining()
  const schema = member.booking.inputSchema
  schema.required.push('reservation_attribute')
  delete m.places[0].biltId
  applyLookup(m, await lookup(member, m, 'gran'))
  const preview = () => previewBooking(member, token, m, { pid: 'gran', time: 1185, rev: m.rev })
  const review = await preview()
  assert.deepEqual(review.seats, ['indoor', 'bar', 'highTop'])
  await assert.rejects(reserve(member, token, m, {
    ticket: review.ticket, confirmed: true,
  }, async () => {}), /Choose one/)
  schema.properties.reservation_attribute.enum = ['outdoor']
  await assert.rejects(preview(), /seating type/)
  assert.equal(member.calls.some(([name]) => name === 'make_reservation'), false)
})

test('Redirect-only inventory never authorizes a booking or shares links with guests', async () => {
  const { m, token, guest } = await group()
  const member = biltDining()
  delete m.places[0].biltId
  Object.assign(member.slot, { platform: 'resy', booking_url: 'https://dinewithbilt.com/example' })
  applyLookup(m, await lookup(member, m, 'gran'))
  const preview = () => previewBooking(member, token, m, { pid: 'gran', time: 1185, rev: m.rev })
  await assert.rejects(preview())
  assert.equal(getView(m,guest).statuses.gran,'unsupported')
  assert.equal(getView(m,guest).open.length,0)
  assert.doesNotMatch(JSON.stringify(getView(m, guest)), /dinewithbilt|catalog-1/)
  member.slot.booking_url = 'https://dinewithbilt.com.example.org/redirect'
  await assert.rejects(preview())
  member.slot.platform = 'open_table'
  await assert.rejects(preview())
  assert.equal(
    member.calls.some(([name]) => name === 'make_reservation'),
    false,
  )
})

test('Bilt rejects inconsistent raw timestamps and credit card or unrecognized booking methods', async () => {
  const { m, token } = await group()
  const member = biltDining()
  delete m.places[0].biltId
  const preview = () => previewBooking(member, token, m, { pid: 'gran', time: 1185, rev: m.rev })
  applyLookup(m, await lookup(member, m, 'gran'))
  member.slot.raw_time = '19:00:00'
  await assert.rejects(preview())
  member.slot.raw_time = '19:45:00'
  member.slot.requires_credit_card = true
  await assert.rejects(preview())
  delete member.slot.requires_credit_card
  member.data.platform_info.open_table.booking_method = 'unknown'
  await assert.rejects(preview())
})

test('Offers-only checks never request card history or dining searches', async () => {
  const calls = []
  const data = await collect(
    {
      tools: [
        tool('get_restaurant_by_name', 'name'),
        tool('get_bilt_card_transactions'),
        tool('get_offers'),
      ],
      async read(name) {
        calls.push(name)
        return { success: true, data: { offers: [] } }
      },
    },
    Date.now(),
    true,
  )
  assert.deepEqual(calls, ['get_offers'])
  assert.deepEqual(data.succeeded, ['offers'])
  assert.deepEqual(data.profile.visited, [])
})

test('OpenTable payments never create links, group proposals or reservation requests', async () => {
  const { m, token, guest } = await group()
  const member = biltDining()
  delete m.places[0].biltId
  const provider = member.data.platform_info.open_table
  provider.requires_deposit = true
  const refresh = async () => {
    applyLookup(m, await lookup(member, m, 'gran'))
    return m.places[0].routes[1185]
  }
  const preview = () => previewBooking(member, token, m, { pid:'gran', time:1185, rev:m.rev })
  assert.deepEqual(await refresh(), { method:'direct', platform:'OpenTable', payment:true })
  await assert.rejects(preview())
  provider.booking_url = 'https://www.opentable.com/r/gran-morsi-new-york'
  assert.deepEqual(await refresh(), { method:'direct', platform:'OpenTable', payment:true })
  await assert.rejects(preview())
  assert.equal(getView(m, guest).statuses.gran,'payment')
  assert.equal(getView(m, guest).open.length,0)
  assert.doesNotMatch(JSON.stringify(getView(m, guest)), /booking_url|requires_deposit/)
  provider.booking_url = 'https://resy.com/example'
  await assert.rejects(preview())
  delete provider.requires_deposit
  member.data.cancellation_policy = 'A card is required for this party.'
  assert.equal((await refresh()).payment, true)
  assert.equal(member.calls.some(([name]) => name === 'make_reservation'), false)
})

test('a menu mismatch or changed seat type invalidates an in-app reservation', async () => {
  const { m, token } = await group()
  const member = biltDining()
  delete m.places[0].biltId
  applyLookup(m, await lookup(member, m, 'gran'))
  const review = { pid:'gran', time:1185, rev:m.rev }
  const changed = async () => ({status:'changed'})
  await assert.rejects(previewWithPolicy(member,token,m,review,changed), /group terms/)
  for (const verify of [changed, verified]) {
    const { ticket } = await previewBooking(member,token,m,review)
    if (verify === verified) member.slot.type_id = 'bar'
    await assert.rejects(reserveWithPolicy(member, token, m,
      {ticket,confirmed:true,seat:'indoor'}, async () => {}, verify), /terms/)
  }
  assert.equal(m.reserving, undefined)
  assert.equal(member.calls.some(([name]) => name === 'make_reservation'), false)
})

test('preparing and recovering a staging cart never launches or duplicates an order', async () => {
  const { m, guest } = await group()
  const orders = []
  const provider = {
    hostedAccess: async () => 'available',
    async checkout(count, order) {
      orders.push(order)
      if (orders.length === 1) throw Error('timeout')
      return {sessionId:'test-session',url:'https://example.org/launch'}
    },
    async sessionInfo(sessionId) {
      return {sessionId,status:'OPEN',amounts:{subtotalCents:19000,currency:'USD'}}
    }
  }
  const act = (action='biltPrepare') =>
    cartFor(m,{action,rev:m.rev,count:2},async () => { m.rev++ },provider)
  await assert.rejects(act(), /timeout/)
  assert.equal(m.staging.status,'STARTING')
  assert.deepEqual(await act(), {status:'OPEN',count:2})
  assert.deepEqual(await act(), {status:'OPEN',count:2})
  assert.ok(m.staging.verifiedAt)
  assert.equal(getView(m,guest).checkout,undefined)
  assert.equal(orders.length,2)
  assert.equal(orders[0],orders[1])
  m.date = '2099-12-20'
  await assert.rejects(act('biltCheckout'), /different date/)
  m.date = plan.date
  m.staging.count = 3
  await assert.rejects(act('biltCheckout'), /Unexpected cart/)
  assert.equal(orders.length,2)
  assert.equal(m.booked,undefined)
})

test('a chat message during Bilt review keeps the same preview valid', async () => {
  const {advanceRevision} = await import('../netlify/server/meal.mjs')
  const {m,guest,preview,submit,calls}=await group()
  const {ticket}=await preview()
  mutate(m,guest,{action:'message',text:'Thanks'})
  advanceRevision(m,'message')
  await submit(ticket)
  assert.equal(calls.length,1)
  assert.equal(m.booked.source,'Bilt')
})

test('protected staging pages cannot launch, retries reuse the same unpaid cart', async () => {
  const {hostedAccess}=await import('../netlify/server/checkout.mjs')
  const {m,guest,host}=await group()
  let status=401, created=0
  const provider={
    checkout:async()=>{created++;return {sessionId:'test-session',url:'launch'}},
    sessionInfo:async sessionId=>({sessionId,status:'OPEN',amounts:{subtotalCents:19000,currency:'USD'}}),
    hostedAccess:sid=>hostedAccess(sid,async (url,options)=>{
      assert.equal(url,'https://staging.biltrewards.com/checkout/test-session')
      assert.deepEqual(options.headers,{Accept:'text/html'})
      return new Response('<html>Checkout</html>',{status,headers:{'content-type':'text/html'}})
    })
  }
  const act=action=>cartFor(m,{action,rev:m.rev,count:2},async()=>{m.rev++},provider)
  await act('biltPrepare')
  assert.equal(getView(m,host).checkout.access,'protected')
  assert.equal(getView(m,guest).checkout,undefined)
  assert.equal((await act('biltCheckout')).url,undefined)
  status=503
  assert.equal((await act('biltCheckout')).url,undefined)
  assert.equal(created,1)
  assert.equal(m.staging.access,'unknown')
  status=200
  await act('biltPrepare')
  assert.equal(m.staging.access,'available')
  assert.equal(created,1)
  assert.equal((await act('biltCheckout')).url,'launch')
})

test('Shared allergy note reaches a supported OpenTable or Resy call only after final review', async () => {
  for (const [platform, field] of [['open_table','special_requests'], ['resy','guest_notes']]) {
    const {m, host, guest, token} = await group()
    const member = biltDining()
    const [a,b] = Object.values(m.members)
    Object.assign(a, {diet:'Vegan, Peanut allergy, Sesame allergy',bookingDiet:'Peanut, Sesame'})
    Object.assign(b, {diet:'PEANUT allergy, Kiwi, kiwi, Halal',shareAllergies:true})
    const note = 'Food allergies: Peanut (2 diners), Sesame, kiwi. Please discuss with diners before serving.'
    member.booking.inputSchema.properties[field] = {type:'string', maxLength:150}
    member.booking.inputSchema.required.push(field)
    member.slot.platform = platform
    member.data.platform_info[platform].booking_method = 'api'
    delete m.places[0].biltId
    applyLookup(m, await lookup(member,m,'gran'))
    assert.doesNotMatch(JSON.stringify(getView(m,host)), /kiwi|reservationNote/i)
    assert.doesNotMatch(JSON.stringify(getView(m,guest)), /Sesame|Vegan|reservationNote/)
    const r = await previewBooking(member,token,m,{pid:'gran',time:1185,rev:m.rev})
    assert.doesNotMatch(JSON.stringify(r), /kiwi|sesame|peanut|special_requests|guest_notes/i)
    assert.doesNotMatch(JSON.stringify(member.calls), /Sesame|Kiwi|Peanut/)
    await reserve(member, token, m, {confirmed:true, ticket:r.ticket, seat:'indoor'}, async()=>{m.rev++})
    assert.equal(member.calls.at(-1)[1][field],note)
    assert.equal(member.calls.at(-1)[1].platform,platform)
    assert.equal(member.calls.filter(([k])=>k==='make_reservation').length,1)
    assert.doesNotMatch(JSON.stringify(m.booked),/Sesame|Kiwi|Peanut/)
  }
})

test('Do not truncate, silently drop, or send changed requests to a booking tool', async () => {
  const {m, member, preview, submit, calls} = await group()
  const diner = Object.values(m.members)[1]
  Object.assign(diner, {diet:'Peanut allergy',shareAllergies:true})
  await assert.rejects(preview(), /cannot send all requests/)
  member.booking.inputSchema.properties.specialRequests = {type:'string',maxLength:5}
  await assert.rejects(preview(), /cannot send all requests/)
  member.booking.inputSchema.properties.specialRequests = {anyOf:[{type:'null'}, {type:'string'}]}
  const review = await preview()
  diner.diet = 'Egg allergy'
  await assert.rejects(submit(review.ticket), /changed/)
  assert.deepEqual(calls, [])
})

test('Redirect-only tables cannot authorize confirmation or expose the group note', async () => {
  const {m,host,token} = await group()
  const member = biltDining()
  const [a,b] = Object.values(m.members)
  Object.assign(a, {diet:'kiwi',shareAllergies:true})
  Object.assign(b, {diet:'Egg allergy'})
  delete m.places[0].biltId
  Object.assign(member.slot, {platform:'resy', booking_url:'https://dinewithbilt.com/example'})
  applyLookup(m, await lookup(member,m,'gran'))
  const x = {action:'confirm',pid:'gran',time:1185,count:2,rev:m.rev,confirmed:true}
  await assert.rejects(previewBooking(member,token,m,x))
  assert.doesNotMatch(JSON.stringify(getView(m,host)), /Egg|reservationNote|dinewithbilt/)
  assert.throws(()=>mutate(m,host,x))
  assert.equal(m.booked,undefined)
})

test('Test checkout requires opt-ins, charges only opt-ins and gates required full tables', async () => {
  const {m} = await group()
  const [a,b] = Object.values(m.members)
  a.menu = b.menu = false
  const provider = {
    checkout: async count => {assert.equal(count,1);return {sessionId:'test-session'}},
    sessionInfo: async sessionId => ({sessionId,status:'OPEN',amounts:{currency:'USD',subtotalCents:9500}}),
    hostedAccess: async () => 'protected',
  }
  const go = count => cartFor(m,{count,rev:m.rev,action:'biltPrepare'},async()=>{},provider)
  await assert.rejects(go(0), /family style/)
  a.menu = true
  await assert.rejects(go(2), /subtotal/)
  assert.equal((await go(1)).count,1)
  for (let i=0; i<10; i++) m.members[id()] = {...b,id:id()}
  await assert.rejects(go(1), /everyone/)
})

test('A list of special requests can carry one whole note, never a truncated value', () => {
  const t = tool('make_reservation','slot_id','special_requests')
  const spec = t.inputSchema.properties.special_requests = {type:'array',items:{type:'string'}}
  const args = () => argumentsFor(t,plan,place,null,{row:{slot_id:'table'}},'Peanut, Kiwi')
  assert.deepEqual(args().special_requests,['Peanut, Kiwi'])
  spec.items.maxLength = 5
  assert.equal(args(),undefined)
})

test('a public seating can book once through a fresh Bilt match without exposing branch or slot IDs', async () => {
  const {m,member,preview,submit,calls} = await group()
  const p = m.places[0]
  applyLookup(m,{pid:p.id,plan:m.plan,date:m.date,count:2,checked:Date.now(),times:[1185],source:'String'})
  const {ticket,...review} = await preview()
  assert.ok(ticket)
  assert.doesNotMatch(JSON.stringify(review),/branch|slot1/)
  assert.equal(calls.length,0)
  assert.equal(p.source,'String')
  member.slots[0].slot_id = 'fresh'
  await submit(ticket)
  assert.deepEqual(calls,[{slot_id:'fresh'}])
  assert.equal(m.booked.source,'Bilt')
  await assert.rejects(submit(ticket))
  assert.equal(calls.length,1)
})

test('a Bilt miss cannot erase a String seating or substitute a different branch on confirmation', async () => {
  const {m,member,preview,submit,calls} = await group()
  const p = m.places[0]
  applyLookup(m,{pid:p.id,plan:m.plan,date:m.date,count:2,checked:Date.now(),times:[1185],source:'String'})
  member.slots[0].time = '8:00 pm'
  assert.deepEqual(await preview(),{unavailable:true,payment:false,alternatives:[]})
  assert.deepEqual(p.times,[1185])
  member.slots[0].time = '7:45 pm'
  const {ticket} = await preview()
  member.read = async name => name === 'search_restaurants'
    ? {restaurants:[{...restaurantRow,id:'changed'}]} : {slots:member.slots}
  await assert.rejects(submit(ticket),/terms changed/)
  assert.equal(calls.length,0)
})

test('Nobu Downtown can book under the short catalog name only at 195 Broadway', async () => {
  const host = id(), token = id()
  const m = create({...plan, name:'Host', area:'NYC', start:1140, end:1220, invite:true,
    places:[{id:'nobu'}]},host)
  mutate(m,'friend',{...mutate(m,host,{action:'link'}),action:'join',name:'Friend',start:1140,end:1220})
  applyLookup(m,{pid:'nobu',plan:m.plan,date:m.date,count:2,checked:Date.now(),times:[1185,1200],source:'String'})
  const request = {pid:'nobu',time:1185,rev:m.rev}
  const reservations = []
  const downtown = {id:'downtown',name:'Nobu',address:'195 Broadway, Manhattan, NY'}
  let merchants = [{...downtown,id:'other',address:'40 W 57th St, New York, NY'}]
  const member = {
    tools:[tool('search_restaurants','query'),tool('get_restaurant_availability','restaurant_id','date','party_size')],
    booking:tool('make_reservation','slot_id'),
    async read(name,args) {
      if (name === 'search_restaurants') return {restaurants:args.query === 'Nobu' ? merchants : []}
      assert.deepEqual(args,{restaurant_id:'downtown',date:m.date,party_size:2})
      return {slots:[
        {time:'19:45',booking_method:'redirect',booking_url:'https://www.opentable.com/',slot_id:'denied'},
        {time:'20:00',slot_id:'selected'},
      ]}
    },
    async reserve(args) {
      reservations.push(args)
      return {success:true,reservation:{status:'confirmed',confirmationNumber:'test-only',restaurantId:'downtown'}}
    },
  }
  await assert.rejects(previewBooking(member,token,m,request),/verify this seating/)
  merchants.push(downtown)
  assert.deepEqual(await previewBooking(member,token,m,request),{unavailable:true,payment:false,alternatives:[1200]})
  assert.equal(reservations.length,0)
  const {ticket} = await previewBooking(member,token,m,{...request,time:1200})
  assert.ok(ticket)
  assert.equal(reservations.length,0)
  await reserve(member,token,m,{ticket,confirmed:true},async()=>{})
  assert.deepEqual(reservations,[{slot_id:'selected'}])
  assert.equal(m.booked.time,1200)
  assert.equal(m.booked.count,2)
})

test('Macao for one keeps the indoor API seat beside a Resy redirect and rechecks before submission', async () => {
  const host = id(), token = id(), pid = 'nyc-40908961'
  const m = create({ date:plan.date, time:1170, name:'Host', area:'Tribeca',
    start:1140, end:1200, places:[{id:pid}] },host)
  const p = m.places[0]
  const member = biltDining()
  const read = member.read
  member.read = async (name,args) => {
    if (name === 'get_restaurant_by_name') return {data:{merchants:[{
      merchant_catalog_id:'macao', name:'Macao Trading Company', address:{street:'311 Church St', city:'New York'},
    }]}}
    assert.equal(args.party_size,1)
    assert.equal(args.merchant_catalog_id,'macao')
    return read(name,args)
  }
  const at = {time:'7:30 PM', raw_time:'19:30:00', raw_date:plan.date}
  const link = {...at, platform:'resy', booking_url:'https://resy.com/example'}
  const api = {...at, platform:'open_table', type_id:'dinner', reservation_attributes:['indoor']}
  member.data.available_reservations = [link,api]
  applyLookup(m,await lookup(member,m,pid))
  assert.deepEqual(p.routes[1170],{method:'api',platform:'OpenTable'})
  assert.equal(getView(m,host).open[0].time,1170)
  const preview = () => previewBooking(member,token,m,{pid,time:1170,rev:m.rev})
  const submit = ticket => reserve(member,token,m,{ticket,confirmed:true,seat:'indoor'},async()=>{})
  const first = await preview()
  assert.deepEqual(first.seats,['indoor'])
  member.data.available_reservations = [link]
  await assert.rejects(submit(first.ticket))
  assert.ok(!member.calls.some(([name])=>name==='make_reservation'))
  member.data.available_reservations = [api,link]
  const second = await preview()
  member.data.available_reservations.reverse()
  await submit(second.ticket)
  assert.deepEqual(member.calls.filter(([name])=>name==='make_reservation'),[['make_reservation',{
    merchant_catalog_id:'macao', platform:'open_table', reservation_date:plan.date,
    party_size:1, reservation_time:'19:30:00', type_id:'dinner', reservation_attribute:'indoor',
  }]])
})

test('a second provider cannot clear a payment, an unknown method or an ambiguous API match', () => {
  for (const mutateData of [
    (data, other) => {delete other.booking_url},
    (data) => {data.platform_info.resy.booking_method='api'},
    (data) => {data.platform_info.resy.booking_method='unknown'},
    (data) => {data.platform_info.open_table.requires_deposit=true},
    (data) => {data.available_reservations[0].requires_credit_card=true},
    (data) => {data.available_reservations.push({...data.available_reservations[0]})},
  ]) {
    const {data,slot} = biltDining()
    const other = {...slot, platform:'resy', booking_url:'https://resy.com/example'}
    data.available_reservations.push(other)
    mutateData(data,other)
    assert.ok(inventory(data,plan,{id:'branch'}).get(1185).ambiguous)
  }
})

function nobuInventory() {
  const merchant = {
    markdown_link:'[Nobu Downtown](https://www.bilt.com/rewards/merchant/example)',
    address:{street:'195 Broadway',city:'New York',state:'NY'},
    merchant_catalog_id:'bookable', price_range:'$$$$', booking:{how:'in_app',times:['5:30 PM']},
  }
  const inactive = {...merchant, merchant_catalog_id:'other', booking:{how:'no_times'}}
  const member = biltDining()
  Object.assign(member.slot,{time:'7:30 PM', raw_time:'19:30:00', type_id:'1',reservation_attributes:['bar','counter']})
  const web = {...member.slot, requires_credit_card:true, booking_url:'https://www.opentable.com/r/example'}
  member.data.available_reservations = [web, member.slot]
  const read = member.read
  member.read = async (name,args) => {
    if (name === 'get_restaurant_by_name') return {success:true,data:{merchants:[inactive,merchant]}}
    assert.equal(args.merchant_catalog_id,'bookable')
    assert.equal(args.party_size,2)
    return read(name,args)
  }
  const host = id(), token = id()
  const m = create({...plan, time:1170, name:'Host', area:'NYC', start:1140, end:1220, invite:true,
    places:[{id:'nobu'}]},host)
  mutate(m,'friend',{...mutate(m,host,{action:'link'}),action:'join',name:'Friend',start:1140,end:1220})
  applyLookup(m,{pid:'nobu',plan:m.plan,date:m.date,count:2,checked:Date.now(),times:[1170],source:'String'})
  const preview = () => previewBooking(member,token,m,{pid:'nobu',time:1170,rev:m.rev})
  const submit = ticket => reserve(member,token,m,{ticket,confirmed:true,seat:'counter'},async()=>{})
  return {member,merchant,inactive,m,web,preview,submit}
}

test('Nobu for two uses the sole in-app catalog entry and the exact API row in either order',async()=>{
  for (const source of ['String','Bilt']) {
    const {m,member,preview,submit} = nobuInventory()
    if (source === 'Bilt') applyLookup(m,await lookup(member,m,'nobu'))
    const offer = await preview()
    assert.deepEqual(offer.seats,['bar','counter'])
    assert.ok(offer.ticket)
    assert.doesNotMatch(JSON.stringify(offer),/bookable|booking_url|opentable\.com/)
    assert.equal(member.calls.filter(([name])=>name==='make_reservation').length,0)
    member.data.available_reservations.reverse()
    await submit(offer.ticket)
    assert.deepEqual(member.calls.filter(([name])=>name==='make_reservation'),[['make_reservation',{
      merchant_catalog_id:'bookable',platform:'open_table',party_size:2,reservation_date:m.date,
      reservation_time:'19:30:00',type_id:'1',reservation_attribute:'counter',
    }]])
    assert.equal(m.booked.time,1170)
    assert.equal(m.booked.count,2)
  }
})

test('duplicate listings remain blocked without an explicit sole in-app match',()=>{
  const {m,merchant,inactive} = nobuInventory()
  const p = m.places[0]
  assert.equal(restaurant([merchant,inactive],p).id,'bookable')
  for (const how of [undefined,'in_app','unknown','web']) {
    assert.equal(restaurant([merchant,{...inactive,booking:{how}}],p),undefined)
  }
  assert.equal(restaurant([inactive,{...merchant,booking:{how:'no_times'}}],p),undefined)
})

test('Nobu never falls back to a card checkout, ambiguous seat or changed payment terms',async()=>{
  for (const change of [
    ({member})=>member.data.available_reservations.pop(),
    ({web})=>delete web.booking_url,
    ({web})=>delete web.requires_credit_card,
    ({member})=>member.data.available_reservations.push({...member.slot}),
    ({member})=>member.data.platform_info.open_table.requires_credit_card=true,
    ({member})=>member.slot.requires_deposit=true,
    ({member})=>member.slot.price_range='$$',
    ({merchant})=>merchant.price_range='Minimum spend required',
    ({merchant})=>merchant.deposit=50,
    ({inactive})=>inactive.booking.how='in_app',
  ]) {
    const fixture = nobuInventory()
    const {ticket} = await fixture.preview()
    change(fixture)
    await assert.rejects(fixture.submit(ticket))
    assert.equal(fixture.member.calls.filter(([name])=>name==='make_reservation').length,0)
    assert.equal(fixture.m.booked,undefined)
  }
})
