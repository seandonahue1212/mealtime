// Synthetic session only. Never connect to a real member or write to the deployed app.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.URL || 'http://localhost:4130'
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium

async function run() {
  const { diningProfile, recommend } = await import('../web/dining.js')
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.WEBKIT : process.env.BROWSER,
  })
  try {
    const config = {
      isMobile: true,
      hasTouch: true,
      viewport: { width: 393, height: 759 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    }
    const page = await browser.newPage(config)
    page.setDefaultTimeout(8500)
    const tap = (a) =>
      page
        .locator('[data-a="' + a + '"]')
        .first()
        .click()
    const shot = async (label) => {
      if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + label + '.png' })
    }
    const errors = [],
      writes = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('request', (req) => {
      if (req.method() === 'POST') writes.push(req.postData())
    })
    const catalog = await fetch(url + '/places').then((r) => r.json())
    const pep = catalog.find((p) => p.id === 'pep')
    const until = new Date(Date.now() + 3 * 86400000).toISOString()
    const profile = diningProfile(
      catalog,
      [{ merchantName: 'Gran Morsi', amount: 555555 }],
      [
        {
          merchantName: pep.name,
          address: pep.address,
          description: 'Example reward',
          terms: 'Example payment terms',
          eligible: true,
          expiresAt: until,
        },
      ],
      [],
    )
    let enabled = false,
      reads = 0
    await page.route('**/api', async (route) => {
      const { action, date } = route.request().postDataJSON()
      if (action === 'session')
        return route.fulfill({
          json: {
            account: { username: 'synthetic', name: 'Tester' },
            meals: [],
            bilt: {
              member: true,
              connected: enabled,
              personalized: enabled,
              until: Date.now() + 900000,
            },
          },
        })
      if (action === 'biltRecommendations') {
        reads++
        const order = recommend(catalog, profile, date).map((p) => p.id)
        return route.fulfill({ json: { profile, order } })
      }
      if (action === 'biltDisconnect') {
        enabled = false
        return route.fulfill({ json: { member: true, connected: false } })
      }
      return route.fulfill({ json: {} })
    })
    const plate = page.getByRole('button', { name: 'My profile' })
    await page.goto(url)
    await tap('home')
    await page.getByText('Places to try', { exact: true }).waitFor()
    assert.equal(reads, 0)
    await plate.click()
    await page.locator('#profileForm').waitFor()
    assert.doesNotMatch(await page.locator('#profileForm').innerText(), /Bilt|Import picks/)
    await page.evaluate(() => localStorage.setItem('dining:synthetic', 'old preferences'))
    enabled = true
    await page.reload()
    await page.locator('[data-screen=explore]').waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /Bilt|Example reward/)
    await tap('home')
    await page.getByText('Picked for you').waitFor()
    assert.equal(reads, 1)
    assert.ok(
      await page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('dining:'))),
    )
    await page.evaluate(() => document.fonts.ready)
    await shot('personal')
    assert.equal(await page.locator('.pick-card strong').first().innerText(), 'Pepolino')
    const privateText = /example reward|benefit|bilt|555555/i
    assert.doesNotMatch(await page.locator('body').innerText(), privateText)
    await tap('allPicks')
    assert.doesNotMatch(await page.locator('body').innerText(), privateText)
    await page.getByRole('button', { name: /Pepolino/ }).click()
    await page.getByText('Example reward').waitFor()
    await shot('benefit')
    await tap('planPick')
    await page.locator('#chosen-benefit .dining-note').waitFor()
    await page.fill('[name=date]', new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))
    await page.locator('#chosen-benefit .dining-note').waitFor({ state: 'detached' })
    await page.reload()
    await plate.click()
    await page.locator('#profileForm [name=defaultArea]').fill('SoHo')
    await tap('connection')
    await tap('profile')
    assert.equal(await page.inputValue('#profileForm [name=defaultArea]'), 'SoHo')
    await tap('connection')
    await tap('disconnectBilt')
    await page.locator('[data-a=disconnectBilt]').waitFor({ state: 'detached' })
    await page.reload()
    await tap('home')
    await page.getByText('Places to try', { exact: true }).waitFor()
    assert.ok(writes.every((w) => !/visited|benefits|Example reward|555555/.test(w)))
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      'automatic suggestions and disconnect with an isolated session',
      'passed',
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 300))
  process.exitCode = 1
})
