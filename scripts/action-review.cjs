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
      action:'signup', email:'test-' + randomBytes(8).toString('hex') + '@example.com',
      password:randomBytes(18).toString('hex'),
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
        if (kind === 'tool') assert.equal(await page.locator('main .bar-title').evaluate(el => el.getAnimations().length), 0)
        return
      }
      const motion = kind === 'swipe' ? 'main.sliding' : '.leaving-page'
      await page.waitForFunction(([selector,kind]) => {
        const layer = document.querySelector(selector)
        if (!layer) return false
        const style = getComputedStyle(layer)
        if (kind === 'tool') {
          const content = document.querySelector('main :is(#reply, .conversation, .area-details, [data-screen=vote] > .pad, [data-screen=options] button.line)')
          return +style.opacity < 1 && content?.getAnimations().some(a => a.effect.getKeyframes().some(k => k.transform?.includes('translate')))
        }
        if (kind === 'forward') return +style.opacity < 1 && document.querySelector('main .foot .btn').getAnimations().length > 0
        if (kind === 'preview' || kind === 'invite') {
          const card = document.querySelector('main .gingham')
          return +style.opacity < 1 && card && new DOMMatrix(getComputedStyle(card).transform).a < .95
        }
        const matrix = new DOMMatrix(style.transform)
        return kind === 'close' ? matrix.m42 > 0 && +style.opacity < 1 : matrix.m41 > 0
      }, [motion,kind])
      if (process.env.OUT) {
        if (kind === 'tool') await page.waitForTimeout(160)
        await page.screenshot({path:process.env.OUT + '/' + engine.name() + '-' + screen + '-' + kind + '.png'})
      }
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
    await page.locator('main #plan [name=invite]').check()
    await navigate(action('saveplan'), 'share', 'forward')
    assert.equal(await page.locator('main h1').innerText(), 'Dinner with friends')
    const invite = await page.locator('main .qr img').evaluate(img => new URL(img.src).searchParams.get('url'))
    await navigate(action('preview'), 'preview', 'preview')
    assert.equal(await page.locator('main .paper h1').innerText(), 'Dinner with friends')
    const label = page.locator('main .preview-label')
    assert.equal(await label.innerText(), '(preview)')
    await page.locator('main .paper img').evaluate(img => img.decode())
    const box = await label.boundingBox()
    const card = await page.locator('main .gingham').boundingBox()
    assert.ok(Math.abs(box.x + box.width/2 - card.x - card.width/2) < 1 && box.y + box.height < card.y)
    if (process.env.OUT) await page.screenshot({path:process.env.OUT + '/' + engine.name() + '-preview.png'})
    assert.equal(new URL(invite).origin, new URL(url).origin)
    const guest = await browser.newPage()
    guest.setDefaultTimeout(6500)
    const catalog = Promise.withResolvers()
    let agendaRequests = 0
    await guest.route('**/places?*', async route => {
      await catalog.promise
      await route.continue()
    })
    await guest.route('**/api', async route => {
      const { action, invite } = route.request().postDataJSON()
      if (action === 'session' && !invite) agendaRequests++
      if (action === 'venueMenu' || action === 'checkPolicy') return route.fulfill({json:{}})
      return route.continue()
    })
    await guest.goto(invite)
    await guest.locator('main [data-screen=invitation] .gingham').waitFor()
    assert.equal(await guest.locator('main .preview-label').count(), 0)
    await guest.locator('main [data-a=in]').click()
    await guest.fill('main #reply [name=display]', 'Sam')
    await guest.locator('#reply summary').click()
    const cuisine = guest.locator('#reply [data-a="preference:cuisine"]')
    await cuisine.click()
    const picker = guest.locator('#reply .diet-dropdown')
    const query = picker.getByRole('searchbox')
    await query.fill('sushi')
    await query.press('Enter')
    assert.equal(await guest.inputValue('#reply [name=cuisine]'), 'Japanese')
    assert.equal(await guest.locator('dialog[open]').count(), 0)
    await guest.waitForFunction(() => {
      const field = document.querySelector('#reply .pref-trigger').getBoundingClientRect()
      const menu = document.querySelector('#reply .diet-dropdown').getBoundingClientRect()
      return Math.abs(field.bottom - menu.top) < 1 && Math.abs(field.width - menu.width) < 1
    })
    await picker.locator('.clear-pref').click()
    assert.equal(await guest.inputValue('#reply [name=cuisine]'), '')
    await query.fill('Thai')
    await picker.getByRole('button', {name:'Thai',exact:true}).click()
    await picker.locator('.done-pref').click()
    assert.equal(await cuisine.getAttribute('aria-expanded'), 'false')
    await guest.locator('#reply [data-a="preference:diet"]').click()
    await query.fill('sesame')
    await query.press('Enter')
    await query.press('Escape')
    assert.equal(await guest.inputValue('#reply [name=bookingDiet]'), 'Sesame')
    assert.equal(await guest.inputValue('#reply [name=cuisine]'), 'Thai')
    await guest.locator('main [data-a=reply]').click()
    await guest.locator('main [data-screen=table]').waitFor()
    assert.equal(await guest.locator('main .invite-seat').count(), 1)
    assert.equal(await guest.locator('main .mealart .num').count(), 0)
    // Opening the original link again should keep the existing seat even
    // while the catalog is stalled, without loading the full dashboard.
    await guest.goto('about:blank')
    const session = guest.waitForResponse(r => r.url().endsWith('/api') &&
      r.request().postDataJSON()?.action === 'session')
    await guest.goto(invite)
    await guest.locator('main [data-screen=table]').waitFor()
    const profile = await (await session).json()
    assert.equal(profile.account.name, 'Sam')
    assert.equal('meals' in profile, false)
    assert.equal(agendaRequests, 0)
    catalog.resolve()
    const agenda = guest.waitForResponse(r => r.url().endsWith('/api') &&
      r.request().postDataJSON()?.action === 'session')
    await guest.locator('main [data-a=home]').first().click()
    assert.equal((await (await agenda).json()).meals.length, 1)
    await guest.locator('main .meal-item').first().waitFor()
    await guest.locator('main [data-a=explore]').first().click()
    await guest.locator('main .venue-row').first().waitFor()
    await guest.close()
    await navigate(page.locator('main .top [data-nav=close]'), 'share', 'close')
    // Creating a meal clears the stack. The first back arrow still slides.
    await navigate(page.locator('main .top [data-nav=back]'), 'table', 'back')
    for (const selector of ['.invite-seat', '.top [data-a=share]']) {
      await navigate(page.locator('main ' + selector), 'share', 'invite')
      await page.locator('main .qr img').evaluate(img => img.decode())
      await navigate(page.locator('main .top [data-nav=back]'), 'table', 'swipe')
    }
    for (const [tool, screen] of Object.entries({in:'rsvp', chat:'chat', map:'map', vote:'vote', options:'options'})) {
      const button = page.locator('main .tools [data-a=' + tool + ']')
      await button.scrollIntoViewIfNeeded()
      const y = await page.evaluate(() => scrollY)
      await navigate(button, screen, 'tool')
      await navigate(page.locator('main .top [data-nav=back]'), 'table', 'swipe')
      assert.equal(await page.evaluate(() => scrollY), y)
    }
    // Reverse direction while the toolbar transition is still running.
    await page.locator('main .tools [data-a=chat]').tap()
    await page.locator('main .top [data-nav=back]').tap()
    await ready('table')
    await settled()
    assert.equal(await page.locator('.leaving-page, .back-layer.revealing').count(), 0)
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
