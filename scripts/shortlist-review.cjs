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
    await page.route('**/city-restaurants*', route => {
      const cityId = new URL(route.request().url()).searchParams.get('city')
      const batch = cityId === '2507000' ? [{place:{id:'us-test',cityId,area:'Boston, MA',
        name:'Blue Cafe',address:'11 Main St',kind:'Cafe',lat:42.36,lon:-71.06,photos:[],reviewed:true}}] : []
      return route.fulfill({body:[...batch,{done:true}].map(row=>JSON.stringify(row)+'\n').join('')})
    })
    await page.route('**/api', route => {
      const action = route.request().postDataJSON()?.action
      if (action === 'preloadTables') return route.fulfill({status:400,json:{error:'No exact Bilt listing or supported availability result.'}})
      if (action === 'planPolicy') return route.fulfill({json:{walk:true}})
      if (action === 'create') return route.fulfill({status:400,json:{error:'Choose a different location.'}})
      return route.continue()
    })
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
    const when = page.locator('main .table-when')
    assert.match(await when.innerText(), /.+ · 7:30 PM$/)
    assert.equal(await when.evaluate(el => el.childElementCount), 0)
    assert.equal(await page.locator('main .party-rule').count(), 0)
    await shot('table')
    const query = page.locator('main #restaurant-query')
    const result = name => page.locator('main .restaurant-result').filter({hasText:name}).first()
    async function openAdd(action, motion) {
      const button = page.locator('main [data-a="'+action+'"]')
      const start = await button.boundingBox()
      await tap(action)
      await query.waitFor()
      const frames = await query.evaluate(el => el.parentElement.getAnimations()
        .flatMap(a => a.effect.getKeyframes()).filter(k => k.width))
      if (!motion) return assert.equal(frames.length, 0)
      assert.ok(Math.abs(parseFloat(frames[0].width) - start.width) < 1)
      assert.ok(parseFloat(frames.at(-1).width) > start.width)
    }
    assert.equal((await page.locator('main [data-a=add]').innerText()).trim(), 'Add')
    await openAdd('add', true)
    assert.equal(await query.evaluate(el => el === document.activeElement), true)
    assert.equal(await query.evaluate(el => getComputedStyle(el.parentElement,'::after').animationName), 'trace-search')
    assert.equal(await page.locator('main input').count(), 1)
    assert.equal(await page.locator('main #custom, main .restaurant-result').count(), 0)
    await shot('search')
    await query.fill('Boston')
    await result('Blue Cafe').locator('.add-result').waitFor()
    await query.fill('Tribeca')
    await result('Pepolino').locator('.add-result').waitFor()
    await shot('neighborhood')
    await query.fill('Keens Steakhouse')
    await page.locator('main .branch').filter({hasText:'Keens Steakhouse'}).first().tap()
    assert.equal(await page.locator('main [data-a=addBranch]').innerText(), 'Add to table')
    await tap('addBranch')
    await checkAddition('Keens Steakhouse', true)
    await shot('settled')
    await tap('add')
    await query.fill('Pepolino')
    await result('Pepolino').locator('img').evaluate(img=>img.decode())
    await result('Pepolino').locator('.add-result').tap()
    await checkAddition('Pepolino', true, true)
    await page.emulateMedia({reducedMotion:'reduce'})
    await openAdd('add', false)
    await query.fill('Keens Steakhouse')
    await page.getByText('Already on the shortlist.', {exact:true}).waitFor()
    await query.fill('155 W 51st St')
    await result('Le Bernardin').locator('.add-result').tap()
    await checkAddition('Le Bernardin', false)
    assert.equal(await rows.count(), 10)
    assert.equal(await page.locator('main .party-rule').count(), 0)
    await page.emulateMedia({reducedMotion:'no-preference'})
    await page.goto(url + '/#meals')
    await tap('new')
    assert.equal(await page.locator('#toast').count(), 0)
    await page.fill('main #where', 'Test area')
    await page.locator('main [data-a=saveplan]').press('Enter')
    const error = page.locator('main .action-error')
    await error.waitFor()
    assert.equal(await error.innerText(),'Choose a different location.')
    assert.equal(await error.evaluate(el => getComputedStyle(el).position), 'static')
    await page.fill('main #where', 'Tribeca')
    assert.equal(await error.count(), 0)
    await openAdd('newplace', true)
    await page.locator('main #restaurant-query').fill('One White Street')
    await page.locator('main .branch').filter({hasText:'One White Street'}).first().tap()
    await page.locator('main .pick-photo img').evaluate(img => img.decode())
    assert.equal(await page.locator('main [data-a=addBranch]').innerText(), 'Add to table')
    const policy = page.waitForResponse(r => r.url().endsWith('/api') && r.request().postDataJSON()?.action==='planPolicy')
    await tap('addBranch')
    const chip = page.locator('main .picked-place')
    await chip.waitFor()
    assert.ok(await chip.evaluate(el => el.getAnimations().length > 0))
    assert.equal(await page.locator('.planning-photo').count(), 1)
    await page.locator('.planning-photo').waitFor({state:'detached'})
    assert.equal(await chip.innerText(), 'One White Street')
    await policy
    assert.doesNotMatch(await page.locator('main').innerText(), /Walk-ins only at this time|No exact Bilt|No tables returned|Checked /)
    assert.doesNotMatch(await page.locator('main').innerText(), /connect Bilt|companion|verified walk/i)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'shortlist saves, visibility, duplicate and reduced motion passed')
  } finally { await browser.close() }
}
;(async () => {
  for (const engine of [chromium, webkit]) await review(engine)
})()
