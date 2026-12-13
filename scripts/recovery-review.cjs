// Isolated local browser test. No Bilt, push delivery, OAuth or production users.
const { chromium } = require('playwright')
const { randomBytes } = require('node:crypto')
const assert = require('node:assert/strict')
const origin = process.env.URL || 'http://localhost:4130'
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))
const random = () => randomBytes(12).toString('hex')
async function review() {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER })
  try {
    const errors = []
    async function diner() {
      const p = await browser.newPage({
        viewport: { width: 375, height: 760 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
      })
      p.setDefaultTimeout(8000)
      p.on('pageerror', (e) => errors.push(e.message))
      const button = (a) => p.locator('#app [data-a="' + a + '"]').first()
      const tap = (a) => button(a).click()
      const call = async (action, params = {}) => {
        const response = await p.request.post(origin + '/api', { data: { action, ...params } })
        const result = await response.json()
        assert(response.ok(), action + ' ' + result.error)
        return result
      }
      return { p, button, tap, call }
    }
    const host = await diner(),
      guest = await diner(),
      no = await diner()
    const {account:{username}} = await host.call('signup', { email:random()+'@example.com', password: random() })
    await host.call('profile', {username,name:'Ren'})
    const date = '2099-01-17'
    const { id: mid } = await host.call('create', {
      username,
      area: 'Tribeca',
      date,
      time: 1170,
      start: 1090,
      end: 1240,
      places: [{ id: 'gran' }, { id: 'pep' }],
      invite: true,
    })
    const owner = (action, params) => host.call(action, { username, mid, ...params })
    const { code } = await owner('link')
    const invitation = origin + '/#join/' + mid + '/' + code
    await host.p.goto(origin + '/#meal/' + mid)
    await host.button('check').waitFor()
    assert.doesNotMatch(await host.p.locator('#app').innerText(), /Check current times|No seats are held/)
    await host.tap('check')
    await host.button('detail:gran').waitFor()
    assert.doesNotMatch(await host.p.locator('#app').innerText(), /Choose a restaurant to enter/)
    await host.tap('table')
    await no.p.goto(invitation)
    await no.tap('decline')
    await no.tap('reply')
    await no.button('in').waitFor()
    assert.equal((await owner('read')).guests.length, 1)
    await guest.p.goto(invitation)
    await guest.tap('in')
    await guest.p.fill('#reply [name=display]', 'Jules')
    await guest.p.fill('#reply [name=end]', '19:30')
    await guest.tap('reply')
    await guest.button('options').waitFor()
    assert.equal((await owner('read')).guests.length, 2)
    assert((await guest.call('session')).account.username.startsWith('guest~'))
    const slots = (pid, times) => owner('slots', { pid, times, count: 2, date })
    await slots('gran', [1185, 1200])
    await guest.tap('ask')
    await guest.tap('no')
    await guest.button('options').waitFor()
    assert.equal((await owner('read')).waiting, false)
    await slots('pep', [1170, 1155])
    await host.tap('detail:pep')
    await host.tap('favorite:pep')
    await host.p.getByText('Remove from favorites').first().waitFor()
    await host.tap('time:1155')
    await host.button('confirm').waitFor()
    const shared = async (p) => p.locator('#app .table-when').filter({ hasText: '7:15' }).waitFor()
    await shared(guest.p)
    assert.doesNotMatch(await guest.p.locator('#app').innerText(), /Time fits everyone|Tap a restaurant/)
    await guest.p.reload()
    await shared(guest.p)
    await host.p.reload()
    await shared(host.p)
    for (const { p } of [host, guest])
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.CAPTURE) await guest.p.screenshot({ path: process.env.CAPTURE })
    await guest.tap('options')
    await guest.tap('upgrade')
    await guest.p.fill('[name=email]', random()+'@example.com')
    await guest.p.fill('[name=password]', random())
    await guest.tap('authenticate')
    await shared(guest.p)
    assert.equal((await owner('read')).guests.length, 2)
    await host.tap('options')
    await host.tap('repeat')
    await host.p.locator('[name=invitePrevious]').check({ force: true })
    await host.tap('saveplan')
    await host.button('send').waitFor()
    const data = await guest.call('session')
    const repeat = data.meals.find((meal) => meal.invited)
    assert(repeat && repeat.id !== mid && repeat.date !== date)
    assert.equal(repeat.guests.length, 1)
    assert.equal((await no.call('session')).meals.length, 1)
    await guest.p.goto(origin + '/#meal/' + repeat.id)
    await guest.tap('in')
    await guest.tap('reply')
    await guest.button('options').waitFor()
    const fresh = await owner('read', { mid: repeat.id })
    assert(!fresh.open.length && !fresh.menuAgree && !fresh.booked && !fresh.messages.length)
    assert.equal(fresh.guests.length, 2)
    assert.equal((await host.call('session')).account.favorites[0].id, 'pep')
    assert.deepEqual(errors, [])
    console.log(
      'Guest decline, join, refusal, shared time, reload, upgrade, favorites and fresh group invitations passed.',
    )
  } finally {
    await browser.close()
  }
}
review().catch((err) => {
  console.error(err.message.replace(/[a-f0-9]{32,}/g, '…'))
  process.exitCode = 1
})
