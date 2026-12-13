// Local mobile navigation regression check. No account or network writes required.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.URL || 'http://localhost:4130'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname))

async function check(engine, reducedMotion) {
  const browser = await engine.launch({
    executablePath: engine === chromium ? process.env.BROWSER : process.env.WEBKIT,
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 760 },
      isMobile: true, hasTouch: true, reducedMotion,
    })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/api', route => route.fulfill({ json: {} }))
    const button = name => page.locator('#app [data-a="' + name + '"]')
    const current = name => page.locator('#app > [data-screen="' + name + '"]').waitFor()
    const client = engine === chromium && await page.context().newCDPSession(page)
    const touch = (type, points) => client.send('Input.dispatchTouchEvent', { type, touchPoints: points })
    async function drag(distance, y = 360, start = 195, dy = 0) {
      if (client) await touch('touchStart', [{ x: start, y }])
      else {
        await page.mouse.move(start, y)
        await page.mouse.down()
      }
      for (let i = 1; i <= 6; i++) {
        const x = start + distance * i / 6
        const top = y + dy * i / 6
        if (client) await touch('touchMove', [{ x, y: top }])
        else await page.mouse.move(x, top)
      }
    }
    async function release(cancel = false) {
      if (client) await touch(cancel ? 'touchCancel' : 'touchEnd', [])
      else await page.mouse.up()
      await page.waitForFunction(() => !document.querySelector('main.sliding'))
    }

    // Synthetic location outside the district boundaries keeps this a long scrolling feed.
    await page.addInitScript(() => {
      localStorage.setItem('exploreArea', JSON.stringify({lat:40.723, lon:-74.022, label:'Hudson'}))
      Object.defineProperty(navigator, 'geolocation', {value:undefined})
    })
    await page.goto(url)
    await button('venue:5').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const toggle = page.locator('main .masthead .ball')
    const header = await toggle.boundingBox()
    for (const destination of ['home', 'explore']) {
      await toggle.tap()
      await current(destination)
      assert.deepEqual(await toggle.boundingBox(), header)
      if (reducedMotion === 'reduce') {
        assert.equal(await page.locator('.leaving-page').count(), 0)
      } else {
        const moving = page.locator('main .agenda-heading, main .feed-list')
        const offset = await moving.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41)
        assert.ok(destination === 'home' ? offset > 0 : offset < 0)
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
      }
    }
    await page.waitForFunction(() => !document.querySelector('.back-layer') &&
      !document.querySelector('main .feed-list').getAnimations().length)
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await button('venue:12').waitFor()
    await button('venue:12').evaluate(row => row.scrollIntoView({ block: 'center' }))
    const y = await page.evaluate(() => {
      window.feed = document.querySelector('.feed-list')
      window.row = feed.children[12]
      return scrollY
    })
    assert.ok(y > 1000)
    await button('venue:12').tap()
    await current('pick')
    await page.evaluate(() => scrollTo(0, 100))
    const before = await page.evaluate(() => [scrollY, document.querySelector('.foot').getBoundingClientRect().top])
    await drag(28)
    await release()
    await current('pick')
    assert.equal(await page.evaluate(() => scrollY), before[0])
    if (client) {
      await drag(180)
      await release(true)
      await current('pick')
    }
    await button('planPick').tap()
    await current('create')
    await drag(230, 130, 15)
    await release()
    await current('pick')
    assert.equal(await page.evaluate(() => scrollY), before[0])
    await drag(175)
    const progress = await page.evaluate(() => ({
      x: document.querySelector('main').getBoundingClientRect().x,
      footer: document.querySelector('#app .foot').getBoundingClientRect().top,
      offset: feed.closest('.back-layer')?.scrollTop,
      visible: getComputedStyle(row).visibility,
      inert: !!row.closest('[inert]'),
    }))
    assert.ok(progress.x > 140 && progress.x < 190, JSON.stringify(progress))
    assert.equal(progress.visible, 'visible')
    assert.equal(progress.inert, true)
    assert.equal(progress.offset, y)
    assert.equal(progress.footer, before[1])
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + engine.name() + '-drag.png' })
    await release()
    await current('explore')
    assert.deepEqual(await page.evaluate(() => [
      scrollY, document.querySelector('.feed-list') === feed, feed.children[12] === row,
      document.querySelectorAll('.back-layer').length,
    ]), [y, true, true, 0])
    await button('venue:12').tap()
    await current('pick')
    await button('explore').tap()
    if (reducedMotion !== 'reduce') {
      await page.waitForFunction(() => {
        const x = document.querySelector('main').getBoundingClientRect().x
        return x > 0 && x < innerWidth && feed.closest('.revealing')?.scrollTop > 0
      })
    }
    await current('explore')
    assert.deepEqual(await page.evaluate(() => [
      scrollY, document.querySelector('.feed-list') === feed, feed.children[12] === row,
      document.querySelectorAll('.back-layer').length,
    ]), [y, true, true, 0])
    const deep = button('venue:36')
    while (!(await deep.count())) {
      const count = await page.locator('.venue-row').count()
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
      await button('venue:' + count).waitFor()
    }
    await deep.evaluate(row => row.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(200)
    const position = await deep.evaluate(row => [scrollY, row.getBoundingClientRect().top])
    await deep.tap()
    await current('pick')
    await drag(165)
    const revealed = await page.evaluate(() => feed.children[36].getBoundingClientRect().top)
    assert.ok(Math.abs(position[1] - revealed) < 2, JSON.stringify({position, revealed}))
    await release()
    await current('explore')
    await page.waitForTimeout(150)
    assert.deepEqual(await deep.evaluate(row => [scrollY, row.getBoundingClientRect().top]), position)
    await button('joinLink').tap()
    await current('joinLink')
    await drag(-150, 130)
    await release()
    await current('joinLink')
    await drag(75, 380, 195, -165)
    await release()
    await current('joinLink')
    await drag(90, 130, 285)
    // Hold past the flick window so this checks the available drag distance.
    await page.waitForTimeout(200)
    await release()
    await current('explore')
    assert.equal(await page.evaluate(() => scrollY), position[0])

    // Check the meal flow in isolation, including leaving a confirmation
    // without performing its destructive action.
    const me = { id: 'guest', name: 'Sam' }
    const meal = {
      id: 'a'.repeat(40), title: 'Lunch', date: '2030-05-10', time: 720, area: 'Tribeca',
      host: true, guests: [me], me, statuses: {}, requests: [], open: [], rev: 1,
      places: [{ id: 'pep', name: 'Test restaurant', kind: 'Cafe' }],
    }
    const writes = []
    await page.route('**/api', route => {
      const { action } = route.request().postDataJSON()
      if (!['read', 'session', 'venueMenu', 'checkPolicy'].includes(action)) writes.push(action)
      return route.fulfill({ json: action === 'session' ? { account: me, meals: [meal] } :
        action === 'read' ? meal : {} })
    })
    await page.reload()
    await button('home').tap()
    await button('open:' + meal.id).tap()
    await button('detail:pep').tap()
    await button('drop').tap()
    for (const name of ['detail', 'table', 'home']) {
      await drag(165, 130)
      await release()
      await current(name)
    }
    const row = await button('open:' + meal.id).boundingBox()
    const rowY = row.y + row.height / 2
    await drag(-120, rowY)
    await release()
    await page.locator('#app .meal-item.revealed').waitFor()
    await drag(165, rowY)
    await release()
    await current('home')
    await page.locator('#app .meal-item.revealed').waitFor({ state: 'detached' })
    await drag(165, rowY)
    await release()
    await current('explore')
    assert.equal(new URL(page.url()).hash, '')
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
    console.log(engine.name(), reducedMotion, 'passed')
  } finally {
    await browser.close()
  }
}
;(async () => {
  for (const engine of [chromium, webkit])
    for (const motion of ['no-preference', 'reduce']) await check(engine, motion)
})()
