const signup = require('./test-account.cjs')
const { chromium } = require('playwright'),
  fs = require('node:fs')
const out = process.env.OUT || '/private/tmp/meal-build/movie',
  origin = process.env.URL || 'http://localhost:4130'
const assert = require('node:assert/strict')
const {randomBytes} = require('node:crypto')
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname), 'Use the local server only')
assert.equal(process.env.STAGING_CART, '1', 'This recording creates a Bilt staging cart')
const scenes = [
  ['Six friends. One table.', 'Mia wants dinner with friends. One has a tight schedule. Another has a budget. Neither should have to explain it in the group chat.'],
  ['Start with a craving.', 'Explore puts nearby restaurants, menus and group policies in one place. Mia picks Gran Morsi for pasta.'],
  ['Dinner in Tribeca.', 'Mia proposes 7:30. She decides who can invite more friends and who can suggest restaurants.'],
  ['One invitation.', 'Friends follow a link or scan a code. They see the plan before they sign in. Only the host needs Bilt to search live tables.'],
  ['Dinner is open to everyone.', 'Sam can reply as a guest or create a Mealtime account to open this dinner on any device.'],
  ['A private reply.', 'Sam prefers to start by 7:30. Only he can see his time range. A later table needs his approval.'],
  ['A table for six.', 'At six diners, One White Street has a $2,500 minimum. That puts it outside the group’s budget. Nobody sees whose limit it is.'],
  ['Read the fine print.', 'String Browser checks the restaurant’s own page. Gran Morsi recommends its $95 menu for six and requires it for twelve.'],
  ['Find a real opening.', 'The host can check live inventory with Bilt. I found nine OpenTable times for two at Gran Morsi. For this party of six we’ll use a sample time.'],
  ['7:45 is close.', 'Mia enters a sample seating. Mealtime checks all six replies. One small change could make dinner work.'],
  ['Sam stepped away.', 'The question follows Sam back to Explore. Netlify Server sends an update. Each device fetches only its own view.'],
  ['One private question.', 'Only Sam gets this choice. Keeping 7:30 removes the option. Saying yes makes it available for review.'],
  ['All six can go.', 'Mia sees the new time without seeing Sam’s limit. Netlify Blobs keeps the plan when either friend reloads.'],
  ['The host decides.', 'Bilt can recheck supported seats before booking. A private yes never makes a reservation. Here Mia will record an example booking.'],
  ['What would it cost?', 'Family style is optional for six. The whole-table estimate is $570 before tax and tip. Diners can express interest privately.'],
  ['Review the subtotal.', 'All six diners chose family style. The subtotal comes to $570 before tax and tip. This is a test checkout.'],
  ['See you there.', 'This confirmation is simulated. After a real booking, everyone gets the same address, time, directions and calendar event.'],
  ['Next time is easier.', 'Friends keep their preferences for the next invitation. The host can invite the same group again with a new date.'],
]
const html = `<!doctype html><style>
@font-face{font-family:DM;src:url('/fonts/dm-sans.woff2') format('woff2');font-weight:100 1000}
@font-face{font-family:Vidaloka;src:url('/fonts/vidaloka-400-normal.woff2') format('woff2')}
@font-face{font-family:Wordmark;src:url('/fonts/fraunces-900-italic.woff2') format('woff2')}
body{margin:0;background:#f7f4ef;font:34px DM,Arial;color:#221f21}aside{position:absolute;left:120px;top:104px;color:#be223a;font:60px Wordmark,Georgia;letter-spacing:-3px}article{position:absolute;left:120px;top:50%;transform:translateY(-50%);width:920px}h1{font:105px/1.02 Vidaloka,Georgia;letter-spacing:-2.3px;margin:0 0 48px}p{line-height:1.4;font-size:41px;color:#524c49;margin:0;max-width:860px}footer{position:absolute;left:125px;bottom:98px;color:#be223a;font-size:29px}iframe{position:absolute;border:0;left:1190px;top:45px;width:390px;height:844px;border-radius:36px;box-shadow:0 10px 34px #44220e16,0 0 0 1px #44220e0e;transform:scale(1.17);transform-origin:0 0;background:white}#tap{position:absolute;pointer-events:none;opacity:0;background:#c5263c33;border:4px solid #ca203c;width:60px;height:60px;margin:-34px;border-radius:100%}#progress{background:#c5263c;position:absolute;left:0;bottom:0;height:9px;transition:width .5s}</style><aside>mealtime</aside><article><h1></h1><p></p></article><footer>mealtime-supper.netlify.app</footer><iframe src="/"></iframe><div id=tap></div><div id=progress></div>`
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch(
    process.env.BROWSER ? { executablePath: process.env.BROWSER } : {},
  )
  const size = { width: 1920, height: 1080 },
    c = await browser.newContext({ viewport: size })
  let page,
    f,
    active,
    begin,
    times = [],
    frames = []
  const pace = Number(process.env.PACE || '0.55')
  const wait = (n) => page.waitForTimeout(n * pace)
  const el = (a) => f.locator('#app [data-a="' + a + '"]').first()
  async function setup(ctx, name) {
    const view = await ctx.newPage()
    view.setDefaultTimeout(20000)
    page = view
    await view.route(origin + '/film', (r) => r.fulfill({ contentType: 'text/html', body: html }))
    await view.route('**/api', route => {
      if (['biltCheckout','biltReserve','biltRecommendations'].includes(route.request().postDataJSON()?.action))
        return route.abort()
      return route.continue()
    })
    await view.goto(origin + '/film')
    await view.frameLocator('iframe').locator('[data-a="new"]').waitFor()
    const app = view.frameLocator('iframe')
    if (name) {
      await app.locator('[data-a=profile]').click()
      await app.locator('[data-a=signup]').click()
      await signup(app, name)
      await view.frames()[1].goto(origin + '/')
      await app.locator('[data-a="venue:0"]').waitFor()
    }
    await view.evaluate(() => document.fonts.ready)
    const dev = await ctx.newCDPSession(view)
    dev.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
      dev.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
      if (dev !== active) return
      const path = out + '/frame' + frames.length + '.jpg'
      fs.writeFileSync(path, Buffer.from(data, 'base64'))
      frames.push({ time: metadata.timestamp, path })
    })
    return { view, dev }
  }
  async function show({ view, dev }) {
    if (active) await active.send('Page.stopScreencast')
    page = view
    f = view.frameLocator('iframe')
    active = dev
    await page.bringToFront()
    await active.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: 1920,
      maxHeight: 1080,
      everyNthFrame: 1,
    })
  }
  async function paired(other) {
    const box = await other.view.locator('iframe').boundingBox()
    const data = await other.view.screenshot({clip:box,type:'png'})
    await page.evaluate(async img => {
      const image = document.createElement('img')
      image.id = 'other'
      image.src = 'data:image/png;base64,' + img
      await image.decode()
      image.style.cssText = 'position:absolute;left:867px;top:45px;width:456px;border-radius:36px;box-shadow:0 10px 34px #44220e16'
      document.querySelector('article').style.width = '675px'
      document.querySelector('iframe').style.left = '1370px'
      document.body.appendChild(image)
    }, data.toString('base64'))
  }
  const cue = async (i) => {
    if (!i) begin = Date.now()
    if (![11,12].includes(i)) await page.evaluate(() => {
      document.querySelector('#other')?.remove()
      document.querySelector('article').style.width = ''
      document.querySelector('iframe').style.left = ''
    })
    console.log(i, scenes[i][0])
    await page.evaluate(
      ([i, data]) => {
        const a = document.querySelector('article')
        a.querySelector('h1').innerText = data[0]
        a.querySelector('p').innerText = data[1]
        a.animate(
          [
            { transform: 'translateY(-47%)', opacity: 0.5 },
            { transform: 'translateY(-50%)', opacity: 1 },
          ],
          { duration: 350 },
        )
        document.querySelector('#progress').style.width = ((i + 1) / 18) * 100 + '%'
      },
      [i, scenes[i]],
    )
    times.push((Date.now() - begin) / 1000)
    await wait(650)
  }
  const tap = async (a) => {
    const l = el(a)
    await l.waitFor()
    await l.evaluate((e) => {
      const box = e.getBoundingClientRect()
      if (box.y < 0 || (box.bottom > 690 && !e.closest('.foot')))
        e.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
    await wait(1100)
    let { x, y, width, height } = await l.boundingBox()
    await page.evaluate(
      ([x, y]) => {
        const t = document.querySelector('#tap')
        t.style.left = x + 'px'
        t.style.top = y + 'px'
        t.animate(
          [
            { opacity: 0.8, transform: 'scale(.4)' },
            { opacity: 1, transform: 'scale(.7)' },
            { opacity: 0, transform: 'scale(1.4)' },
          ],
          { duration: 660 },
        )
      },
      [x + width * 0.5, y + height * 0.5],
    )
    await wait(170)
    await l.evaluate((e) => e.click())
    await wait(1050)
  }
  try {
    const host = await setup(c, 'Mia')
    const guest = await setup(await browser.newContext({ viewport: size }))
    await show(host)
    await cue(0)
    await wait(3500)
    const gran = f.locator('main .venue-row').filter({hasText:'Gran Morsi'}).first()
    await tap(await gran.getAttribute('data-a'))
    await cue(1)
    assert.equal((await f.locator('main h1').first().innerText()).trim(), 'Gran Morsi')
    await wait(2200)
    await tap('planPick')
    await cue(2)
    await f.locator('[name=date]').fill(new Date(Date.now() + 7*86400000).toISOString().slice(0,10))
    await f.locator('[name=title]').fill('Pasta night')
    await f.locator('[name=area]').fill('Tribeca, NYC')
    await tap('newplace')
    await f.locator('main #restaurant-query').fill('One White Street')
    await f.locator('main .restaurant-result').filter({hasText:'One White Street'}).first().locator('.add-result').click()
    for (const k of ['invite','suggest']) await f.locator('[name=' + k + ']').check()
    await tap('saveplan')
    const qr = await f.locator('img[alt="Invitation QR code"]').getAttribute('src')
    const invite = new URL(qr,origin).searchParams.get('url')
    const [,mid,code] = new URL(invite).hash.split('/')
    await tap('table')
    for (const name of ['Eli','Jo','Bea','Ana']) {
      const ctx = await browser.newContext()
      let username
      const post = async data => {
        const r = await ctx.request.post(origin + '/api',{data:{username,...data}})
        assert(r.ok(), 'Test diner request failed')
        return r.json()
      }
      username = (await post({action:'signup',email:randomBytes(8).toString('hex')+'@example.com',password:randomBytes(18).toString('hex')})).account.username
      await post({action:'profile',name})
      await post({action:'join',mid,code,start:1110,end:1200,budget:name==='Jo'?100:0})
      await post({action:'menu',mid,ok:true})
      await ctx.close()
    }
    const gp = guest.view.frames().find(frame => frame.parentFrame() === guest.view.mainFrame())
    await gp.goto(invite)
    await show(guest)
    await cue(3)
    await wait(4100)
    await tap('inviteLogin')
    await tap('signup')
    await cue(4)
    await el('authenticate').waitFor()
    await wait(4700)
    // Keep test account credentials out of all recorded frames.
    await active.send('Page.stopScreencast')
    active = null
    await signup(f,'Sam')
    await show(guest)
    await cue(5)
    await f.locator('[name=end]').fill('19:30')
    await wait(2700)
    await tap('reply')
    await el('home').waitFor()
    await tap('home')
    await tap('explore')
    await show(host)
    await cue(6)
    await el('detail:white').getByText('Over the group budget').evaluate(el=>el.scrollIntoView({block:'center'}))
    await wait(4200)
    await tap('detail:gran')
    await cue(7)
    const terms = f.locator('#app .reservation-terms')
    await terms.getByText(/Recommended for parties of 6.*required for 12/i).waitFor()
    await terms.evaluate(el => el.scrollIntoView({block:'center'}))
    await wait(4900)
    await tap('table')
    await tap('check')
    await cue(8)
    await wait(5000)
    await tap('detail:gran')
    await tap('slots')
    await cue(9)
    await f.locator('input[name=time]').first().fill('19:45')
    await wait(2100)
    await tap('times')
    await show(guest)
    await f.locator('.agenda-action').waitFor()
    await cue(10)
    await wait(3700)
    await tap('open:' + mid)
    await el('yes').waitFor()
    await paired(host)
    await cue(11)
    await wait(6000)
    await tap('yes')
    await tap('detail:gran')
    await tap('menu')
    await tap('agree')
    await tap('table')
    await show(host)
    await el('review').waitFor()
    await paired(guest)
    await cue(12)
    await wait(6700)
    await cue(13)
    await tap('review')
    await wait(4800)
    await tap('receipt')
    await cue(14)
    await tap('agree')
    await f.locator('#app .ticket').filter({hasText:'6 of 6'}).waitFor()
    await wait(4600)
    await tap('checkout')
    await tap('prepareCart')
    await f.getByText('Continue to Bilt').waitFor()
    assert.match(await f.locator('#app [data-screen=checkout]').innerText(), /6 × \$95[\s\S]*\$570\.00/)
    await cue(15)
    await wait(5500)
    await tap('receipt')
    await tap('review')
    await cue(16)
    await tap('confirm')
    await el('calendar').waitFor()
    await wait(4900)
    await cue(17)
    await tap('home')
    await wait(5300)
    await active.send('Page.stopScreencast')
    fs.writeFileSync(
      out + '/data.json',
      JSON.stringify({ scenes, times, duration: (Date.now() - begin) / 1000, frames }),
    )
  } catch (e) {
    console.error(e.message.slice(0, 380))
    await page?.screenshot({ path: out + '/error.jpg' })
    process.exitCode = 1
  } finally {
    await c.close()
    await browser.close()
  }
})()
