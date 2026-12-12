// Run against localhost. For production, simulate the signed-in account and only test the expiring handoff.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.URL || 'http://localhost:4130'
const local = new URL(url).hostname === 'localhost'
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium

async function run() {
  const { seal } = await import('../web/transfer.js')
  const { diningProfile } = await import('../web/dining.js')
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
    const post = async (body) =>
      fetch(url + '/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
    const { box, handle, code } = await seal(profile)
    assert.ok((await post({ action: 'publishPicks', box, handle })).ok)
    if (!local)
      await page.route('**/api', async (route) => {
        const { action } = route.request().postDataJSON()
        if (action === 'session')
          return route.fulfill({
            json: { account: { username: 'synthetic', name: 'Tester' }, meals: [] },
          })
        if (action !== 'takePicks') return route.abort()
        return route.continue()
      })
    await page.goto(url)
    await tap('home')
    await page.getByText('Places to try', { exact: true }).waitFor()
    const accounts = await page.locator('.plate-button').count()
    if (local && accounts) {
      const signup = require('./test-account.cjs')
      await tap('profile')
      await tap('signup')
      await signup(page, 'Tester')
      await tap('home')
    }
    const menu = page.getByRole('button', { name: 'Profile menu' })
    const prefs = async () => {
      await menu.click()
      await tap('profile')
      await tap('preferences')
    }
    await prefs()
    await page.fill('[name=pair]', code.match(/.{4}/g).join(' '))
    await tap('importPicks')
    await page.getByText('Picked for you').waitFor()
    await page.reload()
    await page.locator('[data-screen=explore]').waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /Bilt|Example reward/)
    await tap('home')
    await page.getByText('Picked for you').waitFor()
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
    assert.equal((await post({ action: 'takePicks', handle })).status, 400)
    await tap('planPick')
    await page.locator('#chosen-benefit .dining-note').waitFor()
    await page.fill('[name=date]', new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))
    await page.locator('#chosen-benefit .dining-note').waitFor({ state: 'detached' })
    if (local) {
      if (!accounts) await page.fill('#plan [name=name]', 'Tester')
      await tap('saveplan')
      const src = await page.locator('img[alt="Invitation QR code"]').getAttribute('src')
      const guest = await browser.newPage(config)
      await guest.goto(new URL(src, url).searchParams.get('url'))
      await guest.locator('[data-a=in]').waitFor()
      assert.doesNotMatch(await guest.locator('body').innerText(), privateText)
      await page.goto(url)
      await page.reload()
    } else await tap('home')
    assert.ok(
      writes.every((w) => !w.includes(code) && !/visited|benefits|Example reward|555555/.test(w)),
    )
    await prefs()
    await tap('clearPicks')
    await page.getByText('Places to try', { exact: true }).waitFor()
    if (local && accounts) {
      await prefs()
      const next = await seal(profile)
      await post({ action: 'publishPicks', handle: next.handle, box: next.box })
      await page.fill('[name=pair]', next.code)
      await tap('importPicks')
      await page.getByText('Picked for you').waitFor()
      await menu.click()
      await tap('signout')
      await page.getByRole('button', { name: 'Sign in / Sign up' }).waitFor()
      assert.ok(
        await page.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('dining:'))),
      )
    }
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      local ? 'local flow with guest' : 'deployed flow with isolated test session',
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
