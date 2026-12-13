// Exercise saves against the local server, including a shortlist taller than the screen.
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { chromium, webkit } = require('playwright')
const url = process.env.URL || 'http://localhost:4130'
assert.ok(['localhost','127.0.0.1'].includes(new URL(url).hostname))

async function review(engine) {
  const browser = await engine.launch({executablePath:engine === chromium ? process.env.BROWSER : process.env.WEBKIT})
  try {
    const page = await browser.newPage({viewport:{width:375,height:667}, isMobile:true, hasTouch:true})
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    page.setDefaultTimeout(6000)
    async function api(action, data) {
      const res = await page.request.post(url + '/api', {data:{action, ...data}})
      const json = await res.json()
      assert.ok(res.ok(), json.error)
      return json
    }
    const {account} = await api('signup', {
      email:randomBytes(8).toString('hex')+'@example.com', password:randomBytes(20).toString('hex'),
    })
    const meal = await api('create', {
      username:account.username, title:'Dinner', area:'Tribeca', time:1170, start:1080, end:1200,
      date:new Date(Date.now()+7*86400000).toISOString().slice(0,10),
      places:Array.from({length:7}, (_,i) => ({name:'Restaurant ' + (i+1)})),
    })
    const tap = a => page.locator('main [data-a="'+a+'"]').first().tap()
    const shot = name => process.env.OUT && page.screenshot({path:process.env.OUT+'/'+engine.name()+'-'+name+'.png'})
    const rows = page.locator('main .choice')
    async function checkAddition(name, motion, expectPhoto = false) {
      const row = rows.filter({hasText:name})
      await row.waitFor()
      assert.equal(await row.evaluate(el => el.getAnimations().some(a =>
        a.effect.getKeyframes().some(k => k.transform?.includes('translateY')))), motion)
      assert.equal(await rows.first().evaluate(el => el.getAnimations().length), 0)
      if (motion) {
        if (expectPhoto) assert.equal(await page.locator('.planning-photo').count(), 1)
        if (process.env.OUT) {
          await page.waitForTimeout(145)
          await shot('moving-' + name)
        }
        await row.evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)))
      }
      assert.equal(await page.locator('.planning-photo, .leaving-page').count(), 0)
      assert.ok(await row.evaluate(el => {
        const box = el.getBoundingClientRect()
        const foot = document.querySelector('main .foot')
        return box.top >= 0 && box.bottom <= (foot?.getBoundingClientRect().top ?? innerHeight) + 1
      }))
    }
    await page.goto(url + '/#meal/' + meal.id)
    const time = page.locator('main .table-when span')
    assert.equal(await time.innerText(), 'Preferred 7:30 PM')
    assert.ok(await time.evaluate(el => getComputedStyle(el).fontWeight === getComputedStyle(el.parentElement).fontWeight))
    assert.equal(await page.locator('main .party-rule').count(), 0)
    await shot('table')
    await tap('add')
    await page.locator('main #restaurant-query').fill('Keens Steakhouse')
    await page.locator('main .branch').filter({hasText:'Keens Steakhouse'}).first().tap()
    await tap('addBranch')
    await checkAddition('Keens Steakhouse', true)
    await shot('settled')
    await tap('add')
    await tap('addid:pep')
    await checkAddition('Pepolino', true, true)
    await page.emulateMedia({reducedMotion:'reduce'})
    await tap('add')
    const name = page.locator('main #custom [name=name]')
    await name.fill('Restaurant 1')
    await tap('custom')
    await page.getByText('Already on the shortlist.', {exact:true}).waitFor()
    assert.ok(await name.isVisible())
    await name.fill('Another restaurant')
    await tap('custom')
    await checkAddition('Another restaurant', false)
    assert.equal(await rows.count(), 10)
    assert.equal(await page.locator('main .party-rule').count(), 0)
    await page.emulateMedia({reducedMotion:'no-preference'})
    await page.goto(url + '/#meals')
    await tap('new')
    await page.fill('main #where', 'Tribeca')
    await tap('newplace')
    await page.locator('main #restaurant-query').fill('One White Street')
    await page.locator('main .branch').filter({hasText:'One White Street'}).first().tap()
    await page.locator('main .pick-photo img').evaluate(img => img.decode())
    await tap('addBranch')
    const chip = page.locator('main .picked-place')
    await chip.waitFor()
    assert.ok(await chip.evaluate(el => el.getAnimations().length > 0))
    assert.equal(await page.locator('.planning-photo').count(), 1)
    await page.locator('.planning-photo').waitFor({state:'detached'})
    assert.equal(await chip.innerText(), 'One White Street')
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'shortlist saves, visibility, duplicate and reduced motion passed')
  } finally { await browser.close() }
}
;(async () => {
  for (const engine of [chromium, webkit]) await review(engine)
})()
