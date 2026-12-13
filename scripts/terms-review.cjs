// Local review screens only. No provider calls or reservation writes.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const url = process.env.URL || 'http://localhost:4130'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname))

async function check(engine) {
  const browser = await engine.launch({executablePath:engine === chromium ? process.env.BROWSER : process.env.WEBKIT})
  try {
    const errors = []
    const me = {id:'guest', name:'Sam'}
    const time = 1170
    const meal = {
      id:'a'.repeat(40), title:'Dinner', date:'2030-05-10', area:'Tribeca', time,
      timing:{state:'proposed', current:time, checkedAt:Date.now(), expiresAt:Date.now()+60000},
      host:true, guests:[me], me, statuses:{}, requests:[], open:[{pid:'test',time}], rev:1,
    }
    const rule = 'Cancel at least 24 hours ahead'
    const unknown = 'Restaurant policies are unverified. Check again or call the restaurant.'
    for (const [place, expected] of [
      [{terms:unknown, termsState:'unresolved', termsPending:true}, ''],
      [{terms:'  ', termsState:'confirmed'}, ''],
      [{termsState:'none'}, ''],
      [{rule, policy:{status:'unavailable'}, terms:rule, termsState:'confirmed'}, ''],
      [{rule, policy:{status:'verified',checkedAt:Date.now()}}, rule],
      [{terms:rule, termsState:'confirmed'}, rule],
      [{terms:rule, termsState:'confirmed', slotTerms:{[time]:unknown}, slotStates:{[time]:'expired'}, slotUnclear:[time]}, ''],
    ]) {
      meal.places = [{id:'test',name:'Test restaurant',kind:'Cafe',times:[time],...place}]
      const page = await browser.newPage({viewport:{width:390,height:760}, reducedMotion:'reduce'})
      page.setDefaultTimeout(5000)
      page.on('pageerror', e => errors.push(e.message))
      await page.route('**/api', route => {
        const {action} = route.request().postDataJSON()
        return route.fulfill({json:action === 'session' ? {account:me, meals:[]} :
          action === 'read' ? meal : action === 'checkPolicy' ? {status:'unavailable'} : {}})
      })
      await page.goto(url + '/#meal/' + meal.id)
      await page.locator('main [data-a=review]').click()
      const review = page.locator('main [data-screen=review]')
      await review.waitFor()
      const panel = review.locator('.reservation-terms')
      assert.equal(await panel.isVisible(), !!expected)
      assert.equal(await panel.locator('h2').count(), Number(!!expected))
      if (expected) assert.equal(await panel.locator('.copy').innerText(), expected)
      const text = await review.innerText()
      assert.match(text, /7:30 PM/)
      assert.doesNotMatch(text, /unverified|booking is paused|No seat held|Proposed 7:30|Checked \d|\d+:\d+ left|Confirm costs directly|Confirm dietary needs directly/i)
      if (place.termsPending) {
        assert.equal(await review.locator('.soft').count(), 0)
        if (process.env.OUT) await page.screenshot({path:process.env.OUT+'/'+engine.name()+'-review.png'})
      }
      await page.close()
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'verified, empty, unverified and expired reservation terms passed')
  } finally { await browser.close() }
}
;(async () => { for (const engine of [chromium, webkit]) await check(engine) })()
