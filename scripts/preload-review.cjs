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
    const { venues } = await import('../netlify/server/meal.mjs')
    const buffered = () => page.waitForFunction(() => document.querySelectorAll('#app .venue-row').length === 101)
    await buffered()
    const firstCount = calls.length
    assert.ok(firstCount > 0 && firstCount <= 8)
    await tap('around')
    await page.getByRole('button', {name:'Chinatown', exact:true}).click()
    await page.locator('.feed-location', { hasText: 'Chinatown' }).waitFor()
    await buffered()
    const menus = new Set(calls.map(c => c.pid))
    assert.ok(menus.size > firstCount && menus.size <= firstCount + 8)
    await complete(menus.size)
    // Stay at the top to isolate tap reuse from the rolling scroll buffer.
    await tap('venue:0')
    await page.locator('#app .venue-menu li').first().waitFor()
    await tap('explore')
    await tap('new')
    await page.fill('#plan [name=area]', 'Tribeca')
    await tap('saveplan')
    await signup(page, 'Preload review')
    await tap('newplace')
    const input = page.locator('#restaurant-query')
    await input.fill('Queens')
    await complete(menus.size + 25)
    await page.locator('#restaurant-results').getByText('Show more').click()
    await complete(menus.size + 50)
    await input.fill('Astoria')
    await page.locator('#restaurant-results .branch').first().waitFor()
    await input.fill('Sushi')
    const { searchCity, cityPlaces } = await import('../web/nyc.js')
    const places = cityPlaces(require('../web/nyc.json'), venues)
    for (const [query, amount] of [['Queens',50],['Sushi',25]]) {
      for (const p of searchCity(places,query).slice(0,amount)) menus.add(p.photo || p.id)
    }
    await complete(menus.size)
    await page.locator('#restaurant-results .branch').nth(24).click()
    await page.locator('#app .venue-menu li').first().waitFor()
    await complete(menus.size)
    await page.addInitScript(() => {
      sessionStorage.removeItem('pendingPlan')
      Object.defineProperty(navigator, 'connection', { value: {saveData:true} })
    })
    await page.goto(url)
    await page.locator('#app .venue-row').first().waitFor()
    await page.waitForTimeout(500)
    assert.equal(await page.locator('#app .venue-row img[loading=eager]').count(), 1)
    assert.equal(calls.length, menus.size)
    assert.deepEqual(errors, [])
    console.log(engine.name(), '100 ahead, 25 + 25 location matches, 25 name matches, no duplicate taps')
  } finally {
    await browser.close()
  }
}
;(async () => {
  await review(chromium, process.env.BROWSER)
  await review(webkit, process.env.WEBKIT)
})().catch(error => { console.error(error); process.exitCode = 1 })
