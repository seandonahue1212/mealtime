// Run a disposable Mealtime server. The browser and the server cannot call real providers.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const { Server } = require('node:http')
const { once } = require('node:events')
const { mkdtemp, symlink, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { resolve, join } = require('node:path')
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium
const output = process.env.OUT && resolve(process.env.OUT)
const day = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
const calls = [], errors = []
function tool(name, ...required) {
  return { name, inputSchema: { properties: Object.fromEntries(required.map(k => [k, {}])), required } }
}
async function provider(url, request) {
  if (url === 'https://request.usestring.ai/v1/fetch')
    return Response.json({ data: [
      '$95 per person family-style menu',
      'Recommended for parties of 6 or more',
      'Required for parties of 12 or more',
    ].join('\n') })
  if (url === 'https://www.bilt.com/realms/BILT/protocol/openid-connect/token')
    return Response.json({ access_token: 'synthetic-member-token' })
  if (url !== 'https://mcp.bilt.com/mcp') return new Response(null, { status: 404 })
  const { id, method, params } = JSON.parse(request.body)
  const reply = result => Response.json({ jsonrpc: '2.0', id, result })
  if (method === 'initialize') return reply({ protocolVersion: '2025-06-18' })
  if (method === 'notifications/initialized') return new Response(null, { status: 202 })
  if (method === 'tools/list') return reply({ tools: [
    tool('get_bilt_card_transactions', 'start_date', 'end_date'),
    tool('get_offers'),
    tool('get_restaurant_by_name', 'name', 'location_name', 'result_limit'),
    tool('get_reservation_availability', 'merchant_catalog_id', 'party_size', 'start_time', 'end_time'),
    tool('make_reservation', 'platform', 'party_size', 'reservation_time', 'reservation_date',
      'merchant_catalog_id', 'type_id', 'reservation_attribute'),
  ] })
  calls.push(params)
  const data = value => reply({ structuredContent: { success: true, data: value } })
  switch (params.name) {
    case 'get_bilt_card_transactions':
      return data({ transactions: [{ merchant_name: 'Gran Morsi', amount_cents: 555555,
        transaction_category: 'Dining', transaction_date: day(-1) }] })
    case 'get_offers':
      if (calls.length === 1) return data({ offers: [] })
      return data({ offers: [{ merchant_name: 'Pepolino', address: '281 West Broadway, New York',
        benefit_description: 'Example reward', terms: 'Example payment terms',
        is_eligible: true, expiration_date: day(3) }] })
    case 'get_restaurant_by_name':
      return data({ merchants: [{ merchant_catalog_id: 'sample-branch',
        markdown_link: '[Gran Morsi](https://example.org)', address: { street: '22 Warren St', city: 'New York' } }] })
    case 'get_reservation_availability':
      return data({ has_availability: true, platform_info: { open_table: { booking_method: 'api' } },
        available_reservations: [{ time: '7:45 PM', raw_time: '19:45:00', raw_date: day(2),
          platform: 'open_table', type_id: 'dinner', reservation_attributes: ['indoor', 'bar', 'highTop'] }] })
    default:
      errors.push('Unexpected MCP call')
      return reply({ isError: true })
  }
}

async function review(browser, url) {
  const page = await browser.newPage({ viewport: { width: 393, height: 759 }, reducedMotion: 'reduce' })
  const guest = await browser.newPage({ viewport: { width: 375, height: 720 }, isMobile: true, hasTouch: true })
  const writes = []
  for (const p of [page, guest]) {
    p.setDefaultTimeout(8500)
    p.on('pageerror', err => errors.push(err.message))
    await p.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { value: undefined }))
    await p.route('**/*', route => {
      const req = route.request()
      const target = new URL(req.url())
      if (target.origin === 'https://www.bilt.com' && target.pathname.endsWith('/auth')) {
        const state = target.searchParams.get('state')
        const callback = url + '/auth/bilt/callback?code=synthetic&state=' + encodeURIComponent(state)
        return route.fulfill({ contentType: 'text/html',
          body: '<meta http-equiv="refresh" content="0;url=' + callback + '">' })
      }
      if (target.origin !== url) return route.abort()
      if (req.method() === 'POST') {
        writes.push(req.postData())
        if (['biltReserve', 'confirm', 'biltCheckout', 'biltPrepare'].includes(req.postDataJSON()?.action)) {
          errors.push('Unexpected booking or checkout request')
          return route.abort()
        }
      }
      return route.continue()
    })
    const username = p === page ? 'host' : 'guest'
    const res = await p.request.post(url + '/api', {
      data: { action: 'signup', username, name: username, password: 'disposable-test' },
    })
    assert.equal(res.status(), 200)
  }
  const tap = (a, p = page) => p.locator('#app [data-a="' + a + '"]').first().click()
  const shot = async label => {
    if (output) await page.screenshot({ path: join(output, label + '.png') })
  }
  const plate = page.getByRole('button', { name: 'My profile' })
  await page.goto(url)
  await tap('home')
  await page.getByText('Places to try', { exact: true }).waitFor()
  await plate.click()
  await page.locator('#profileForm').waitFor()
  assert.doesNotMatch(await page.locator('#profileForm').innerText(), /Bilt|Import picks/)
  await tap('connection')
  assert.equal(await page.inputValue('[name=biltScope]'), 'tables')
  await tap('connectBilt')
  await page.locator('[data-a=availability]').waitFor()
  assert.match(await page.locator('[data-bilt-sources]').innerText(), /Tables only/)
  assert.deepEqual(calls, [])
  await tap('disconnectBilt')
  await page.selectOption('[name=biltScope]', 'offers')
  await tap('connectBilt')
  await page.locator('[data-screen=explore]').waitFor()
  await plate.click()
  await tap('connection')
  await page.locator('[data-bilt-sources]').filter({ hasText: 'Eligible offers checked' }).waitFor()
  assert.doesNotMatch(await page.locator('[data-bilt-sources]').innerText(), /Dining history/)
  assert.deepEqual(calls.map(c => c.name), ['get_offers'])
  await tap('disconnectBilt')
  await page.evaluate(() => localStorage.setItem('dining:host', 'old preferences'))
  await page.selectOption('[name=biltScope]', 'historyAndOffers')
  await tap('connectBilt')
  await page.locator('[data-screen=explore]').waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /Bilt|Example reward/)
  await tap('home')
  await page.getByText('Picked for you').waitFor()
  assert.deepEqual(calls.map(c => c.name), ['get_offers', 'get_bilt_card_transactions', 'get_offers'])
  assert.ok(await page.evaluate(() => !Object.keys(localStorage).some(k => k.startsWith('dining:'))))
  await page.evaluate(() => document.fonts.ready)
  await shot('personal')
  assert.equal(await page.locator('.pick-card strong').first().innerText(), 'Pepolino')
  const privateText = /example reward|benefit|bilt|555555/i
  assert.doesNotMatch(await page.locator('body').innerText(), privateText)
  await tap('allPicks')
  assert.doesNotMatch(await page.locator('body').innerText(), privateText)
  await page.getByRole('button', { name: /Pepolino/ }).click()
  await page.getByText('Example reward').waitFor()
  await shot('benefit')
  await tap('planPick')
  await page.locator('#chosen-benefit .dining-note').waitFor()
  await page.fill('[name=date]', day(7))
  await page.locator('#chosen-benefit .dining-note').waitFor({ state: 'detached' })
  await page.reload()
  await plate.click()
  await page.locator('#profileForm [name=defaultArea]').fill('SoHo')
  await tap('connection')
  await page.locator('[data-bilt-sources]').filter({ hasText: /Dining history checked.*Eligible offers checked/ }).waitFor()
  await tap('profile')
  assert.equal(await page.inputValue('#profileForm [name=defaultArea]'), 'SoHo')
  await tap('connection')
  await tap('availability')
  await page.fill('#tableQuery [name=date]', day(2))
  await tap('queryBilt')
  await page.getByText('Reserve with Bilt via OpenTable').waitFor()
  await shot('inventory')
  await tap('planTime:1185')
  assert.equal(await page.inputValue('#plan [name=time]'), '19:45')
  assert.equal(await page.inputValue('#plan [name=date]'), day(2))
  await page.locator('#plan [name=invite]').check()
  await tap('saveplan')
  const qr = await page.locator('img[alt="Invitation QR code"]').getAttribute('src')
  await tap('table')
  await guest.goto(new URL(qr, url).searchParams.get('url'))
  await tap('in', guest)
  await guest.fill('[name=end]', '19:45')
  await tap('reply', guest)
  await page.locator('.mealart .seat').nth(1).waitFor()
  await tap('liveTable')
  await tap('review')
  await tap('previewBooking')
  await page.getByRole('button', { name: 'Confirm real reservation' }).waitFor()
  assert.match(await page.locator('#app').innerText(), /Gran Morsi[\s\S]*7:45[\s\S]*OpenTable/)
  assert.deepEqual(await page.locator('#seat option').allTextContents(), ['Choose a seating type', 'Indoor', 'Bar', 'High top'])
  await shot('review')
  const reads = calls.filter(c => c.name === 'get_reservation_availability')
  assert.equal(reads.length, 3)
  assert.ok(reads.every(c => c.arguments.party_size === 2 && c.arguments.merchant_catalog_id === 'sample-branch'))
  assert.equal(calls.filter(c => c.name === 'get_bilt_card_transactions').length, 1)
  await guest.reload()
  await guest.locator('#app .place[data-a="detail:gran"]').waitFor()
  assert.equal(await guest.locator('[data-a=previewBooking],[data-a=reserveNow],[data-private-dining]').count(), 0)
  const meal = { mid: new URL(guest.url()).hash.split('/')[1], username: 'guest' }
  const view = await (await guest.request.post(url + '/api', { data: { ...meal, action: 'read' } })).json()
  assert.equal(view.places[0].source, 'Bilt')
  assert.equal(view.guests.length, 2)
  assert.doesNotMatch(JSON.stringify(view), /555555|sample-branch|ticket|Example reward|synthetic-member-token/)
  const preview = await guest.request.post(url + '/api', {
    data: { ...meal, action: 'biltPreview', pid: 'gran', rev: view.bookingRev, time: 1185 },
  })
  assert.match((await preview.json()).error, /Host only/)
  await page.goto(url + '/#connect-bilt')
  await tap('disconnectBilt')
  await page.locator('[data-a=disconnectBilt]').waitFor({ state: 'detached' })
  await page.reload()
  await tap('home')
  await page.getByText('Places to try', { exact: true }).waitFor()
  assert.ok(writes.every(w => !/visited|benefits|Example reward|555555/.test(w)))
  assert.deepEqual(errors, [])
  console.log(engine.name(), 'synthetic Bilt consent, ranking, benefits, inventory, private review and disconnect passed')
}

async function run() {
  const cwd = process.cwd()
  const dir = await mkdtemp(join(tmpdir(), 'mealtime-member-'))
  let server, browser
  try {
    for (const folder of ['web', 'node_modules'])
      await symlink(resolve(__dirname, '..', folder), join(dir, folder))
    process.chdir(dir)
    process.env.MEAL_LOCAL = '1'
    process.env.PORT = '4130'
    delete process.env.STRING_API_KEY
    global.fetch = provider
    // Keep the production entry point unchanged. Bind only to an unused loopback port.
    const listen = Server.prototype.listen
    Server.prototype.listen = function () {
      Server.prototype.listen = listen
      server = this
      return listen.call(this, 0, '127.0.0.1')
    }
    await import('../netlify/server/index.mjs')
    if (!server.listening) await once(server, 'listening')
    browser = await engine.launch({ executablePath: engine === webkit ? process.env.WEBKIT : process.env.BROWSER })
    await review(browser, 'http://127.0.0.1:' + server.address().port)
  } finally {
    await browser?.close()
    server?.close()
    process.chdir(cwd)
    await rm(dir, { recursive: true, force: true })
  }
}
run().catch(e => {
  console.error(e.message.slice(0, 450), e.stack?.match(/dining-review\.cjs:\d+/)?.[0] || '')
  process.exitCode = 1
})
