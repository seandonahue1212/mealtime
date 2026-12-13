import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { advanceRevision, agreeOnTable, allConfirmed, create, finishWalkIn, getView, id, mutate } from '../netlify/server/meal.mjs'
import { planOffer, takeOffer, readReservationDecline } from '../netlify/server/bilt.mjs'
import { automaticBooking } from '../netlify/server/automatic-booking.mjs'
import { purpose, resumeMember } from '../netlify/server/member.mjs'
import { termsVersion } from '../netlify/server/terms.mjs'

const plan = { area:'Tribeca', date:'2099-06-10', time:1170, count:2, start:1155, end:1185,
  name:'Host', places:[{id:'gran'}], invite:true }
const tool = (name,...args) => ({name, purpose:purpose(name),
  inputSchema:{properties:Object.fromEntries(args.map(k => [k,{}])),required:args}})
function group(invite=true) {
  const host = id(), guest = id(), m = create({...plan,invite},host)
  const {code} = mutate(m,host,{action:'link'})
  const reply = (data={}) => ({action:'join',code,name:'Guest',start:1170,end:1170,agreementId:m.agreement.id,...data})
  return {m,host,guest,reply}
}

test('walk-ins require explicit unanimous agreement, including admission, and never generate inventory', () => {
  const {m,host,guest,reply} = group(false)
  const p = m.places[0]
  const request = {...plan,mode:'walk',confirmed:true}
  assert.throws(()=>agreeOnTable(m,{...request,confirmed:false},p))
  agreeOnTable(m,request,p)
  assert.throws(()=>mutate(m,guest,reply({agreementId:undefined})))
  assert.throws(()=>mutate(m,guest,reply({start:1185,end:1200})))
  mutate(m,guest,reply())
  finishWalkIn(m)
  assert(!m.booked)
  mutate(m,host,{action:'permit',uid:getView(m,host).requests[0].id,ok:true})
  finishWalkIn(m)
  assert.equal(m.booked.source,'Walk-in')
  assert.equal(getView(m,guest).booked.pid,p.id)
  assert(!p.times && !p.checked && !m.confirmation && !m.agreement)
  mutate(m,host,{action:'reopen',rev:m.rev,cancelled:true})
  assert(!m.booked && !m.agreement)
})
test('a decline, withdrawal, stale reply, edit or opt-out cannot complete a walk-in', () => {
  const {m,host,guest,reply} = group()
  agreeOnTable(m,{...plan,mode:'walk',confirmed:true},m.places[0])
  const old = reply()
  mutate(m,guest,reply({declined:true}))
  assert(!allConfirmed(m))
  mutate(m,guest,reply())
  mutate(m,guest,reply({action:'reply',declined:true}))
  assert(!allConfirmed(m))
  assert.throws(()=>mutate(m,guest,{action:'stopAgreement',agreementId:m.agreement.id}))
  mutate(m,host,{action:'edit',title:'New plan',area:plan.area,date:plan.date,time:1200})
  assert(!m.agreement)
  assert.throws(()=>mutate(m,id(),old))
  finishWalkIn(m)
  assert(!m.booked)
})

async function setup(t, requestedTime = plan.time, alternatives = []) {
  const {m,host,guest,reply} = group()
  const until = Date.now()+800000, auth={store:id(),token:id()}
  const member = await resumeMember({until,access_token:'test-secret',session:'session',seq:5,
    tools:[tool('search_restaurants','query'),tool('get_restaurant_availability','restaurant_id','party_size','date')],
    booking:tool('make_reservation','slot_id')})
  member.connection = id()
  const account = {key:host,sessions:[{token:auth.token,until,bilt:'ciphertext',biltConnection:member.connection,biltTablesUntil:until}]}
  const db = new Map(), calls=[]
  const current = () => db.get(m.id).data
  const io = {
    key:randomBytes(32).toString('hex'), enabled:()=>true, notify:()=>{},
    read:async key => structuredClone(db.get(key)),
    list:async prefix => [...db.keys()].filter(k=>k.startsWith(prefix)),
    remove:async key=>db.delete(key),
    save:async (key,data,etag) => {
      if (db.get(key)?.etag!==etag) throw Object.assign(Error('race'),{code:'MEAL_CONFLICT'})
      advanceRevision(data)
      const next = id()
      db.set(key,{data:structuredClone(data),etag:next})
      return next
    },
    policy:async()=>({rules:[],version:termsVersion,checkedAt:Date.now()}),
    verify:async()=>({status:'verified'}),
  }
  const response = {slots:[...alternatives, {time:'19:30',slot_id:'live-id',terms:'Indoor dining'}],
    booking:{success:true,confirmation_number:'ok'}}
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    assert.equal(url,'https://mcp.bilt.com/mcp')
    const {name,arguments:args}=JSON.parse(body).params
    calls.push(name)
    let structuredContent
    if(name==='search_restaurants') structuredContent=[{id:'branch',name:'Gran Morsi',address:'22 Warren St, New York'}]
    else if(name==='get_restaurant_availability') {
      assert.deepEqual(args,{restaurant_id:'branch',date:plan.date,party_size:2})
      structuredContent={slots:response.slots}
    } else {
      assert.equal(name,'make_reservation')
      assert(current().reserving && !current().agreement)
      assert.deepEqual(args,{slot_id:'live-id'})
      structuredContent=response.booking
    }
    return Response.json({result:{structuredContent}})
  })
  const worker = automaticBooking(io)
  const place=m.places[0]
  place.termsData=await io.policy()
  const offer = await planOffer(member,auth.token,{...plan,time:requestedTime},place,io.verify)
  assert.deepEqual(offer.terms,['Indoor dining'])
  assert.equal(offer.time,plan.time)
  const request={...plan,time:offer.time,ticket:offer.ticket,mode:'reserve',confirmed:true}
  assert.throws(()=>takeOffer(member,auth.token,m,place,{...request,count:3}))
  await worker.issue(m,auth,member,place,request)
  assert.throws(()=>takeOffer(member,auth.token,m,place,request))
  await io.save(auth.store,account)
  await io.save(m.id,m)
  assert(!JSON.stringify([...db.values()]).includes('test-secret'))
  assert(!JSON.stringify(getView(m,host)).includes(auth.store))
  const join=()=>mutate(current(),guest,reply())
  return {m,io,current,join,calls,worker,response,account:db.get(auth.store).data}
}
test('a cold worker rechecks the exact seat after the last confirmation and locks it once',async t=>{
  const {m,io,current,join,calls,worker}=await setup(t)
  await worker.tick()
  assert.equal(calls.length,2)
  join()
  await Promise.all([automaticBooking(io).tick(),worker.run(m.id)])
  assert.equal(current().booked?.source,'Bilt')
  assert.equal(current().confirmation,'ok')
  assert.equal(current().booked.time,1170)
  assert.equal(calls.filter(n=>n==='make_reservation').length,1)
  assert.equal((await io.list('booking-v1-')).length,0)
})
test('automatic booking finds the closest eligible time and never shifts it after consent', async t => {
  // 19:40 is unavailable for in-app booking. Prefer 19:30 over an equally
  // close 19:50, even when the later table came back first.
  const {current,join,worker,response,calls} = await setup(t,1180,[
    {time:'20:15',slot_id:'later'},
    {time:'19:50',slot_id:'tie'},
    {time:'19:40',slot_id:'card',requires_credit_card:true},
    {time:'19:45',slot_id:'special',policy:'Deposit required'},
  ])
  assert.equal(current().agreement.time,1170)
  assert.ok(!calls.includes('make_reservation'))
  join()
  response.slots = [{time:'19:40',slot_id:'now-available'}]
  await worker.tick()
  assert.ok(!current().booked && !current().agreement)
  assert.ok(!calls.includes('make_reservation'))
})
test('automatic booking prefers the exact time and stays inside the host window', async t => {
  const {current} = await setup(t,1170,[{time:'19:29',slot_id:'nearby'}])
  assert.equal(current().agreement.time,1170)
})
test('automatic booking does not offer a table outside the host window', async t => {
  await assert.rejects(setup(t,1109), /within an hour/)
})
for (const reason of ['sold','terms','payment','expired','disconnected','stopped','changed time']) {
  test('automatic reservation stops without a booking for '+reason,async t=>{
    const {current,join,calls,worker,response,account}=await setup(t)
    join()
    if(reason==='sold') response.slots=[]
    if(reason==='terms') response.slots[0].terms='Outdoor dining'
    if(reason==='payment') response.slots[0].requires_credit_card=true
    if(reason==='expired') current().agreement.until=Date.now()-1
    if(reason==='disconnected') account.sessions=[]
    if(reason==='stopped') delete current().agreement
    if(reason==='changed time') response.slots[0].time='19:45'
    await worker.tick()
    assert(!calls.includes('make_reservation'))
    assert(!current().agreement && !current().booked && !current().reserving)
  })
}
test('a worker stores a private Bilt rejection once and revokes the booking grant', async t => {
  const {io,current,join,calls,worker,response} = await setup(t)
  const original = process.env.MEAL_RECOVERY_KEY
  t.after(() => {
    if (original === undefined) delete process.env.MEAL_RECOVERY_KEY
    else process.env.MEAL_RECOVERY_KEY = original
  })
  process.env.MEAL_RECOVERY_KEY = io.key
  join()
  response.booking = {success:false, error_code:'TABLE_GONE', error:'No longer available'}
  await worker.tick()
  await worker.tick()
  const saved = current()
  assert.equal(calls.filter(n=>n==='make_reservation').length,1)
  assert.equal((await io.list('booking-v1-')).length,0)
  assert.ok(!saved.reserving && !saved.booked)
  assert.doesNotMatch(JSON.stringify(saved), /TABLE_GONE|No longer available/)
  assert.equal(readReservationDecline(saved).code, 'TABLE_GONE')
  assert.equal(readReservationDecline(saved).reason, 'No longer available')
})
test('unknown submission outcome keeps the durable reservation lock across retries',async t=>{
  const {current,join,calls,worker,response}=await setup(t)
  join()
  response.booking={success:true}
  await worker.tick()
  await worker.tick()
  assert(current().reserving && !current().booked && !current().agreement)
  assert.equal(calls.filter(n=>n==='make_reservation').length,1)
})
