import test from 'node:test'
import assert from 'node:assert/strict'
import { create, getView } from '../netlify/server/meal.mjs'
import { beginCheck, finishCheck, gather, settleLostCheck } from '../netlify/server/recovery.mjs'
import { publicTimes, stringLookup } from '../netlify/server/string-tables.mjs'

const plan = { date:'2099-12-18', count:1, time:1140, start:1080, end:1200, area:'Tribeca', name:'Private host' }
const dinner = () => create({...plan, places:[{id:'gran'}]}, 'host')
const slug = 'gran-morsi-new-york'
const url = 'https://www.opentable.com/r/' + slug
const schema = { '@type':'Restaurant', name:'Gran Morsi', acceptsReservations:url,
  address:{streetAddress:'22 Warren Street',addressLocality:'New York',addressRegion:'NY',addressCountry:'US'} }
const slot = time => `<a role="button" aria-label="Reserve table at Gran Morsi at ${time} on December 18, for a party of 1">${time}</a>`
const html = `<script type="application/ld+json">${JSON.stringify(schema)}</script>
  <div data-test="bookable-cta-container">
    <div id="restaurantProfileDtpDayPicker-label">Dec 18, 2099</div>
    <select id="restaurantProfileDtpPartySizePicker"><option value="1" selected>1 person</option></select>
    <div data-test="time-slots">${slot('6:30 PM')}${slot('7:00 PM')}${slot('7:00 PM')}${slot('2:00 PM')}
      <div aria-disabled="true">${slot('7:30 PM')}</div>
    </div>
  </div>`

test('only matching, enabled seats for this branch, date and party count', () => {
  const read = raw => publicTimes(raw, slug, dinner().places[0], plan, {start:1020,end:1260})
  assert.deepEqual(read(html), [1140,1110])
  for (const [from,to] of [['22 Warren','24 Warren'], ['New York','Jersey City'], ['Dec 18, 2099','Dec 18, 2098'],
    ['value="1"','value="2"'], ['party of 1','party of 2'], ['December 18','December 19'],
    ['Reserve table','Join waitlist'], ['time-slots','suggestions'], [slug,'other-branch']])
    assert.deepEqual(read(html.replaceAll(from,to)), [], from)
})

test('a host without Bilt checks via String and cannot reuse previous booking routes', async t => {
  const meal = dinner()
  Object.assign(meal.places[0], {source:'Bilt', biltId:'old', routes:{1140:{method:'api'}}})
  const requests = []
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    requests.push([endpoint,JSON.parse(options.body)])
    return requests.length === 1 ? Response.json({results:[{url:url+'?private=ignored'}]}) : new Response(html)
  })
  const job = beginCheck(meal, meal.rev, null, false, {publicTables:true})
  const results = await gather(job, meal, null, stringLookup, async () => undefined)
  assert.ok(finishCheck(meal, job, results))
  assert.deepEqual(requests, [
    ['https://request.usestring.ai/v1/search',{query:'site:opentable.com/r/ Gran Morsi restaurant New York',engine:'duckduckgo'}],
    ['https://request.usestring.ai/v1/fetch',{url:url+'?dateTime=2099-12-18T19%3A00%3A00&covers=1',format:'raw',executeJS:true}],
  ])
  const view = getView(meal,'host')
  assert.equal(view.open[0].time,1140)
  assert.equal(view.places[0].source,'String')
  assert.equal(view.places[0].routes,undefined)
  assert.equal(meal.places[0].biltId,undefined)
  meal.places[0].checked -= 301000
  assert.equal(getView(meal,'host').statuses.gran,'unknown')
})

test('a lost public lookup never resumes through the member connection', () => {
  const meal = dinner()
  const job = beginCheck(meal, meal.rev, null, false, {publicTables:true})
  meal.rechecking.until = Date.now()-1
  assert.doesNotMatch(getView(meal,'host').checkError, /Bilt/)
  assert.throws(() => beginCheck(meal, meal.rev, null, false, {resume:job.id}))
  assert.ok(settleLostCheck(meal, job.id))
})
