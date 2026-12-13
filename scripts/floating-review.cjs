// Anonymous feed check for the desktop header and mobile dock. Neither flow submits a form.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const url = process.env.URL || 'http://localhost:4130'

async function review(engine, width, height) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.WEBKIT : process.env.BROWSER,
  })
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: width < 500,
      hasTouch: width < 500,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(12000)
    // Synthetic location outside the district boundaries keeps this a long scrolling feed.
    await page.addInitScript(() => {
      localStorage.setItem('exploreArea', JSON.stringify({lat:40.723, lon:-74.022, label:'Hudson'}))
      Object.defineProperty(navigator, 'geolocation', {value:undefined})
    })
    await page.goto(url)
    const rows = page.locator('#app .feed-list .venue-row')
    await rows.first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    const dock = page.locator('#app .explore-dock')
    const measure = () => dock.evaluate(el => {
      const buttons = [...el.querySelectorAll('button')]
      const [left, right] = buttons.map(b => b.getBoundingClientRect())
      const badge = document.querySelector('#nl-badge-frame')?.getBoundingClientRect()
      const hit = (x, y) => document.elementFromPoint(x, y)
      const reachable = buttons.every(b => {
        const r = b.getBoundingClientRect()
        return r.bottom <= innerHeight && r.top >= 0 &&
          b.contains(hit(r.left + r.width / 2, r.top + r.height / 2)) &&
          (!badge || badge.left >= r.right || badge.bottom <= r.top || badge.top >= r.bottom)
      })
      if (innerWidth >= 841) {
        const header = el.closest('.masthead').getBoundingClientRect()
        const cards = [...document.querySelectorAll('main .venue-row')].slice(0, 3)
        return {
          columns: cards.filter(card => card.offsetTop === cards[0].offsetTop).length,
          inHeader: header.top === 0 && left.top >= 0 && right.bottom <= header.bottom,
          reachable,
        }
      }
      const edge = el.getBoundingClientRect().bottom
      const inset = parseFloat(getComputedStyle(el).paddingBottom)
      const gingham = getComputedStyle(el, '::before')
      if (edge !== innerHeight || gingham.bottom !== '0px' ||
          [left, right].some(r => r.bottom !== edge - inset))
        throw Error('Explore dock must reach the screen edge and inset both buttons once')
      return {
        fixed: getComputedStyle(el).position === 'fixed',
        clear: getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)',
        gap: !el.contains(hit((left.right + right.left) / 2, left.top + 20)),
        reachable,
        bottom: innerHeight - left.bottom,
      }
    })
    const before = await measure()
    const desktop = width >= 841
    if (desktop) assert.deepEqual(before, {columns: width > 1000 ? 3 : 2, inHeader: true, reachable: true})
    else assert.equal(before.bottom, 12)
    if (width < 500) {
      // Simulate a phone with a home indicator and a changing browser toolbar.
      await page.evaluate(() => document.body.style.setProperty('--action-bottom', '34px'))
      await page.setViewportSize({ width, height: height + 60 })
      assert.deepEqual(await measure(), { ...before, bottom: 34 })
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.body.style.removeProperty('--action-bottom'))
    }
    for (let i = 0; i < 3; i++) {
      const count = await rows.count()
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight - innerHeight - 100))
      await rows.nth(count).waitFor({ state: 'attached' })
    }
    assert.ok(await page.evaluate(() => scrollY > innerHeight))
    assert.deepEqual(await measure(), desktop ? before : {
      fixed: true, clear: true, gap: true, reachable: true, bottom: before.bottom,
    })
    const label = engine.name() + width
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + label + '.png' })
    if (desktop) {
      await page.evaluate(() => scrollTo(0, 0))
      await page.setViewportSize({width: 390, height})
      assert.equal((await measure()).fixed, true)
      await page.setViewportSize({width, height})
      assert.deepEqual(await measure(), before)
    }
    const count = await rows.count()
    await dock.getByRole('button', { name: 'Join a table' }).click()
    await page.locator('#app [name="inviteURL"]').waitFor()
    await page.locator('#app .top button').first().click()
    await dock.getByRole('button', { name: 'Create a table' }).click()
    await page.locator('#app #plan').waitFor()
    console.log(label, count, 'restaurants, both actions opened')
  } finally {
    await browser.close()
  }
}

Promise.all([
  review(chromium, 1360, 864),
  review(chromium, 841, 720),
  review(chromium, 360, 740),
  review(webkit, 390, 790),
]).catch(error => {
  console.error(error)
  process.exitCode = 1
})
