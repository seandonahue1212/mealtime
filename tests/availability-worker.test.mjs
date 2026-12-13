import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { availabilityWorker, grantPrefix } from '../netlify/server/availability-worker.mjs'
import { advanceRevision, bookingRevision, create, getView, id, mutate } from '../netlify/server/meal.mjs'
import { purpose, resumeMember, snapshot } from '../netlify/server/member.mjs'
import { beginCheck } from '../netlify/server/recovery.mjs'
import { config } from '../netlify/functions/recover-dinner.mjs'

const tool = (name, ...args) => ({ name, purpose:purpose(name),
  inputSchema:{ properties:Object.fromEntries(args.map(k=>[k,{}])), required:args } })
async function setup() {
  const host=id(), auth={ store:'account-'+id(), token:id(), vaultKey:randomBytes(32) }
  const m = create({ area:'Tribeca', date:'2099-06-10', time:1185, start:1100, end:1300,
    name:'Pat', places:[{id:'gran'}], invite:true },host)
  const until = Date.now()+900000
  const customer = await resumeMember({
    until, session:'mock-handle', access_token:'mock-bearer', seq:8, booking:tool('make_reservation','slot_id'),
    tools:[tool('search_restaurants','query'),tool('get_restaurant_availability','restaurant_id','date','party_size'),
      tool('get_bilt_card_transactions'),tool('get_offers'),tool('make_reservation')],
  })
  customer.connection = id()
  customer.dining = { history:'mock-profile' }
  const account = { key:host, sessions:[{ token:auth.token, until:until+86400000, bilt:'mock-ciphertext',
    biltConnection:customer.connection, biltTablesUntil:until }] }
  const objects = new Map(), notifications=[]
  const io = {
    key:randomBytes(32).toString('hex'),
    async read(k) {return structuredClone(objects.get(k))},
    async save(k,data,etag,action) {
      if (objects.get(k)?.etag!==etag) throw Object.assign(Error('conflict'),{code:'MEAL_CONFLICT'})
      advanceRevision(data,action)
      objects.set(k,{data:structuredClone(data),etag:id()})
    },
    async remove(k){assert(k.startsWith(grantPrefix)); objects.delete(k)},
    async list(prefix){return [...objects.keys()].filter(k=>k.startsWith(prefix))},
    queued:(_,fn)=>fn(),
    notify:(m,announce)=>{if(announce) notifications.push(m.rev)},
    policy:async()=>({rules:[],checkedAt:Date.now()}),
  }
  mutate(m,host,{action:'autoCheck',enabled:true})
  await availabilityWorker(io).issue(m,auth,account,customer)
  const guest=id(), {code}=mutate(m,host,{action:'link'})
  mutate(m,guest,{action:'join',name:'Diner',code,start:1150,end:1200})
  await io.save(m.id,m)
  await io.save(auth.store,account)
  const key = grantPrefix + m.autoGrant
  return { io, objects, key, notifications, auth, customer, guest, host,
    meal:objects.get(m.id).data, account:objects.get(auth.store).data,
    current:()=>objects.get(m.id).data }
}
function transport(t,onCall=()=>{}) {
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,{body,headers})=>{
    assert.equal(url,'https://mcp.bilt.com/mcp')
    assert.equal(headers.Authorization,'Bearer mock-bearer')
    const {method,params} = JSON.parse(body)
    assert.equal(method,'tools/call')
    const {name,arguments:args}=params
    calls.push(name)
    onCall(name)
    if (name==='search_restaurants') assert.equal(args.query,'Gran Morsi')
    else {
      assert.equal(name,'get_restaurant_availability')
      assert.deepEqual(args,{restaurant_id:'branch',date:'2099-06-10',party_size:2})
    }
    const structuredContent=name==='search_restaurants' ?
      {restaurants:[{id:'branch',name:'Gran Morsi',address:'22 Warren Street, New York, NY'}]} :
      {slots:[{time:'7:45 pm',slot_id:'slot1'}]}
    return Response.json({result:{structuredContent}})
  })
  return calls
}
test('scheduled cold restart runs one read-only availability job after total server loss',async t=>{
  assert.equal(config.schedule,'* * * * *')
  const {io,meal,current,guest,host,notifications,objects,key,auth}=await setup()
  const calls=transport(t)
  const old = beginCheck(meal,bookingRevision(meal),null,true)
  meal.rechecking.until=Date.now()-1
  assert.equal(getView(meal,host).autoUntil, meal.autoUntil)
  assert.match(getView(meal,host).checkError, /Automatic retry pending/)
  assert.equal(getView(meal,guest).autoUntil, undefined)
  const serialized=JSON.stringify([objects.get(key),meal])
  for(const secret of ['mock-bearer','mock-handle','mock-profile',auth.store,auth.token,auth.vaultKey.toString('hex')])
    assert(!serialized.includes(secret))
  assert(!JSON.stringify(getView(meal,host)).includes(meal.autoGrant))
  await Promise.all([availabilityWorker(io).tick(),availabilityWorker(io).tick()])
  const result=current()
  assert.deepEqual(calls,['search_restaurants','get_restaurant_availability'])
  assert.deepEqual(getView(result,host).proposal,{pid:'gran',time:1185})
  assert.deepEqual(getView(result,guest).proposal,getView(result,host).proposal)
  assert(!JSON.stringify(getView(result,guest)).includes(old.id))
  assert.equal(result.checkResult.retries,1)
  assert.equal(notifications.length,1)
  await availabilityWorker(io).tick()
  assert.equal(calls.length,2)
})
test('no booking, account history, arbitrary tool or credential snapshot crosses the worker boundary',async t=>{
  const {io}=await setup()
  const calls=transport(t)
  let client
  await availabilityWorker({...io,find:async worker=>{client=worker}}).tick()
  assert(!client.reserve && !client.booking && !client.dining && !snapshot(client))
  assert.deepEqual(client.tools.map(t=>t.purpose),['search','availability'])
  for (const name of ['make_reservation','get_bilt_card_transactions','get_offers','anything'])
    await assert.rejects(client.read(name,{}),/Availability only/)
  assert.deepEqual(calls,[])
})
test('withdrawal, expired session, disconnect, changed connection and changed host prevent all access',async t=>{
  const calls=transport(t)
  for(const revoke of [
    r=>{r.meal.autoCheck=false},
    r=>{delete r.meal.autoGrant},
    r=>{r.account.sessions=[]},
    r=>{r.account.sessions[0].until=0},
    r=>{delete r.account.sessions[0].bilt},
    r=>{r.account.sessions[0].biltConnection=id()},
    r=>{r.account.sessions[0].biltTablesUntil+=100000},
    r=>{r.account.key=id()},
    r=>{r.meal.reserving={at:Date.now()}},
    r=>{r.meal.booked={pid:'gran',time:1185}},
    r=>{r.io.enabled=()=>false},
    r=>{r.account.sessions[0].biltRetryAt=Date.now()+60000},
  ]) {
    const r=await setup()
    revoke(r)
    await availabilityWorker(r.io).tick()
    assert(!r.current().checkResult)
    assert.deepEqual(calls,[])
  }
})
test('cryptographic binding prevents a copied or changed ciphertext from authorizing another meal',async t=>{
  const {io,meal,objects,key}=await setup()
  const calls=transport(t)
  const ref=id()
  objects.set(grantPrefix+ref,structuredClone(objects.get(key)))
  meal.autoGrant=ref
  await assert.rejects(availabilityWorker(io).run(ref))
  meal.autoGrant=key.slice(grantPrefix.length)
  const record=objects.get(key)
  record.data.box=record.data.box.slice(0,-8)+'AAAAAAAA'
  await assert.rejects(availabilityWorker(io).run(meal.autoGrant))
  assert.deepEqual(calls,[])
})
test('the original TTL retires the encrypted grant even if no host returns',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {io,key,objects,current}=await setup()
  const calls=transport(t)
  t.mock.timers.tick(900001)
  await availabilityWorker(io).tick()
  assert(!objects.has(key))
  assert(!current().autoGrant && !current().autoCheck)
  assert.match(current().checkError,/Reconnect/)
  assert.deepEqual(calls,[])
})
test('a disconnect between search and inventory suppresses the next call and invalidates the worker',async t=>{
  const {io,key,objects,current,account}=await setup()
  const calls=transport(t,()=>{delete account.sessions[0].bilt})
  await availabilityWorker(io).tick()
  assert.deepEqual(calls,['search_restaurants'])
  assert(!objects.has(key))
  assert(!current().autoCheck && !current().rechecking && !current().places[0].checked)
})
test('background 429 keeps the original expiry and shares the provider cooldown',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {io,objects,key,current,auth,meal}=await setup()
  const expiry=meal.autoUntil
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{
    calls++
    return new Response('',{status:429,headers:{'Retry-After':'92'}})
  })
  const before = Date.now()
  await availabilityWorker(io).tick()
  assert.equal(calls,1)
  assert(objects.get(auth.store).data.sessions[0].biltRetryAt>=before+92000)
  assert.equal(objects.get(key).data.expires,expiry)
  assert(current().recoverNeeded)
  await availabilityWorker(io).tick()
  assert.equal(calls,1)
  t.mock.timers.tick(92001)
  await availabilityWorker(io).tick()
  assert.equal(calls,2)
  assert(!current().recoverNeeded)
  t.mock.timers.tick(92001)
  await availabilityWorker(io).tick()
  assert.equal(calls,2)
})
test('a pending manual job is never claimed by the scheduled worker',async t=>{
  const {io,meal}=await setup()
  const calls=transport(t)
  const job=beginCheck(meal,bookingRevision(meal),'gran')
  meal.rechecking.until=0
  await availabilityWorker(io).tick()
  assert.equal(meal.rechecking.id,job.id)
  assert.deepEqual(calls,[])
})
