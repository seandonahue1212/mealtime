// Exercise full pages even for venues that usually have a fresh local menu.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const signup = require('./test-account.cjs')
const url = process.env.URL || 'http://localhost:4130'
assert(['localhost', '127.0.0.1'].includes(new URL(url).hostname))

async function review(engine, executablePath) {
  const browser = await engine.launch({ executablePath })
  const calls = [], errors = []
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', { value: undefined }))
    await page.route('**/places?*', async route => {
      const response = await route.fetch()
      await route.fulfill({ json: { ...await response.json(), seedRefresh: 0 } })
    })
    await page.route('**/api', async route => {
      const data = route.request().postDataJSON()
      if (data.action === 'checkPolicy') return route.fulfill({json:{status:'unavailable'}})
      if (data.action !== 'venueMenu') return route.continue()
      calls.push(data)
      return route.fulfill({ json: {
        sections: [{ title: 'Dinner', items: [{ name: data.pid, description: '', price: '' }] }],
        updatedAt: Date.now(),
      } })
    })
    const tap = action => page.locator('#app [data-a="' + action + '"]').click()
    const complete = async expected => {
      const end = Date.now() + 7000
      while (calls.length < expected && Date.now() < end) await page.waitForTimeout(25)
      assert.equal(calls.length, expected)
      assert.equal(new Set(calls.map(c => c.pid)).size, expected)
      for (const c of calls) assert.deepEqual(c, {action: 'venueMenu', pid: c.pid, preview: true})
    }
    await page.goto(url)
    await complete(40)
    await tap('around')
    await tap('neighborhood:3')
    await complete(80)
    await tap('venue:20')
    await page.locator('#app .venue-menu li').first().waitFor()
    await tap('explore')
    await tap('new')
    await page.fill('#plan [name=area]', 'Tribeca')
    await tap('saveplan')
    await signup(page, 'Preload review')
    await tap('newplace')
    const input = page.locator('#restaurant-query')
    await input.fill('10025')
    await complete(105)
    await page.locator('#restaurant-results').getByText('Show more').click()
    await complete(130)
    await input.fill('Astoria')
    await page.locator('#restaurant-results .branch').first().waitFor()
    await input.fill('Crown Fried Chicken')
    await complete(155)
    await page.locator('#restaurant-results .branch').nth(24).click()
    await page.locator('#app .venue-menu li').first().waitFor()
    await complete(155)
    assert.deepEqual(errors, [])
    console.log(engine.name(), '40 + 40 feed menus, 25 + 25 location matches, 25 name matches, no duplicate taps')
  } finally {
    await browser.close()
  }
}
;(async () => {
  await review(chromium, process.env.BROWSER)
  await review(webkit, process.env.WEBKIT)
})().catch(error => { console.error(error); process.exitCode = 1 })
