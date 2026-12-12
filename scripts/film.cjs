const { chromium } = require('playwright'),
  fs = require('node:fs')
const out = process.env.OUT || '/private/tmp/meal-build/movie',
  origin = process.env.URL || 'https://mealtime-supper.netlify.app'
const scenes = [
  [
    'Where should we eat?',
    'The group chat has plenty of ideas. Mealtime puts the date, the places and everyone’s replies in one plan.',
  ],
  [
    'Mia starts a meal.',
    'She picks a time and a neighborhood, then adds a restaurant to get things started.',
  ],
  [
    'Who can invite friends?',
    'Mia can let guests invite others, suggest restaurants, or both. She can change her mind later.',
  ],
  [
    'An invitation in the chat.',
    'Mia shares one link. Her friends can see the meal details and reply without an account.',
  ],
  [
    'Sam has a time limit.',
    'Sam can make it by 7:30 and is open to a small change. The rest of the group won’t see that limit.',
  ],
  [
    '“How about Pepolino?”',
    'Sam adds a favorite to the shortlist. The new suggestion appears on Mia’s phone.',
  ],
  [
    'Mia checks the times.',
    'The host enters times from the restaurant. This walkthrough uses example seating times.',
  ],
  [
    'A private question.',
    'A 7:45 table works if Sam can start a little later. Only Sam gets the question and can decline.',
  ],
  [
    'A time that works.',
    'Sam says yes. Mealtime updates the shared plan. The host can now compare places that fit.',
  ],
  [
    'Which place is closer?',
    'The illustrated shortlist puts the options side by side. Open a restaurant for directions.',
  ],
  [
    'What’s on the menu?',
    'Mia can check published menu terms with String. If the check fails, the saved policy stays clearly labeled.',
  ],
  [
    'Vote in private.',
    'Swipe to like or pass. The group sees the best matches. Individual votes stay private.',
  ],
  [
    'Review the plan.',
    'The host checks the date, seating time and headcount before booking directly with the restaurant.',
  ],
  [
    'A tie between places?',
    'A Bilt member can use past restaurant visits and eligible offers to break a tie. Nobody else needs Bilt.',
  ],
  [
    'What would it cost?',
    'An optional menu estimate uses the current guest list. Diners can review it before agreeing.',
  ],
  [
    'A test checkout.',
    'The laptop companion created this Bilt staging cart. No order or payment went to a restaurant.',
  ],
  [
    'Mia confirms the plan.',
    'After booking, the host marks the plan confirmed. This test uses a simulated booking.',
  ],
  [
    'See you there.',
    'The group gets the same time and address. Save the plan to a calendar or share it back to the chat.',
  ],
]
const html = `<!doctype html><style>
@font-face{font-family:DM;src:url('/fonts/dm-sans.woff2') format('woff2');font-weight:100 1000}
@font-face{font-family:Instrument;src:url('/fonts/instrument-serif-400-normal.woff2') format('woff2')}
@font-face{font-family:Wordmark;src:url('/fonts/fraunces-900-italic.woff2') format('woff2')}
body{margin:0;background:#f7f4ef;font:34px DM,Arial;color:#221f21}aside{position:absolute;left:120px;top:104px;color:#be223a;font:60px Wordmark,Georgia;letter-spacing:-3px}article{position:absolute;left:120px;top:50%;transform:translateY(-50%);width:920px}h1{font:105px/1.02 Instrument,Georgia;letter-spacing:-2.3px;margin:0 0 48px}p{line-height:1.4;font-size:41px;color:#524c49;margin:0;max-width:860px}footer{position:absolute;left:125px;bottom:98px;color:#be223a;font-size:29px}iframe{position:absolute;border:0;left:1190px;top:45px;width:390px;height:844px;border-radius:36px;box-shadow:0 10px 34px #44220e16,0 0 0 1px #44220e0e;transform:scale(1.17);transform-origin:0 0;background:white}#tap{position:absolute;pointer-events:none;opacity:0;background:#c5263c33;border:4px solid #ca203c;width:60px;height:60px;margin:-34px;border-radius:100%}#progress{background:#c5263c;position:absolute;left:0;bottom:0;height:9px;transition:width .5s}</style><aside>mealtime</aside><article><h1></h1><p></p></article><footer>mealtime-supper.netlify.app</footer><iframe src="/"></iframe><div id=tap></div><div id=progress></div>`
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
  const el = (a) => f.locator('[data-a="' + a + '"]').first()
  async function setup(ctx) {
    const view = await ctx.newPage()
    view.setDefaultTimeout(20000)
    await view.route(origin + '/film', (r) => r.fulfill({ contentType: 'text/html', body: html }))
    await view.goto(origin + '/film')
    await view.frameLocator('iframe').locator('[data-a="new"]').waitFor()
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
  const cue = async (i) => {
    if (!i) begin = Date.now()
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
    const host = await setup(c)
    const guest = await setup(await browser.newContext({ viewport: size }))
    await show(host)
    await cue(0)
    await wait(4900)
    await tap('new')
    await cue(1)
    await f.locator('[name=title]').fill('Pasta night')
    await f
      .locator('[name=date]')
      .fill(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))
    for (const [k, v] of [
      ['area', 'Tribeca, NYC'],
      ['name', 'Mia'],
    ]) {
      await f.locator('[name=' + k + ']').pressSequentially(v, { delay: Math.round(210 * pace) })
      await wait(500)
    }
    await tap('quick:gran')
    await wait(1500)
    await f
      .locator('main')
      .evaluate((m) => m.ownerDocument.defaultView.scrollTo({ top: 650, behavior: 'smooth' }))
    await cue(2)
    for (const k of ['invite', 'suggest']) {
      await f.locator('[name=' + k + ']').check()
      await wait(1350)
    }
    await wait(2600)
    await tap('saveplan')
    const qr = await f.locator('img[alt="Invitation QR code"]').getAttribute('src')
    const invite = new URL(qr, origin).searchParams.get('url')
    await tap('table')
    const gp = guest.view.frames().find((frame) => frame.parentFrame() === guest.view.mainFrame())
    await gp.goto(invite)
    await gp.locator('[data-a="in"]').waitFor()
    await show(guest)
    await cue(3)
    await wait(6100)
    await tap('in')
    await cue(4)
    await f.locator('[name=name]').pressSequentially('Sam', { delay: 100 })
    await f.locator('[name=end]').fill('19:30')
    await f.locator('[name=flex]').check()
    await wait(3900)
    await tap('reply')
    await el('add').waitFor()
    await cue(5)
    await tap('add')
    await wait(1800)
    await tap('addid:pep')
    await el('detail:pep').waitFor()
    await wait(2400)
    await host.view.frameLocator('iframe').locator('[data-a="detail:pep"]').waitFor()
    await show(host)
    await cue(6)
    await wait(1200)
    for (const id of ['gran', 'pep']) {
      await tap('detail:' + id)
      await tap('slots')
      await f.locator('input[name=time]').first().fill('19:45')
      await wait(1800)
      await tap('times')
      await el('map').waitFor()
    }
    await gp.locator('[data-a="yes"]').waitFor()
    await show(guest)
    await cue(7)
    await wait(6500)
    await tap('yes')
    await host.view.frameLocator('iframe').locator('[data-a="review"]').waitFor()
    await show(host)
    await cue(8)
    await wait(5900)
    await tap('map')
    await cue(9)
    await wait(6200)
    await tap('detail:gran')
    await cue(10)
    await tap('verify')
    await f.locator('#rule .sm').waitFor({ timeout: 30000 })
    await wait(2900)
    await tap('table')
    await tap('vote')
    await el('cast:1').waitFor()
    await cue(11)
    await wait(2350)
    const photo = await f.locator('.taste-card > img').boundingBox()
    const y = photo.y + photo.height / 2
    await page.mouse.move(photo.x + 95, y)
    await page.mouse.down()
    await page.mouse.move(photo.x + 275, y + 10, { steps: 18 })
    await wait(750)
    await page.mouse.up()
    await f.locator('.taste-card [data-a="detail:pep"]').waitFor()
    await wait(1700)
    await tap('undo')
    await f.locator('.taste-card [data-a="detail:gran"]').waitFor()
    await tap('table')
    await wait(1000)
    await tap('review')
    await el('confirm').waitFor()
    await cue(12)
    await wait(5100)
    await tap('bilt')
    await cue(13)
    await wait(5800)
    await tap('review')
    await tap('receipt')
    await cue(14)
    await wait(5800)
    await tap('checkout')
    await cue(15)
    await wait(1700)
    const still = fs.readFileSync('output/screens/staging.png').toString('base64')
    await page.evaluate(async (still) => {
      const image = document.createElement('img')
      image.src = 'data:image/png;base64,' + still
      await image.decode()
      image.id = 'staging'
      image.style.cssText =
        'position:absolute;left:1110px;top:150px;width:600px;border-radius:22px;box-shadow:0 10px 30px #44220e16'
      document.querySelector('iframe').style.opacity = 0
      document.body.appendChild(image)
    }, still)
    await wait(5600)
    await page.evaluate(() => {
      document.querySelector('#staging').remove()
      document.querySelector('iframe').style.opacity = 1
    })
    await tap('receipt')
    await tap('review')
    await cue(16)
    await wait(5000)
    await tap('confirm')
    await el('calendar').waitFor()
    await cue(17)
    await wait(9500)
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
