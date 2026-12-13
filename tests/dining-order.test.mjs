import test from 'node:test'
import assert from 'node:assert/strict'
import { argsFor, decodeToolResult, toolRequest } from '../netlify/server/member.mjs'
import { sampleMember, sampleProfile } from './fixtures/dining.mjs'
import {
  exploreOrder,
  orderTiedSeats,
} from '../netlify/server/dining-order.mjs'
import { diningProfile } from '../netlify/server/dining.mjs'
import { venues, create, getView, match, mutate, hash } from '../netlify/server/meal.mjs'
import { exploreCatalog, feedOrder } from '../web/explore.js'
import { areas } from '../web/neighborhoods.js'
import { nyClock } from '../web/meal-time.js'
import { bookable } from '../web/reservations.js'

const now = Date.parse('2026-12-12T23:30:00Z')
const day = '2026-12-12'
const catalog = bookable(exploreCatalog(venues))
const [gran, pep, white] = venues
const privateFields =
  /amount_cents|merchant_name|transaction|visited|branches|history|benefits|synthetic|eligib|perk|offers|personalized|kinds/i

test('a simulated member uses the real request builder and both MCP result formats offline', (t) => {
  const network = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('unexpected real provider call'),
  )
  const sample = sampleMember(0, catalog, now)
  const [history, offers] = sample.tools
  const args = argsFor(history, now)
  assert.deepEqual(toolRequest(history.name, args), {
    method: 'tools/call',
    params: {
      name: 'get_bilt_card_transactions',
      arguments: {
        start_date: '2026-09-13T23:30:00.000Z',
        end_date: '2026-12-12T23:30:00.000Z',
      },
    },
  })
  assert.deepEqual(toolRequest(offers.name, argsFor(offers, now)), {
    method: 'tools/call',
    params: { name: 'get_offers', arguments: {} },
  })
  const charges = sample.read(history.name, args).data.transactions
  assert.ok(charges.some((t) => t.merchant_name === gran.name && t.status === 'POSTED'))
  assert.deepEqual(
    sample.read(history.name, { ...args, start_date: args.end_date }).data.transactions,
    [],
  )
  assert.equal(sample.read(offers.name, {})[0].data.offers[0].is_eligible, true)
  assert.throws(() => sample.read('make_reservation', {}))
  assert.throws(() => decodeToolResult({ isError: true }))
  assert.equal(sampleProfile(venues, '00000000', now).benefits.length, 1)
  assert.equal(network.mock.callCount(), 0)
})

test('Explore uses stable per-diner ordering and only returns bookable neighborhood IDs', () => {
  const feed = exploreOrder(venues, sampleProfile(venues, hash('a'), now), '', now)
  assert.deepEqual(feed, exploreOrder(venues, sampleProfile(venues, hash('a'), now), '', now + 60000))
  assert.deepEqual(Object.keys(feed).sort(), ['date', 'order', 'slot'])
  assert.doesNotMatch(JSON.stringify(feed), privateFields)
  assert.deepEqual(feed.order.Tribeca.slice(0, 3), ['gran', 'nyc-50119865', 'white'])
  const other = exploreOrder(venues, sampleProfile(venues, hash('b'), now), '', now)
  assert.equal(other.order.Tribeca[0], 'pep')
  for (const area of areas) {
    const ids = feed.order[area.label]
    assert.ok(ids.length > 0 && ids.length <= 6)
    assert.equal(new Set(ids).size, ids.length)
    const displayed = feedOrder(catalog, area, area.label, 18, feed, day, '')
    assert.deepEqual(
      displayed.slice(0, ids.length).map((p) => p.id || 'featured-' + p.photo),
      ids,
    )
    assert.ok(displayed.slice(0, ids.length).every((p) => p.area === area.label))
  }
  const rows = (f) => feedOrder(catalog, areas[0], 'Tribeca', 18, f, day, '')
  const baseline = rows(null)
  assert.notEqual(rows(feed)[0].id, baseline[0].id)
  assert.deepEqual(rows({ ...feed, slot: 'b' }), baseline)
  assert.deepEqual(rows({ ...feed, date: '2026-12-11' }), baseline)
  assert.deepEqual(new Set(rows(feed)), new Set(baseline))
  assert.deepEqual(
    feedOrder(catalog, areas[0], null, 18, feed, day, ''),
    feedOrder(catalog, areas[0], null, 18, null, day, ''),
  )
})

const charge = (p) => ({
  merchant_name: p.name,
  merchant_address: p.address,
  amount_cents: 1200,
  transaction_category: 'Dining',
  status: 'POSTED',
  transaction_date: '2026-12-02',
})
const perk = (p) => ({
  merchant_name: p.name,
  merchant_address: p.address,
  is_eligible: true,
  is_active: true,
  benefit_description: 'Example',
  expiration_date: '2026-12-31',
})
const profile = (visits, offers) => diningProfile(venues, visits.map(charge), offers, [], now)

test('only distinct matching branches and completed purchases count as visits', () => {
  const other = { ...gran, id: 'other', address: '23 Warren St, New York' }
  const pool = [...venues, other]
  const chargeA = charge(gran)
  const history = [
    { ...chargeA, merchant_address: '' },
    { ...chargeA, amount_cents: -20 },
    { ...chargeA, amount_cents: 0 },
    { ...chargeA, amount_cents: 'unknown' },
    { ...chargeA, transaction_date: '2025-12-01' },
    { ...chargeA, status: 'REVERSED' },
    { ...chargeA, merchant_address: '22 Warren St, Boston' },
    charge(other),
    charge(other),
  ]
  const p = diningProfile(pool, history, [], [], now)
  assert.deepEqual(p.branches, ['other'])
  assert.deepEqual(diningProfile(pool, { success: false, data: history }, [], [], now).branches, [])
})

function choose(profiles, seats, date = '2026-12-15') {
  const open = seats || [gran, pep, white].map((p) => ({ pid: p.id, pref: 0, time: 1170 }))
  const members = Object.fromEntries(profiles.map((_, i) => [i, {}]))
  members.absent = { declined: true }
  members.waiting = { needsReply: true }
  const meal = { members, pending: { pending: {} }, time: 1170, date, places: venues }
  const before = structuredClone(meal)
  orderTiedSeats(open, meal, venues, now, (_, seed) => {
    assert.ok(Object.hasOwn(profiles, seed))
    return profiles[seed]
  })
  assert.deepEqual(meal, before)
  return open.map((o) => o.pid)
}

test('everyone must have visited the same branch, even for three diners, ahead of any perk', () => {
  const first = profile([white], [perk(pep)])
  const second = profile([white, gran], [perk(pep)])
  assert.deepEqual(choose([first, second]), ['white', 'pep', 'gran'])
  assert.equal(choose([first, second, profile([white], [])])[0], 'white')
  assert.equal(choose([first, second, profile([gran], [])])[0], 'pep')
  assert.equal(choose([first, second, null])[0], 'pep')
  assert.deepEqual(choose([first]), ['gran', 'pep', 'white'])
})

test('if visits tie, count eligible diners once each and preserve original order on a draw', () => {
  const both = [gran, pep]
  const a = profile(both, [perk(gran), perk(gran), perk(pep)])
  const b = profile(both, [perk(pep)])
  assert.deepEqual(choose([a, b]), ['pep', 'gran', 'white'])
  assert.deepEqual(choose([a, a]), ['gran', 'pep', 'white'])
  assert.deepEqual(choose([a, b], undefined, '2027-01-01'), ['gran', 'pep', 'white'])
  for (const fields of [
    { is_eligible: false },
    { is_redeemed: true },
    { is_active: false },
    { expiration_date: '2026-12-14' },
    { merchant_address: '500 Broadway, Boston' },
  ]) {
    const invalid = profile(both, [{ ...perk(pep), ...fields }])
    assert.equal(choose([a, invalid])[0], 'gran')
  }
})

test('a shared restaurant with perks cannot displace a better vote or time', () => {
  const p = profile([white], [perk(white)])
  const seats = [
    { pid: 'gran', pref: 2, time: 1170 },
    { pid: 'pep', pref: 2, time: 1170 },
    { pid: 'white', pref: 1, time: 1170 },
    { pid: 'white', pref: 2, time: 1185 },
  ]
  const before = structuredClone(seats)
  choose([p, p], seats)
  assert.deepEqual(seats, before)
})

test('real meal ties preserve order without consent and do not expose private data', () => {
  const date = nyClock(Date.now() + 2 * 86400000).date
  const input = { start: 1080, end: 1210, time: 1170, date, area: 'Tribeca', invite: true }
  const meal = create({ ...input, name: 'A', places: [gran, pep, white] }, 'a')
  const act = (key, action, fields) => mutate(meal, key, { action, ...fields })
  const join = (key) => act(key, 'join', { ...input, name: key, ...act('a', 'link') })
  function check(keys, top) {
    for (const p of meal.places)
      act('a', 'slots', { pid: p.id, date, times: [1170], count: keys.length })
    assert.equal(match(meal).open[0].pid, top)
    for (const key of keys) {
      const view = getView(meal, key)
      assert.equal(view.open[0].pid, top)
      assert.doesNotMatch(JSON.stringify(view), privateFields)
    }
  }
  join('b')
  check(['a', 'b'], 'gran')
  join('h')
  check(['a', 'b', 'h'], 'gran')
  act('h', 'vote', { pid: 'pep', vote: 1 })
  assert.equal(match(meal).open[0].pid, 'pep')
  act('a', 'slots', { pid: 'pep', date, times: [], count: 3 })
  assert.equal(match(meal).open[0].pid, 'gran')
  act('a', 'slots', { pid: 'white', date, times: [], count: 3 })
  assert.deepEqual(
    match(meal).open.map((o) => o.pid),
    ['gran'],
  )
})
