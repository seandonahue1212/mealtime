// Run against a local Mealtime instance. Intercept writes to test latency and failure safely.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const base = process.env.URL || 'http://localhost:4130'
const out = process.env.OUT || 'output/playwright/touch'
fs.mkdirSync(out, { recursive: true })
async function check(engine, reducedMotion) {
  const name = engine.name() + '-' + reducedMotion
  const executablePath = engine === webkit ? process.env.WEBKIT : process.env.BROWSER
  const b = await engine.launch({ executablePath })
  const p = await b.newPage({
    viewport: { width: 393, height: 759 },
    hasTouch: true,
    isMobile: true,
    reducedMotion,
  })
  const errors = []
  p.on('pageerror', (error) => errors.push(error.message))
  p.setDefaultTimeout(6500)
  let requests = 0
  let release
  const pause = new Promise((resolve) => {
    release = resolve
  })
  await p.route('**/api', async (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'session')
      return route.fulfill({ json: { account: { username: 'sam', name: 'Sam' }, meals: [] } })
    // A background venue policy lookup isn't a second save.
    if (action === 'planPolicy') return route.fulfill({ json: {} })
    requests++
    if (requests === 1) await pause
    await route.fulfill({ json: { error: 'Try again shortly.' } })
  })
  await p.addInitScript(() => {
    window.haptics = []
    window.webkit = {
      messageHandlers: { feedback: { postMessage: (s) => window.haptics.push(s) } },
    }
  })
  const get = (a) => p.locator('#app [data-a="' + a + '"]').first()
  const shot = (key) => p.screenshot({ path: out + '/' + name + '-' + key + '.png' })
  async function checkPress(selector, property) {
    const control = p.locator('main ' + selector).first()
    const result = await control.evaluate((el, prop) => {
      const before = getComputedStyle(el).getPropertyValue(prop)
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
      const motion = el.getAnimations().find(a => a.transitionProperty === prop)
      motion?.finish()
      const pressed = getComputedStyle(el).getPropertyValue(prop)
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }))
      const release = el.getAnimations().find(a => a.transitionProperty === prop)
      return { changed: before !== pressed, press: !!motion, release: !!release }
    }, property)
    const animated = reducedMotion !== 'reduce'
    assert.deepEqual(result, { changed: true, press: animated, release: animated }, selector)
  }
  const face = (el) =>
    el.evaluate((e) => {
      const s = getComputedStyle(e, '::before')
      return [s.boxShadow, s.transform, s.filter, s.backgroundColor, s.backgroundImage]
    })
  try {
    await p.goto(base + '/#meals')
    const plan = get('new')
    await plan.waitFor()
    await p.evaluate(() => document.fonts.ready)
    await checkPress('.month', 'opacity')
    await checkPress('.day:not(.on)', 'background-color')
    await checkPress('.link', 'opacity')
    // Both utensils must finish on the original screen, even with unequal durations.
    if (reducedMotion !== 'reduce')
      await p.addStyleTag({ content: '.plate-button .knife { transition-duration: 360ms !important }' })
    const profileButton = p.getByRole('button', { name: 'My profile' })
    await profileButton.evaluate(button => {
      window.landed = []
      button.addEventListener('transitionend', event => {
        if (button.isConnected && event.propertyName === 'transform')
          window.landed.push(event.target.getAttribute('class'))
      })
    })
    await profileButton.tap()
    const entry = await p.waitForFunction(() => {
      const plate = document.querySelector('main .profile-heading .plate')
      if (plate) return { x: new DOMMatrix(getComputedStyle(plate).transform).m41 }
    })
    assert.equal((await entry.jsonValue()).x > 0, reducedMotion !== 'reduce')
    if (reducedMotion !== 'reduce') await p.waitForFunction(() => window.landed.length === 2)
    assert.deepEqual(await p.evaluate(() => window.landed.sort()),
      reducedMotion === 'reduce' ? [] : ['fork', 'knife'])
    await p.waitForFunction(() => !document.querySelector('.leaving-page') &&
      !document.querySelector('main .profile-heading').getAnimations({subtree:true}).length)
    await shot('profile')
    assert.equal(await p.inputValue('#profileForm [name=display]'), 'Sam')
    await p.locator('#profileForm [name=defaultArea]').waitFor()
    await p.locator('#profileForm [name=budget]').waitFor()
    await get('preference:cuisine').waitFor()
    await get('preference:diet').waitFor()
    await get('home').tap()
    await plan.waitFor()
    const box = await plan.boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const start = await face(plan)
    assert.equal(start[3], 'rgb(191, 35, 59)')
    assert.equal(start[4], 'none')
    assert.doesNotMatch(start[0], /inset/)
    const day = await p.locator('.day.on').evaluate(el => {
      const s = getComputedStyle(el)
      return [s.backgroundColor, s.backgroundImage]
    })
    assert.deepEqual(day, start.slice(3))
    await shot('idle')
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.waitForTimeout(90)
    const contact = await face(plan)
    assert.notEqual(start[0], contact[0])
    assert.equal(contact[1] === 'none', reducedMotion === 'reduce')
    assert.deepEqual(await plan.boundingBox(), box)
    await shot('down')
    await p.mouse.move(x, y - 90)
    await p.mouse.up()
    await p.waitForTimeout(230)
    assert.deepEqual(await face(plan), start)
    assert.equal(await get('saveplan').count(), 0)
    if (engine === chromium) {
      const client = await p.context().newCDPSession(p)
      const touch = (type, points = []) =>
        client.send('Input.dispatchTouchEvent', { type, touchPoints: points })
      for (const cancel of ['touchCancel', 'scroll']) {
        await touch('touchStart', [{ x, y }])
        assert.equal(await plan.getAttribute('data-contact'), '')
        if (cancel === 'scroll') {
          await touch('touchMove', [{ x, y: y - 120 }])
          await touch('touchEnd')
        } else await touch('touchCancel')
        await p.waitForTimeout(230)
        assert.equal(await plan.getAttribute('data-contact'), null)
        assert.equal(await get('saveplan').count(), 0)
      }
      // The calendar permits pinch zoom. Restore the scale before testing taps.
      const fingers = (offset) => [
        { id: 1, x: 196 - offset, y: 370 },
        { id: 2, x: 196 + offset, y: 370 },
      ]
      await touch('touchStart', fingers(30))
      for (let offset = 40; offset <= 160; offset += 10) await touch('touchMove', fingers(offset))
      await touch('touchEnd')
      assert.ok(await p.evaluate(() => visualViewport.scale > 1))
      await client.send('Emulation.setPageScaleFactor', {pageScaleFactor:1})
      await p.waitForFunction(() => visualViewport.scale === 1)
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }
    assert.equal(await p.evaluate(() => window.haptics.includes('impact')), false)
    await plan.tap()
    await get('saveplan').waitFor()
    await checkPress('.title-field button', 'background-color')
    assert.equal(await p.evaluate(() => window.haptics.filter((x) => x === 'impact').length), 1)
    assert.equal(await p.locator('#plan [name=name]').count(), 0)
    await p.fill('[name=area]', 'Tribeca')
    await get('quick:pep').tap()
    await p.locator('input[name=invite]').check()
    const save = get('saveplan')
    await save.tap()
    await save.tap()
    await p.getByText('Saving meal…', { exact: true }).first().waitFor()
    await shot('pending')
    assert.equal(requests, 1)
    assert.equal(await save.getAttribute('aria-busy'), 'true')
    release()
    await p.getByText('Try again shortly.').waitFor()
    assert.equal(await save.getAttribute('aria-busy'), null)
    assert.equal(await save.textContent(), 'Create invitation')
    assert.equal(await p.inputValue('[name=area]'), 'Tribeca')
    assert.equal(await p.evaluate(() => window.haptics.includes('success')), false)
    await save.focus()
    await p.keyboard.press('Enter')
    await p.waitForFunction(
      () => document.querySelector('[data-a=saveplan]').getAttribute('aria-busy') === null,
    )
    assert.equal(requests, 2)
    assert.deepEqual(errors, [])
    console.log(name, 'passed')
  } finally {
    release()
    await b.close()
  }
}
;(async () => {
  for (const engine of [webkit, chromium])
    for (const motion of ['no-preference', 'reduce']) await check(engine, motion)
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
