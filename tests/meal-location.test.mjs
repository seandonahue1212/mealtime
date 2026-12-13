import test from 'node:test'
import assert from 'node:assert/strict'
import { bookingSummary, lastMealArea, namedArea } from '../web/meal-location.js'

test('meal location uses the booked venue and only includes the area and clock with the restaurant name', () => {
  const meal = { area:'Tribeca', timeZone:'America/New_York', places:[
    { id:'other', name:'Other place' },
    { id:'one', name:'Cafe', lat:40.722, lon:-73.999 },
  ] }
  assert.deepEqual(bookingSummary(meal), {})
  meal.booked = { pid:'one' }
  assert.deepEqual(bookingSummary(meal), { address:'Cafe', diningArea:'SoHo', timeZone:meal.timeZone })
  meal.places[1] = { id:'one', name:'Cafe', area:'Royal Pines, NC' }
  assert.equal(bookingSummary(meal).diningArea, 'Royal Pines, NC')
})

test('only the latest past reservation for this diner supplies a location', () => {
  const now = Date.parse('2026-12-13T01:00Z')
  const meal = { done:true, date:'2026-12-12', time:19*60, area:'Asheville, NC', diningArea:'Royal Pines, NC' }
  const newer = { ...meal, time:19*60+30, diningArea:'SoHo' }
  assert.equal(lastMealArea([
    { ...newer, timeZone:'America/Los_Angeles' }, { ...newer, done:false }, { ...newer, declined:true },
    { ...newer, pending:true }, meal, { ...newer, excluded:true }, { ...newer, invited:true },
    { ...newer, needsReply:true }, { ...newer, time:18*60 },
  ], now), 'Royal Pines, NC')
  assert.equal(lastMealArea([{ ...meal, diningArea:undefined }], now), 'Asheville, NC')
  assert.equal(lastMealArea([{ ...meal, time:20*60 }], now), '')
  for (const label of ['me','Current location','US city','Pinned area']) assert.equal(namedArea(label), '')
})
