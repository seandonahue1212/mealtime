import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Server } from 'node:http'

// Exercise the installed HTTP handlers, persistence, guest handoff, worker
// and status read without listening on a port or connecting to a provider.
test('guest staging checkout reconciles a signed event without a return and ignores replay', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mealtime-checkout-'))
  const root = process.cwd()
  process.chdir(dir)
  t.after(async () => {
    process.chdir(root)
    await rm(dir,{recursive:true,force:true})
  })
  await mkdir('.data')
  const {privateKey,publicKey} = generateKeyPairSync('ed25519')
  process.env.MEAL_LOCAL = '1'
  process.env.PORT = '4130'
  process.env.BILT_CLIENT_ID = 'fixture'
  process.env.BILT_CLIENT_SECRET = 'fixture'
  process.env.BILT_WEBHOOK_PUBLIC_KEY = 'whpk_' +
    publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64')
  delete process.env.STRING_API_KEY
  let handler, tick
  t.mock.method(Server.prototype,'listen',function () {
    handler = this.listeners('request')[0]
    return this
  })
  const interval = setInterval
  t.mock.method(globalThis,'setInterval',(fn,ms,...args) => {
    if (fn.name === 'tick' && ms === 10000) {
      tick = fn
      return {unref(){}}
    }
    return interval(fn,ms,...args)
  })
  const gateway = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions'
  const staging = 'https://staging.biltrewards.com'
  const record = {
    sessionId:randomUUID(), mode:'hosted', status:'OPEN',
    expiresAt:new Date(Date.now()+900000).toISOString(),
    amounts:{currency:'USD',subtotalCents:9500},
  }
  const posts = []
  let lookups = 0
  t.mock.method(globalThis,'fetch',async (url,options) => {
    if (url === staging + '/realms/enterprise-partner/protocol/openid-connect/token')
      return Response.json({access_token:'test-only',expires_in:300})
    if (url === gateway && options.method === 'POST') {
      const request = JSON.parse(options.body)
      posts.push(request)
      record.orderId = request.orderId
      return Response.json({data:{...record,launchCode:'temporary-fixture'}})
    }
    if (url === gateway + '/' + record.sessionId && !options.method) {
      lookups++
      return Response.json({data:record})
    }
    if (url === staging + '/checkout/' + record.sessionId)
      return new Response('<html></html>',{headers:{'Content-Type':'text/html'}})
    assert.fail('Unexpected provider call')
  })
  await import('../netlify/server/index.mjs')
  const {create,mutate,hash,id} = await import('../netlify/server/meal.mjs')
  const meal = create({name:'Fixture',places:[{id:'gran'}],area:'Tribeca',time:1170,start:1100,end:1200,
    date:'2099-01-05'},'host')
  mutate(meal,'host',{action:'slots',date:meal.date,count:1,pid:'gran',times:[1170]})
  mutate(meal,'host',{action:'menu',ok:true})
  const username='fixture', token=id()
  const account = {username,key:'host',sessions:[{token:hash(token),until:Date.now()+900000}]}
  await writeFile('.data/account-'+hash(username),JSON.stringify(account))
  await writeFile('.data/'+meal.id,JSON.stringify(meal))
  const saved = async () => JSON.parse(await readFile('.data/'+meal.id,'utf8'))
  async function request(url,body,headers={}) {
    const req = Object.assign(Readable.from(body ? [body.subarray(0,15),body.subarray(15)] : []),{
      url,method:body?'POST':'GET',headers,socket:{remoteAddress:'127.0.0.1'},
    })
    const res = {status:200,headers:{},setHeader(k,v){this.headers[k]=v},
      writeHead(code,headers){this.status=code;Object.assign(this.headers,headers);return this},
      end(body){this.body=body}}
    await handler(req,res)
    return res
  }
  async function api(action,rev) {
    const result = await request('/api',Buffer.from(JSON.stringify({action,mid:meal.id,username,rev,count:1})),
      {'content-type':'application/json',cookie:'mealSession='+hash(username)+'.'+token})
    assert.equal(result.status,200,result.body)
    return JSON.parse(result.body)
  }
  const prepared = await api('biltPrepare',meal.rev)
  const launched = await api('biltCheckout',prepared.meal.bookingRev)
  assert.equal(launched.cart.url,staging+'/checkout/'+record.sessionId+'#launchCode=temporary-fixture')
  assert.equal(posts[0].integratorCustomerId,'mealtime_guest')
  assert.deepEqual(posts[0],posts[1])
  assert.equal(posts[0].metadata.subtotalCents,'9500')
  assert.equal(posts[0].metadata.currency,'USD')
  assert.equal((await request('/auth/bilt/result?status=COMPLETED&payment=forged')).headers.Location,'/#bilt-result')
  assert.equal((await api('biltStatus')).cart.status,'OPEN')
  record.status='COMPLETED'
  record.checkoutPaymentId=randomUUID()
  const waiting = await api('biltStatus')
  assert.equal(waiting.cart.status,'PROCESSING')
  assert.equal(waiting.meal.checkout.pendingProof,'event')
  const event = {type:'checkout.session.completed',timestamp:new Date().toISOString(),data:{
    sessionId:record.sessionId, orderId:record.orderId, status:'COMPLETED',
    checkoutPaymentId:record.checkoutPaymentId, metadata:posts[0].metadata, integratorCustomerId:'mealtime_guest',
    allocation:{amountCents:9000,biltCashCents:null,merchantSettledCents:null,pointsAmount:null,
      credits:[{creditId:'test',amountCents:500}]},
  }}
  const send = async (changes={},delay=0,alter=false) => {
    const raw = Buffer.from(JSON.stringify({...event,data:{...event.data,...changes}}))
    const id='msg_'+'e'.repeat(64), stamp=String(Math.floor(Date.now()/1000)-delay)
    const signature=sign(null,Buffer.concat([Buffer.from(id+'.'+stamp+'.'),raw]),privateKey).toString('base64')
    return (await request('/webhooks/bilt',alter?Buffer.concat([raw,Buffer.from(' ')]):raw,
      {'webhook-id':id,'webhook-timestamp':stamp,'webhook-signature':'v1a,'+signature})).status
  }
  assert.equal(await send({},0,true),400)
  assert.equal(await send({},301),400)
  assert.equal(await send({allocation:{amountCents:123}}),409)
  assert.equal(await send({metadata:{...posts[0].metadata,currency:'EUR'}}),409)
  assert.equal(await send({metadata:{...posts[0].metadata,quoteVersion:'stale'}}),409)
  assert.equal(await send({sessionId:randomUUID()}),409)
  assert.equal(await send({checkoutPaymentId:randomUUID()}),409)
  assert.equal((await saved()).staging.notice,undefined)
  const prior = lookups
  assert.equal(await send(),204)
  const accepted = await saved()
  assert.equal(accepted.staging.pendingProof,'session')
  assert.equal(await send(),204)
  assert.equal((await saved()).rev,accepted.rev)
  assert.equal(prior,lookups)
  await tick()
  const complete = await saved()
  assert.equal(complete.staging.status,'COMPLETED')
  assert.equal(complete.staging.webhookVerified,true)
  assert.equal(complete.staging.events.length,1)
  assert.equal(complete.booked,undefined)
  assert.equal(complete.rev,accepted.rev+1)
  assert.equal(await send(),204)
  await tick()
  assert.equal(lookups,prior+1)
  assert.equal((await saved()).rev,complete.rev)
  assert.equal(posts.length,2)
  const view = await api('read')
  assert.equal(view.checkout.webhookVerified,true)
  assert.equal(view.checkout.status,'COMPLETED')
  for(const field of [record.orderId,record.sessionId,record.checkoutPaymentId,'temporary-fixture'])
    assert.equal(JSON.stringify(view).includes(field),false)
})
