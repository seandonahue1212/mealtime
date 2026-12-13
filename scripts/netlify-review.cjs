// Playwright + Chromium. Local by default. NETLIFY_REVIEW=1 explicitly opts into
// creating six disposable accounts and two sample meals on the linked production site.
const { chromium, request } = require('playwright')
const { randomBytes } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const QR = require('qrcode')
const sharp = require('sharp')
const signup = require('./test-account.cjs')

const url = process.env.URL || 'http://localhost:4130'
const live = url === 'https://mealtime-supper.netlify.app'
const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
const button = (page, action) => page.locator(`#app [data-a="${action}"]`).first()
const tap = (page, action) => button(page, action).click()
const seats = (page, n) => page.locator('#app .mealart .seat').nth(n - 1).waitFor()
let step = 'validating the target'

// Never print Playwright diagnostics, request bodies, account details or invite URLs.
class CheckFailed extends Error {}
function check(ok, reason) {
  if (!ok) throw new CheckFailed(reason)
}
async function until(predicate, reason) {
  const start = Date.now()
  while (!predicate()) {
    check(Date.now() - start < 12000, reason)
    await wait(50)
  }
}
function client(api, username) {
  return async (action, data = {}) => {
    const r = await api.post(url + '/api', { data: { username, action, ...data }, maxRedirects: 0 })
    check(r.ok(), action + ' returned HTTP ' + r.status())
    return r.json()
  }
}
async function account(api, name) {
  const {account} = await client(api)('signup', { email:randomBytes(9).toString('hex')+'@example.com', password: randomBytes(20).toString('hex') })
  const call = client(api,account.username)
  await call('profile',{name})
  return call
}
async function device(context) {
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  const wire = { frames: [], paused: false, errors: 0 }
  page.on('pageerror', () => wire.errors++)
  await page.route('**/api', route => {
    const { action } = route.request().postDataJSON()
    if (action === 'confirm' || action.startsWith('bilt')) {
      wire.errors++
      return route.abort()
    }
    return route.continue()
  })
  // Forward the real socket unchanged except during the explicit lost-update test.
  await page.routeWebSocket('**/live', ws => {
    const server = ws.connectToServer()
    // Explore and My meals subscribe to the agenda, not an individual table.
    let agenda = false
    ws.onMessage(raw => {
      agenda = JSON.parse(raw).agenda === true
      server.send(raw)
    })
    wire.close = () => Promise.all([ws.close(), server.close()])
    server.onMessage(raw => {
      let frame
      try { frame = JSON.parse(raw) } catch {}
      if (agenda) {
        if (raw !== '{"ready":true}' && raw !== '{"changed":true}') wire.errors++
      } else if (!Number.isSafeInteger(frame?.revision) || Object.keys(frame).length !== 1) wire.errors++
      else wire.frames.push(frame.revision)
      if (!wire.paused) ws.send(raw)
    })
  })
  return { page, wire }
}
async function submit(page, buttonName, action) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === url + '/api' && r.request().postDataJSON()?.action === action),
    tap(page, buttonName),
  ])
  check(response.ok(), action + ' failed')
  return response.json()
}
async function invitation(host, mid) {
  const [qr] = await Promise.all([
    host.waitForResponse(r => r.url().startsWith(url + '/qr?')),
    tap(host, 'share'),
  ])
  const invite = new URL(qr.url()).searchParams.get('url')
  check(invite?.startsWith(url + '/#join/' + mid + '/'), 'Unexpected QR destination')
  // PNG compression can differ between the server and test machine.
  const pixels = png => sharp(png).greyscale().raw().toBuffer()
  const expected = await pixels(await QR.toBuffer(invite, { width: 400, margin: 2 }))
  check((await pixels(await qr.body())).equals(expected), 'QR image mismatch')
  await tap(host, 'table')
  return invite
}
async function estimate(host, guest, wire) {
  step = 'checking the full estimate before opt-in'
  await tap(host, 'review')
  await tap(host, 'receipt')
  await tap(guest, 'detail:gran')
  await tap(guest, 'menu')
  const ticket = host.locator('#app .ticket')
  const subtotal = (n, amount) => ticket.locator('.between').filter({ hasText: n + ' of 6' })
    .filter({ hasText: '$' + amount + '.00' }).waitFor()
  await subtotal(0, 0)
  check((await ticket.innerText()).includes('$570.00'), 'Expected a $570 full estimate')
  step = 'waiting for polling with socket updates withheld'
  wire.paused = true
  const opted = await submit(guest, 'agree', 'menu')
  const start = Date.now()
  await subtotal(1, 95)
  const elapsed = Date.now() - start
  check(wire.frames.includes(opted.rev), 'No revision to withhold during polling check')
  step = 'checking automatic reconnection'
  const frames = wire.frames.length
  await wire.close()
  wire.paused = false
  await until(() => wire.frames.slice(frames).includes(opted.rev), 'Socket did not reconnect')
  const withdrawn = await submit(guest, 'agree', 'menu')
  await subtotal(0, 0)
  check(wire.frames.includes(withdrawn.rev), 'Withdrawal did not reach the reconnected host')
  console.log(`Polling updated the subtotal to $95 of $570 in ${elapsed} ms. Withdrawal reached the reconnected host.`)
}
async function twoReplies(mid, owner, first, second) {
  step = 'checking that two affected diners must both agree'
  for (const diner of [first, second]) {
    await diner('reply', { mid, start: 1110, end: 1170 })
  }
  for (const diner of [first, second]) {
    const view = await owner('read', { mid })
    const { ask } = await diner('read', { mid })
    check(view.waiting && !view.ask && !view.open.length && ask?.time === 1185, 'Host review unlocked early')
    await diner('respond', { mid, keyReply: ask.key, yes: true })
  }
  const final = await owner('read', { mid })
  check(!final.booked && final.open[0]?.time === 1185, 'Expected review after both replies')
  console.log('Two more diners changed their ranges. Review required both approvals.')
}
async function scenario(hostContext, guestContext, owner, diners, { restricted, sam }) {
  const answer = restricted ? 'no' : 'yes'
  step = 'seeding five seats for the ' + answer + ' case'
  const { id: mid } = await owner('create', {
    title: 'Sample dinner', area: 'Tribeca', date, time: 1170, start: 1110, end: 1200,
    invite: true, places: [{ id: 'gran' }, { id: 'white' }],
  })
  const { code } = await owner('link', { mid })
  for (const [i, diner] of diners.entries()) {
    await diner('join', { mid, code, start: 1110, end: 1200, budget: i === 0 ? 100 : 0 })
  }
  if (restricted) await owner('settings', { mid, invite: false })
  for (const pid of ['gran', 'white']) {
    await owner('slots', { mid, pid, count: 5, date, times: [1170] })
  }
  const { page: host, wire: h } = await device(hostContext)
  const { page: guest, wire: g } = await device(guestContext)
  step = 'checking five-person options and invitation QR'
  await host.goto(url + '/#meal/' + mid)
  await seats(host, 5)
  for (const pid of ['gran', 'white']) await button(host, 'select:' + pid).waitFor()
  check(!(await host.locator('#app').innerText()).includes('$416.67'), 'Six-person estimate shown at five')
  await guest.goto(await invitation(host, mid))
  if (!sam) {
    await tap(guest,'inviteLogin')
    await tap(guest,'signup')
    sam=client(guestContext.request,(await signup(guest,'Sam')).username)
    if(restricted) await tap(guest,'decline')
  } else await tap(guest, restricted ? 'decline' : 'in')
  if (restricted) {
    step = 'checking a private decline before requesting admission'
    await submit(guest, 'reply', 'join')
    await button(guest, 'in').waitFor()
    const declined = await owner('read', { mid })
    check(declined.guests.length === 5 && !declined.requests.length, 'Decline affected attendance or approvals')
    await tap(guest, 'in')
  }
  step = 'joining by QR and checking admission'
  await guest.fill('#reply [name=end]', '19:30')
  const start = Date.now()
  const joined = await submit(guest, 'reply', restricted ? 'reply' : 'join')
  if (restricted) {
    await button(host, 'settings').waitFor()
    check(joined.pending && (await owner('read', { mid })).guests.length === 5, 'Approval bypassed')
    await tap(guest, 'explore')
    await guest.locator('#app [data-screen=explore]').waitFor()
    check(!new URL(guest.url()).hash, 'Explore kept the pending meal route')
    await tap(guest, 'home')
    await tap(guest, 'open:' + mid)
    await guest.locator('#app [data-screen=pending]').waitFor()
    const other = await diners[0]('read', { mid })
    check(!other.requests.length && !JSON.stringify(other).includes('"Sam"'), 'Pending guest leaked to another diner')
    await tap(host, 'settings')
    const permit = host.locator('#app [data-a^="permit:"]')
    await permit.click()
    await permit.waitFor({ state: 'detached' })
    await tap(host, 'table')
  }
  await Promise.all([seats(host, 6), seats(guest, 6)])
  const elapsed = Date.now() - start
  check(await host.locator('#app .invite-seat').count() === 1, 'Host invite missing')
  check(await guest.locator('#app .invite-seat').count() === Number(!restricted), 'Guest invite permission mismatch')
  check(await guest.locator('#app .mealart .num').count() === 0, 'Unexpected guest counter in the table')
  check(h.frames.includes(joined.rev), 'Join did not reach the host socket')
  const six = await owner('read', { mid })
  check(!six.open.length && six.places.every(p => p.times === null), 'Five-person availability survived')
  check(six.statuses.white === 'review' && !six.places.some(p => p.policyReview), 'Expected a price conflict at six')
  for (const page of [host, guest]) {
    const text = await page.locator('#app').innerText()
    check(!/\$(2,500|416\.67|95|100)/.test(text) && text.includes('Over the group budget'), 'Unexpected shortlist pricing or missing budget status')
    await tap(page, 'detail:white')
    const terms = await page.locator('#app .reservation-terms').innerText()
    check(terms.includes('$2,500') && terms.includes('$416.67') && !terms.includes('$100'), 'Wrong public price or private cap exposed')
    await tap(page, 'table')
    await tap(page, 'detail:gran')
    const menu = await page.locator('#app .reservation-terms').innerText()
    check(menu.includes('$95') && /recommended/i.test(menu), 'Missing Gran Morsi recommendation')
    await tap(page, 'table')
  }
  console.log(`${restricted ? 'Restricted' : 'Open'} QR join reached six in ${elapsed} ms. Old times expired. $2,500 at six, $416.67 each.`)
  step = 'checking who receives the sample 7:45 request'
  await tap(host, 'detail:gran')
  await tap(host, 'slots')
  await host.locator('#slots [name=time]').first().fill('19:45')
  const proposed = await submit(host, 'times', 'slots')
  await tap(guest,'ask')
  await button(guest, 'yes').waitFor()
  check(g.frames.includes(proposed.rev), 'Proposal did not reach the guest socket')
  check((await button(guest, 'no').innerText()).includes('7:30'), 'Wrong original time')
  const clients = [owner, ...diners, sam]
  await Promise.all(clients.map(async call => {
    const v = await call('read', { mid })
    const agenda = (await call('session')).meals.find(meal => meal.id === mid)
    const expected = call === sam ? 1185 : undefined
    check(agenda && v.ask?.time === expected && agenda.ask === expected, 'Private request visibility mismatch')
    const { me, ...shared } = v
    check(me.budget === (call === diners[0] ? 100 : 0), 'Unexpected personal budget')
    check(!JSON.stringify([shared, agenda]).includes('"budget"'), 'Budget exposed outside personal reply')
    check(!v.open.length && !v.booked, 'Unexpected early match')
  }))
  step = 'checking the private ' + answer + ' and reload'
  const response = await submit(guest, answer, 'respond')
  await seats(guest, 6)
  await button(host, restricted ? 'backup' : 'review').waitFor()
  check(h.frames.includes(response.rev), 'Reply did not reach the host socket')
  await Promise.all([host.reload(), guest.reload()])
  await Promise.all([seats(host, 6), seats(guest, 6)])
  await button(host, restricted ? 'backup' : 'review').waitFor()
  check(!(await button(guest, 'review').count()), 'Guest has booking review')
  for (const call of [owner, sam]) {
    const v = await call('read', { mid })
    check(!v.booked && !v.ask && !v.waiting && v.rev === response.rev, 'Reply lost or a booking appeared')
    check(restricted ? !v.open.length : v.open.length === 1 && v.open[0].time === 1185 && v.open[0].pid === 'gran',
      'Wrong match after the reply')
  }
  console.log(`Only Sam received the sample 7:45 request. The “${answer}” reply survived reload. No booking.`)
  if (restricted && !live) {
    step = 'offering a nearby backup without changing the group'
    await tap(host,'backup')
    const dialog = host.getByRole('dialog',{name:'Add to shortlist'})
    await dialog.waitFor()
    check((await owner('read',{mid})).places.length === 2,'Suggested place added before approval')
    await dialog.getByRole('button',{name:'Cancel'}).click()
    await tap(host,'backup')
    await dialog.getByRole('button',{name:'Add to shortlist'}).click()
    await host.locator('#app .choice').nth(2).waitFor()
    const after = await owner('read',{mid})
    check(after.guests.length===6 && after.places.length===3 && !after.waiting && !after.booked,
      'Backup changed the group, asked again or booked')
    console.log('Nearby backup dismissed, then approved. Six diners and prior refusal preserved.')
  }
  if (!restricted) await estimate(host, guest, h)
  await Promise.all([host.close(), guest.close()])
  check(!h.errors && !g.errors, 'Unexpected payload, booking action or browser error')
  console.log(`${h.frames.length + g.frames.length} revision-only WebSocket frames checked.`)
  if (!restricted) await twoReplies(mid, owner, diners[1], diners[2])
  return sam
}
async function run() {
  check(live ? process.env.NETLIFY_REVIEW === '1' : /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url),
    'Use a local server or explicitly opt into Netlify with NETLIFY_REVIEW=1')
  const health = await fetch(url + '/health', { redirect: 'error', signal: AbortSignal.timeout(20000) }).then(r => r.json())
  check(health.status === 'ok' && health.live === 'websockets', 'Health check failed')
  check(health.store === (live ? 'netlify' : 'disk') && health.blobs === live, 'Unexpected storage backend')
  if (live) {
    const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
    check(health.revision === head, 'Deployment does not match Git HEAD')
    console.log('Netlify Blobs and WebSockets at ' + head)
  }
  step = 'starting Chromium (set BROWSER to an installed Chromium executable if needed)'
  const browser = await chromium.launch({ executablePath: process.env.BROWSER })
  const options = { isMobile: true, hasTouch: true, reducedMotion: 'reduce' }
  const fixtures = []
  try {
    const host = await browser.newContext({ ...options, viewport: { width: 412, height: 850 } })
    const guest = await browser.newContext({ ...options, viewport: { width: 375, height: 760 } })
    step = 'creating disposable accounts'
    const owner = await account(host.request, 'Host')
    const diners = []
    for (const name of ['Alex', 'Lee', 'Jules', 'Jordan']) {
      const api = await request.newContext()
      fixtures.push(api)
      diners.push(await account(api, name))
    }
    const sam = await scenario(host, guest, owner, diners, { restricted: false })
    await scenario(host, guest, owner, diners, { restricted: true, sam })
  } finally {
    await Promise.all(fixtures.map(api => api.dispose()))
    await browser.close()
  }
}
run().catch(err => {
  console.error('Failed while ' + step + (err instanceof CheckFailed ? '. ' + err.message : ''))
  process.exitCode = 1
})
