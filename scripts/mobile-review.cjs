const signup = require('./test-account.cjs')
const assert = require('node:assert/strict')
// Optional release check. Requires Playwright, Chromium, WebKit and axe-core.
const { chromium, webkit } = require('playwright')
const fs = require('node:fs'),
  path = require('node:path')
const url = process.env.URL || 'http://localhost:4130'
const output = process.env.OUT || 'output/playwright'
const cases = [
  ['small', chromium, 320, 568],
  ['iphone', webkit, 393, 759],
  ['large', chromium, 430, 932],
  ['desktop', chromium, 1366, 900],
]
const report = []
async function run([label, engine, width, height]) {
  const src = engine === webkit ? process.env.WEBKIT : process.env.BROWSER
  const b = await engine.launch(src ? { executablePath: src } : {})
  try {
    const mobile = width < 700
    const options = {
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      locale: 'en-US',
    }
    const host = await b.newPage(options),
      guest = await b.newPage(options)
    let p = host
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(12000)
    const get = (a) => p.locator(`[data-a="${a}"]`).first()
    const tap = async (a) => {
      await get(a).click()
      await p.waitForTimeout(170)
    }
    async function expectEstimate(size, optedIn) {
      await host.locator('#app .ticket').getByText(`Opted-in subtotal · ${optedIn} of ${size}`).waitFor()
      const amount = label => host.locator('#app .ticket .between').filter({hasText:label}).locator('b').innerText()
      assert.equal(await amount('Full table estimate'), `$${size * 95}.00`)
      assert.equal(await amount('Opted-in subtotal'), `$${optedIn * 95}.00`)
    }
    async function inspect(screen, ready) {
      await get(ready).waitFor()
      const branded = screen === 'home' || screen === 'explore'
      const logos = p.locator('#app .word')
      const mentions = (await p.locator('#app').innerText()).match(/\bmealtime\b/gi) || []
      if ((await logos.count()) !== Number(branded) || mentions.length !== Number(branded))
        throw Error('Unexpected branding on ' + screen)
      if (branded) {
        const logo = await logos.boundingBox()
        const frame = await p.locator('#app').boundingBox()
        if (!logo || logo.x - frame.x > 32 || logo.y - frame.y > 42)
          throw Error('Home logo moved away from the upper left')
      }
      await p.evaluate(() => document.fonts.ready)
      await p.waitForTimeout(120)
      const metrics = await p.evaluate(() => {
        const box = (e) => e.getBoundingClientRect()
        const entries = Array.from(
          document.querySelectorAll('#app :is(a,button,select,input,textarea,summary)'),
        ).filter((e) => box(e).width)
        const small = entries
          .filter((e) => {
            const n = e.closest('label') || e
            return Math.min(box(n).width, box(n).height) < 39
          })
          .map((e) => e.dataset.a || e.name || e.textContent.slice(0, 15))
        const over = entries
          .filter((e) => box(e).left < -1 || box(e).right > innerWidth + 1)
          .map((e) => e.dataset.a || e.name)
        const missing = Array.from(document.querySelectorAll('#app img'))
          .filter((e) => e.complete && !e.naturalWidth)
          .map((e) => e.getAttribute('src')?.split('?')[0])
        return {
          overflow: Math.max(0, document.body.scrollWidth - innerWidth),
          small,
          over,
          missing,
        }
      })
      const issues =
        label === 'large' || process.env.AUDIT_ALL
          ? await p.evaluate(async () => {
              const result = await window.axe.run('#app', {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
              })
              return result.violations.map((v) => [
                v.id,
                ...v.nodes
                  .slice(0, 3)
                  .map((n) => [n.target.join(' '), n.failureSummary.slice(0, 125)]),
              ])
            })
          : []
      report.push({ label, screen, ...metrics, issues, errors: errors.splice(0) })
      await p.screenshot({ path: path.join(output, `${label}-${screen}.png`) })
    }
    await p.goto(url)
    if (label === 'large' || process.env.AUDIT_ALL)
      await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
    await inspect('explore','venue:0')
    await tap('browse')
    await inspect('search', 'branch:0')
    const query = p.locator('#app #restaurant-query')
    await query.fill('Gran Morsi')
    await p.locator('#app .branch').filter({hasText:'Gran Morsi'}).first().waitFor()
    await p.locator('#app .results-head button').click()
    assert.equal(await query.inputValue(), '')
    await tap('explore')
    await tap('joinLink')
    await inspect('join', 'openLink')
    await tap('explore')
    await tap('home')
    await inspect('home', 'new')
    await tap('new')
    await p.fill('#plan [name=area]', 'Tribeca')
    await tap('saveplan')
    await inspect('signup', 'authenticate')
    const credentials = await signup(p, 'Mia')
    await inspect('create', 'saveplan')
    await p.fill('[name=area]', 'Tribeca')
    if (await p.locator('#plan [name=name]').count()) throw Error('Unexpected name field')
    await tap('newplace')
    await inspect('add', 'create')
    assert.equal(await p.locator('#app #custom').count(), 0)
    assert.equal(await query.inputValue(), '')
    await tap('create')
    await tap('quick:gran')
    await p.locator('[name=invite]').check()
    await p.locator('[name=suggest]').check()
    await tap('saveplan')
    const qr = await p.locator('img[alt="Invitation QR code"]').getAttribute('src')
    await inspect('share', 'preview')
    await tap('table')
    await inspect('host', 'share')
    p = guest
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(14000)
    await p.goto(new URL(qr, url).searchParams.get('url'))
    if (label === 'large' || process.env.AUDIT_ALL)
      await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
    await inspect('invitation', 'in')
    await tap('inviteLogin')
    await tap('signup')
    await signup(p, 'Sam')
    if (await p.locator('#reply [name=name]').count()) throw Error('Unexpected name field')
    await p.fill('[name=end]', '19:30')
    assert.equal(await p.locator('#reply [name=flex]').count(), 0)
    await inspect('reply', 'reply')
    await p.locator('#reply summary').click()
    await tap('preference:diet')
    await inspect('diet', 'preference:diet')
    assert.doesNotMatch(await p.locator('.diet-dropdown').innerText(), /New allergies go/)
    await p.getByRole('searchbox').fill('sesame')
    await p.getByRole('button', { name: 'Sesame allergy' }).click()
    await p.locator('.done-pref').click()
    assert.equal(await p.inputValue('#reply [name=diet]'), 'Sesame allergy')
    assert.equal(await p.locator('#reply [name=sharing], #reply [data-sharing]').count(),0)
    assert.equal(await p.inputValue('#reply [name=bookingDiet]'), 'Sesame')
    assert.doesNotMatch(await p.locator('#reply').innerText(), /Reservation allergies|Choose how to notify|Review sharing/)
    if (label === 'small') {
      p = host
      await tap('detail:gran')
      await p.getByRole('heading', { name: 'For 1 diner', exact: true }).waitFor()
      await tap('menu')
      await expectEstimate(1, 0)
      p = guest
    }
    await tap('reply')
    if (label === 'small') {
      await expectEstimate(2, 0)
      await host.locator('#app .top [data-nav=back]').click()
      await host.locator('#app [data-screen=table]').waitFor()
    }
    await tap('add')
    await p.locator('main #restaurant-query').fill('Pepolino')
    await p.locator('main .restaurant-result').filter({hasText:'Pepolino'}).first().locator('.add-result').click()
    p = host
    await get('detail:pep').waitFor()
    await tap('detail:gran')
    await tap('slots')
    await p.locator('input[name=time]').first().fill('19:45')
    await tap('times')
    p = guest
    await tap('ask')
    await inspect('shift', 'yes')
    await tap('yes')
    await inspect('guest', 'map')
    await tap('chat')
    await inspect('chat', 'options')
    const draft = guest.locator('#message input')
    await draft.fill('See you there!')
    p = host
    await inspect('table', 'review')
    await tap('chat')
    await host.fill('#message input', 'Meet you inside')
    await host.locator('#message input').press('Enter')
    await guest.locator('#app .bubble').filter({hasText:'Meet you inside'}).waitFor()
    assert.equal(await draft.inputValue(), 'See you there!')
    assert.ok(await draft.evaluate(el => el === document.activeElement))
    await draft.press('Enter')
    await host.locator('#app .bubble').filter({hasText:'See you there!'}).waitFor()
    assert.equal(await draft.inputValue(), '')
    await inspect('messages', 'options')
    await tap('table')
    p = guest
    await tap('table')
    p = host
    await tap('map')
    await p.waitForSelector('.area-map[data-loaded]')
    await inspect('map', 'table')
    await tap('table')
    await tap('vote')
    await inspect('votes', 'cast:1')
    // Mouse and touch both use the same pointer-event handlers.
    const card = p.locator('.taste-card > img')
    await card.scrollIntoViewIfNeeded()
    const rect = await card.boundingBox()
    const y = rect.y + rect.height / 2
    for (const sign of [1, -1]) {
      await p.mouse.move(rect.x + 120, y)
      await p.mouse.down()
      await p.mouse.move(rect.x + 120 + 100 * sign, y, { steps: 8 })
      await p.mouse.up()
      await p.locator('.taste-card [data-a="detail:pep"]').waitFor()
      await tap('undo')
      await p.locator('.taste-card [data-a="detail:gran"]').waitFor()
    }
    await tap('table')
    await tap('detail:gran')
    await inspect('detail', 'slots')
    await p.locator('.venue-menu li').first().waitFor()
    assert.doesNotMatch(await p.locator('body').innerText(), /with String|usestring/i)
    await p.locator('.venue-menu').evaluate(el => el.scrollIntoView({ block: 'start' }))
    await inspect('menu', 'slots')
    if (label === 'small') {
      const headings = p.locator('#app .menu-section summary')
      await headings.first().focus()
      for (let i = 0; i < await headings.count(); ++i) {
        if (i) await p.keyboard.press('Tab')
        const exposed = await headings.nth(i).evaluate(el => {
          const { top, bottom, x, width } = el.getBoundingClientRect()
          return el === document.activeElement && [top + 1, bottom - 1].every(y =>
            el.contains(document.elementFromPoint(x + width / 2, y)))
        })
        assert.ok(exposed, 'Menu heading ' + i + ' must remain visible on keyboard focus')
      }
    }
    await tap('table')
    await tap('review')
    await inspect('review', 'confirm')
    assert.ok(await p.locator('#app .foot a[href="https://www.granmorsi.com/"]').isVisible())
    await tap('receipt')
    await inspect('receipt', 'checkout')
    const matchesAddress = await p.locator('#app .ticket .mid strong').evaluate(el => {
      const name = getComputedStyle(el), address = getComputedStyle(el.parentElement)
      return name.fontFamily === address.fontFamily && name.fontSize === address.fontSize &&
        name.letterSpacing === address.letterSpacing && Number(name.fontWeight) >= 700
    })
    assert.ok(matchesAddress, 'The restaurant name should use the address font in bold')
    if (label === 'small') {
      await expectEstimate(2, 0)
      p = guest
      await tap('detail:gran')
      await tap('menu')
      await tap('agree')
      await expectEstimate(2, 1)
      assert.equal(await p.locator('#app [data-a=checkout]').count(), 0)
      await p.locator('#app .top [data-nav=back]').click()
      await p.locator('#app [data-screen=detail]').waitFor()
      await tap('menu')
      await tap('agree')
      await expectEstimate(2, 0)
      await tap('agree')
      await expectEstimate(2, 1)
      await p.mouse.move(20, 200)
      await p.mouse.down()
      await p.mouse.move(250, 200, { steps: 8 })
      await p.mouse.up()
      await p.locator('#app [data-screen=detail]').waitFor()
      assert.equal(await p.locator('#app [data-a=confirm]').count(), 0)
      await tap('menu')
      p = host
      await tap('checkout')
      await p.locator('#app').getByText('1 × $95', {exact:true}).waitFor()
      assert.doesNotMatch(await p.locator('#app').innerText(), /opted in|test data only|no charge, order/i)
      p = guest
      await tap('agree')
      await host.locator('#app').getByText('0 × $95', {exact:true}).waitFor()
      p = host
      await tap('receipt')
      await expectEstimate(2, 0)
    }
    await tap('review')
    await get('confirm').waitFor()
    assert.doesNotMatch(await p.locator('#app').innerText(), /Food allergies:|Sesame|Copy allergy note/)
    assert.equal(await p.locator('[name=relayed]').count(), 0)
    await tap('confirm')
    await inspect('done', 'calendar')
    await tap('options')
    await tap('manageBooking')
    await inspect('manage', 'reopen')
    await tap('reopen')
    assert.ok(await get('reopen').isVisible())
    await p.locator('#cancelled input').check()
    await tap('reopen')
    await get('check').waitFor()
    assert.equal(await get('review').count(), 0)
    await guest.getByText(/host reported/).waitFor()
    await inspect('reopened', 'check')
    if (label === 'large') {
      await tap('home')
      const plate = p.getByRole('button', { name: 'My profile' })
      await plate.click()
      await inspect('profile', 'profileSave')
      await tap('preference:cuisine')
      await p.getByRole('searchbox').fill('tha')
      await p.getByRole('button', { name: 'Thai', exact: true }).click()
      await tap('preference:diet')
      await p.getByRole('searchbox').fill('nut')
      await p.getByRole('button', { name: 'Peanut allergy' }).click()
      await p.getByRole('searchbox').fill('Kiwi')
      await p.getByRole('button', { name: 'Other', exact: true }).click()
      await p.getByRole('button', { name: 'Add', exact: true }).click()
      await p.locator('.done-pref').click()
      await tap('profileSave')
      await plate.click()
      await tap('signout')
      await p.getByRole('button', { name: 'Sign in / Sign up' }).waitFor()
      assert.equal(await p.locator('.meal-row').count(), 0)
      p = await b.newPage(options)
      await p.goto(url)
      await tap('home')
      await tap('profile')
      await p.locator('#credentials').waitFor()
      assert.equal(await p.locator('#credentials [data-a=linkEmail]').count(), 0)
      await p.fill('[name=email]', credentials.email)
      await p.fill('[name=password]', credentials.password)
      await tap('authenticate')
      assert.equal(await p.inputValue('[name=cuisine]'), 'Thai')
      assert.equal(await p.inputValue('[name=diet]'), 'Peanut allergy, Kiwi')
      assert.equal(await p.inputValue('[name=bookingDiet]'), 'Peanut, Kiwi')
      await tap('home')
      await p.locator('.meal-row').waitFor()
    }
  } finally {
    await b.close()
  }
}
;(async () => {
  fs.mkdirSync(output, { recursive: true })
  const results = await Promise.allSettled(
    cases.filter((c) => !process.env.ONLY || process.env.ONLY.includes(c[0])).map(run),
  )
  for (const r of results)
    if (r.status === 'rejected') {
      console.error(r.reason.message.slice(0, 300))
      process.exitCode = 1
    }
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
  const problems = report.filter(
    (x) => x.issues.length || x.errors.length || x.overflow || x.over.length || x.missing.length,
  )
  console.log(report.length, 'screen checks,', problems.length, 'with issues')
  for (const x of problems)
    console.log(
      x.label,
      x.screen,
      x.issues.map((i) => i[0]),
      x.errors,
      x.overflow,
      x.over,
      x.missing,
    )
  if (problems.length) process.exitCode = 1
})()
