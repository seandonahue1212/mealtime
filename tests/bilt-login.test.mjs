import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readBiltReturn } from '../web/bilt-login.js'
import { authorize, finishProfileLogin, finishLogin, disconnectBilt, memberState } from '../netlify/server/bilt.mjs'
import { start, startForOrigin, callbackOrigin } from '../netlify/server/member.mjs'

test('the companion only returns to the registered Mealtime origin for each flow', () => {
  for (const origin of ['http://localhost:4130','http://localhost:4131','https://mealtime-nyc.netlify.app']) {
    const {state,url} = startForOrigin(origin)
    assert.equal(callbackOrigin(state),origin)
    assert.equal(new URL(url).searchParams.get('redirect_uri'),'http://localhost:45454/callback')
  }
  assert.equal(callbackOrigin(startForOrigin('http://localhost:9999').state),undefined)
  assert.equal(callbackOrigin(start('local.9999.').state),undefined)
  assert.equal(callbackOrigin(start('local.4131.example.').state),undefined)
  assert.equal(callbackOrigin(start('site.').state),undefined)
  assert.equal(callbackOrigin(start().state),undefined)
})

test('the clipboard parser only returns the current loopback state and code', () => {
  const {state, url} = startForOrigin('https://mealtime-nyc.netlify.app')
  const base = 'http://localhost:45454/callback'
  const query = '?state=' + state + '&session_state=private&code=abc.1-2_3'
  for (const address of [base + query, base.slice(7) + query])
    assert.deepEqual(readBiltReturn(address,url), {state,authorizationCode:'abc.1-2_3'})
  for (const address of ['just text', 'https://other.example/' + query, base + '/' + query,
    base + query + '&state=' + state, base + query + '&code=extra', base + query + '#fragment',
    base + '?state=' + state, base + query.replace(state,'old'), base + '?code=value'])
    assert.equal(readBiltReturn(address,url), undefined)
  assert.deepEqual(readBiltReturn(base + query + '&error=access_denied',url), {denied:true})
})

test('profile sign-in requires the issuing session and its one-time PKCE exchange', async t => {
  const token = 'one'
  t.after(() => disconnectBilt(token))
  const auth = new URL(authorize(token,'').url).searchParams
  const state = auth.get('state')
  let exchanges = 0
  t.mock.method(globalThis,'fetch',async (url, req) => {
    if (url.endsWith('/token')) {
      exchanges++
      assert.equal(req.body.get('code'), 'correct')
      assert.equal(req.body.get('redirect_uri'), auth.get('redirect_uri'))
      const challenge = createHash('sha256').update(req.body.get('code_verifier')).digest('base64url')
      assert.equal(challenge, auth.get('code_challenge'))
      return Response.json({access_token:'synthetic'})
    }
    const {method} = JSON.parse(req.body)
    assert.ok(['initialize','notifications/initialized','tools/list'].includes(method))
    return Response.json({result: method === 'tools/list' ? {tools:[]} : {protocolVersion:'2025-06-18'}})
  })
  await assert.rejects(finishProfileLogin('other',state,'correct'))
  await assert.rejects(finishProfileLogin(token,'wrong','correct'))
  await assert.rejects(finishProfileLogin(token,state,'https://invalid'))
  assert.equal(exchanges,0)
  assert.equal(await finishProfileLogin(token,state,'correct'), '/#bilt-connected/')
  assert.equal(memberState(token).connected,true)
  assert.equal(memberState(token).dining,false)
  await assert.rejects(finishProfileLogin(token,state,'correct'))
  assert.equal(exchanges,1)
})

test('cancelled, superseded, expired and meal authorizations cannot finish a profile login', async t => {
  const token = 'test'
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  t.after(() => disconnectBilt(token))
  const login = (mid='') => new URL(authorize(token,mid).url).searchParams.get('state')
  const old = login(), state = login()
  await assert.rejects(finishProfileLogin(token,old,null))
  await finishProfileLogin(token,state,null)
  assert.equal(await finishLogin(token,new URLSearchParams({state,code:'old'})), '/#bilt-error')
  await assert.rejects(finishProfileLogin(token,login('a'.repeat(40)),'code'))
  const expired = login()
  now += 600001
  await assert.rejects(finishProfileLogin(token,expired,'code'))
  assert.equal(memberState(token).connected,false)
})
