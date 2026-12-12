import test from 'node:test'
import assert from 'node:assert/strict'
import { diningProfile, benefitFor, recommend, validateProfile } from '../web/dining.js'
import { seal, unseal } from '../web/transfer.js'
import { venues, venue } from '../netlify/server/meal.mjs'
import { collect } from '../scripts/personalize.mjs'
const now = Date.parse('2026-12-12T19:00Z')
const [gran, pep, white, bubby, odeon] = venues
test('favorite cuisine guides suggestions without an import and keeps other cuisines in the mix', () => {
  const picks = recommend(venues, null, '2026-12-12', now, 'fReNcH')
  assert.equal(picks[0].id, odeon.id)
  assert.equal(picks.length, venues.length)
})
const charge = ({ name }) => ({ merchantName: name, amountCents: 456789, category: 'Restaurants' })
const perk = ({ name, address }) => ({
  merchantName: name,
  address,
  eligible: true,
  description: 'Sample dining terms',
  endDate: '2026-12-13',
})
const picks = (p) => recommend(venues, p, '2026-12-12', now)

test('Restaurant preferences ignore frequency, size of check, pending charges and unrelated spending', () => {
  const history = [{ ...charge(gran), merchantName: 'TST* Gran Morsi' }]
  const profile = diningProfile(venues, history, [], [], now)
  assert.deepEqual(
    profile,
    diningProfile(
      venues,
      [
        ...history,
        ...Array(100).fill(charge(gran)),
        { ...charge(white), status: 'pending' },
        { ...charge(pep), type: 'refund' },
        { ...charge(bubby), category: 'grocery' },
        { ...charge(odeon), isPending: true },
        { description: 'Private card 11111', address: '10 Road', category: 'Dining', amount: 90 },
      ],
      [],
      [],
      now,
    ),
  )
  assert.deepEqual(profile.visited, ['granmorsi'])
  assert.equal(picks(profile)[0].id, pep.id)
  assert.doesNotMatch(JSON.stringify(profile), /amount|11111|456789/)
})

test('Lead with a discovery, vary cuisine, and limit both repeats and benefits in the first three', () => {
  const history = [gran, bubby, white].map(charge)
  const offers = [gran, pep, odeon].map(perk)
  const p = diningProfile(venues, history, offers, [], now)
  for (let day = 12; day <= 31; day++) {
    const results = recommend(venues, p, '2026-12-' + day, now)
    assert.equal(results.length, venues.length)
    assert.equal(new Set(results).size, venues.length)
    const top = results.slice(0, 3)
    const known = (x) => [gran, bubby, white].includes(x)
    assert.ok(!known(top[0]))
    assert.ok(top.filter(known).length <= 1)
    assert.ok(top.filter((x) => benefitFor(x, p, '2026-12-' + day, now)).length <= 1)
    assert.doesNotMatch(JSON.stringify(results), /eligible|benefit|visited|Sample dining/)
  }
})

test('Reject generic, wrong branch, expired, inactive, and unverified offers', () => {
  const offer = perk(pep)
  for (const fields of [
    { address: '' },
    { address: '281 W Broadway, Boston' },
    { address: '20 W Broadway, New York' },
    { eligible: false },
    { eligible: undefined },
    { endDate: '2026-12-11' },
    { startDate: '2026-12-14' },
    { active: false },
    { requiresActivation: true },
    { redeemed: true },
    { status: 'expired' },
  ]) {
    assert.equal(diningProfile(venues, [], [{ ...offer, ...fields }], [], now).benefits.length, 0)
  }
  const p = diningProfile(
    venues,
    [],
    [{ ...offer, address: '281 West Broadway, NYC', terms: 'Conditions apply' }],
    [],
    now,
  )
  assert.equal(benefitFor(pep, p, '2026-12-13', now).conditions, 'Conditions apply')
  assert.ok(!benefitFor(pep, p, '2026-12-14', now))
  assert.ok(!benefitFor(pep, p, null, now + 86400000))
  assert.ok(!benefitFor(gran, p, null, now))
})

test('Discover read schemas, resolve an unfamiliar restaurant, and combine available offers', async () => {
  const calls = []
  const tool = (name, purpose, properties = {}, required = []) => ({
    name,
    purpose,
    inputSchema: { properties, required },
  })
  const member = {
    tools: [
      tool('book', 'booking'),
      tool('blocked', 'history', {}, ['unknown']),
      tool('get_card_transactions', 'history', {
        start_date: {},
        end_date: {},
        limit: { maximum: 20 },
      }),
      tool('get_offers', 'offers'),
      tool('get_dining_offers', 'offers'),
      tool('search_restaurants', 'search', { query: {} }),
    ],
    read: async (name, args) => {
      calls.push({ name, args })
      if (name === 'get_card_transactions')
        return { transactions: [charge({ name: 'Local Diner' })] }
      if (name === 'get_offers') return { offers: [{ title: 'Generic perk' }] }
      if (name === 'get_dining_offers') return [perk(pep)]
      if (args.query === 'Local Diner')
        return [{ name: args.query, cuisine: 'Italian', address: '123 Main St, New York' }]
      return []
    },
  }
  const { profile: p } = await collect(member, now)
  assert.deepEqual(calls[0].args, { start_date: '2026-09-13', end_date: '2026-12-12', limit: 20 })
  assert.equal(calls.length, 5)
  assert.deepEqual(p.visited, ['localdiner'])
  assert.deepEqual(p.kinds, ['italian'])
  assert.equal(p.benefits.length, 1)
  assert.ok(!JSON.stringify(calls).includes('456789'))
  assert.ok(!JSON.stringify(venue(p.extra[0])).includes('visited'))
})

test('Transfer requires the secret, authenticates the box, strips unsafe fields, and expires', async () => {
  const profile = diningProfile(
    venues,
    [charge(pep)],
    [perk(pep)],
    [{ name: 'New diner', address: '4 Broadway, New York' }],
    now,
  )
  Object.assign(profile.extra[0], {
    id: 'pep',
    img: 'onclick=bad',
    book: 'javascript:bad',
    amount: 199,
  })
  const { handle, box, code } = await seal(profile)
  assert.ok(!box.includes('Pepolino') && !handle.includes(code))
  const plain = await unseal(code.match(/.{4}/g).join(' '), async (h) => {
    assert.equal(h, handle)
    return box
  })
  assert.deepEqual(plain, profile)
  const result = validateProfile(plain, now)
  assert.doesNotMatch(JSON.stringify(result.extra), /onclick|amount|javascript|pep/)
  assert.throws(() => validateProfile(plain, now + 14 * 86400000))
  await assert.rejects(unseal(code, async () => (box[0] === 'A' ? 'B' : 'A') + box.slice(1)))
  await assert.rejects(unseal('invalid', async () => box))
})
