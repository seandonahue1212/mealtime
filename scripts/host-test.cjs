const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch(
    process.env.BROWSER ? { executablePath: process.env.BROWSER } : {},
  )
  try {
    const p = await browser.newPage({ viewport: { width: 600, height: 780 } })
    const count = Number(process.env.PARTY_SIZE || 2)
    const go = async (checkout) => {
      await p.goto(
        'http://localhost:45454/#plan=' +
          encodeURIComponent(
            JSON.stringify({ checkout, count, places: [{ name: 'Gran Morsi', id: 'gran' }] }),
          ),
      )
      await p.reload()
    }
    await go(false)
    await p.getByText('Gran Morsi').first().waitFor({ timeout: 5000 })
    assert.doesNotMatch(await p.locator('body').innerText(), /connect Bilt/i)
    const origin = 'http://localhost:45454'
    const login = await p.request.post(origin + '/connect', {headers:{origin}, data:{}})
    const u = new URL((await login.json()).url)
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:45454/callback')
    console.log('PKCE redirect validated locally. No member data requested.')
    await go(true)
    await p.getByText('Create test cart').click({ timeout: 8000 })
    await p.getByText('Open hosted checkout').or(p.getByText('Checkout is currently unavailable.')).waitFor({timeout: 24000})
    console.log(await p.locator('#status').innerText())
    await p.screenshot({ path: 'output/screens/staging.png' })
    if (!process.env.CHECK_HOSTED || await p.getByText('Checkout is currently unavailable.').isVisible()) return
    const next = p.context().waitForEvent('page')
    await p.getByText('Open hosted checkout').click()
    const q = await next
    await q.waitForTimeout(12500)
    const t = await q.locator('body').innerText()
    console.log('Protected staging page', t.includes('Protected Page'))
    console.log(
      'Hosted staging form visible',
      /card|payment|guest/i.test(t),
      'Correct total',
      t.includes(String(95 * count)),
    )
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e.name)
  process.exitCode = 1
})
