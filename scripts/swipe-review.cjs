// Run against the local server with Playwright and Chromium/WebKit installed.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const url = process.env.URL || 'http://localhost:4130'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname))

async function check(engine, reducedMotion) {
  const b = await engine.launch({
    executablePath: engine === chromium ? process.env.BROWSER : process.env.WEBKIT,
  })
  const options = {
    viewport: { width: 390, height: 758 },
    hasTouch: true,
    isMobile: true,
    reducedMotion,
  }
  try {
    const p = await b.newPage(options)
    const guest = await b.newPage(options)
    const errors = []
    p.setDefaultTimeout(5500)
    p.on('pageerror', (err) => errors.push(err.message))
    async function account(page) {
      let username
      const api = async (action, data = {}) => {
        const result = await page.request.post(url + '/api', {
          data: { username, action, ...data },
        })
        const json = await result.json()
        assert.ok(result.ok(), json.error)
        return json
      }
      username = (await api('signup', { email:randomBytes(8).toString('hex')+'@example.com', password: randomBytes(20).toString('hex') })).account.username
      return api
    }
    const hostApi = await account(p)
    const guestApi = await account(guest)
    const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    const plan = { date, area: 'Tribeca', time: 1140, start: 1080, end: 1200, invite: true }
    const { id: mid } = await hostApi('create', {
      ...plan,
      title: 'Pasta night',
      places: [{ id: 'pep' }],
    })
    const { code } = await hostApi('link', { mid })
    await guestApi('join', { ...plan, mid, code })
    const { rev } = await hostApi('slots', { mid, count: 2, date, times: [1140], pid: 'pep' })
    await hostApi('confirm', { mid, count: 2, rev, pid: 'pep', time: 1140, confirmed: true })
    await hostApi('create', { ...plan, title: 'Supper', time: 1185 })
    let writes = 0
    await p.route('**/api', async (route) => {
      if (route.request().postDataJSON().action === 'removeMeal' && ++writes === 1)
        return route.fulfill({ json: { error: 'Try again.' } })
      await route.continue()
    })
    await p.goto(url + '/#meals')
    const item = p.locator('.meal-item').first()
    const row = item.locator('.meal-row')
    const del = item.locator('.delete-meal')
    // Let WebKit finish scrolling and laying out the rows before measuring them.
    const settledScroll = () => p.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(scrollY)))))
    await row.waitFor()
    for (const [i, screen] of ['done', 'table'].entries()) {
      const meal = p.locator('main .meal-row').nth(i)
      await meal.evaluate(el => el.scrollIntoView({block:'center'}))
      const position = await settledScroll()
      await meal.tap()
      const view = p.locator('main [data-screen=' + screen + ']')
      const graphic = view.locator(screen === 'done' ? '.booking-time' : '.mealart')
      await graphic.waitFor()
      const moving = await graphic.evaluate(el => el.getAnimations().some(a =>
        a.effect.getKeyframes().some(k => k.transform?.includes('scale'))))
      assert.equal(moving, reducedMotion !== 'reduce')
      if (screen === 'done') {
        assert.equal(await view.locator('.mealart').count(), 0)
        assert.equal(await graphic.textContent(), '7:00 PM')
        assert.equal(await graphic.locator('span').evaluate(el => getComputedStyle(el).fontWeight), '400')
      }
      if (process.env.OUT && moving) {
        await p.waitForTimeout(145)
        await p.screenshot({path:process.env.OUT + '/' + engine.name() + '-open-' + screen + '.png'})
      }
      await p.locator('main .top [data-nav=back]').tap()
      await meal.waitFor()
      assert.equal(await p.evaluate(() => scrollY), position)
      assert.equal(await p.locator('.leaving-page, main.sliding').count(), 0)
    }
    await p.evaluate(() => scrollTo(0, 0))
    await settledScroll()
    const rect = await row.boundingBox()
    const x = rect.x + 210,
      y = rect.y + rect.height / 2
    const client = engine === chromium && (await p.context().newCDPSession(p))
    async function swipe(dx, cancel = false, dy = 0) {
      if (client) {
        const touch = (type, touchPoints) =>
          client.send('Input.dispatchTouchEvent', { type, touchPoints })
        await touch('touchStart', [{ x, y }])
        for (let i = 1; i <= 6; i++)
          await touch('touchMove', [{ x: x + (dx * i) / 6, y: y + (dy * i) / 6 }])
        await touch(cancel ? 'touchCancel' : 'touchEnd', [])
      } else {
        await p.mouse.move(x, y)
        await p.mouse.down()
        await p.mouse.move(x + dx, y + dy, { steps: 8 })
        await p.mouse.up()
      }
      await p.waitForTimeout(310)
    }
    await swipe(-12)
    assert.equal(await del.isEnabled(), false)
    if (client) {
      await swipe(-90, true)
      assert.equal(await del.isEnabled(), false)
      await swipe(-10, false, -80)
      assert.equal(await del.isEnabled(), false)
      await p.evaluate(() => window.scrollTo(0, 0))
      await p.waitForTimeout(350)
    }
    await swipe(-92)
    assert.ok(await del.isEnabled())
    assert.equal(await del.textContent(), '')
    assert.equal(await del.locator('svg').count(), 1)
    assert.equal(await del.getAttribute('aria-label'), 'Delete Pasta night from my list')
    assert.equal(writes, 0)
    const name = await row.locator('.name').boundingBox()
    assert.ok(name.x >= rect.x - 1)
    assert.ok(name.x + name.width <= (await del.boundingBox()).x)
    if (process.env.OUT)
      await p.screenshot({ path: process.env.OUT + '/' + engine.name() + '-swipe.png' })
    await swipe(84)
    assert.equal(await del.isEnabled(), false)
    await swipe(-186)
    assert.equal(writes, 0)
    const confirm = p.getByRole('button', { name: 'Delete meal', exact: true })
    for (const cancel of ['Cancel', 'Escape']) {
      await del.tap()
      await confirm.waitFor()
      if (cancel === 'Cancel') await p.getByRole('button', { name: 'Cancel', exact: true }).tap()
      else await p.keyboard.press('Escape')
      await item.locator('.meal-actions[aria-expanded=false]').waitFor()
      await row.evaluate(el => Promise.all(el.parentElement.getAnimations({ subtree: true }).map(a => a.finished)))
      assert.equal((await row.boundingBox()).x, rect.x)
      assert.equal(await del.isEnabled(), false)
      assert.equal(writes, 0)
      await swipe(-92)
    }
    await del.tap()
    await confirm.tap()
    await p.getByText('Try again.').waitFor()
    assert.equal(await p.locator('.meal-row').count(), 2)
    await del.tap()
    await confirm.tap()
    await p.getByText('Pasta night').waitFor({ state: 'detached' })
    assert.equal(writes, 2)
    assert.equal((await guestApi('session')).meals[0].done, true)
    await p.reload()
    await p.locator('[data-a="home"]').click()
    await row.waitFor()
    assert.match(await row.textContent(), /Supper/)
    await row.focus()
    await p.keyboard.press('Delete')
    await p.keyboard.press('Escape')
    assert.equal(await del.isEnabled(), false)
    await item.locator('.meal-actions').tap()
    await del.tap()
    await confirm.tap()
    await row.waitFor({ state: 'detached' })
    assert.equal((await hostApi('session')).meals.length, 0)
    assert.deepEqual(errors, [])
    console.log(engine.name(), reducedMotion, 'passed')
  } finally {
    await b.close()
  }
}
;(async () => {
  await check(chromium, 'no-preference')
  await check(webkit, 'no-preference')
  await check(chromium, 'reduce')
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
