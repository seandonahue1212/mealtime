import test from 'node:test'
import assert from 'node:assert/strict'
import { create, getView, mutate } from '../netlify/server/meal.mjs'
import { beginCheck, finishCheck, gather, settleLostCheck } from '../netlify/server/recovery.mjs'
import { publicInventory, publicTimes } from '../netlify/server/string-tables.mjs'
import { previewBooking, reviewablePlace, sealTables, stageTables, applyDraftTables } from '../netlify/server/bilt.mjs'
import { termsVersion } from '../netlify/server/terms.mjs'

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
  const results = await gather(job, meal, null, undefined, async () => undefined)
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

function memberFor(place, inventory) {
  const tool = (purpose, name, ...fields) => ({purpose, name, inputSchema:{
    properties:Object.fromEntries(fields.map(key => [key,{}])), required:fields,
  }})
  return {
    tools:[tool('search','get_restaurant_by_name','name'),
      tool('availability','get_reservation_availability','merchant_catalog_id','start_time','end_time','party_size')],
    async read(name,args,signal) {
      if (name === 'get_restaurant_by_name')
        return {merchants:[{merchant_catalog_id:'catalog', name:place.name, address:place.address}]}
      return inventory(signal)
    },
  }
}
async function checkMeal(meal, member) {
  const job = beginCheck(meal, meal.rev, null, false, {publicTables:true})
  const results = await gather(job, meal, member, undefined,
    async () => ({version:termsVersion, checkedAt:Date.now(), rules:[]}))
  assert.ok(finishCheck(meal,job,results))
  return getView(meal,'host')
}
const pending = signal => new Promise((_,reject) =>
  signal.addEventListener('abort', () => reject(signal.reason), {once:true}))

const warning = 'Unfortunately, your party is too small to make an online reservation at Gran Morsi . We recommend contacting the restaurant directly.'
const restricted = html.replace(/<div data-test="time-slots">[\s\S]+/, `<div data-test="time-slots"><span>${warning}</span></div></div>`)
test('a party restriction must be visible in the exact restaurant, date and party widget', () => {
  const read = raw => publicInventory(raw,slug,dinner().places[0],plan,{start:1020,end:1260})
  assert.deepEqual(read(restricted),{times:[],partySizeIssue:'small'})
  assert.equal(read(restricted.replace('too small','too large')).partySizeIssue,'large')
  for (const text of [restricted.replace('Dec 18','Dec 19'), restricted.replace('22 Warren','23 Warren'),
    restricted.replace('value="1"','value="2"'),restricted.replace('<span>','<span hidden>'),
    restricted.replace('reservation at Gran Morsi','reservation at Other'),
    restricted.replace(warning,'') + '<p>'+warning+'</p>'])
    assert.deepEqual(read(text),{times:[]})
})

test('a size restriction carries through preload and a normal check, but a verified seat wins', async t => {
  t.mock.method(globalThis,'fetch',async endpoint => endpoint.endsWith('/search')
    ? Response.json({results:[{url}]}) : new Response(restricted))
  const meal = dinner()
  const view = await checkMeal(meal,memberFor(meal.places[0],()=>({slots:[]})))
  assert.equal(view.statuses.gran,'contact')
  assert.equal(view.places[0].partySizeIssue,'small')
  assert.equal(view.progress.failed,0)
  assert.equal(view.open.length,0)
  const draft = dinner(), auth = {store:'test',vaultKey:Buffer.alloc(32)}
  draft.draftCount = 1
  const saved = {...meal.places[0],pid:'gran',date:plan.date}
  const ticket = sealTables(auth,{...plan,timeZone:draft.timeZone},draft.places[0],saved)
  assert.ok(stageTables(auth,{},draft,ticket))
  assert.equal(getView(draft,'host').places[0].partySizeIssue,'small')
  const member = memberFor(meal.places[0],()=>({slots:['19:00']}))
  member.booking = {name:'make_reservation'}
  const next = await checkMeal(meal,member)
  assert.equal(next.open[0].time,1140)
  assert.equal(next.places[0].partySizeIssue,undefined)
  assert.equal(next.places[0].contactRequired,undefined)
})

test('an older failed Nobu check explains the solo limit without changing the party', () => {
  const meal = create({...plan,invite:true,places:[{id:'nobu'}]},'host')
  meal.places[0].checkFailed = true
  const view = getView(meal,'host')
  assert.equal(view.guests.length,1)
  assert.equal(view.statuses.nobu,'contact')
  assert.equal(view.places[0].partySizeIssue,'small')
  const {code} = mutate(meal,'host',{action:'link'})
  mutate(meal,'friend',{action:'join',code,name:'Friend',start:1080,end:1200})
  assert.equal(getView(meal,'host').places[0].partySizeIssue,undefined)
})

test('Pepolino can win through an in-app Bilt seat while the public search is still pending', {timeout:2000}, async t => {
  const meal = create({...plan,places:[{id:'pep'}]}, 'host')
  meal.places[0].checkFailed = true
  let publicSignal
  t.mock.method(globalThis,'fetch',(_, {signal}) => {
    publicSignal = signal
    return pending(signal)
  })
  const resy = 'https://resy.com/venues/test'
  const member = memberFor(meal.places[0], () => ({
    platform_info:{resy:{booking_method:'api', booking_url:resy},sevenrooms:{booking_method:'redirect'}},
    available_reservations:[
      {time:'7:00 PM', raw_time:'19:00:00', raw_date:plan.date, platform:'resy',slot_id:'test'},
      {time:'7:15 PM', raw_time:'19:15:00', raw_date:plan.date, platform:'sevenrooms',booking_url:'https://sevenrooms.com/test'},
    ],
  }))
  member.booking = {name:'make_reservation',inputSchema:{properties:{slot_id:{}},required:['slot_id']}}
  const view = await checkMeal(meal,member)
  assert.ok(publicSignal.aborted)
  assert.equal(view.places[0].checkFailed,undefined)
  assert.equal(view.places[0].source,'Bilt')
  assert.deepEqual(view.places[0].routes[1140], {method:'api',platform:'Resy'})
  assert.deepEqual(view.open.map(s=>s.time),[1140])
  assert.equal(JSON.stringify(view).includes(resy), false)
  const request = {pid:'pep', time:1140, rev:view.bookingRev}
  assert.throws(() => reviewablePlace(meal, request, 'String'))
  const preview = await previewBooking(member,'test',meal,request,async()=>({status:'verified'}))
  assert.ok(preview.ticket)
  assert.equal(preview.url,undefined)
})

test('a faster public seating cancels the Bilt read and rechecks only the selected time', {timeout:2000}, async t => {
  const meal = dinner()
  let biltSignal
  const member = memberFor(meal.places[0], signal => {
    biltSignal = signal
    return pending(signal)
  })
  t.mock.method(globalThis,'fetch',async endpoint => endpoint.endsWith('/search')
    ? Response.json({results:[{url:url+'?discard=1'}]}) : new Response(html))
  const view = await checkMeal(meal,member)
  assert.ok(biltSignal.aborted)
  assert.equal(view.places[0].source,'String')
  assert.equal(view.places[0].routes,undefined)
  const request = {pid:'gran',time:1110,rev:view.bookingRev}
  assert.ok(reviewablePlace(meal, request, 'String'))
  assert.throws(() => reviewablePlace(meal, {...request,time:1111}, 'String'))
  await assert.rejects(previewBooking(member,'test',meal,request),/latest table/)
  meal.places[0].checked -= 301000
  assert.throws(() => reviewablePlace(meal, request, 'String'))
})

test('empty, conflicting, contact-only, paused or failed Bilt results still allow a public match', async t => {
  t.mock.method(globalThis,'fetch',async endpoint => endpoint.endsWith('/search')
    ? Response.json({results:[{url}]}) : new Response(html))
  for (const slots of [[], ['20:45'], ['19:00'], null, 'paused']) {
    const meal = dinner()
    let calls = 0
    const member = memberFor(meal.places[0], () => {
      calls++
      if (!slots) throw Error('Unavailable')
      return {slots}
    })
    if (slots === 'paused') member.retryAt = Date.now()+60000
    const view = await checkMeal(meal,member)
    assert.equal(calls, slots === 'paused' ? 0 : 1)
    assert.equal(view.places[0].source,'String')
    assert.equal(view.open[0].time,1140)
  }
})

test('a single shortlist can use Bilt for Pepolino and String for Gran Morsi', {timeout:2000}, async t => {
  const meal = create({...plan, places:[{id:'pep'},{id:'gran'}]}, 'host')
  const member = memberFor(meal.places[0], () => ({slots:[{time:'19:00',slot_id:'s'}]}))
  member.booking = {name:'make_reservation'}
  t.mock.method(globalThis,'fetch',async (endpoint, {body,signal}) => {
    if (JSON.parse(body).query?.includes('Pepolino')) return pending(signal)
    return endpoint.endsWith('/search') ? Response.json({results:[{url}]}) : new Response(html)
  })
  const view = await checkMeal(meal,member)
  assert.equal(view.progress.checked,2)
  assert.equal(view.places.find(p=>p.id==='pep').routes[1140].method,'api')
  assert.equal(view.places.find(p=>p.id==='gran').source,'String')
  assert.equal(meal.booked,undefined)
})

test('when neither returns a shared seat, distinguish no tables, conflicts and failures', async t => {
  t.mock.method(globalThis,'fetch',async () => Response.json({results:[]}))
  for (const [result,status] of [[{slots:[]},'sold'],[{slots:['20:45']},'conflict'],[{},'unknown']]) {
    const meal = dinner()
    const view = await checkMeal(meal,memberFor(meal.places[0], () => result))
    assert.equal(view.statuses.gran,status)
    assert.equal(view.progress.failed,Number(status === 'unknown'))
  }
})

test('a lost public lookup never resumes through the member connection', () => {
  const meal = dinner()
  const job = beginCheck(meal, meal.rev, null, false, {publicTables:true})
  meal.rechecking.until = Date.now()-1
  assert.doesNotMatch(getView(meal,'host').checkError, /Bilt/)
  assert.throws(() => beginCheck(meal, meal.rev, null, false, {resume:job.id}))
  assert.ok(settleLostCheck(meal, job.id))
})

test('draft results remain private until the planned number of diners actually joins', () => {
  const meal = dinner()
  meal.invite = true
  meal.draftCount = 2
  const auth = {store:'account',vaultKey:Buffer.alloc(32)}
  const row = {biltConnection:'current',biltTablesUntil:Date.now()+60000}
  const data = {date:plan.date,count:2,times:[1140],checked:Date.now(),restaurant:'private-id',routes:{1140:{method:'api'}}}
  const ticket = sealTables(auth,{date:meal.date,time:meal.time,timeZone:meal.timeZone,count:2},meal.places[0],data,'current')
  assert.ok(!ticket.includes('private-id'))
  assert.ok(!stageTables({...auth,vaultKey:Buffer.alloc(32,1)},row,meal,ticket))
  assert.ok(!stageTables(auth,row,meal,ticket.slice(5)))
  assert.ok(!stageTables(auth,{},meal,ticket))
  for (const change of [{draftCount:1},{time:1130},{date:'2099-12-19'},{plan:2},{places:[]},{checkResult:{}}])
    assert.ok(!stageTables(auth,row,{...meal,...change},ticket))
  assert.ok(stageTables(auth,row,meal,ticket))
  assert.equal(getView(meal,'host').open.length,0)
  assert.doesNotMatch(JSON.stringify(getView(meal,'host')), /private-id|draftTables/)
  const {code} = mutate(meal,'host',{action:'link'})
  mutate(meal,'friend',{action:'join',code,start:1080,end:1200,name:'Friend'})
  applyDraftTables(meal)
  assert.equal(getView(meal,'host').open[0].time,1140)
  assert.doesNotMatch(JSON.stringify(getView(meal,'friend')), /private-id|draftTables/)
  assert.ok(!stageTables(auth,row,meal,ticket))
})

test('late public preload can fill a solo plan once, without overwriting a later check', () => {
  const auth = {store:'account',vaultKey:Buffer.alloc(32)}
  const meal = dinner()
  meal.draftCount = 1
  const issue = age => sealTables(auth,{date:meal.date,time:meal.time,timeZone:meal.timeZone,count:1},meal.places[0],
    {date:meal.date,count:1,times:[1140],checked:Date.now()-age,source:'String'})
  assert.ok(!stageTables(auth,{},meal,issue(121000)))
  assert.ok(stageTables(auth,{},meal,issue(0)))
  assert.equal(getView(meal,'host').open[0].time,1140)
  assert.ok(!stageTables(auth,{},meal,issue(0)))
})
