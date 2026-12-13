// Test the real HTTP, storage and browser paths with isolated provider doubles.
// No request from this process goes to an external service.
const assert = require('node:assert/strict')
const { mkdtempSync, symlinkSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { chromium } = require('playwright')
const delay = require('node:timers/promises').setTimeout
async function test() {
  const dir = mkdtempSync(join(tmpdir(), 'mealtime-provider-'))
  for (const key of ['web', 'node_modules']) symlinkSync(join(__dirname, '..', key), join(dir, key))
  process.chdir(dir)
  process.once('exit', () => {
    process.chdir(__dirname)
    rmSync(dir, { recursive: true, force: true })
  })
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  Object.assign(process.env, {
    MEAL_LOCAL: '1',
    PORT: '4130',
    BILT_CLIENT_ID: 'dummy',
    BILT_CLIENT_SECRET: 'mock',
    STRING_API_KEY: 'synthetic',
  })
  await import('../netlify/server/bilt.mjs')
  process.env.PORT = String(port)
  const origin = 'http://localhost:' + port
  const requests = []
  let data,
    missing = false,
    writes = 0
  const tool = (name, ...keys) => ({
    name,
    inputSchema: { properties: Object.fromEntries(keys.map((k) => [k, {}])), required: keys },
  })
  global.fetch = async (url, init = {}) => {
    if (url === 'https://browser.usestring.ai/v1/content') return require('./policy-fixture.cjs')(init)
    if (url.endsWith('/token')) return Response.json({ access_token: 'fake', expires_in: 800 })
    if (url === 'https://mcp.bilt.com/mcp') {
      const { method, params } = JSON.parse(init.body)
      const reply = (result) => Response.json({ result })
      if (method === 'initialize') return reply({ protocolVersion: '2025-06-18' })
      if (method === 'notifications/initialized') return reply({})
      if (method === 'tools/list')
        return reply({
          tools: [
            tool('search_restaurants', 'query'),
            tool('get_restaurant_availability', 'restaurant_id', 'date', 'party_size'),
            tool('make_reservation', 'slot_id'),
          ],
        })
      const args = params.arguments
      if (params.name === 'search_restaurants')
        return reply({
          structuredContent: {
            restaurants: [
              { id: 'gran', name: 'Gran Morsi', address: '22 Warren Street, New York, NY' },
              { id: 'pep', name: 'Pepolino', address: '281 W Broadway, New York, NY' },
            ],
          },
        })
      if (params.name !== 'get_restaurant_availability') {
        writes++
        throw Error('Unexpected write')
      }
      requests.push(args)
      const gran = args.restaurant_id === 'gran'
      if (!gran) await delay(200)
      return reply({
        structuredContent: {
          slots: missing && !gran ? [] : [{ slot_id: 's', time: gran ? '19:45' : '19:30' }],
        },
      })
    }
    if (url.startsWith('https://staging.partnerapi.biltrewards.com/')) {
      if (!data && init.method === 'POST')
        data = {
          orderId: JSON.parse(init.body).orderId,
          mode: 'hosted',
          sessionId: 'test-session',
          amounts: { currency: 'USD', subtotalCents: 9500 },
          expiresAt: new Date(Date.now() + 360000).toISOString(),
          status: 'OPEN',
        }
      return Response.json({
        data: { ...data, ...(init.method === 'POST' && { launchCode: 'synthetic' }) },
      })
    }
    if (url.endsWith('/checkout/test-session'))
      return new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })
    throw Error('No external requests')
  }
  await import('../netlify/server/index.mjs')
  const browser = await chromium.launch({ executablePath: process.env.BROWSER })
  try {
    const host = await browser.newContext()
    const guest = await browser.newContext()
    let hostId
    const api = async (action, params = {}, client = host) => {
      const response = await client.request.post(origin + '/api', {
        data: { action, username: hostId, ...params },
      })
      const result = await response.json()
      assert(response.ok(), action + ' ' + result.error)
      return result
    }
    hostId = (await api('signup', { email:'test-host@example.com', password: 'example-password' })).account.username
    await api('profile',{name:'Host'})
    const { id: mid } = await api('create', {
      area: 'Tribeca',
      date: '2099-01-17',
      time: 1170,
      start: 1100,
      end: 1240,
      invite: true,
      places: [{ id: 'gran' }, { id: 'pep' }],
    })
    const { url } = await api('biltStart', { mid })
    const state = new URL(url).searchParams.get('state')
    await host.request.get(origin + '/auth/bilt/callback?code=fake&state=' + encodeURIComponent(state))
    await api('autoCheck', { mid, enabled: true })
    const { code } = await api('link', { mid })
    await api('guestJoin', { mid, code, name: 'Guest', start: 1100, end: 1170 }, guest)
    let m
    for (let i = 0; i < 50; i++) {
      m = await api('read', { mid })
      assert(!m.waiting, 'Premature ask')
      if (m.open.length) break
      await delay(100)
    }
    assert.equal(m.open[0]?.pid, 'pep')
    assert.equal(requests.length, 2)
    assert(requests.every((r) => r.party_size === 2))
    const page = await host.newPage()
    page.setDefaultTimeout(7500)
    await page.route('**/*', (route) => {
      const location = new URL(route.request().url())
      if (location.origin === origin) return route.continue()
      if (location.hostname === 'staging.biltrewards.com')
        return route.fulfill({ contentType: 'text/html', body: '<html>Checkout</html>' })
      return route.abort()
    })
    const tap = (a) =>
      page
        .locator('#app [data-a="' + a + '"]')
        .first()
        .click()
    await page.goto(origin + '/#meal/' + mid)
    await tap('review')
    missing = true
    await tap('previewBooking')
    await page.locator('#app [data-screen=table]').waitFor()
    m = await api('read', { mid })
    assert(m.waiting && !m.open.length)
    const username = (await api('session', {}, guest)).account.username
    const { ask } = await api('read', { mid, username }, guest)
    assert.equal(ask.time, 1185)
    await api('respond', { mid, username, keyReply: ask.key, yes: true }, guest)
    await tap('review')
    await tap('receipt')
    await tap('agree')
    await tap('checkout')
    await tap('prepareCart')
    await tap('launchCart')
    await page.waitForURL('https://staging.biltrewards.com/**')
    await page.close()
    data.status = 'COMPLETED'
    data.checkoutPaymentId = 'payment-fixture'
    const back = await host.newPage()
    back.setDefaultTimeout(7500)
    await back.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(origin + '/')
        ? r.continue()
        : r.abort(),
    )
    await back.goto(origin + '/#meal/' + mid)
    await back.getByText('Test checkout completed').waitFor()
    assert.equal(writes, 0)
    assert.equal((await api('read', { mid })).booked, undefined)
    console.log(
      'Mocked MCP auto recovery, vanished seat, private shift, staging launch, close and verified return passed. No reservation writes.',
    )
  } finally {
    await browser.close()
  }
}
test()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err.message.replace(/[a-f0-9]{32,}/g, '…'))
    process.exit(1)
  })
