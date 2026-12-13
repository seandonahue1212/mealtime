import test from 'node:test'
import assert from 'node:assert/strict'
import { cartFor } from '../netlify/server/bilt.mjs'
import { sessionForOrder, sessionInfo } from '../netlify/server/checkout.mjs'
import { create, getView, mutate } from '../netlify/server/meal.mjs'
import { checkPolicy } from '../netlify/server/string.mjs'

function dinner(provider) {
  const m = create({
    places:[{id:'gran'}], area:'Tribeca', date:'2099-12-19',
    time:1170, start:1100, end:1200, name:'Test',
  }, 'host')
  mutate(m, 'host', {action:'menu', ok:true})
  const act = (action, options) => cartFor(m, {action, rev:m.rev, count:1, ...options},
    async () => { m.rev++ }, provider)
  return {m, act}
}

test('a lost staging response is recovered by order, then only an explicit browser handoff opens protected checkout', async t => {
  const {m, act} = dinner()
  const gateway = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions'
  const staging = 'https://staging.biltrewards.com'
  const shell = staging + '/checkout/test-session'
  const data = {
    sessionId:'test-session', status:'OPEN', mode:'hosted',
    expiresAt:new Date(Date.now() + 60000).toISOString(),
    amounts:{currency:'USD', subtotalCents:9500},
  }
  const posts = []
  let sessions = [data], shellStatus = 401, orderReads = 0
  for (const key of ['BILT_CLIENT_ID','BILT_CLIENT_SECRET']) {
    const saved = process.env[key]
    process.env[key] = 'test'
    t.after(() => {
      if (saved == null) delete process.env[key]
      else process.env[key] = saved
    })
  }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith(staging + '/realms/')) return Response.json({access_token:'synthetic', expires_in:300})
    if (url === shell) {
      assert.deepEqual(options.headers, {Accept:'text/html'})
      assert.equal(options.redirect, 'manual')
      return new Response('<html>Protected Page</html>', {status:shellStatus, headers:{'content-type':'text/html'}})
    }
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer synthetic')
    if (url === gateway) {
      const order = JSON.parse(options.body)
      assert.equal(options.method, 'POST')
      assert.equal(order.orderId, options.headers['Idempotency-Key'])
      assert.equal(order.lineItems[0].amountCents, 9500)
      assert.equal(order.lineItems[0].integratorSkuId, 'gran-morsi-family-style-v1')
      assert.equal(order.lineItems[0].currency,'USD')
      assert.equal(order.lineItems[0].quantity,1)
      assert.deepEqual(order.metadata,{package:order.lineItems[0].integratorSkuId,
        service:'2099-12-19T19:30',quoteVersion:m.staging.item.quoteVersion,
        quantity:'1',currency:'USD',subtotalCents:'9500'})
      assert.match(order.metadata.quoteVersion,/^[a-f0-9]{64}$/)
      posts.push(order)
      if (posts.length === 1) {
        data.orderId = order.orderId
        throw Error('Lost response')
      }
      return Response.json({data:{...data, launchCode:'test-code'}})
    }
    if (url === gateway + '?orderId=' + data.orderId) {
      orderReads++
      return Response.json({data:{orderId:data.orderId, sessions}})
    }
    assert.equal(url, gateway + '/' + data.sessionId)
    return Response.json({data})
  })
  const browser = () => act('biltCheckout', {stagingAccess:true})
  await assert.rejects(browser(), /Verify the test cart/)
  await assert.rejects(act('biltPrepare'), /Lost response/)
  assert.equal(m.staging.status, 'STARTING')
  assert.deepEqual(await act('biltStatus', {status:'COMPLETED'}), {status:'OPEN', count:1})
  assert.equal(orderReads, 1)
  assert.equal(m.staging.sessionId, data.sessionId)
  assert.equal((await act('biltPrepare')).url, undefined)
  assert.equal((await act('biltCheckout')).url, undefined)
  assert.equal(m.staging.access, 'protected')
  assert.equal(posts.length, 1)
  const opened = await browser()
  assert.equal(opened.url, shell + '#launchCode=test-code')
  assert.equal(opened.status, 'OPEN')
  assert.deepEqual(posts, [posts[0],posts[0]])
  assert.equal(m.staging.access, 'protected')
  assert.doesNotMatch(JSON.stringify(m), /launchCode|test-code|synthetic/)
  assert.doesNotMatch(JSON.stringify(getView(m, 'host')), /test-session|meal-[a-f0-9]{40}/)
  shellStatus = 503
  assert.equal((await browser()).url, undefined)
  assert.equal(m.staging.access, 'unknown')
  assert.equal(posts.length, 2)
  sessions = [data,data]
  await assert.rejects(sessionForOrder(m.staging), /Unexpected checkout sessions/)
  sessions = [{...data, orderId:'wrong'}]
  await assert.rejects(sessionForOrder(m.staging), /Unexpected cart/)
  delete data.mode
  await assert.rejects(sessionInfo(data.sessionId), /Invalid staging session/)
  data.mode = 'hosted'
  data.status = 'COMPLETED'
  assert.equal((await act('biltStatus')).status, 'PROCESSING')
  data.checkoutPaymentId = 'test-payment'
  assert.deepEqual(await act('biltStatus'), {status:'COMPLETED', count:1})
  assert.equal((await act('biltPrepare')).status, 'COMPLETED')
  assert.equal(posts.length, 2)
  assert.equal(m.booked, undefined)
})

test('an expired test cart cannot hand off or silently create a replacement', async () => {
  let status = 'OPEN', creates = 0
  const {m, act} = dinner({
    async checkout() { creates++; return {sessionId:'test-session'} },
    async sessionInfo(sessionId) { return {sessionId, status, amounts:{currency:'USD', subtotalCents:9500}} },
    async hostedAccess() { return 'protected' },
  })
  await act('biltPrepare')
  m.staging.expiresAt = Date.now() - 1000
  await assert.rejects(act('biltCheckout', {stagingAccess:true}), /expired/)
  status = 'EXPIRED'
  assert.deepEqual(await act('biltCheckout', {stagingAccess:true}), {status, count:1})
  assert.equal(creates, 1)
})

test('webhook provisioning changes apply only to fresh orders', async t => {
  const prior = process.env.BILT_WEBHOOK_PUBLIC_KEY
  t.after(() => {
    if (prior == null) delete process.env.BILT_WEBHOOK_PUBLIC_KEY
    else process.env.BILT_WEBHOOK_PUBLIC_KEY = prior
  })
  const data = {sessionId:'test-session', status:'OPEN', amounts:{currency:'USD', subtotalCents:9500}}
  const provider = {
    async checkout() { return {sessionId:data.sessionId} },
    async sessionInfo() { return {...data} },
    async hostedAccess() { return 'available' },
  }
  delete process.env.BILT_WEBHOOK_PUBLIC_KEY
  const api = dinner(provider)
  await api.act('biltPrepare')
  process.env.BILT_WEBHOOK_PUBLIC_KEY = 'fixture'
  const signed = dinner(provider)
  await signed.act('biltPrepare')
  Object.assign(data,{status:'COMPLETED',checkoutPaymentId:'fixture'})
  assert.equal((await api.act('biltStatus')).status,'COMPLETED')
  assert.equal(api.m.staging.webhookVerified,false)
  delete process.env.BILT_WEBHOOK_PUBLIC_KEY
  assert.equal((await signed.act('biltStatus')).status,'PROCESSING')
  assert.equal(signed.m.staging.pendingProof,'event')
})

test('a disputed family style price pauses cart creation and launch while status stays readable', async t => {
  const {m, act} = dinner({
    async checkout() { return {sessionId:'test-session'} },
    async sessionInfo(sessionId) { return {sessionId, status:'OPEN', amounts:{currency:'USD', subtotalCents:9500}} },
    async hostedAccess() { return 'protected' },
  })
  await act('biltPrepare')
  const text = '$120 per person family-style menu. Recommended for parties of 6 or more. Required for parties of 12 or more.'
  t.mock.method(globalThis, 'fetch', async url => url.includes('browser.usestring.ai')
    ? new Response('<p>' + text + '</p>', {headers:{'Content-Type':'text/html', 'String-Page-Status':'200', 'String-Page-Url':m.places[0].url}})
    : Response.json({data:text}))
  assert.equal((await checkPolicy(m.places[0])).status, 'changed')
  await assert.rejects(act('biltPrepare'), /menu price changed/)
  await assert.rejects(act('biltCheckout', {stagingAccess:true}), /menu price changed/)
  assert.deepEqual(await act('biltStatus'), {status:'OPEN', count:1})
})
