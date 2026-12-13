// Exercise the signed-in planning flow on the local test server only.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { chromium, webkit } = require('playwright')
const url = process.env.URL || 'http://localhost:4130'
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname))

async function review(engine, reducedMotion) {
  const browser = await engine.launch({executablePath:engine === chromium ? process.env.BROWSER : process.env.WEBKIT})
  try {
    const page = await browser.newPage({
      viewport:{width:393,height:759}, isMobile:true, hasTouch:true, reducedMotion,
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(6500)
    const result = await page.request.post(url + '/api', {data:{
      action:'signup', username:'test-' + randomBytes(8).toString('hex'),
      name:'Mia', password:randomBytes(18).toString('hex'),
    }})
    assert.ok(result.ok())
    await page.addInitScript(() => Object.defineProperty(navigator,'geolocation',{value:undefined}))
    const action = a => page.locator('main [data-a="' + a + '"]').first()
    const ready = name => page.locator('main > [data-screen="' + name + '"]').waitFor()
    const settled = () => page.waitForFunction(() => !document.querySelector('main.sliding, .leaving-page') &&
      !document.querySelector('main').getAnimations({subtree:true}).some(a => a.playState === 'running' && a.effect.getTiming().iterations === 1))
    async function navigate(button, screen, kind) {
      await button.tap()
      if (reducedMotion === 'reduce') {
        await ready(screen)
        assert.equal(await page.locator('.leaving-page, main.sliding').count(), 0)
        return
      }
      const motion = kind === 'swipe' ? 'main.sliding' : '.leaving-page'
      await page.waitForFunction(([selector,kind]) => {
        const layer = document.querySelector(selector)
        if (!layer) return false
        const style = getComputedStyle(layer)
        if (kind === 'forward') return +style.opacity < 1 && document.querySelector('main .foot .btn').getAnimations().length > 0
        if (kind === 'preview') {
          const card = document.querySelector('main .gingham')
          return +style.opacity < 1 && card && new DOMMatrix(getComputedStyle(card).transform).a < .95
        }
        const matrix = new DOMMatrix(style.transform)
        return kind === 'close' ? matrix.m42 > 0 && +style.opacity < 1 : matrix.m41 > 0
      }, [motion,kind])
      if (process.env.OUT) await page.screenshot({path:process.env.OUT + '/' + engine.name() + '-' + screen + '-' + kind + '.png'})
      await ready(screen)
      await settled()
      assert.equal(await page.locator('.planning-photo').count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    }
    await page.goto(url)
    await action('venue:0').tap()
    await ready('pick')
    await settled()
    const name = await page.locator('main h1').innerText()
    await navigate(action('planPick'), 'create', 'forward')
    assert.equal(await page.locator('main .bar-title').innerText(), '')
    assert.equal(await page.locator('main .picked-place').innerText(), name)
    const title = page.locator('main #plan [name=title]')
    const pencil = page.getByRole('button', {name:'Edit meal title'})
    const original = await title.inputValue()
    await pencil.tap()
    assert.ok(await title.evaluate(el => el === document.activeElement && el.matches(':placeholder-shown')))
    assert.equal(await title.inputValue(), '')
    assert.equal(await title.getAttribute('placeholder'), original)
    await page.locator('main .plan-hero img').tap()
    assert.equal(await title.inputValue(), original)
    const time = page.locator('main #plan [name=time]')
    await time.fill('12:30')
    const lunch = original.split(' ')[0] + ' lunch'
    assert.equal(await title.inputValue(), lunch)
    await pencil.tap()
    assert.equal(await title.getAttribute('placeholder'), lunch)
    await title.fill('   ')
    await title.press('Enter')
    assert.equal(await title.inputValue(), lunch)
    await title.fill('Lunch with friends')
    await time.fill('19:30')
    assert.equal(await title.inputValue(), 'Lunch with friends')
    await pencil.tap()
    assert.equal(await title.inputValue(), '')
    assert.equal(await title.getAttribute('placeholder'), original)
    await page.locator('main .plan-hero img').tap()
    assert.equal(await title.inputValue(), 'Lunch with friends')
    await pencil.tap()
    await title.fill('Dinner with friends')
    await title.press('Enter')
    await pencil.tap()
    await title.fill('   ')
    await title.press('Enter')
    assert.equal(await title.inputValue(), 'Dinner with friends')
    const diet = action('preference:diet')
    const dropdown = page.locator('main .diet-dropdown')
    const search = dropdown.getByRole('searchbox')
    await diet.tap()
    await search.waitFor()
    await settled()
    assert.equal(await page.locator('dialog[open]').count(), 0)
    assert.equal(await diet.getAttribute('aria-expanded'), 'true')
    assert.ok(await dropdown.evaluate(panel => {
      const button = panel.parentElement.querySelector('.pref-trigger').getBoundingClientRect()
      const box = panel.getBoundingClientRect()
      const list = panel.querySelector('.pref-list')
      list.scrollTop = 60
      return Math.abs(box.top - button.bottom) < 1 && Math.abs(box.width - button.width) < 1 && list.scrollTop > 0
    }))
    await search.fill('celiac')
    await search.press('Enter')
    await search.fill('vegan')
    await dropdown.getByRole('button', {name:'Vegan'}).tap()
    assert.equal(await page.inputValue('#plan [name=diet]'), 'Gluten-free, Vegan')
    await diet.tap()
    await dropdown.waitFor({state:'detached'})
    await diet.tap()
    await dropdown.getByRole('button', {name:'Clear all'}).tap()
    await search.press('Escape')
    assert.equal(await diet.getAttribute('aria-expanded'), 'false')
    assert.equal(await page.inputValue('#plan [name=diet]'), '')
    await navigate(action('saveplan'), 'share', 'forward')
    assert.equal(await page.locator('main h1').innerText(), 'Dinner with friends')
    await navigate(action('preview'), 'preview', 'preview')
    assert.equal(await page.locator('main .paper h1').innerText(), 'Dinner with friends')
    await navigate(page.locator('main .top [data-nav=close]'), 'share', 'close')
    // Creating a meal clears the stack. The first back arrow still slides.
    await navigate(page.locator('main .top [data-nav=back]'), 'table', 'back')
    await action('options').tap()
    await action('settings').tap()
    await action('editplan').tap()
    await ready('edit')
    assert.equal(await page.locator('main .bar-title').innerText(), 'Edit meal')
    assert.equal(await title.inputValue(), 'Dinner with friends')
    await pencil.tap()
    assert.equal(await title.inputValue(), '')
    assert.equal(await title.getAttribute('placeholder'), original)
    await action('saveplan').tap()
    await ready('table')
    await settled()
    assert.equal(await page.locator('main h1').innerText(), 'Dinner with friends')
    await action('options').first().tap()
    await ready('options')
    await navigate(page.locator('main .top [data-nav=back]'), 'table', 'swipe')
    await navigate(page.locator('main .top [data-nav=back]'), 'home', 'back')
    await navigate(action('new'), 'create', 'forward')
    await page.fill('main #where', 'Tribeca')
    await action('quick:pep').tap()
    await action('remove:0').tap()
    await page.locator('main .picked-place').waitFor({state:'detached'})
    await navigate(page.locator('main .top [data-nav=close]'), 'home', 'close')
    assert.deepEqual(errors, [])
    console.log(engine.name(),reducedMotion,'planning, invitation, close and back passed')
  } finally { await browser.close() }
}
;(async () => {
  for (const engine of [chromium, webkit])
    for (const motion of ['no-preference','reduce']) await review(engine, motion)
})()
