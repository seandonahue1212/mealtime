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
    const errors = [], cities = [], localImages = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => {
      if (request.resourceType() === 'image' && request.url().includes('/venue-')) localImages.push(request.url())
    })
    const session = Promise.withResolvers()
    await page.route('**/api', async route => {
      if (route.request().postDataJSON().action === 'session') await session.promise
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
          reservation: 'https://www.opentable.com/r/place-' + n,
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
    assert.deepEqual(errors, [])
    console.log('Local photos started before session completion. Only the city ID and preview flag were sent.')
  } finally {
    await browser.close()
  }
}
review().catch(error => { console.error(error); process.exitCode = 1 })
