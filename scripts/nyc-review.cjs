const { chromium } = require('playwright')
const signup = require('./test-account.cjs')
const assert = require('node:assert/strict')
const base = 'http://localhost:' + (process.env.PORT || 4397)
const tap = (p, action) =>
  p
    .locator('[data-a="' + action + '"]')
    .first()
    .click()
const search = (p) => p.getByRole('searchbox', { name: 'Search NYC restaurants' })
const shot = (p, name) => p.screenshot({ path: 'output/playwright/nyc-' + name + '.png' })
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = async () => {
    const p = await browser.newPage({
      viewport: { width: 375, height: 755 },
      isMobile: true,
      hasTouch: true,
    })
    p.setDefaultTimeout(7500)
    p.on('pageerror', (e) => console.error(e.message))
    return p
  }
  const host = await page(),
    guest = await page()
  try {
    await host.goto(base)
    assert.equal(await search(host).count(), 0)
    await tap(host, 'cityMap')
    await host.locator('.area-map[data-loaded]').waitFor()
    assert.equal(await search(host).count(), 0)
    await host.locator('.branch').first().waitFor()
    await tap(host, 'explore')
    await tap(host, 'new')
    await signup(host, 'Alex')
    await host.locator('[name=invite]').check()
    await host.locator('[name=suggest]').check()
    await tap(host, 'newplace')
    await search(host).fill('Manhattan School Of Music')
    await host.getByText(/No matches/).waitFor()
    await search(host).fill('195 Claremont Avenue')
    await host.getByText('The Expat', { exact: true }).waitFor()
    await search(host).fill('Katzs deli')
    await host.getByText(/205 East Houston/).click()
    await host.getByText('Pastrami', { exact: true }).waitFor()
    assert.equal(await search(host).count(), 0)
    await shot(host, 'katz')
    await tap(host, 'branchMap')
    await host.locator('.area-map[data-loaded]').waitFor()
    assert.equal(await search(host).count(), 0)
    await host.locator('.branch').filter({ hasText: '205 East Houston' }).first().click()
    await host.getByText('Pastrami', { exact: true }).waitFor()
    await tap(host, 'addBranch')
    await host.locator('.picked-place').waitFor()
    assert.equal(await host.locator('[name=area]').inputValue(), 'Manhattan, NY')
    await tap(host, 'saveplan')
    const qr = await host.locator('img[alt="Invitation QR code"]').getAttribute('src')
    await tap(host, 'table')
    await guest.goto(new URL(qr, base).searchParams.get('url'))
    await tap(guest, 'in')
    await signup(guest, 'Jordan')
    await tap(guest, 'reply')
    await tap(guest, 'add')
    await search(guest).fill('Peter Luger')
    await guest.locator('.branch').first().waitFor()
    await shot(guest, 'search')
    await guest.locator('.branch').first().click()
    await guest.getByText('Sizzling bacon', { exact: true }).waitFor()
    await tap(guest, 'addBranch')
    await host.locator('[data-a="detail:nyc-40364335"]').first().waitFor()
    await tap(host, 'map')
    await host.locator('.area-map[data-loaded]').waitFor()
    assert.equal(await host.locator('.area-marker').count(), 2)
    assert.equal(await search(host).count(), 0)
    console.log('Host, guest, saved menus, public and shared maps OK')
  } catch (e) {
    for (const p of [host, guest])
      console.log(p.url().split('#')[0], (await p.locator('body').innerText()).slice(-400))
    throw e
  } finally {
    await browser.close()
  }
})()
