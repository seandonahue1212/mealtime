const { chromium } = require('playwright'),
  fs = require('node:fs')
const out = process.env.OUT || '/private/tmp/meal-build/movie',
  origin = process.env.URL || 'https://mealtime-supper.netlify.app'
const scenes = [
  [
    'Saturday dinner for five.',
    'Mia has a plan for Tribeca. Then a friend asks if Sam can come too.',
  ],
  ['Mia starts the meal.', 'She picks a time, a neighborhood and at least one restaurant.'],
  [
    'Who can invite Sam?',
    'Mia decides whether guests can invite friends and suggest places. She can change either setting later.',
  ],
  [
    'Five seats at 7:30.',
    'In this sample dinner, three restaurants have room. Watch what happens when Sam joins.',
  ],
  [
    'One link to join.',
    'Sam opens the invitation on a phone. Joining takes a first name and a time window.',
  ],
  [
    'A private reply.',
    'Sam prefers to start by 7:30 and agrees to consider a small change. The group never sees that limit.',
  ],
  [
    'Just one question.',
    'For six diners, the next table is at 7:45. Five can already make it. Only Sam gets asked.',
  ],
  [
    'Sam says yes.',
    'That single answer makes two restaurants work for all six. No one has made a reservation.',
  ],
  [
    'Mia sees the result.',
    'Netlify Server sends the update to the table. Each phone gets its own view of the plan.',
  ],
  [
    'The price changes, too.',
    'One White Street lists a $2,500 minimum for six or more. The group can compare it with two other options.',
  ],
  [
    'Check the menu.',
    'String checks the restaurant’s published terms. Gran Morsi recommends family style at six and requires it at twelve.',
  ],
  [
    'Everyone gets a vote.',
    'Guests can like a place or pass privately. Mealtime ranks the options that fit everyone’s schedule.',
  ],
  [
    'Two places still tie.',
    'Mia can choose either place. If she’s a Bilt member, she can compare them using her dining history.',
  ],
  [
    'An optional tiebreaker.',
    'These example charges tie. An eligible offer puts Gran Morsi first. Only the host needs to connect Bilt.',
  ],
  [
    'Six times $95.',
    'That’s $570 before tax and tip. The receipt lets everyone review the optional menu before agreeing.',
  ],
  [
    'A test cart for six.',
    'The laptop companion sends the menu and headcount to Bilt Checkout in staging. No restaurant order is placed.',
  ],
  [
    'Mia makes the call.',
    'For a real meal, Mia checks and books directly with the restaurant. Here she confirms a rehearsal.',
  ],
  [
    'See you at 7:45.',
    'Everyone gets the same address and time, ready to share or add to a calendar.',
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
  let page = await c.newPage()
  page.setDefaultTimeout(16000)
  const pace = Number(process.env.PACE || '0.55')
  const wait = (n) => page.waitForTimeout(n * pace),
    f = page.frameLocator('iframe'),
    el = (a) => f.locator('[data-a="' + a + '"]').first()
  await page.route(origin + '/film', (r) => r.fulfill({ contentType: 'text/html', body: html }))
  let begin,
    times = [],
    frames = []
  const client = await c.newCDPSession(page)
  client.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    client.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    const path = out + '/frame' + frames.length + '.jpg'
    fs.writeFileSync(path, Buffer.from(data, 'base64'))
    frames.push({ time: metadata.timestamp, path })
  })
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
    await page.goto(origin + '/film')
    await el('new').waitFor()
    await page.evaluate(async () => {
      await Promise.all([
        document.fonts.load('105px Instrument'),
        document.fonts.load('60px Wordmark'),
        document.fonts.load('41px DM'),
      ])
    })
    await client.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: 1920,
      maxHeight: 1080,
      everyNthFrame: 1,
    })
    await cue(0)
    await wait(4900)
    await tap('new')
    await cue(1)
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
    await wait(3800)
    await page
      .frames()
      .find((frame) => frame.parentFrame() === page.mainFrame())
      .goto(origin + '/#demo')
    await el('swap').waitFor()
    await cue(3)
    await wait(5300)
    await tap('swap')
    await f.getByText('Count me in').waitFor()
    await cue(4)
    await wait(5300)
    await tap('in')
    await cue(5)
    await wait(5500)
    await tap('reply')
    await el('yes').waitFor()
    await cue(6)
    await wait(6900)
    await tap('yes')
    await el('map').waitFor()
    await cue(7)
    await wait(5200)
    await tap('swap')
    await el('review').waitFor()
    await cue(8)
    await wait(3400)
    await f
      .locator('main')
      .evaluate((m) => m.ownerDocument.defaultView.scrollTo({ top: 560, behavior: 'smooth' }))
    await wait(2250)
    await tap('map')
    await cue(9)
    await wait(6100)
    await tap('detail:gran')
    await cue(10)
    await wait(1050)
    await tap('verify')
    await f.locator('#rule .sm').waitFor()
    await wait(3400)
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
    await client.send('Page.stopScreencast')
    fs.writeFileSync(
      out + '/data.json',
      JSON.stringify({ scenes, times, duration: (Date.now() - begin) / 1000, frames }),
    )
  } catch (e) {
    console.error(e.message.slice(0, 380))
    await page.screenshot({ path: out + '/error.jpg' })
    process.exitCode = 1
  } finally {
    await c.close()
    await browser.close()
  }
})()
