import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { resumeMember, snapshot } from '../netlify/server/member.mjs'
import { groupContribution, loadContributions, memberDining, checkMemberDining, exploreOrder } from '../netlify/server/dining-order.mjs'
import { create, getView, match, mutate, venues, hash } from '../netlify/server/meal.mjs'
import { biltConfig, cartFor, memberState } from '../netlify/server/bilt.mjs'
import { checkoutRecovery, signedCheckout, acceptCheckout } from '../netlify/server/checkout-recovery.mjs'
import { verifySession } from '../netlify/server/checkout.mjs'

const history = 'get_bilt_card_transactions'
const tools = [
  { name:history, inputSchema:{properties:{start_date:{},end_date:{}}} },
  { name:'get_offers', inputSchema:{properties:{}} },
]
const purchase = {
  merchant_name:'Pepolino', merchant_address:'281 W Broadway, New York', amount_cents:5257,
  transaction_category:'Dining', status:'POSTED', transaction_date:new Date(Date.now() - 86400000).toISOString(),
}
const benefit = {
  merchant_name:'Pepolino', merchant_address:'281 W Broadway, New York', is_active:true,
  is_eligible:true, is_redeemed:false, requires_activation:false, expiration_date:'2099-12-31',
  benefit_description:'Private offer',
}
function customer(transactions,offers) {
  const calls=[]
  return {
    tools, calls, until:Date.now()+300000,
    async read(name,args) {
      calls.push({name,args})
      if (name === history) return transactions ? {data:{transactions}} : {success:false,error_code:'CARD_NOT_FOUND'}
      return [{data:{offers}}]
    },
  }
}
const plan = { area:'Tribeca', time:1170, start:1100, end:1220, date:'2099-01-03', invite:true, name:'Host' }

test('member matches are exact, consent-bound and independent of mock identities',async () => {
  assert.equal(exploreOrder(venues,undefined,''),undefined)
  const noCard = customer(null,[benefit])
  assert.equal(await memberDining(noCard,venues),undefined)
  assert.equal(noCard.calls.length,1)
  for (const invalid of [
    {minimum_spend_cents:1000},{payment_method:'card'},{requires_activation:true},
    {terms:'Only with the linked card'},{is_active:false},{is_redeemed:true},
    {merchant_address:'281 W Broadway, Boston'},{expiration_date:'2019-01-01'},
  ]) assert.equal(await memberDining(customer([], [{...benefit,...invalid}]),venues),undefined)
  const member = customer([purchase],[benefit])
  const profile = await memberDining(member,venues)
  assert.deepEqual(profile.branches,['pep'])
  assert.equal(profile.benefits.length,1)
  assert.deepEqual(member.calls.map(c=>c.name),[history,'get_offers'])
  const {start_date,end_date}=member.calls[0].args
  assert.equal(Date.parse(end_date)-Date.parse(start_date),90*86400000)
  assert.equal(exploreOrder(venues,profile,'').order.Tribeca.length,6)
  assert.doesNotMatch(JSON.stringify(profile),/5257|Private offer|amount_cents/)
  assert.equal(exploreOrder(venues,profile,'',profile.until),undefined)
  for (const invalid of [{status:'PENDING'},{merchant_address:''},{transaction_date:null}])
    assert.equal(await memberDining(customer([{...purchase,...invalid}],[]),venues),undefined)
})

test('only current diner contributions break ties, with in-app preference ahead and manual choice last',async () => {
  const meal = create({...plan,places:venues.slice(0,2)},'host')
  mutate(meal,'guest',{...plan,action:'join',name:'Guest',...mutate(meal,'host',{action:'link'})})
  for (const p of meal.places) {
    mutate(meal,'host',{action:'slots',times:[1170],date:plan.date,count:2,pid:p.id})
    if (p.id === 'gran') Object.assign(p,{source:'Bilt',routes:{1170:{method:'api'}}})
    else p.source = 'String'
  }
  const profile = await memberDining(customer([purchase],[benefit]),venues)
  const key = hash('guest')
  meal.diningRefs = {[key]:{store:'private',until:profile.until}}
  const row = {until:profile.until,bilt:'encrypted', biltGroup:groupContribution(meal,key,profile)}
  const read = async () => ({data:{sessions:[row]}})
  const winner = () => match(meal).open[0].pid
  assert.equal(winner(),'gran')
  await loadContributions(meal,read)
  assert.equal(winner(),'pep')
  for (const person of ['guest','host']) {
    const view = getView(meal,person)
    assert.equal(view.open[0].pid,'pep')
    assert.doesNotMatch(JSON.stringify(view),/diningRefs|Private offer|signals|encrypted|5257/)
  }
  await loadContributions(meal,read,profile.until)
  assert.equal(winner(),'gran')
  await loadContributions(meal,read)
  mutate(meal,'host',{action:'preferBilt',enabled:true})
  assert.equal(winner(),'gran')
  mutate(meal,'host',{action:'propose',pid:'pep',time:1170,rev:meal.rev})
  assert.equal(winner(),'pep')
  delete meal.proposal
  mutate(meal,'host',{action:'preferBilt',enabled:false})
  assert.equal(winner(),'pep')
  delete row.biltGroup
  await loadContributions(meal,read)
  assert.equal(winner(),'gran')
})

test('pairing reveals only check expiry and cooldown, and access stops at a configured cutoff',t => {
  const now = Date.now()
  const paired = memberState('phone',{sessions:[{token:'laptop',bilt:'private',until:now+900000,
    biltTablesUntil:now+15000,biltRetryAt:now+3000}]})
  assert.equal(paired.pairedUntil, now+15000)
  assert.equal(paired.pairedRetryAt,now+3000)
  assert.equal(paired.connected,false)
  assert.equal(paired.booking,false)
  assert.doesNotMatch(JSON.stringify(paired),/private|laptop/)
  const old = process.env.BILT_MCP_UNTIL
  t.after(()=>{ if(old) process.env.BILT_MCP_UNTIL = old; else delete process.env.BILT_MCP_UNTIL })
  process.env.BILT_MCP_UNTIL = new Date(now-1).toISOString()
  assert.equal(biltConfig.member,false)
})

test('HTTP and MCP retry deadlines block calls, even after a cold start',async t => {
  let now = Date.now(), requests = 0
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'fetch',async () => ++requests === 1
    ? new Response('',{status:429,headers:{'Retry-After':'11'}})
    : Response.json({result:{isError:true,content:[{type:'text',text:'[RATE_LIMITED] retry_after_seconds: 23'}]}}))
  const member = await resumeMember({access_token:'fake',tools,until:now+900000})
  await assert.rejects(member.read(history,{}),/11 seconds/)
  const resumed = await resumeMember(snapshot(member))
  now += 8000
  await assert.rejects(resumed.read(history,{}),/3 seconds/)
  assert.equal(requests,1)
  now += 3000
  await assert.rejects(resumed.read(history,{}),/23 seconds/)
  assert.equal(resumed.retryAt,now+23000)
})

function eventFixture() {
  const {privateKey,publicKey} = generateKeyPairSync('ed25519')
  const key = 'whpk_' + publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64')
  const order = 'meal-' + 'a'.repeat(40)
  const data = {orderId:order,sessionId:'session-01',status:'COMPLETED',checkoutPaymentId:'transaction'}
  const raw = Buffer.from(JSON.stringify({type:'checkout.session.completed',data}))
  const id = 'msg_' + 'b'.repeat(64),time = Math.floor(Date.now()/1000)
  const bytes = Buffer.concat([Buffer.from(id+'.'+time+'.'),raw])
  const headers = {'webhook-timestamp':String(time),'webhook-id':id,
    'webhook-signature':'v1a,bad v1a,'+sign(null,bytes,privateKey).toString('base64')}
  return {key,headers,raw,data,order}
}

test('checkout verifies raw Ed25519 deliveries and ignores duplicate or reordered completion',() => {
  const {key,headers,raw,data,order} = eventFixture()
  assert.equal(signedCheckout(headers,Buffer.concat([raw,Buffer.from(' ')]),key),undefined)
  assert.equal(signedCheckout(headers,raw,key,Date.now()+301000),undefined)
  assert.equal(signedCheckout(headers,raw,''),undefined)
  const event = signedCheckout(headers,raw,key)
  const cart = {order,sessionId:data.sessionId}
  assert.equal(acceptCheckout(cart,event),true)
  assert.equal(acceptCheckout(cart,event),false)
  assert.throws(()=>acceptCheckout(cart,{...event,id:'other',sessionId:'other'}))
  assert.ok(acceptCheckout(cart,{...event,id:'refund',refund:'FULL',status:'REVERSED'}))
  assert.equal(acceptCheckout(cart,{...event,id:'late'}),false)
  assert.equal(cart.notice.status,'REVERSED')
  const amounts = {subtotalCents:9500,currency:'USD'}
  assert.equal(verifySession({...data,amounts,paymentStatus:'AUTHORIZED'},{...cart,count:1}),'AUTHORIZED')
})

test('lost browser return reconciles via server GET and signed event, including subsequent refund',async () => {
  const {key,headers,raw,data,order} = eventFixture()
  const meal = create({...plan,places:[venues[0]]},'host')
  const store = new Map()
  let now = Date.now(), reads = 0, writes = 0
  const record = {...data,status:'OPEN',checkoutPaymentId:undefined,amounts:{currency:'USD',subtotalCents:9500}}
  const provider = {
    async sessionInfo() { reads++; return record },
    async checkout(){ writes++; throw Error('No checkout expected') },
  }
  meal.staging = {order,sessionId:data.sessionId,status:'OPEN',count:1,handedOff:true}
  store.set(meal.id,meal)
  const jobs = checkoutRecovery({now:()=>now,provider,notify(){},queued:(_,fn)=>fn(),
    read:async k=>store.has(k)?{data:structuredClone(store.get(k))}:null,
    save:async (k,v)=>store.set(k,structuredClone(v))})
  await jobs.track(meal)
  const event = signedCheckout(headers,raw,key)
  await jobs.receive(event)
  await jobs.receive(event)
  await jobs.tick()
  const cart = () => store.get(meal.id).staging
  assert.equal(cart().events.length,1)
  assert.equal(cart().status,'PROCESSING')
  Object.assign(record,data)
  now += 61000
  await jobs.tick()
  assert.equal(cart().status,'COMPLETED')
  assert.equal(cart().webhookVerified,true)
  assert.equal(store.get(meal.id).booked,undefined)
  await jobs.receive({...event,id:'refund',refund:'FULL',status:'REVERSED'})
  record.status='REVERSED'
  await jobs.tick()
  assert.equal(cart().status,'REVERSED')
  assert.equal(reads,3)
  assert.equal(writes,0)
  await assert.rejects(cartFor(store.get(meal.id),{action:'biltStatus'},async()=>{},
    {sessionInfo:async()=>({...record,status:'COMPLETED'})}),/reversal/)
})

test('simultaneous and restarted workers use a durable lease and never re-poll an expired order',async () => {
  const {order,data} = eventFixture()
  const meal = create({...plan,places:[venues[0]]},'host')
  meal.staging = {order,sessionId:data.sessionId,status:'OPEN',count:1}
  const store = new Map([[meal.id,{data:meal,etag:1}]])
  let now = Date.now(), requests = 0
  const jobs = () => checkoutRecovery({
    now:()=>now,queued:(_,fn)=>fn(), notify(){},
    read:async key=>structuredClone(store.get(key)),
    save:async(key,value,etag)=>{
      if (store.get(key)?.etag !== etag) throw Error('Competing update')
      const next = (etag || 0)+1
      store.set(key,{data:structuredClone(value),etag:next})
      return next
    },
    provider:{async sessionInfo() {
      requests++
      return {...data,status:'EXPIRED',checkoutPaymentId:null,amounts:{subtotalCents:9500,currency:'USD'}}
    }},
  })
  const a = jobs(), b = jobs()
  await a.track(meal)
  await b.track(meal)
  now += 60000
  await Promise.all([a.tick(),b.tick()])
  assert.equal(requests,1)
  const after = jobs()
  await after.track(meal)
  now += 86400000
  await Promise.all([a.tick(),b.tick(),after.tick()])
  assert.equal(requests,1)
  assert.equal(store.get(meal.id).data.staging.status,'EXPIRED')
})

test('a one-time private check reports only source outcomes and never caches matches',async () => {
  const privateProfile = {branches:['prior']}
  const member = {...customer([purchase],[benefit]), dining:privateProfile}
  assert.deepEqual(await checkMemberDining(member,venues),{history:'matched',offers:'matched'})
  assert.equal(member.dining,privateProfile)
  assert.deepEqual(member.calls.map(c=>c.name),[history,'get_offers'])
  const unrelated = {...purchase,merchant_name:'Other Restaurant'}
  assert.deepEqual(await checkMemberDining(customer([unrelated],[]),venues),{history:'returned',offers:'empty'})
  assert.deepEqual(await checkMemberDining(customer([],[]),venues),{history:'empty',offers:'empty'})
  assert.deepEqual(await checkMemberDining(customer(null,[]),venues),{history:'noCard',offers:'skipped'})
  assert.deepEqual(await checkMemberDining(customer([{}],[]),venues),{history:'unrecognized',offers:'skipped'})
  const unsupported = customer([],[])
  unsupported.tools = []
  assert.deepEqual(await checkMemberDining(unsupported,venues),{history:'unavailable',offers:'skipped'})
  assert.equal(unsupported.calls.length,0)
})

test('provider tool errors are redacted without confusing missing cards with empty history',async t => {
  const member = await resumeMember({access_token:'dummy',tools,until:Date.now()+120000})
  const mock = t.mock.method(globalThis,'fetch',async()=>Response.json({result:{
    isError:true,content:[{type:'text',text:'[CARD_NOT_FOUND] private message'}],
  }}))
  assert.deepEqual(await checkMemberDining(member,venues),{history:'noCard',offers:'skipped'})
  assert.equal(mock.mock.callCount(),1)
})

test('a matched private check sends no history to discovery, ranking, logs or the saved session',async t => {
  const requests = [], logs = []
  for (const level of ['log','warn','error','info','debug'])
    t.mock.method(console,level,(...args)=>logs.push(args))
  t.mock.method(globalThis,'fetch',async (url,{body}) => {
    const call = JSON.parse(body)
    requests.push({url,call})
    const data = call.params.name === history ? {transactions:[purchase]} : {offers:[benefit]}
    return Response.json({result:{structuredContent:{data}}})
  })
  const member = await resumeMember({access_token:'dummy',tools,until:Date.now()+120000})
  assert.equal(exploreOrder(venues,member.dining,''),undefined)
  assert.equal(requests.length,0)
  const report = await checkMemberDining(member,venues)
  assert.deepEqual(report,{history:'matched',offers:'matched'})
  assert.deepEqual(requests.map(r=>r.call.params.name),[history,'get_offers'])
  assert.ok(requests.every(r=>r.url === 'https://mcp.bilt.com/mcp'))
  assert.equal(exploreOrder(venues,member.dining,''),undefined)
  assert.doesNotMatch(JSON.stringify({requests,logs,report,session:snapshot(member)}),
    /Private offer|Pepolino|merchant_address|amount_cents|transaction_category|281 W Broadway/)
})
