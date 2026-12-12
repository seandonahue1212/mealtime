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
          document.querySelectorAll('#app :is(a,button,select,input,textarea)'),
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
    await tap('home')
    await inspect('home', 'new')
    await tap('new')
    await inspect('create', 'saveplan')
    await p.fill('[name=area]', 'Tribeca')
    await p.fill('[name=name]', 'Mia')
    await tap('quick:gran')
    await p.locator('[name=invite]').check()
    await p.locator('[name=suggest]').check()
    await tap('saveplan')
    const qr = await p.locator('img[alt="Invitation QR code"]').getAttribute('src')
    await tap('table')
    await inspect('host', 'share')
    p = guest
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(14000)
    await p.goto(new URL(qr, url).searchParams.get('url'))
    if (label === 'large' || process.env.AUDIT_ALL)
      await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
    await inspect('invitation', 'in')
    await tap('in')
    await p.fill('[name=name]', 'Sam')
    await p.fill('[name=end]', '19:30')
    await p.locator('[name=flex]').check()
    await inspect('reply', 'reply')
    await tap('reply')
    await tap('add')
    await tap('addid:pep')
    p = host
    await get('detail:pep').waitFor()
    await tap('detail:gran')
    await tap('slots')
    await p.locator('input[name=time]').first().fill('19:45')
    await tap('times')
    p = guest
    await inspect('shift', 'yes')
    await tap('yes')
    await inspect('guest', 'map')
    p = host
    await inspect('table', 'review')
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
    await inspect('detail', 'verify')
    await tap('table')
    await tap('review')
    await inspect('review', 'confirm')
    await tap('receipt')
    await inspect('receipt', 'checkout')
    await tap('review')
    await tap('confirm')
    await inspect('done', 'calendar')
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
