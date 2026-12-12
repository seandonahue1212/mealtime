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
      await p.waitForTimeout(700)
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
          document.querySelector('#toast').textContent,
        ]),
      )
    }
    try {
      await host.goto(base)
      await wait(host, 'Plan a meal')
      assert.equal(await host.locator('[data-a="demo"]').count(), 0)
      await shot(host, 'home')
      await tap(host, 'new')
      assert.equal(await host.locator('select[name=style]').count(), 0)
      await host.fill('[name=area]', 'Tribeca, NYC')
      await host.fill('[name=name]', 'Mia')
      await host.fill('[name=title]', 'Saturday supper')
      await host.fill('[name=date]', '2026-12-19')
      await tap(host, 'quick:gran')
      await host.locator('[name=invite]').check()
      await host.locator('[name=suggest]').check()
      await host.evaluate(() => scrollTo(0, 0))
      await shot(host, 'create')
      await tap(host, 'saveplan')
      await wait(host, 'Share invitation')
      await tap(host, 'table')
      await wait(host, 'Our shortlist')
      await tap(host, 'options')
      await tap(host, 'settings')
      assert.equal(await host.locator('select[name=style]').count(), 0)
      await tap(host, 'table')
      await tap(host, 'detail:gran')
      await tap(host, 'slots')
      await host.locator('[name=time]').first().fill('19:30')
      await tap(host, 'times')
      await wait(host, 'Places that fit')
      await tap(host, 'home')
      await host.goto(base + '/#demo')
      await wait(host, 'Dinner in Tribeca')
      await shot(host, 'five')
      await tap(host, 'share')
      await wait(host, 'Share invitation')
      const qr = await host.locator('img[alt="Invitation QR code"]').getAttribute('src')
      const invite = new URL(qr, base).searchParams.get('url')
      await tap(host, 'table')
      await guest.goto(invite)
      await wait(guest, 'Count me in')
      await shot(guest, 'invitation')
      await tap(guest, 'in')
      await shot(guest, 'reply')
      await tap(guest, 'reply')
      await wait(guest, 'minutes later')
      await wait(host, 'No table fits yet')
      await shot(guest, 'shift')
      await shot(host, 'waiting')
      assert(!(await host.getByText('Only you can see this').count()))
      await tap(guest, 'yes')
      await wait(host, 'Review table for 6')
      await shot(host, 'table')
      await tap(host, 'detail:gran')
      await tap(host, 'verify')
      await host.locator('#rule .sm').waitFor({ timeout: 28000 })
      await shot(host, 'policy')
      console.log('policy', await host.locator('#rule .sm').textContent())
      await tap(host, 'table')
      await tap(guest, 'chat')
      await guest.fill('input[name=text]', 'See you Saturday!')
      await guest.keyboard.press('Enter')
      await wait(guest, 'See you Saturday!')
      await tap(host, 'chat')
      await wait(host, 'See you Saturday!')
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
      await wait(guest, 'Demo confirmation')
      await shot(host, 'done')
      await guest.reload()
      await wait(guest, 'Demo confirmation')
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
