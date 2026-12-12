import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { begin, identify, whopConfig } from '../netlify/server/whop.mjs'
import { accountStore, whopSignIn } from '../netlify/server/accounts.mjs'

const config = whopConfig({ WHOP_CLIENT_ID: 'app_test', WHOP_ENV: 'production' })
test('Whop login uses a browser-bound PKCE verifier and requests profile only', async () => {
  assert.equal(whopConfig({}), undefined)
  const { url, cookie } = begin(config)
  const u = new URL(url)
  assert.equal(u.origin, 'https://api.whop.com')
  assert.equal(u.searchParams.get('scope'), 'openid profile')
  assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:4130/auth/whop/callback')
  assert.match(cookie, /HttpOnly; SameSite=Lax; Max-Age=600/)
  const query = new URLSearchParams({ code: 'test', state: u.searchParams.get('state') })
  let calls = 0
  const send = async (url, init) => {
    calls++
    if (url.endsWith('/token')) {
      const body = JSON.parse(init.body)
      assert.equal(
        createHash('sha256').update(body.code_verifier).digest('base64url'),
        u.searchParams.get('code_challenge'),
      )
      assert.equal(body.client_secret, undefined)
      return Response.json({ access_token: 'private' })
    }
    assert.equal(init.headers.Authorization, 'Bearer private')
    return Response.json({ sub: 'user_example', name: 'Sam Diner' })
  }
  await assert.rejects(identify(config, query, begin(config).cookie, send))
  await assert.rejects(identify(config, query, '', send))
  assert.equal(calls, 0)
  const user = await identify(config, query, cookie, send)
  assert.equal(user.name, 'Sam')
  assert.match(user.username, /^whop~[a-f0-9]{24}$/)
  assert.throws(() => accountStore({ action: 'signup', username: user.username }))
  const first = whopSignIn(user)
  first.account.profile.name = 'Pat'
  const second = whopSignIn(user, first.account)
  assert.equal(second.account.key, first.account.key)
  assert.equal(second.account.profile.name, 'Pat')
  assert.notEqual(second.token, first.token)
  assert.doesNotMatch(JSON.stringify(second.account), /user_example|private/)
})
test('Sandbox identity is separate from production and errors never create accounts', async () => {
  const sandbox = whopConfig({ WHOP_CLIENT_ID: 'app_test' }, true)
  const { cookie, url } = begin(sandbox)
  assert.match(cookie, /; Secure/)
  assert.equal(new URL(url).origin, 'https://sandbox-api.whop.com')
  const params = new URLSearchParams({ state: new URL(url).searchParams.get('state'), code: 'test' })
  await assert.rejects(
    identify(sandbox, params, cookie, async () =>
      Response.json({ access_token: 'test', sub: 'unknown' }),
    ),
  )
  params.set('error', 'access_denied')
  let sent = false
  await assert.rejects(
    identify(sandbox, params, cookie, async () => {
      sent = true
    }),
  )
  assert.equal(sent, false)
})
