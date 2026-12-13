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
  if (url === 'https://browser.usestring.ai/v1/content') return require('./policy-fixture.cjs')(request)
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
      return data({ transactions: [{ merchant_name: 'Gran Morsi', merchant_address:'22 Warren St, New York', status:'posted', amount_cents: 555555,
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
  const writes = [], ids = {}
  for (const p of [page, guest]) {
    p.setDefaultTimeout(8500)
    p.on('pageerror', err => errors.push(err.message))
    await p.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { value: undefined }))
    await p.route('**/*', route => {
      const req = route.request()
      const target = new URL(req.url())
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
      data: { action: 'signup', email:username+'@example.com', password: 'disposable-test' },
    })
    assert.equal(res.status(), 200)
    ids[username] = (await res.json()).account.username
  }
  const tap = (a, p = page) => p.locator('#app [data-a="' + a + '"]').first().click()
  const shot = async label => {
    if (output) await page.screenshot({ path: join(output, label + '.png') })
  }
  const plate = page.getByRole('button', { name: 'My profile' })
  const hidden = /dining history|card activity|eligible offers|personalized|your bilt benefit|matching benefit|you’ve dined|picked for you|synthetic dining|break a tie/i
  const checkFeed = async (p, expected) => {
    await p.locator('#app .venue-row').first().waitFor()
    const rows = await p.locator('#app .venue-row img').evaluateAll(nodes =>
      nodes.slice(0, 6).map(img => img.getAttribute('src')))
    const photos = expected?.map(id => 'venue-' + id.replace(/^featured-/, '').replace(/^nyc-/, 'ny') + '.webp')
    if (expected) assert.deepEqual(rows, photos)
    else assert.equal(rows.length, 6)
    assert.doesNotMatch(await p.locator('#app').innerText(), hidden)
  }
  const session = async p => {
    const res = await p.request.post(url+'/api', { data: { action:'session', feed:true } })
    const data = await res.json()
    assert.doesNotMatch(JSON.stringify(data), /amount_cents|merchant_name|visited|branches|benefits|synthetic dining/i)
    return data.feed?.order.Tribeca
  }
  await page.addInitScript(id => localStorage.setItem('dining:' + id, 'old preferences'), ids.host)
  const before = await session(page)
  assert.equal(before, undefined)
  await page.goto(url)
  await checkFeed(page, before)
  // Allow the background menu previews to settle before tearing down the page in WebKit.
  await page.waitForLoadState('networkidle')
  await page.reload()
  await checkFeed(page, before)
  assert.ok(await page.evaluate(() => !Object.keys(localStorage).some(k => k.startsWith('dining:'))))
  await shot('explore')
  await guest.goto(url)
  await checkFeed(guest, await session(guest))
  await tap('home')
  await page.getByText('Places to try', { exact: true }).waitFor()
  await tap('allPicks')
  await page.getByRole('button', { name: /Pepolino/ }).click()
  await page.getByRole('heading', { name: 'Pepolino' }).waitFor()
  assert.doesNotMatch(await page.locator('#app').innerText(), hidden)
  await page.waitForLoadState('networkidle')
  await page.reload()
  await plate.click()
  await page.locator('#profileForm [name=defaultArea]').fill('SoHo')
  const connect = page.getByRole('button', {name:'Connect Bilt',exact:true})
  assert.equal(await connect.getAttribute('type'), 'button')
  assert.equal(await page.locator('#profileForm .bilt-profile + [data-a=profileSave]').count(), 1)
  await connect.click()
  await page.getByText(/Find a table that fits your group/).waitFor()
  assert.doesNotMatch(await page.locator('dialog').innerText(), /companion|npm run|laptop|account management access|new tab|copy its full address/i)
  await page.getByRole('button',{name:'Cancel'}).click()
  assert.equal(await page.inputValue('#profileForm [name=defaultArea]'), 'SoHo')
  await page.waitForFunction(() => !document.querySelector('dialog'))
  assert.ok(!writes.some(w => JSON.parse(w).action === 'biltFinish'))
  await tap('profileSave')
  await plate.click()
  assert.equal(await page.inputValue('#profileForm [name=defaultArea]'), 'SoHo')
  await page.goto(url + '/#bilt-error')
  await page.getByRole('alert').filter({hasText:'Bilt didn’t connect'}).waitFor()
  await page.goto(url + '/#connect-bilt')
  await page.waitForFunction(() => !location.hash)
  await connect.scrollIntoViewIfNeeded()
  await shot('profile-bilt')
  const signIn = async (p, relay = false) => {
    await p.context().route('https://www.bilt.com/**', r => r.fulfill({ contentType:'text/html',body:'Bilt fixture' }))
    await p.getByRole('button',{name:'Connect Bilt',exact:true}).click()
    const link = p.getByRole('link',{name:'Continue to Bilt'})
    const auth = new URL(await link.getAttribute('href'))
    assert.equal(auth.origin,'https://www.bilt.com')
    assert.ok(auth.searchParams.get('state').startsWith('local.4131.'))
    assert.equal(auth.searchParams.get('code_challenge_method'),'S256')
    if (p === page) await shot('connect')
    const [tab] = await Promise.all([p.context().waitForEvent('page'),link.click()])
    const query = '?code=synthetic&state=' + auth.searchParams.get('state')
    if (relay) {
      await tab.route('**/*', r => new URL(r.request().url()).origin === url ? r.continue() : r.abort())
      await tab.goto(url + '/auth/bilt/callback' + query)
      await tab.getByText('Bilt connected', {exact:true}).waitFor()
      await tab.close()
      await p.bringToFront()
      await p.getByText('Bilt connected', {exact:true}).waitFor()
      return
    }
    await tab.close()
    const field = p.getByLabel('Return address')
    await field.fill('unrelated clipboard contents')
    await p.getByText(/Copy the entire address/).waitFor()
    assert.equal(await field.inputValue(),'')
    if (p === page) await shot('return')
    const address = auth.searchParams.get('redirect_uri') + query
    if (p === page) await field.fill(address)
    else {
      await p.evaluate(address => Object.defineProperty(navigator, 'clipboard', {value:{readText:async () => address}}),address)
      await p.getByRole('button',{name:'Paste and connect'}).click()
    }
    await p.getByText('Bilt connected', {exact:true}).waitFor()
  }
  await signIn(page)
  assert.equal(writes.filter(w => JSON.parse(w).action === 'biltFinish').length, 1)
  assert.ok(writes.every(w => !w.includes('unrelated clipboard contents')))
  const welcome = page.locator('#app [data-screen=biltConnected]')
  const title = welcome.getByRole('heading', {name:'Bilt connected'})
  const find = welcome.getByRole('button', {name:'Find a table with Bilt'})
  assert.equal(await welcome.locator('button').count(),2)
  assert.equal(await welcome.locator('[data-nav=back]').count(),1)
  assert.doesNotMatch(await welcome.innerText(), /preferences|until|revoke|live table checks/i)
  for (const [width,height] of [[320,568],[1280,900],[393,759]]) {
    await page.setViewportSize({width,height})
    const heading = await title.boundingBox()
    const button = await find.boundingBox()
    assert.ok(Math.abs(heading.x + heading.width / 2 - width / 2) < 2)
    assert.ok(heading.y + heading.height / 2 < height / 2 && heading.y > height / 3)
    assert.ok(Math.abs(button.y - heading.y - heading.height - 22) < 2)
    await shot('connected-' + width)
  }
  const welcomeY = (await title.boundingBox()).y
  await find.click()
  await checkFeed(page)
  assert.equal(await page.evaluate(() => scrollY),0)
  assert.equal(await page.locator('.back-layer').count(),0)
  await shot('connected-explore')
  await plate.click()
  await page.locator('#profileForm').waitFor()
  assert.equal(await page.locator('#profileForm [data-a=connection]').count(), 0)
  await page.getByRole('button',{name:'Manage Bilt'}).click()
  const manage = page.locator('#app [data-screen=manageBilt]')
  const revoke = manage.getByRole('button',{name:'Revoke access',exact:true})
  await revoke.waitFor()
  assert.equal(await manage.locator('button').count(),3)
  assert.equal((await manage.getByRole('heading',{name:'Bilt connected'}).boundingBox()).y,welcomeY)
  const box = await revoke.boundingBox()
  assert.ok(Math.abs(box.y + box.height - (page.viewportSize().height - 18)) < 1)
  const style = await revoke.evaluate(button => {
    const face = getComputedStyle(button,'::before')
    return [getComputedStyle(button).color,face.backgroundColor,face.boxShadow]
  })
  assert.equal(style[0],'rgb(191, 35, 59)')
  assert.equal(style[1],'rgb(255, 255, 255)')
  assert.ok(style[2].includes(style[0]))
  await shot('manage-bilt')
  await manage.getByRole('button',{name:'Find a table with Bilt'}).click()
  await checkFeed(page)
  // The standalone availability search is reached from a guest's meal details.
  const fixture = async (p, action, data) => {
    const username = p === page ? ids.host : ids.guest
    const res = await p.request.post(url + '/api', {data:{action, username, ...data}})
    assert.equal(res.status(), 200, action)
    return res.json()
  }
  const {id: dinner} = await fixture(guest, 'create', {
    title:'Dinner', area:'Tribeca', date:day(3), time:1170, start:1110, end:1200, invite:true, places:[],
  })
  const {code} = await fixture(guest, 'link', {mid:dinner})
  await fixture(page, 'join', {mid:dinner, code, start:1110, end:1200})
  const openPreferences = async () => {
    await page.goto(url + '/#meal/' + dinner)
    await tap('options')
    await tap('connection')
  }
  await openPreferences()
  await page.locator('[data-a=availability]').waitFor()
  assert.deepEqual(calls, [])
  await tap('availability')
  await page.fill('#tableQuery [name=date]', day(2))
  await page.selectOption('#tableQuery [name=pid]', 'odeon')
  await page.fill('#tableQuery [name=count]', '7')
  assert.equal(await page.inputValue('#tableQuery [name=count]'), '6')
  await page.selectOption('#tableQuery [name=pid]', 'gran')
  await page.fill('#tableQuery [name=count]', '2')
  for (const [pid,count] of [['gran',0],['gran',1.5],['gran',21],['odeon',7]]) {
    const response = await page.request.post(url+'/api',{data:{
      action:'biltAvailability',username:ids.host,pid,count,date:day(2),time:1170,
    }})
    assert.equal(response.status(),400)
  }
  await tap('queryBilt')
  await page.locator('#app [data-a="planTime:1185"]').waitFor()
  assert.doesNotMatch(await page.locator('#app').innerText(),/OpenTable|Resy|SevenRooms/)
  await shot('inventory')
  await tap('planTime:1185')
  const diners = page.getByLabel('Diners including you')
  assert.equal(await diners.inputValue(),'2')
  assert.equal(await page.locator('.diners-line button').count(),0)
  const preloaded = page.waitForResponse(r => r.url() === url+'/api' &&
    r.request().postDataJSON()?.action === 'preloadTables' && r.request().postDataJSON().count === 1)
  await diners.fill('1')
  assert.equal(await diners.inputValue(),'1')
  assert.ok((await (await preloaded).json()).ticket)
  assert.doesNotMatch(await page.locator('#plan').innerText(), /No exact Bilt|No tables returned|Checked |No table held/)
  assert.equal(calls.filter(c=>c.name==='get_reservation_availability').at(-1).arguments.party_size,1)
  await diners.fill('0')
  assert.equal(await diners.inputValue(),'1')
  await diners.fill('20')
  assert.equal(await diners.inputValue(),'20')
  await diners.fill('21')
  assert.equal(await diners.inputValue(),'20')
  await shot('diners')
  await diners.fill('2')
  assert.equal(await page.inputValue('#plan [name=time]'), '19:45')
  assert.equal(await page.inputValue('#plan [name=date]'), day(2))
  await page.fill('#plan [name=time]', '19:30')
  await page.locator('#automaticOptions summary').click()
  assert.equal(await page.locator('#plan .tag').count(), 0)
  await tap('setupPlace:0')
  assert.equal(await page.inputValue('#plan [name=time]'), '19:30')
  await tap('saveplan')
  const consent = page.getByRole('dialog', {name:'Review automatic booking'})
  await consent.waitFor()
  assert.match(await consent.innerText(), /closest available time to 7:30 PM is 7:45 PM/)
  await consent.getByRole('button',{name:'Cancel'}).click()
  await tap('resetTable')
  assert.equal(await page.inputValue('#plan [name=time]'), '19:30')
  await page.locator('#plan [name=invite]').check()
  await tap('saveplan')
  const qr = await page.locator('img[alt="Invitation QR code"]').getAttribute('src')
  await tap('table')
  await guest.goto(new URL(qr, url).searchParams.get('url'))
  await tap('in', guest)
  await guest.fill('[name=end]', '19:45')
  await tap('reply', guest)
  await page.locator('.mealart .seat').nth(1).waitFor()
  // The draft lookup is already available when the second diner joins.
  await page.locator('#app [data-a=review]').waitFor()
  assert.ok(!writes.some(body=>['checkTables','biltBatch'].includes(JSON.parse(body).action)))
  await tap('review')
  await page.locator('#app [data-a=reserveNow]:enabled').waitFor()
  assert.match(await page.locator('#app').innerText(), /Gran Morsi[\s\S]*Book for 2 · 7:45 PM/)
  assert.deepEqual(await page.locator('#seat option').allTextContents(), ['Choose a seating type', 'Indoor', 'Bar', 'High top'])
  await shot('review')
  const reads = calls.filter(c => c.name === 'get_reservation_availability')
  assert.deepEqual(reads.map(c => c.arguments.party_size), [2,1,2,2,2])
  assert.ok(reads.every(c => c.arguments.merchant_catalog_id === 'sample-branch'))
  assert.ok(!calls.some(c => ['get_bilt_card_transactions','get_offers'].includes(c.name)))
  await guest.reload()
  await guest.locator('#app .place[data-a="detail:gran"]').waitFor()
  assert.equal(await guest.locator('[data-a=previewBooking],[data-a=reserveNow],[data-private-dining]').count(), 0)
  const meal = { mid: new URL(guest.url()).hash.split('/')[1], username: ids.guest }
  const view = await (await guest.request.post(url + '/api', { data: { ...meal, action: 'read' } })).json()
  assert.equal(view.places[0].source, 'Bilt')
  assert.equal(view.timing.original, 1170)
  assert.equal(view.timing.current, 1185)
  assert.equal(view.guests.length, 2)
  assert.doesNotMatch(JSON.stringify(view), /555555|sample-branch|ticket|Example reward|synthetic-member-token/)
  const preview = await guest.request.post(url + '/api', {
    data: { ...meal, action: 'biltPreview', pid: 'gran', rev: view.bookingRev, time: 1185 },
  })
  assert.match((await preview.json()).error, /Host only/)
  const phone = await browser.newPage({userAgent:'iPhone',viewport:{width:375,height:740}, isMobile:true, hasTouch:true})
  await phone.route('**/*', r => new URL(r.request().url()).origin === url ? r.continue() : r.abort())
  const signedIn = await phone.request.post(url+'/api', {data:{action:'signin',email:'host@example.com',password:'disposable-test'}})
  assert.ok(signedIn.ok())
  await phone.goto(url + '/#meal/' + meal.mid)
  await phone.locator('#app .mealart .seat').first().waitFor({timeout:7000})
  assert.doesNotMatch(await phone.locator('#app').innerText(), /Bilt connected on another device|connect Bilt/i)
  assert.equal(await phone.locator('[data-a=previewBooking],[data-a=reserveNow],[data-a=liveTable]').count(),0)
  await openPreferences()
  const preferences = () => page.getByText('Private dining preferences', {exact:true}).click()
  const evidence = {username:ids.host,action:'biltDiningCheck'}
  const missingConsent = await page.request.post(url+'/api',{data:evidence})
  assert.equal(missingConsent.status(),400)
  const wrongDevice = await phone.request.post(url+'/api',{data:{...evidence,consent:true}})
  assert.equal(wrongDevice.status(),400)
  assert.ok(!calls.some(c=>c.name === 'get_bilt_card_transactions'))
  await preferences()
  assert.doesNotMatch(await page.locator('.dining-note').innerText(), /90 days|Your group sees only|This won’t change your preferences/)
  const [verification] = await Promise.all([
    page.waitForResponse(r=>r.url()===url+'/api' && r.request().postDataJSON()?.action==='biltDiningCheck'),
    tap('checkDining'),
  ])
  assert.deepEqual(await verification.json(),{history:'matched',offers:'returned'})
  await page.getByText(/Bilt returned card transactions and matched a restaurant/).waitFor()
  assert.doesNotMatch(await page.locator('#app').innerText(),/555555|Example reward/)
  assert.equal(await session(page),undefined)
  await preferences()
  await page.waitForFunction(()=>document.querySelector('#diningCheck')?.textContent==='')
  await preferences()
  await tap('privateDining:on')
  await page.locator('[data-a="privateDining:off"]').waitFor({state:'attached'})
  assert.equal(calls.filter(c => c.name === 'get_bilt_card_transactions').length,2)
  assert.equal(calls.filter(c => c.name === 'get_offers').length,2)
  const ranked = await session(page)
  assert.equal(ranked.length, 6)
  assert.notEqual(ranked[0],'gran') // Discovery gives an unvisited branch the first slot.
  assert.equal(await session(guest),undefined)
  assert.equal(await session(phone),undefined)
  await preferences()
  await tap('privateDining:off')
  await page.locator('[data-a="privateDining:off"]').waitFor({state:'detached'})
  assert.equal(await session(page),undefined)
  await page.goto(url + '/#meals')
  await plate.click()
  await page.getByRole('button',{name:'Manage Bilt'}).click()
  await revoke.click()
  await connect.waitFor()
  assert.equal(await page.getByRole('button',{name:'Bilt dining options'}).count(),0)
  assert.equal((await (await page.request.post(url+'/api',{data:{action:'session'}})).json()).bilt.connected,false)
  await phone.reload()
  await phone.locator('#app .mealart .seat').first().waitFor({timeout:7000})
  assert.doesNotMatch(await phone.locator('#app').innerText(), /Bilt connected on another device/)
  await phone.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {value:{readText:async () => ''},configurable:true}))
  await phone.goto(url + '/#connect-bilt')
  await phone.locator('#profileForm [name=defaultArea]').fill('Chelsea')
  await signIn(phone)
  await phone.locator('[data-nav=back]').first().click()
  await phone.getByRole('button', {name:'Manage Bilt'}).waitFor()
  assert.equal(await phone.inputValue('#profileForm [name=defaultArea]'), 'Chelsea')
  await phone.close()
  await guest.goto(url + '/#connect-bilt')
  await signIn(guest, true)
  await page.reload()
  await tap('home')
  await page.getByText('Places to try', { exact: true }).waitFor()
  assert.ok(writes.every(w => !/visited|benefits|Example reward|555555/.test(w)))
  assert.deepEqual(errors, [])
  console.log(engine.name(), 'private Explore ordering, tables-only login, inventory, private review and disconnect passed')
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
    process.env.PORT = '4131'
    process.env.STRING_API_KEY = 'synthetic'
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
