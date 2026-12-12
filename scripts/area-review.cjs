// Optional browser check. Set URL to test an existing local or deployed instance.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const out = process.env.OUT
const base = process.env.URL || 'http://localhost:4130'
async function review() {
  const engine = process.env.WEBKIT ? webkit : chromium
  const browser = await engine.launch({ executablePath: process.env.WEBKIT || process.env.BROWSER })
  const phone = {
    viewport: { width: Number(process.env.WIDTH) || 390, height: 780 },
    isMobile: true,
    hasTouch: true,
  }
  const host = await browser.newPage(phone),
    guest = await browser.newPage(phone)
  let errors = []
  for (const p of [host, guest]) {
    p.setDefaultTimeout(10000)
    p.on('pageerror', (e) => errors.push(e.message))
  }
  const shot = async (p, n) => {
    if (!out) return
    fs.mkdirSync(out, { recursive: true })
    await p.waitForTimeout(350)
    await p.screenshot({ path: out + '/' + n + '.png' })
  }
  const tap = async (p, a) => p.locator(`[data-a="${a}"]`).first().tap()
  const invite = async () => {
    await tap(host, 'saveplan')
    const qr = await host.locator('img[alt="Invitation QR code"]').getAttribute('src')
    await tap(host, 'table')
    return new URL(qr, base).searchParams.get('url')
  }
  try {
    await host.goto(base)
    await tap(host, 'new')
    await host.fill('[name=area]', 'Soho')
    await host.fill('[name=name]', 'Mia')
    await shot(host, 'typed')
    await invite()
    await host.locator('.open-list').waitFor()
    await host.reload()
    await host.locator('.open-list').waitFor()
    assert.equal(await host.locator('[data-a=vote]').count(), 0)
    await tap(host, 'options')
    await tap(host, 'settings')
    await tap(host, 'editplan')
    assert.equal(await host.inputValue('#where'), 'Soho')
    await tap(host, 'pickarea')
    await tap(host, 'edit')
    assert.equal(await host.inputValue('#where'), 'Soho')
    console.log('Location-only invite, reload, edit and cancel passed')
    await host.goto(base)
    await tap(host, 'new')
    await host.fill('[name=name]', 'Mia')
    await host.locator('[name=invite]').check()
    await host.locator('[name=suggest]').check()
    await tap(host, 'pickarea')
    await host.locator('[data-a=usearea]:enabled').waitFor()
    await host.waitForSelector('img.leaflet-tile-loaded')
    await shot(host, 'picker')
    if (process.env.SEARCH) {
      await host.fill('input[name=q]', 'Tribeca, New York')
      await host.tap('#area-search button[type=submit]')
      await host.locator('.area-results button').first().tap()
      console.log('Found', await host.textContent('.pin-title'))
    }
    const before = await host.textContent('.pin-title')
    await host.locator('.area-map').tap({ position: { x: 70, y: 145 } })
    await host.waitForTimeout(300)
    if (!process.env.SEARCH) assert.notEqual(await host.textContent('.pin-title'), before)
    const circle = host.locator('.leaflet-overlay-pane path').first()
    const width = (await circle.boundingBox()).width
    await host.locator('#range').press('ArrowRight')
    assert.ok((await circle.boundingBox()).width > width)
    assert.equal(await host.textContent('output'), '0.6 mi')
    await shot(host, 'moved')
    await tap(host, 'usearea')
    await shot(host, 'chosen')
    assert.equal(await host.locator('[name=suggest]').isChecked(), true)
    await host.fill('#where', 'Lower Manhattan')
    const url = await invite()
    await host.locator('.open-list').waitFor()
    await shot(host, 'empty')
    await guest.goto(url)
    await guest.locator('[data-a=inviteMap]').waitFor()
    await shot(guest, 'invitation')
    await tap(guest, 'inviteMap')
    await guest.waitForSelector('.leaflet-overlay-pane path')
    await shot(guest, 'preview')
    await tap(guest, 'invitation')
    await tap(guest, 'in')
    await guest.fill('[name=name]', 'Sam')
    await tap(guest, 'reply')
    await tap(guest, 'map')
    await guest.waitForSelector('.leaflet-overlay-pane path')
    assert.match(await guest.textContent('h2'), /0\.6 mi/)
    await tap(guest, 'table')
    await tap(guest, 'add')
    await shot(guest, 'add')
    await guest.fill('#custom [name=name]', 'Corner café')
    await tap(guest, 'custom')
    await host.getByText('Corner café').first().waitFor({ timeout: 20000 })
    await tap(host, 'options')
    await tap(host, 'settings')
    await tap(host, 'editplan')
    await tap(host, 'pickarea')
    await host.locator('[data-a=usearea]:enabled').waitFor()
    assert.equal(await host.inputValue('#range'), '0.6')
    await host.locator('#range').press('End')
    await tap(host, 'usearea')
    await tap(host, 'saveplan')
    await host
      .getByText(/10 mi radius/)
      .first()
      .waitFor()
    await guest
      .getByText(/10 mi radius/)
      .first()
      .waitFor({ timeout: 20000 })
    await guest.reload()
    await guest
      .getByText(/10 mi radius/)
      .first()
      .waitFor()
    await tap(host, 'options')
    await tap(host, 'settings')
    await tap(host, 'editplan')
    await tap(host, 'unpin')
    await host.fill('#where', 'West Village')
    await tap(host, 'saveplan')
    await guest
      .getByText(/10 mi radius/)
      .first()
      .waitFor({ state: 'detached', timeout: 20000 })
    await tap(guest, 'options')
    await guest
      .getByText(/West Village/)
      .first()
      .waitFor()
    assert.deepEqual(errors, [])
    console.log('Map pin, radius, invite, guest map, first suggestion and host radius edit passed')
  } catch (e) {
    await shot(host, 'host-failure')
    await shot(guest, 'guest-failure')
    console.log(
      errors,
      await host.locator('#toast').allTextContents(),
      await guest.locator('#toast').allTextContents(),
    )
    throw e
  } finally {
    await browser.close()
  }
}
review().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
