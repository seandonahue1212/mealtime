// Run with Playwright installed. No .env, external provider or existing accounts needed.
const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const { once } = require('node:events')
const { mkdtempSync, rmSync, symlinkSync } = require('node:fs')
const { createServer } = require('node:http')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { chromium, webkit } = require('playwright')

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

async function review() {
  const probe = createServer()
  const port = await listen(probe)
  const origin = 'http://localhost:' + port
  const callback = origin + '/auth/whop/callback'
  const sandbox = 'https://sandbox-api.whop.com/oauth/'
  const errors = []
  let tokens = 0
  // Keep the provider on a different site, so the browser exercises the Lax cookie.
  const provider = createServer((req, res) => {
    const params = new URL(req.url, 'http://127.0.0.1').searchParams
    const back = callback + '?state=' + encodeURIComponent(params.get('state'))
    res.setHeader('Content-Type', 'text/html')
    res.end('<meta name="viewport" content="width=device-width"><style>a{display:block;padding:20px}</style>' +
      '<a href="' + back + '&error=access_denied">Cancel</a>' +
      '<a href="' + back + '&code=' + encodeURIComponent(params.get('code_challenge')) + '">Allow</a>')
  })
  const mock = 'http://127.0.0.1:' + await listen(provider)
  await new Promise(resolve => probe.close(resolve))
  Object.assign(process.env, { MEAL_LOCAL: '1', PORT: String(port), WHOP_CLIENT_ID: 'app_test', WHOP_ENV: 'sandbox' })
  // The mock code is the challenge. Only the browser holding its verifier can redeem it.
  global.fetch = async (url, init) => {
    if (url === sandbox + 'token') {
      const grant = JSON.parse(init.body)
      assert.equal(grant.redirect_uri, callback)
      assert.equal(grant.client_id, 'app_test')
      assert.equal(grant.code, createHash('sha256').update(grant.code_verifier).digest('base64url'))
      ++tokens
      return Response.json({ access_token: 'synthetic' })
    }
    assert.equal(url, sandbox + 'userinfo')
    assert.equal(init.headers.Authorization, 'Bearer synthetic')
    return Response.json({ sub: 'user_example', name: 'Sam Diner' })
  }
  const dir = mkdtempSync(join(tmpdir(), 'mealtime-whop-'))
  process.once('exit', () => {
    process.chdir(__dirname)
    rmSync(dir, { recursive: true, force: true })
  })
  for (const path of ['web', 'node_modules']) symlinkSync(join(__dirname, '..', path), join(dir, path))
  process.chdir(dir)
  let browser
  try {
    await import('../netlify/server/index.mjs')
    const engine = process.env.WEBKIT ? webkit : chromium
    browser = await engine.launch({ executablePath: process.env.WEBKIT || process.env.BROWSER })
    const host = await browser.newContext()
    const api = async (action, data) => {
      const response = await host.request.post(origin + '/api', { data: { username: 'host', action, ...data } })
      assert(response.ok(), 'Host action failed: ' + action)
      return response.json()
    }
    await api('signup', { password: randomBytes(18).toString('hex'), name: 'Host' })
    const title = 'Club dinner'
    const plan = { title, area: 'Tribeca', date: '2099-12-19', time: 1170, start: 1110, end: 1230 }
    const { id: mid } = await api('create', { ...plan, invite: true })
    const { code } = await api('link', { mid })
    const invite = origin + '/#join/' + mid + '/' + code
    const meal = origin + '/#meal/' + mid
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(7000)
    page.on('pageerror', error => errors.push(error.name))
    await page.route('**/auth/whop', async route => {
      // Inspect the actual server redirect without ever following it to Whop.
      const response = await route.fetch({ maxRedirects: 0 })
      assert.equal(response.status(), 303)
      const target = new URL(response.headers().location)
      assert.equal(target.origin + target.pathname, sandbox + 'authorize')
      assert.equal(target.searchParams.get('redirect_uri'), callback)
      assert.equal(target.searchParams.get('scope'), 'openid profile')
      assert(!target.href.includes(mid) && !target.href.includes(code))
      // WebKit cannot fulfill an intercepted request with a redirect status.
      await route.fulfill({ status: 200, contentType: 'text/html',
        headers: { 'Set-Cookie': response.headers()['set-cookie'] },
        body: '<script>location.replace(' + JSON.stringify(mock + '/' + target.search) + ')</script>' })
    })
    const app = page.locator('#app')
    const tap = action => app.locator('[data-a="' + action + '"]').first().tap()
    const authorize = async choice => {
      await tap('whop')
      await page.waitForURL(url => url.origin === mock)
      await page.getByRole('link', { name: choice }).tap()
    }
    const atInvite = () => assert(page.url() === invite, 'The original invitation must survive sign-in')
    const cookies = async () => (await page.context().cookies()).map(c => c.name)
    const atTable = async () => {
      await app.locator('[data-screen=table] h1').filter({ hasText: title }).waitFor()
      assert(page.url() === meal, 'A joined meal must reopen without the invitation code')
      assert.equal(await app.locator('.mealart .seat').count(), 2)
    }
    await page.goto(invite)
    await tap('inviteLogin')
    await authorize('Cancel')
    await app.locator('.invite-context').filter({ hasText: title }).waitFor()
    assert.equal(tokens, 0)
    assert.deepEqual(await cookies(), [])
    atInvite()
    await authorize('Allow')
    await app.locator('#reply').waitFor()
    atInvite()
    assert.equal(tokens, 1)
    assert.deepEqual(await cookies(), ['mealSession'])
    assert.equal(await page.evaluate(() => sessionStorage.getItem('whopReturn')), null)
    await page.reload()
    await tap('in')
    await tap('reply')
    await atTable()
    await page.reload()
    await atTable()
    await tap('home')
    await app.locator('.meal-row').filter({ hasText: title }).tap()
    await atTable()
    // A fresh session must find the same seat without needing the original invite.
    await page.context().clearCookies()
    await page.reload()
    await authorize('Allow')
    await atTable()
    assert.equal(tokens, 2)
    const { guests } = await api('read', { mid })
    assert.deepEqual(guests.map(guest => guest.name), ['Host', 'Sam'])
    // Approval requests are saved to the account too. Reload without the invite while waiting.
    const { id } = await api('create', { ...plan, title: 'Small dinner', invite: false })
    const link = await api('link', { mid: id })
    await page.goto(origin + '/#join/' + id + '/' + link.code)
    await app.locator('[data-screen=invitation]').waitFor()
    await tap('in')
    await tap('reply')
    const pending = app.locator('[data-screen=pending]')
    await pending.waitFor()
    assert(page.url() === origin + '/#meal/' + id, 'A pending request must not need the invite code')
    await page.reload()
    await pending.waitFor()
    const { requests } = await api('read', { mid: id })
    assert.deepEqual(requests.map(guest => guest.name), ['Sam'])
    await api('permit', { mid: id, uid: requests[0].id, ok: true })
    await app.locator('[data-screen=table] h1').filter({ hasText: 'Small dinner' }).waitFor()
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'mock Whop cancel, retry, invitation reload, join, reopen and approval passed.')
  } finally {
    await browser?.close()
    provider.close()
  }
}

review().then(() => process.exit(0), err => {
  console.error(err.message.replace(/[\w-]{25,}/g, '…').slice(0, 300))
  process.exit(1)
})
