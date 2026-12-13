const signup = require('./test-account.cjs')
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
    viewport: {
      width: Number(process.env.WIDTH) || 390,
      height: Number(process.env.HEIGHT) || 780,
    },
    isMobile: true,
    hasTouch: true,
  }
  const host = await browser.newPage(phone),
    guest = await browser.newPage(phone)
  let errors = []
  for (const p of [host, guest]) {
    p.setDefaultTimeout(18000)
    p.on('console', (msg) => {
      if (msg.text().startsWith('Map initialization')) errors.push(msg.text())
      if (msg.type() === 'error' || msg.text().startsWith('Map '))
        console.log(msg.text().slice(0, 280))
    })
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
    await signup(host, 'Mia')
    await host.fill('[name=area]', 'Soho')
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
    assert.equal(await host.locator('#plan .copy').count(), 0)
    await tap(host, 'pickarea')
    await host.waitForSelector('.area-map[data-loaded]')
    await tap(host, 'edit')
    assert.equal(await host.inputValue('#where'), 'Soho')
    console.log('Location-only invite, reload, edit and cancel passed')
    await host.goto(base)
    await tap(host, 'new')
    await host.evaluate(async () => {
      await import('/maplibre-gl.js')
      const gl = window.maplibregl
      gl.Map = class extends gl.Map {
        constructor(options) {
          super(options)
          window.reviewMap = this
        }
      }
    })
    await host.locator('[name=invite]').check()
    await host.locator('[name=suggest]').check()
    await tap(host, 'pickarea')
    await host.locator('[data-a=usearea]:enabled').waitFor()
    await host.waitForSelector('.area-map[data-loaded]')
    assert.equal(await host.textContent('output'), '0.15 mi')
    await shot(host, 'picker')
    await host.locator('#range').fill('0.5')
    if (process.env.SEARCH) {
      await host.fill('input[name=q]', 'Tribeca, New York')
      await host.tap('#area-search button[type=submit]')
      await host.locator('.area-results button').first().tap()
      console.log('Found', await host.textContent('.pin-title'))
    }
    const before = await host.getAttribute('.pin-title', 'title')
    await host.locator('.area-map').tap({ position: { x: 70, y: 145 } })
    await host.waitForTimeout(300)
    if (!process.env.SEARCH) assert.notEqual(await host.getAttribute('.pin-title', 'title'), before)
    const circle = host.locator('.area-ring')
    const map = host.locator('.area-map')
    const checkRing = async () => {
      const area = await map.boundingBox()
      const ring = await circle.boundingBox()
      assert.ok(Math.abs(ring.width - Math.min(area.width * 0.75, area.height - 56)) < 1)
      assert.ok(Math.abs(ring.height - ring.width) < 1)
      assert.ok(Math.abs(ring.x + ring.width / 2 - area.x - area.width / 2) < 1)
      assert.ok(Math.abs(ring.y + ring.height / 2 - area.y - area.height / 2) < 1)
    }
    await checkRing()
    const pin = await host.getAttribute('.pin-title', 'title')
    const tileScale = () => host.evaluate(() => 512 * 2 ** window.reviewMap.getZoom())
    const range = host.locator('#range')
    assert.equal(await range.getAttribute('step'), 'any')
    assert.equal(await host.textContent('output'), '0.50 mi')
    const initialScale = await tileScale()
    await host.tap('.maplibregl-ctrl-zoom-in')
    await host.waitForTimeout(450)
    await checkRing()
    assert.equal(await host.textContent('output'), '0.25 mi')
    await host.tap('.maplibregl-ctrl-zoom-out')
    await host.waitForTimeout(450)
    assert.equal(await host.textContent('output'), '0.50 mi')
    if (engine === chromium) {
      const session = await host.context().newCDPSession(host)
      const area = await map.boundingBox()
      const pinch = async (type, offset) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: offset
            ? [-1, 1].map((side, id) => ({
                x: area.x + area.width / 2 + side * offset,
                y: area.y + area.height / 2,
                id,
              }))
            : [],
        })
      await pinch('touchStart', 40)
      await pinch('touchMove', 60)
      await pinch('touchMove', 80)
      await host.waitForTimeout(80)
      await pinch('touchEnd')
      await checkRing()
      assert.ok(Math.abs(Number(await range.inputValue()) - 0.25) < 0.01)
      await range.fill('0.5')
      await session.detach()
    }
    const box = await range.boundingBox()
    const trackX = box.x + 14
    const trackY = box.y + box.height / 2
    const position = (fraction) => trackX + (box.width - 28) * fraction
    await host.mouse.move(position((0.5 - 0.05) / 1.45), trackY)
    await host.mouse.down()
    const radii = []
    for (let x = 0; x <= 12; x++) {
      await host.mouse.move(position(0.36) + x, trackY)
      const current = Number(await range.inputValue())
      assert.equal(await host.textContent('output'), current.toFixed(2) + ' mi')
      await checkRing()
      assert.ok(Math.abs((await tileScale()) / initialScale - 0.5 / current) < 0.01)
      radii.push(current)
    }
    await host.mouse.up()
    assert.ok(new Set(radii).size > 10, 'Slider should respond to single-pixel movement')
    await checkRing()
    assert.equal(await host.getAttribute('.pin-title', 'title'), pin)
    await range.press('Home')
    assert.equal(await host.textContent('output'), '0.05 mi')
    await checkRing()
    await shot(host, 'minimum')
    await host.evaluate(() => window.reviewMap.jumpTo({ center: [-73.9936, 40.7237] }))
    await range.fill('0.15')
    await range.blur()
    await host.waitForFunction(() => window.reviewMap.loaded())
    await checkRing()
    await shot(host, 'reference')
    // Pick a visible restaurant and check the exact same label before hover,
    // while hovering, and when the pin is centered over its text.
    const target = await host.evaluate(() => {
      const m = window.reviewMap
      const { clientWidth: w, clientHeight: h } = m.getContainer()
      for (const f of m.queryRenderedFeatures({ layers: ['restaurants'] })) {
        const { x, y } = m.project(f.geometry.coordinates)
        if (x > 60 && x < w - 60 && y > 45 && y < h - 70) {
          return { name: f.properties.name, x, y: y + 14 }
        }
      }
    })
    assert.ok(target, 'Expected a visible restaurant in the reference neighborhood')
    const visible = async (x, y) =>
      host.evaluate(
        ({ x, y, name }) =>
          window.reviewMap
            .queryRenderedFeatures([x, y], { layers: ['restaurants'] })
            .some((f) => f.properties.name === name),
        { x, y, name: target.name },
      )
    const bounds = await map.boundingBox()
    assert.ok(await visible(target.x, target.y))
    await host.mouse.move(bounds.x + target.x, bounds.y + target.y)
    await host.waitForTimeout(250)
    assert.ok(await visible(target.x, target.y))
    await map.tap({ position: { x: target.x, y: target.y } })
    await host.waitForFunction(() => window.reviewMap.loaded())
    await host.waitForTimeout(250)
    await shot(host, 'pin-over-label')
    assert.ok(
      await visible(bounds.width / 2, bounds.height / 2),
      'Restaurant disappeared under the pin',
    )
    console.log('Restaurant label held position on hover and remained visible under the pin')
    await host.evaluate(() => window.reviewMap.jumpTo({ center: [-73.9936, 40.7237] }))
    await range.fill('0.60321')
    assert.equal(await host.textContent('output'), '0.60 mi')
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
    await guest.waitForSelector('.area-map[data-loaded] .shared-ring')
    await shot(guest, 'preview')
    await tap(guest, 'invitation')
    await tap(guest, 'inviteLogin')
    await tap(guest, 'signup')
    await signup(guest, 'Sam')
    await tap(guest, 'reply')
    await tap(guest, 'map')
    await guest.waitForSelector('.area-map[data-loaded] .shared-ring')
    assert.match(await guest.textContent('h2'), /0\.60 mi/)
    await tap(guest, 'table')
    await tap(guest, 'add')
    await shot(guest, 'add')
    await guest.locator('main #restaurant-query').fill('Pepolino')
    await guest.locator('main .restaurant-result').filter({hasText:'Pepolino'}).first().locator('.add-result').click()
    await host.getByText('Pepolino').first().waitFor({ timeout: 20000 })
    await tap(host, 'options')
    await tap(host, 'settings')
    await tap(host, 'editplan')
    await tap(host, 'pickarea')
    await host.locator('[data-a=usearea]:enabled').waitFor()
    assert.ok(Math.abs(Number(await host.inputValue('#range')) - 0.60321) < 1e-6)
    await host.locator('#range').press('End')
    assert.equal(await host.textContent('output'), '1.50 mi')
    await checkRing()
    await shot(host, 'maximum')
    await tap(host, 'usearea')
    await tap(host, 'saveplan')
    await host
      .getByText(/1\.50 mi radius/)
      .first()
      .waitFor()
    await guest
      .getByText(/1\.50 mi radius/)
      .first()
      .waitFor({ timeout: 20000 })
    await guest.reload()
    await guest
      .getByText(/1\.50 mi radius/)
      .first()
      .waitFor()
    await tap(host, 'options')
    await tap(host, 'settings')
    await tap(host, 'editplan')
    await tap(host, 'unpin')
    await host.fill('#where', 'West Village')
    await tap(host, 'saveplan')
    await guest
      .getByText(/1\.50 mi radius/)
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
      await host.locator('.action-error').allTextContents(),
      await guest.locator('.action-error').allTextContents(),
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
