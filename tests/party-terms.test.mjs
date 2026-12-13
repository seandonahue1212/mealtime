import test from 'node:test'
import assert from 'node:assert/strict'
import { venues } from '../netlify/server/meal.mjs'
import { dinerLimit, partyPricing, policyChanged, policyExpiry } from '../web/party-terms.js'
import { availabilityLimit } from '../netlify/server/tables.mjs'

const gran = venues.find(p => p.id === 'gran')
const white = venues.find(p => p.id === 'white')

test('diner limits combine the provider and selected restaurants at the chosen time', () => {
  const tool = maximum => ({purpose:'availability',inputSchema:{properties:{party_size:{maximum}}}})
  assert.equal(dinerLimit([]), 20)
  assert.equal(dinerLimit([{maxDiners:30}], 25), 20)
  assert.equal(dinerLimit([gran], availabilityLimit({tools:[tool(8)]})), 8)
  assert.equal(dinerLimit([{id:'odeon'}]), 6)
  assert.equal(dinerLimit([{id:'odeon'}, {maxDiners:10}]), 10)
  assert.equal(dinerLimit([{id:'bubby'}], undefined, 944), 12)
  assert.equal(dinerLimit([{id:'bubby'}], undefined, 945), 20)
})

test('the sixth place setting activates a group minimum and a per-diner estimate', () => {
  assert.equal(partyPricing(white, 5).detail, undefined)
  const { summary, detail } = partyPricing(white, 6)
  assert.match(summary, /\$2,500 group minimum/)
  assert.match(summary, /\$416\.67 each/)
  assert.match(detail, /\$416\.67 each if split evenly among 6 diners/)
  assert.match(partyPricing(white, 7).detail, /\$357\.15 each/)
})

test('the pricing summary and details apply the same recommendation and requirement', () => {
  for (const [count, rule] of [[5, 'Optional'], [6, 'Recommended'], [11, 'Recommended'], [12, 'Required']]) {
    const { summary, detail } = partyPricing(gran, count)
    assert.ok(summary.includes('$95 each') && summary.includes(rule))
    assert.ok(detail.startsWith(rule + ' for ' + count))
  }
  assert.match(partyPricing(gran, 6).detail, /\$570 before tax and tip/)
  assert.deepEqual(partyPricing(gran, 0), {})
})

test('public checks refresh independently of the meal, with shorter expiry for direct and failed checks', () => {
  const policy = { status:'verified', mode:'browser', checkedAt:1000 }
  const checked = { policy }
  const failed = { policy:{status:'unavailable', checkedAt:null} }
  assert.equal(policyExpiry(policy), 301000)
  assert.equal(policyExpiry({...policy,mode:'restaurant'}), 31000)
  assert.equal(policyExpiry(failed.policy, 1000), 16000)
  assert.equal(policyChanged(undefined, {}), false)
  assert.equal(policyChanged(checked, structuredClone(checked)), false)
  assert.equal(policyChanged(checked, {policy:{...policy, checkedAt:1001}}), true)
  assert.equal(policyChanged(checked, failed), true)
  assert.equal(policyChanged(failed, {...failed, policyReview:true}), true)
  assert.equal(policyChanged({...failed, policyReview:true}, checked), true)
})

test('shortlist totals follow the current agreement without quoting a disputed fee', () => {
  const updated = partyPricing(gran, 12, {price:118.75, fee:25})
  assert.match(updated.detail, /\$285 automatic gratuity · \$1,425 before tax \(\$118.75 each\)/)
  assert.doesNotMatch(updated.summary, /114/)
  assert.equal(partyPricing(gran, 12, {unavailable:true}).detail, undefined)
})
