const signup = require('./test-account.cjs')
const { chromium } = require('playwright'),
  fs = require('fs'),
  assert = require('node:assert/strict')
const base = process.env.URL || 'https://mealtime-supper.netlify.app',
  out = process.env.OUT || 'output/screens'
fs.mkdirSync(out, { recursive: true })
const browserPath = process.env.BROWSER
;(async () => {
  const browser = await chromium.launch(browserPath ? { executablePath: browserPath } : {})
  try {
    const phone = async () => {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      })
      const p = await ctx.newPage()
      p.setDefaultTimeout(24000)
      p.on('pageerror', (e) => console.log('ERROR', e.message))
      return p
    }
    const host = await phone(),
      guest = await phone()
    const tap = async (p, a) => {
      const l = p.locator('[data-a="' + a + '"]').first()
      await l.click()
      await p.waitForTimeout(430)
    }
    const wait = async (p, text) => await p.getByText(text, { exact: false }).first().waitFor()
    const shot = async (p, name) => {
      await p.waitForTimeout(400)
      await p.screenshot({ path: out + '/' + name + '.png' })
      console.log(
        name,
        await p.evaluate(() => [
          document.body.scrollWidth,
          document.body.scrollHeight,
          document.querySelector('.action-error')?.textContent,
        ]),
      )
    }
    try {
      await host.goto(base + '/#demo')
      await wait(host, 'Plan a meal')
      assert.equal(await host.locator('[data-a="demo"]').count(), 0)
      assert.equal(await host.evaluate(() => location.hash), '')
      await shot(host, 'home')
      await tap(host, 'new')
      await signup(host, 'Mia')
      assert.equal(await host.locator('select[name=style]').count(), 0)
      await host.fill('[name=area]', 'Tribeca, NYC')
      await host.fill('[name=title]', 'Pasta night')
      await host.fill('[name=date]', new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))
      await tap(host, 'quick:gran')
      await host.locator('[name=invite]').check()
      await host.locator('[name=suggest]').check()
      await host.evaluate(() => scrollTo(0, 0))
      await shot(host, 'create')
      await tap(host, 'saveplan')
      await wait(host, 'Share invitation')
      const qr = await host.locator('img[alt="Invitation QR code"]').getAttribute('src')
      const invite = new URL(qr, base).searchParams.get('url')
      await tap(host, 'table')
      await wait(host, 'Our shortlist')
      await shot(host, 'host')
      await guest.goto(invite)
      await wait(guest, 'Count me in')
      await shot(guest, 'invitation')
      await tap(guest, 'in')
      await signup(guest, 'Sam')
      await guest.fill('[name=end]', '19:30')
      assert.equal(await guest.locator('#reply [name=flex]').count(), 0)
      await shot(guest, 'reply')
      await tap(guest, 'reply')
      await tap(guest, 'add')
      await shot(guest, 'suggest')
      await guest.locator('main #restaurant-query').fill('Pepolino')
      await guest.locator('main .restaurant-result').filter({hasText:'Pepolino'}).first().locator('.add-result').click()
      await host.locator('[data-a="detail:pep"]').waitFor()
      await shot(host, 'shortlist')
      for (const id of ['gran', 'pep']) {
        await tap(host, 'detail:' + id)
        await tap(host, 'slots')
        await host.locator('[name=time]').first().fill('19:45')
        await shot(host, 'availability')
        await tap(host, 'times')
      }
      await wait(guest, 'minutes later')
      await wait(host, 'Waiting for private replies')
      await shot(guest, 'shift')
      await shot(host, 'waiting')
      assert(!(await host.getByText('Only you can see this').count()))
      await tap(guest, 'yes')
      await wait(host, 'Review plan')
      await shot(host, 'table')
      await tap(host, 'home')
      await shot(host, 'agenda')
      await host.getByText('Pasta night').first().click()
      await wait(host, 'Review plan')
      await tap(host, 'detail:gran')
      await host.locator('.venue-menu li').first().scrollIntoViewIfNeeded()
      await shot(host, 'policy')
      console.log('menu', await host.locator('.venue-menu li').count(), 'items')
      await tap(host, 'table')
      await tap(guest, 'chat')
      await guest.fill('input[name=text]', 'See you there!')
      await guest.keyboard.press('Enter')
      await wait(guest, 'See you there!')
      await tap(host, 'chat')
      await wait(host, 'See you there!')
      await shot(host, 'chat')
      await tap(host, 'table')
      await tap(host, 'vote')
      await shot(host, 'votes')
      await tap(host, 'table')
      await tap(host, 'map')
      await shot(host, 'map')
      await tap(host, 'table')
      await tap(host, 'review')
      await shot(host, 'review')
      await tap(host, 'bilt')
      await shot(host, 'bilt')
      await tap(host, 'review')
      await tap(host, 'receipt')
      await shot(host, 'receipt')
      await tap(host, 'checkout')
      await shot(host, 'checkout')
      await tap(host, 'receipt')
      await tap(host, 'review')
      await tap(host, 'confirm')
      await wait(guest, 'Reserved externally')
      await shot(host, 'done')
      await tap(host, 'home')
      await tap(host, 'new')
      await host.fill('[name=area]', 'Tribeca, NYC')
      await host.fill('[name=title]', 'Team lunch')
      await host.fill('[name=time]', '12:30')
      await tap(host, 'quick:pep')
      await tap(host, 'saveplan')
      await tap(host, 'preview')
      await shot(host, 'pepolino')
      await guest.reload()
      await wait(guest, 'Reserved externally')
      console.log('Confirmed on both phones, persisted through refresh.')
    } catch (err) {
      for (let p of [host, guest]) console.log((await p.locator('body').innerText()).slice(-430))
      throw err
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
