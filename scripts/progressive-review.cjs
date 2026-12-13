// Hold the opening previews. Check that menu latency cannot stall cards or pan motion.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium
const root = process.env.URL || 'http://127.0.0.1:4388'

async function review() {
  const browser = await engine.launch({executablePath: engine === webkit ? process.env.WEBKIT : process.env.BROWSER})
  try {
    const page = await browser.newPage({viewport:{width:390,height:780}, isMobile:true, hasTouch:true, reducedMotion:'no-preference'})
    page.setDefaultTimeout(12000)
    const held = new Map(), errors = []
    let hold = true
    page.on('pageerror', err => errors.push(err.message))
    await page.addInitScript(() => Object.defineProperty(navigator, 'geolocation', {value:undefined}))
    await page.route('**/places?*', async route => {
      const response = await route.fetch()
      await route.fulfill({json:{...await response.json(),seedRefresh:0}})
    })
    await page.route('**/api', async route => {
      const { action, pid } = route.request().postDataJSON()
      if (action !== 'venueMenu') return route.fulfill({json:{}})
      if (hold) {
        const gate = Promise.withResolvers()
        held.set(pid, gate)
        await gate.promise
      }
      return route.fulfill({json:{sections:[{title:'Dinner', items:[{name:pid,price:'$10'}]}]}})
    })
    const rows = page.locator('main .venue-row')
    const ids = () => rows.locator('.price-tier').evaluateAll(nodes => nodes.map(n => n.dataset.tier))
    const count = n => page.waitForFunction(n => document.querySelectorAll('main .venue-row').length === n, n)
    await page.goto(root)
    await rows.first().waitFor()
    // A burst of ready results must still paint at most one addition per frame.
    await page.evaluate(() => {
      window.steps = []
      let last = document.querySelectorAll('main .venue-row').length
      function sample() {
        const n = document.querySelectorAll('main .venue-row').length
        window.steps.push(n - last)
        last = n
        if (n < 101) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await count(101)
    await page.waitForTimeout(200)
    assert.equal(await rows.count(), 101)
    assert.equal(await page.evaluate(() => Math.max(...window.steps)), 1)
    const first = await ids()
    assert.equal(new Set(first).size, 101)
    assert.ok(held.size > 0 && held.size <= 4, 'only nearby previews should start')
    assert.ok(await rows.locator('img[loading=lazy]').count() >= 97)
    const enter = index => rows.nth(index).evaluate(row => row.scrollIntoView({block:'end'}))
    await enter(78)
    await page.waitForFunction(() => {
      const img = document.querySelectorAll('main .venue-row img')[78]
      return img.complete && img.naturalWidth > 0
    })
    await page.waitForFunction(() => document.querySelectorAll('main .venue-row').length > 145)
    assert.deepEqual((await ids()).slice(0,101), first)
    await page.evaluate(() => scrollTo(0,0))
    hold = false
    for (const gate of held.values()) gate.resolve()
    await page.waitForTimeout(200)
    assert.deepEqual((await ids()).slice(0,101), first)
    // A slow neighboring city still releases one card per pan flip.
    const next = Promise.withResolvers()
    await page.route('**/city-restaurants?*', async route => {
      const cityId = new URL(route.request().url()).searchParams.get('city')
      const local = cityId === '4815796'
      if (!local) await next.promise
      const places = (local ? [1,2,3,4,5,6,7,8,9,10] : [11,12,13,14]).map(n => ({
        place:{cityId, id:'us-tx'+n, name:'Table '+n, kind:'Italian',
          area:local?'Cockrell Hill, TX':'Dallas, TX', address:n+' Main St, TX',
          lat:32.7382+n/1000, lon:-96.8886, photos:[(200+n)+'-1'], reviewed:true},
      }))
      return route.fulfill({body:[...places,{done:true}].map(v=>JSON.stringify(v)).join('\n')+'\n'})
    })
    await page.route('https://resizer.otstatic.com/**',route=>route.fulfill({path:'web/venue-gran.webp'}))
    await page.evaluate(() => {
      localStorage.exploreArea = JSON.stringify({cityId:'4815796',lat:32.7382,lon:-96.8886,label:'Cockrell Hill, TX'})
    })
    await page.reload()
    await count(10)
    const opening = await ids()
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForFunction(() => {
      const pan = document.querySelector('main .saute-pan')
      return pan && getComputedStyle(pan).opacity === '1' && pan.getBoundingClientRect().bottom < innerHeight
    })
    // Two simultaneous responses must land on successive flips. Observe the
    // insertion itself so slow test clients don't miss the release frame.
    await page.evaluate(() => {
      const pan = document.querySelector('main .saute-pan')
      const food = pan.querySelector('.saute-food').getAnimations()[0]
      const list = document.querySelector('main .feed-list')
      const top = pan.getBoundingClientRect().top
      const last = list.lastElementChild
      const anchor = last.getBoundingClientRect().top
      window.flips = []
      const observer = new MutationObserver(() => {
        const lift = list.getAnimations()[0]
        const row = list.lastElementChild
        const {progress, currentIteration} = food.effect.getComputedTiming()
        const flip = { progress, currentIteration, drift: 0 }
        window.flips.push(flip)
        if (window.flips.length === 2) observer.disconnect()
        function sample() {
          flip.drift = Math.max(flip.drift, Math.abs(pan.getBoundingClientRect().top - top))
          const opacity = +getComputedStyle(row).opacity
          const travel = anchor - last.getBoundingClientRect().top
          if (opacity > 0 && opacity < 1 && travel > 0) flip.rising = true
          if (lift?.playState === 'running') return requestAnimationFrame(sample)
          flip.settled = food.effect.getComputedTiming().progress
          flip.travel = travel
          flip.opacity = opacity
        }
        requestAnimationFrame(sample)
      })
      observer.observe(list, { childList: true })
    })
    next.resolve()
    await page.waitForFunction(() => window.flips[1]?.settled != null)
    const flips = await page.evaluate(() => window.flips)
    assert.equal(flips[1].currentIteration, flips[0].currentIteration + 1)
    for (const flip of flips) {
      assert.ok(flip.progress >= .39 && flip.progress < .46, JSON.stringify(flip))
      assert.ok(flip.settled >= .73 && flip.settled < .83, JSON.stringify(flip))
      assert.ok(flip.drift <= 1 && flip.rising && flip.travel > 250 && flip.opacity === 1, JSON.stringify(flip))
    }
    assert.deepEqual((await ids()).slice(0,10), opening)
    await page.evaluate(() => scrollTo(0,0))
    await page.waitForTimeout(100)
    const checkRise = async index => {
      const motion = await page.waitForFunction(i => {
        const row = document.querySelectorAll('main .venue-row')[i]
        const style = getComputedStyle(row)
        if (+style.opacity > 0 && +style.opacity < 1 && new DOMMatrix(style.transform).m42 > 0) return row.getAnimations()[0]
      }, index)
      await motion.evaluate(a => a.finished.then(() => true))
      assert.deepEqual(await rows.nth(index).evaluate(row => [getComputedStyle(row).opacity, getComputedStyle(row).transform]), ['1','none'])
    }
    await count(14)
    const expanded = await ids()
    assert.equal(new Set(expanded).size, 14)
    await enter(opening.length + 2)
    await checkRise(opening.length + 2)
    await page.evaluate(() => scrollTo(0,0))
    await page.waitForTimeout(100)
    await enter(opening.length)
    await page.waitForTimeout(100)
    assert.equal(await rows.nth(opening.length).evaluate(row => row.getAnimations().length), 0)
    await page.emulateMedia({reducedMotion:'reduce'})
    await enter(opening.length + 3)
    await page.waitForTimeout(100)
    assert.deepEqual(await rows.nth(opening.length + 3).evaluate(row => [getComputedStyle(row).opacity, row.getAnimations().length]), ['1',0])
    await page.evaluate(() => scrollTo(0,0))
    await page.waitForTimeout(100)
    assert.deepEqual(await ids(), expanded)
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'opening preserved, fixed pan, peak release, settled at reset, reduced motion, stalled menu previews, 100 ahead, stable on scroll back')
  } finally {
    await browser.close()
  }
}
review().catch(err => { console.error(err); process.exitCode = 1 })
