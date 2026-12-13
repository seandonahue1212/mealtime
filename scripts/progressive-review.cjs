// Hold the opening previews and finish later menus out of order.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium
const root = process.env.URL || 'http://127.0.0.1:4388'

async function review() {
  const browser = await engine.launch({executablePath: engine === webkit ? process.env.WEBKIT : process.env.BROWSER})
  try {
    const page = await browser.newPage({viewport:{width:390,height:780}, isMobile:true, hasTouch:true, reducedMotion:'no-preference'})
    page.setDefaultTimeout(12000)
    const held = new Map(), errors = []
    let hold = true
    page.on('pageerror', err => errors.push(err.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', {value:undefined}))
    await page.route('**/places?*', async route => {
      const response = await route.fetch()
      await route.fulfill({json:{...await response.json(),seedRefresh:0}})
    })
    await page.route('**/api', async route => {
      const { action, pid } = route.request().postDataJSON()
      if (action !== 'venueMenu') return route.fulfill({json:{}})
      if (hold) {
        const gate = Promise.withResolvers()
        held.set(pid, gate)
        await gate.promise
      }
      return route.fulfill({json:{sections:[{title:'Dinner', items:[{name:pid,price:'$10'}]}]}})
    })
    const rows = page.locator('main .venue-row')
    const ids = () => rows.locator('.price-tier').evaluateAll(nodes => nodes.map(n => n.dataset.tier))
    const count = n => page.waitForFunction(n => document.querySelectorAll('main .venue-row').length === n, n)
    await page.goto(root)
    await rows.first().waitFor()
    const opening = await ids()
    assert.ok(opening.length > 8)
    const end = Date.now() + 5000
    while (held.size < 8 && Date.now() < end) await page.waitForTimeout(20)
    const extra = [...held.keys()].filter(id => !opening.includes(id))
    assert.equal(extra.length, 4)
    assert.deepEqual(await ids(), opening)
    assert.equal(await page.locator('main .venue-row.pan-pending').count(), 0)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForFunction(() => {
      const pan = document.querySelector('main .saute-pan')
      return pan && getComputedStyle(pan).opacity === '1' && pan.getBoundingClientRect().bottom < innerHeight
    })
    const anchor = rows.nth(opening.length - 1)
    const anchorTop = await anchor.evaluate(row => row.getBoundingClientRect().top)
    const checkRise = async index => {
      const motion = await page.waitForFunction(i => {
        const row = document.querySelectorAll('main .venue-row')[i]
        const style = getComputedStyle(row)
        if (+style.opacity > 0 && +style.opacity < 1 && new DOMMatrix(style.transform).m42 > 0) return row.getAnimations()[0]
      }, index)
      await motion.evaluate(a => a.finished.then(() => true))
      assert.deepEqual(await rows.nth(index).evaluate(row => [getComputedStyle(row).opacity, getComputedStyle(row).transform]), ['1','none'])
    }
    const released = []
    for (const id of [extra[2], extra[0], extra[3]]) {
      held.get(id).resolve()
      released.push(id)
      await count(opening.length + released.length)
      assert.deepEqual(await ids(), [...opening, ...released])
      if (released.length === 1) {
        await checkRise(opening.length)
        assert.ok(Math.abs(await anchor.evaluate(row => row.getBoundingClientRect().top) - anchorTop) < 1)
        await page.evaluate(() => scrollTo(0,0))
        await page.waitForTimeout(100)
      }
    }
    const enter = index => rows.nth(index).evaluate(row => row.scrollIntoView({block:'end'}))
    await enter(opening.length + 1)
    await checkRise(opening.length + 1)
    await page.evaluate(() => scrollTo(0,0))
    await page.waitForTimeout(100)
    await enter(opening.length)
    await page.waitForTimeout(100)
    assert.equal(await rows.nth(opening.length).evaluate(row => row.getAnimations().length), 0)
    await page.emulateMedia({reducedMotion:'reduce'})
    await enter(opening.length + 2)
    await page.waitForTimeout(100)
    assert.deepEqual(await rows.nth(opening.length + 2).evaluate(row => [getComputedStyle(row).opacity, row.getAnimations().length]), ['1',0])
    await page.evaluate(() => scrollTo(0,0))
    await page.waitForTimeout(100)
    // A burst of ready results must still paint at most one addition per frame.
    await page.evaluate(() => {
      window.steps = []
      let last = document.querySelectorAll('main .venue-row').length
      function sample() {
        const n = document.querySelectorAll('main .venue-row').length
        window.steps.push(n - last)
        last = n
        if (n < 101) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    hold = false
    for (const gate of held.values()) gate.resolve()
    await count(101)
    await page.waitForTimeout(200)
    assert.equal(await rows.count(), 101)
    assert.equal(await page.evaluate(() => Math.max(...window.steps)), 1)
    const first = await ids()
    assert.equal(new Set(first).size, 101)
    await rows.nth(12).evaluate(row => row.scrollIntoView({block:'start'}))
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('main .venue-row')]
      const cursor = rows.findIndex(row => row.getBoundingClientRect().bottom > 0)
      return cursor >= 10 && rows.length === cursor + 101
    })
    const after = await ids()
    assert.deepEqual(after.slice(0,101), first)
    await page.evaluate(() => scrollTo(0,0))
    await page.waitForTimeout(200)
    assert.deepEqual(await ids(), after)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'opening preserved, one upward fade per new card, reduced motion, completion order, 100 ahead, stable on scroll back')
  } finally {
    await browser.close()
  }
}
review().catch(err => { console.error(err); process.exitCode = 1 })
