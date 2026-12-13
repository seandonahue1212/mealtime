// Test the real HTTP, storage and browser paths with isolated provider doubles.
// No request from this process goes to an external service.
const assert = require('node:assert/strict')
const { mkdtempSync, symlinkSync, rmSync, readFileSync } = require('node:fs')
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
    MEAL_RECOVERY_KEY: require('node:crypto').randomBytes(32).toString('hex'),
    STRING_API_KEY: 'synthetic',
  })
  const { readReservationDecline } = await import('../netlify/server/bilt.mjs')
  process.env.PORT = String(port)
  const origin = 'http://localhost:' + port
  const requests = []
  let winner, allowBooking = false
  const listing = 'https://www.opentable.com/r/pepolino-new-york'
  const resy = 'https://resy.com/venues/pepolino'
  const slow = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true}))
  let data,
    missing = false,
    writes = 0
  const tool = (name, ...keys) => ({
    name,
    inputSchema: { properties: Object.fromEntries(keys.map((k) => [k, {}])), required: keys },
  })
  global.fetch = async (url, init = {}) => {
    if (winner && url === 'https://request.usestring.ai/v1/search') {
      if (winner === 'Bilt') return slow(init.signal)
      return Response.json({results:[{url:listing}]})
    }
    if (winner && url === 'https://request.usestring.ai/v1/fetch' && JSON.parse(init.body).url.startsWith(listing))
      return new Response(`<script type="application/ld+json">{"@type":"Restaurant","name":"Pepolino",
        "acceptsReservations":"${listing}","address":{"streetAddress":"281 W Broadway","addressLocality":"New York","addressCountry":"US"}}</script>
        <div data-test="bookable-cta-container"><div id="restaurantProfileDtpDayPicker-label">Jan 17, 2099</div>
        <select id="restaurantProfileDtpPartySizePicker"><option value="1" selected>1</option></select>
        <div data-test="time-slots"><a role="button" aria-label="Reserve table at Pepolino at 7:30 PM on January 17, for a party of 1">7:30 PM</a>
        <a role="button" aria-label="Reserve table at Pepolino at 7:45 PM on January 17, for a party of 1">7:45 PM</a></div></div>`)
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
        assert.equal(params.name,'make_reservation')
        assert.equal(allowBooking,true)
        assert.deepEqual(args,{slot_id:'in-app'})
        await delay(500)
        if (writes === 1) return reply({structuredContent:{
          success:false, error_code:'PRIVATE_CODE', error_message:'Private provider explanation',
        }})
        return reply({structuredContent:{success:true,reservation:{status:'confirmed',confirmationNumber:'simulated'}}})
      }
      if (winner === 'String') return slow(init.signal)
      if (winner === 'Bilt' || winner === 'alternative') {
        await delay(180)
        const time = winner === 'Bilt' ? '19:30' : '19:45'
        return reply({structuredContent:{
          platform_info:{resy:{booking_method:'redirect',booking_url:resy},open_table:{booking_method:'api'}},
          available_reservations:[
            {platform:'resy',time:'7:30 PM',raw_time:'19:30:00',raw_date:args.date},
            {platform:'open_table',type_id:'dinner',slot_id:'in-app',time,raw_time:time+':00',raw_date:args.date},
          ].slice(winner === 'Bilt' ? 1 : 0),
        }})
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
    // Hold the public result until the invitation has already opened.
    winner = 'String'
    const release = Promise.withResolvers()
    const queued = Promise.withResolvers()
    await page.route('**/api',async route => {
      if (route.request().postDataJSON().action !== 'preloadTables') return route.fallback()
      queued.resolve()
      await release.promise
      await route.continue()
    })
    await page.goto(origin + '/#meals')
    await tap('new')
    await page.fill('#where','Tribeca')
    await page.fill('#plan [name=date]','2099-01-17')
    await page.fill('#diners','1')
    await tap('newplace')
    await page.fill('#restaurant-query','Pepolino')
    await page.locator('#app .branch').filter({hasText:'Pepolino'}).first().click()
    await tap('addBranch')
    await queued.promise
    await tap('saveplan')
    await page.locator('img[alt="Invitation QR code"]').waitFor()
    const attached = page.waitForResponse(r => r.url() === origin + '/api' &&
      r.request().postDataJSON()?.action === 'attachTables')
    release.resolve()
    const warmed = await (await attached).json()
    assert.equal(warmed.places[0].source,'String')
    await tap('table')
    await page.locator('#app [data-a=review]').waitFor()
    await page.unroute('**/api')
    for (const source of ['Bilt','String']) {
      winner = source
      const solo = await api('create', {area:'Tribeca',date:'2099-01-17',time:1170,
        start:1100,end:1240,places:[{id:'pep'}]})
      await page.goto(origin + '/#meal/' + solo.id)
      await page.locator('#app [data-a=checkTables]').waitFor()
      await tap('checkTables')
      await page.locator('#app [data-a=review]').waitFor()
      if (source === 'String') winner = 'alternative'
      await tap('review')
      assert.equal((await api('read',{mid:solo.id})).places[0].source, source)
      const noHandoff = async () => {
        assert.equal(await page.locator('#app .foot a, #app [data-a=confirm], #app [data-a=previewBooking]').count(),0)
        assert.equal(await page.getByRole('link',{name:'Restaurant website'}).count(),0)
        assert.equal(await page.locator('#app a[href*="opentable.com"], #app a[href*="resy.com"]').count(),0)
      }
      if (source === 'String') {
        await page.getByText('Other times for your group').waitFor()
        assert.equal(await page.locator('#app [data-a=reserveNow]').count(),0)
        await noHandoff()
        await tap('matchSeat:pep:1185')
      }
      const button = page.locator('#app [data-a=reserveNow]')
      await page.locator('#app [data-a=reserveNow]:enabled').waitFor()
      assert.equal(await button.innerText(),'Book for 1 · ' + (source === 'String' ? '7:45 PM' : '7:30 PM'))
      await noHandoff()
      assert.equal((await api('read',{mid:solo.id})).booked,undefined)
      assert.equal(writes,source==='String'?2:0)
      allowBooking = true
      if (source === 'Bilt') {
        const declined = page.waitForResponse(r => r.url() === origin + '/api' &&
          r.request().postDataJSON()?.action === 'biltReserve')
        await button.click()
        assert.deepEqual(await (await declined).json(), {error:'Bilt declined this reservation. Check available times again.'})
        await page.locator('#app [data-a=review]').waitFor()
        const saved = readFileSync(join(dir,'.data',solo.id),'utf8')
        assert.doesNotMatch(saved, /PRIVATE_CODE|Private provider explanation/)
        const diagnostic = readReservationDecline(JSON.parse(saved))
        assert.equal(diagnostic.reason,'Private provider explanation')
        assert.equal(diagnostic.platform,'OpenTable')
        const view = await api('read',{mid:solo.id})
        assert.equal(view.planIssue,'Bilt declined the reservation. Check available times again.')
        assert.doesNotMatch(JSON.stringify(view), /biltDecline|PRIVATE_CODE|Private provider explanation/)
        assert.equal(writes,1)
        await tap('review')
        await page.locator('#app [data-a=reserveNow]:enabled').waitFor()
      }
      await button.dblclick()
      const icon = button.locator('.saute-pan')
      await icon.waitFor()
      assert.equal(await button.getAttribute('aria-busy'),'true')
      assert.equal(await icon.locator('.saute-food').evaluate(el=>getComputedStyle(el).animationName),'pan-toss')
      await page.locator('#app [data-screen=done]').waitFor()
      allowBooking = false
      const booked = (await api('read',{mid:solo.id})).booked
      assert.equal(booked.source,'Bilt')
      assert.equal(booked.time,source==='String'?1185:1170)
      assert.equal(writes,source==='String'?3:2)
      assert.equal(JSON.parse(readFileSync(join(dir,'.data',solo.id),'utf8')).biltDecline,undefined)
    }
    winner = undefined
    await page.goto(origin + '/#meal/' + mid)
    missing = true
    const [retry] = await Promise.all([
      page.waitForResponse(r => r.url() === origin + '/api' && r.request().postDataJSON()?.action === 'checkTables'),
      tap('review'),
    ])
    assert.equal(retry.status(),200)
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
    assert.equal(writes, 3)
    assert.equal((await api('read', { mid })).booked, undefined)
    console.log(
      'Both inventory sources, private decline handling, in-app booking, fallback times, pan animation, recovery and test checkout passed. One simulated decline and two simulated reservations.',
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
