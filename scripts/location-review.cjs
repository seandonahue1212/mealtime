// Synthetic location, public listings and session. No live member or search calls.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const root = process.env.URL || 'http://127.0.0.1:4387'

async function review() {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true,
      geolocation: { latitude: 35.9651, longitude: -83.9207 }, permissions: ['geolocation'],
    })
    page.setDefaultTimeout(8000)
    await page.clock.setFixedTime(new Date('2026-12-13T06:00:00Z'))
    const errors = [], cities = [], localImages = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      if (request.resourceType() === 'image' && request.url().includes('/venue-')) localImages.push(request.url())
    })
    const session = Promise.withResolvers()
    const meals = [{ done:true, date:'2022-02-01', time:1080, area:'Asheville, NC', diningArea:'Royal Pines, NC' }]
    await page.route('**/api', async route => {
      if (route.request().postDataJSON().action === 'session') {
        await session.promise
        return route.fulfill({ json: { meals } })
      }
      return route.fulfill({ json: {} })
    })
    await page.route('**/city-restaurants?*', route => {
      const { search } = new URL(route.request().url())
      cities.push(search)
      const rows = [6, 5, 4, 3, 2, 1].map(n => ({
        place: {
          name: 'Place ' + n, id: 'us-' + n, area: 'Knoxville, TN', kind: 'Italian',
          address: n + ' Main St', cityId: '4740000', photos: [n + '-1'],
          lat: 35.9651 + n / 100, lon: -83.9207,
          reviewed:true,
        },
      }))
      return route.fulfill({ body: [...rows, {done:true}].map(r => JSON.stringify(r)).join('\n') + '\n' })
    })
    await page.addInitScript(() => {
      // Capture request order at the source, independent of network scheduling.
      const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
      window.photos = []
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        ...descriptor, set(value) {
          if (value.includes('otstatic.com')) window.photos.push(value.split('/').pop().split('?')[0])
          descriptor.set.call(this, value)
        },
      })
    })
    await page.route('https://resizer.otstatic.com/**', route => route.fulfill({ path:'web/venue-gran.webp' }))
    await page.goto(root, {waitUntil:'domcontentloaded'})
    await page.waitForFunction(() => window.photos.length === 6)
    assert.deepEqual(await page.evaluate(() => window.photos), ['1-1','2-1','3-1','4-1','5-1','6-1'])
    assert.deepEqual(cities, ['?city=4740000&preview=1'])
    session.resolve()
    await page.locator('#app .venue-row').first().waitFor()
    assert.deepEqual(localImages, [])
    assert.equal(await page.evaluate(() => localStorage.exploreArea), undefined)
    console.log('Local photos started before session completion. Only the city ID and preview flag were sent.')
    const field = page.locator('main #area-search input')
    async function checkHeading(city, state) {
      const heading = page.locator('main .feed-location')
      assert.equal(await heading.textContent(), 'Late night in ' + city)
      assert.equal(await heading.getAttribute('aria-label'), 'Late night in ' + city + ', change area')
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.exploreArea).label), city + ', ' + state)
    }
    async function edit(expected) {
      await page.locator('main .feed-location').click()
      assert.equal(await field.inputValue(), expected)
      await page.locator('main .city-search').click()
      assert.equal(await field.inputValue(), expected)
      assert.equal(await field.getAttribute('placeholder'), expected)
      assert.equal(await field.evaluate(q => q.value.slice(q.selectionStart,q.selectionEnd)), expected)
    }
    await edit('Knoxville')
    await page.keyboard.type('Boston')
    assert.equal(await field.inputValue(), 'Boston')
    await page.getByRole('option', {name:'Boston MA', exact:true}).waitFor()
    await page.context().clearPermissions()
    await page.addInitScript(() => {
      if (sessionStorage.noGPS) navigator.geolocation.getCurrentPosition = (ok,fail) => fail()
    })
    await page.evaluate(() => { sessionStorage.noGPS = '1' })
    await page.reload()
    await edit('Knoxville')
    await page.evaluate(() => localStorage.removeItem('lastExploreLabel'))
    await page.reload()
    await edit('Royal Pines')
    await field.press('Enter')
    await checkHeading('Royal Pines', 'NC')
    await page.locator('main .feed-location').click()
    await page.getByRole('button', {name:'Fletcher', exact:true}).waitFor()
    const strip = page.locator('main .wheel-strip')
    assert.ok((await strip.locator('button').allTextContents()).every(name => !/, [A-Z]{2}$/.test(name)))
    await page.locator('main .wheel-track').evaluate(track => {
      track.dispatchEvent(new WheelEvent('wheel', {deltaY:track.clientHeight / 5, cancelable:true}))
    })
    await page.locator('main .area-wheel:not(.moving)').waitFor()
    assert.equal(await field.inputValue(), 'Fletcher')
    await page.keyboard.press('ArrowUp')
    assert.equal(await field.inputValue(), 'Royal Pines')
    await page.keyboard.press('ArrowDown')
    assert.equal(await field.inputValue(), 'Fletcher')
    await page.locator('main .city-search').click()
    assert.equal(await field.inputValue(), 'Fletcher')
    await field.press('Enter')
    await checkHeading('Fletcher', 'NC')
    await page.reload()
    await edit('Fletcher')
    await field.fill('Boston')
    await page.getByRole('option', {name:'Boston MA', exact:true}).click()
    await checkHeading('Boston', 'MA')
    console.log('Late night headings, editor and wheel show names only. Results and saved cities retain states.')
    await page.reload()
    await edit('Boston')
    await page.evaluate(() => sessionStorage.removeItem('noGPS'))
    await page.context().grantPermissions(['geolocation'])
    await page.reload()
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = ok => {
        window.finishLocation = () => ok({ coords:{ latitude:40.722, longitude:-73.999 } })
      }
    })
    await page.locator('main .feed-location').click()
    await page.locator('main .city-search').click()
    await page.waitForFunction(() => window.finishLocation)
    await page.keyboard.type('Royal')
    await page.evaluate(() => window.finishLocation())
    assert.equal(await field.inputValue(), 'Royal')
    await page.reload()
    await page.locator('main .feed-location').click()
    await page.locator('main .city-search').click()
    await page.waitForFunction(() => document.querySelector('main #area-search input').value === 'Knoxville')
    await field.press('Enter')
    await page.locator('main .feed-location', {hasText:'near me'}).waitFor()
    assert.equal(await page.evaluate(() => localStorage.exploreArea), undefined)
    console.log('Location editing preserved current, remembered, and past meal areas in order.')

    // In the desktop phone frame the full name is wider than the underline.
    await page.setViewportSize({width: 500, height: 812})
    await page.context().setGeolocation({latitude:40.722, longitude:-73.999})
    await page.reload()
    await page.locator('main .feed-location', {hasText:'SoHo'}).click()
    await page.locator('main .wheel-strip .current').waitFor()
    await page.evaluate(() => document.fonts.ready)
    for (let i = 0; i < 9 && await field.inputValue() !== 'Greenwich Village'; i++)
      await page.keyboard.press('ArrowDown')
    const current = page.locator('main .wheel-strip .current')
    assert.equal(await current.textContent(), 'Greenwich Village')
    await page.evaluate(() => Promise.allSettled(document.getAnimations().map(a => a.finished)))
    assert.ok(await current.evaluate(button => {
      const line = button.closest('.wheel-names').querySelector('.wheel-line').getBoundingClientRect()
      return button.scrollWidth > button.clientWidth && getComputedStyle(button).textOverflow === 'ellipsis'
        && Math.abs(button.getBoundingClientRect().right - line.right) < 1
    }))
    await current.tap()
    await page.locator('main .feed-location', {hasText:'Late night in Greenwich Village'}).waitFor()
    assert.deepEqual(errors, [])
    console.log('The truncated center row selects the full neighborhood name.')
  } finally {
    await browser.close()
  }
}
review().catch(error => { console.error(error); process.exitCode = 1 })
