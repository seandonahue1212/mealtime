// Optional mobile release check. All coordinates below are synthetic.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium
const root = process.env.URL || 'http://localhost:4201'
async function run() {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.WEBKIT : process.env.BROWSER,
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 393, height: 759 },
      locale: 'en-US',
      timezoneId: 'America/New_York',
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
      geolocation: { latitude: 40.722, longitude: -73.999 },
      permissions: ['geolocation'],
    })
    page.setDefaultTimeout(13500)
    const errors = []
    page.on('pageerror', (e) => {
      console.error(e.message)
      errors.push(e.message)
    })
    page.on('response', (r) => {
      if (!r.ok() && r.status() !== 304)
        console.log(r.status(), r.url().split('/').pop()?.slice(0, 29))
    })
    const shot = async (s) => {
      if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + s + '.png' })
    }
    const at = (a) => page.locator('[data-a="' + a + '"]').first()
    const tap = async (a) => at(a).click()
    const ready = async () => {
      await at('venue:0').waitFor()
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(
          Array.from(document.querySelectorAll('.venue-row img'))
            .slice(0, 2)
            .map((n) => n.decode()),
        )
      })
    }
    await page.route('**/api', route => route.fulfill({ json:
      route.request().postDataJSON()?.action === 'locations'
        ? {features:[{geometry:{coordinates:[-71.0589,42.3601]},properties:{name:'Boston',state:'MA'}}]}
        : {}
    }))
    const rows = page.locator('main .venue-row')
    const noFooter = async (areaButtons = 1) => {
      assert.equal(await page.locator('main [data-a=around]').count(), areaButtons)
      assert.equal(await page.locator('main .feed-location[data-a=around]').count(), 1)
      assert.equal(await page.locator('main [data-a=moreVenues]').count(), 0)
      assert.doesNotMatch(await page.locator('main').innerText(), /Change area|More places/)
    }
    const scrollNext = async () => {
      const before = await rows.count()
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
      await page.waitForFunction(n => document.querySelectorAll('main .venue-row').length > n, before)
      await noFooter()
    }
    await page.goto(root)
    await ready()
    await page.locator('.feed-location', { hasText: 'SoHo' }).waitFor()
    const mapWidth = (await at('cityMap').boundingBox()).width
    const { exploreCatalog: activeCatalog } = await import('../web/explore.js')
    const active = activeCatalog((await import('../netlify/server/meal.mjs')).venues)
    const openingCount = active.filter(p => p.area === 'SoHo').length
    assert.ok(await rows.count() >= openingCount)
    assert.ok((await rows.locator('.venue-copy .sm').allTextContents()).slice(0,openingCount)
      .every(label => label.includes('SoHo')))
    assert.equal(await rows.locator('svg').count(), 0)
    console.log('First picks', await page.locator('.venue-copy strong').allTextContents())
    await shot('feed')
    const firstPhoto = rows.first().locator('img')
    const startY = (await firstPhoto.boundingBox()).y
    const checkGingham = async (expectedOpacity) => {
      const opacity = await page.locator('main .explore-dock').evaluate(dock => {
        const gingham = getComputedStyle(dock, '::before')
        if (gingham.height !== '166px') throw new Error('Unexpected gingham height ' + gingham.height)
        return gingham.opacity
      })
      assert.equal(Number(opacity), expectedOpacity)
    }
    const checkOpening = async (fraction, gingham, moved = 0) => {
      const photo = await firstPhoto.boundingBox()
      assert.ok(Math.abs(photo.width - 393 * fraction) < 1)
      assert.ok(Math.abs(photo.x * 2 + photo.width - 393) < 1)
      assert.ok(Math.abs(photo.y - (startY - moved)) < 1, 'Unexpected photo position ' + photo.y)
      assert.ok(Math.abs((await page.locator('main .explore-head').boundingBox()).y + moved) < 1)
      await checkGingham(gingham)
    }
    const scroll = async (y) => page.evaluate(async y => {
      scrollTo(0, y)
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }, y)
    await checkOpening(0.8, 1)
    assert.ok((await rows.nth(1).boundingBox()).y >= 759)
    await scroll(90)
    await checkOpening(1, 0, 90) // Reduced motion skips the intermediate widths.
    await scroll(0)
    await checkOpening(1, 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload()
    await page.locator('.feed-location', { hasText: 'SoHo' }).waitFor()
    await ready()
    await checkOpening(0.8, 1)
    await scroll(90)
    await checkOpening(0.9, 0.5)
    await shot('half')
    await scroll(180)
    await checkOpening(1, 0)
    await shot('expanded')
    await scroll(270)
    await checkOpening(1, 0, 90)
    await scroll(860)
    const firstBounds = await firstPhoto.boundingBox()
    const copy = await rows.first().locator('.venue-copy').boundingBox()
    const nextPhoto = await rows.nth(1).locator('img').boundingBox()
    assert.equal(copy.y - firstBounds.y - firstBounds.height, 18)
    assert.equal(nextPhoto.y - copy.y - copy.height, 18)
    await shot('spacing')
    await scroll(90)
    await checkOpening(1, 0)
    await scroll(0)
    await checkOpening(1, 0)
    await scroll(45)
    await checkOpening(1, 0, 45)
    await scroll(0)
    await page.touchscreen.tap(196, 365)
    await at('planPick').waitFor()
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))))
    const menu = page.locator('main .menu-access .link')
    const directions = page.getByRole('link', {name:'Directions'})
    const menuBounds = await menu.boundingBox()
    const directionBounds = await directions.boundingBox()
    assert.equal(menuBounds.y + menuBounds.height, directionBounds.y)
    assert.equal(menuBounds.x, directionBounds.x)
    assert.equal(menuBounds.height, directionBounds.height)
    assert.doesNotMatch(await page.locator('main').innerText(), /Restaurant booking page/)
    await tap('explore')
    await checkOpening(1, 0)
    const input = page.locator('main #area-search input')
    const searchCity = page.locator('main .wheel-actions').getByRole('button', {name:'Search', exact:true})
    const close = page.getByRole('button', {name: 'Close', exact:true})
    const settled = () => page.evaluate(() => Promise.all(
      document.getAnimations().map(a => a.finished.catch(() => {}))))
    await tap('around')
    await settled()
    const prefix = page.locator('main .area-phrase h1')
    const start = await prefix.boundingBox()
    const track = page.locator('main .wheel-track')
    if (engine === chromium) {
      const client = await page.context().newCDPSession(page)
      const touch = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
      const box = await input.boundingBox()
      const swipe = async (x, y, dy) => {
        await touch('touchStart', [{ x, y }])
        for (let i = 1; i <= 4; i++)
          await touch('touchMove', [{ x, y: y + dy * i / 4 }])
        await touch('touchEnd', [])
        await page.locator('main .area-wheel:not(.moving)').waitFor()
        assert.equal(await input.evaluate(el => el === document.activeElement), false)
      }
      // Measure the actual rows across the seam, including motion after release.
      const mid = box.y + box.height / 2
      await swipe(box.x + 20, mid, -20)
      assert.notEqual(await input.inputValue(), 'SoHo')
      await swipe(start.x + 20, mid, 20)
      assert.equal(await input.inputValue(), 'SoHo')
      await track.evaluate(el => {
        const strip = el.querySelector('.wheel-strip')
        const step = el.clientHeight / 5
        const count = new Set([...strip.children].map(button => button.textContent)).size
        const sample = () => (el.getBoundingClientRect().top - strip.getBoundingClientRect().top) / step
        el.addEventListener('touchend', () => {
          let last = sample()
          window.coast = [0]
          function measure() {
            const row = sample()
            const delta = row - last
            window.coast.push(window.coast.at(-1) + delta - count * Math.round(delta / count))
            last = row
            if (el.closest('.moving')) requestAnimationFrame(measure)
          }
          requestAnimationFrame(measure)
        }, { once:true, passive:true })
      })
      await swipe(box.x + 20, mid + box.height, -box.height * 2)
      const coast = await page.evaluate(() => window.coast)
      assert.ok(coast.at(-1) > 2, 'Expected more than two rows of momentum after a fast flick')
      assert.ok(coast.every((y, i) => !i || y >= coast[i-1] - .01), 'Wheel reversed during a flick')
    }
    const centered = page.locator('main .wheel-strip .current')
    const beforeTap = await centered.textContent()
    await centered.tap()
    await page.locator('main .feed-location .area-label', {hasText:beforeTap}).waitFor()
    await settled()
    await tap('around')
    await settled()
    assert.equal(await input.inputValue(), beforeTap)
    assert.ok(await input.isDisabled())
    assert.ok(await searchCity.locator('svg:first-child').isVisible())
    // Spin through many full turns without pausing. Check all five names,
    // including the neighbors straddling the end of each cycle.
    const first = await input.inputValue()
    const loop = await track.evaluate(el => {
      const strip = el.querySelector('.wheel-strip')
      const labels = [...new Set([...strip.children].map(button => button.textContent))]
      const step = el.clientHeight / 5
      const top = el.getBoundingClientRect().top
      let row = labels.indexOf(strip.querySelector('.current').textContent)
      for (const direction of [-1, 1]) {
        for (let i = 0; i < labels.length * 20; i++) {
          el.dispatchEvent(new WheelEvent('wheel', { bubbles:true, cancelable:true, deltaY:step * direction }))
          row += direction
          const offset = (top - strip.getBoundingClientRect().top) / step
          if (Math.abs(offset - Math.round(offset)) > .01) return 'Misaligned row'
          for (let j = 0; j < 5; j++) {
            const expected = labels.at((row + j - 2) % labels.length)
            if (strip.children[Math.round(offset) + j]?.textContent !== expected) return 'Missing ' + expected
          }
        }
      }
      return 'continuous'
    })
    assert.equal(loop, 'continuous')
    await page.locator('main .area-wheel:not(.moving)').waitFor()
    assert.equal(await input.inputValue(), first)
    assert.deepEqual(await prefix.boundingBox(), start)
    await searchCity.click()
    await input.fill('East Village')
    await page.getByRole('option',{name:'East Village NY', exact:true}).waitFor()
    assert.deepEqual(await prefix.boundingBox(), start)
    await close.click()
    await settled()
    const meal = await page.locator('main .feed-location .meal-prefix').boundingBox()
    const location = page.locator('main .feed-location .area-label')
    assert.equal(await location.innerText(), 'East Village')
    assert.ok((await location.boundingBox()).y > meal.y)
    await scroll(250)
    await scroll(0)
    assert.equal((await firstPhoto.boundingBox()).width, 393)
    await tap('around')
    await settled()
    await shot('two-line-picker')
    assert.equal(await input.inputValue(), 'East Village')
    await close.click()
    await settled()
    assert.equal(await location.innerText(), 'East Village')
    assert.equal(await page.evaluate(() => scrollY), 0)
    assert.ok(Math.abs((await firstPhoto.boundingBox()).width - 393 * .8) < 1)
    assert.equal(await page.locator('main .explore-dock').evaluate(el =>
      getComputedStyle(el, '::before').opacity), '1')
    await shot('two-line-return')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tap('around')
    await searchCity.click()
    await input.fill('SoHo')
    await close.click()
    await ready()
    assert.equal(await page.locator('[data-screen=explore] .word').count(), 1)
    assert.doesNotMatch(await page.locator('#app').innerText(), /Bilt|cash back|discount/i)
    await tap('joinLink')
    await at('openLink').waitFor()
    await tap('explore')
    await scroll(300)
    await scroll(0)
    await checkOpening(1, 0)
    await tap('home')
    await page.getByRole('heading', { name:'My meals', exact:true }).waitFor()
    await shot('calendar')
    await tap('explore')
    await checkOpening(0.8, 1)
    assert.equal(await page.evaluate(() => scrollY), 0)
    assert.equal(await location.innerText(), 'SoHo')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await scroll(250)
    await scroll(70)
    await scroll(65)
    assert.ok(await page.evaluate(() => scrollY > 0))
    await tap('home')
    await tap('explore')
    await settled()
    assert.equal(await page.evaluate(() => scrollY), 0)
    await checkOpening(0.8, 1)
    await scroll(90)
    await checkOpening(0.9, 0.5)
    await scroll(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('button', { name: 'Sign in / Sign up' }).click()
    await page.locator('[data-screen=login]').waitFor()
    await shot('login')
    await tap('signup')
    await page.locator('[data-screen=signup]').waitFor()
    await tap('explore')
    await tap('new')
    await page.locator('[data-screen=create],[data-screen=signup]').waitFor()
    await tap('explore')
    await ready()
    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 568 })
      const header = await page.locator('.masthead').boundingBox()
      const entry = await page.getByRole('button', { name: 'Sign in / Sign up' }).boundingBox()
      assert.ok(header.height <= 50 && entry.x + entry.width <= header.x + header.width + 1)
      if (width === 320) await shot('small')
    }
    await page.setViewportSize({ width: 393, height: 759 })
    await at('venue:3').scrollIntoViewIfNeeded()
    await at('venue:3').click()
    await at('planPick').waitFor()
    await shot('selected')
    await tap('explore')
    await page.waitForFunction(() => scrollY > 300)
    await noFooter()
    await page.waitForFunction(() => document.querySelectorAll('main .venue-row').length >= 101)
    await scrollNext()
    await scrollNext()
    assert.equal((await rows.last().locator('img').boundingBox()).width, 393)
    await shot('deep')
    // Read both counts together while new restaurants are still arriving.
    const { names, photoCount } = await page.evaluate(() => ({
      names: Array.from(document.querySelectorAll('.venue-copy strong'), el => el.textContent),
      photoCount: document.querySelectorAll('.venue-row > img[src^="venue-"]').length,
    }))
    assert.ok(!names.includes('At 43 Bayard'))
    assert.equal(photoCount, names.length)
    const bad = at('venue:1')
    const broken = await bad.locator('img').getAttribute('src')
    await bad.locator('img').evaluate(img => img.dispatchEvent(new Event('error')))
    await bad.waitFor({state:'detached'})
    await at('venue:2').click()
    assert.equal(await page.locator('main h1').innerText(), names[2])
    await tap('explore')
    assert.equal(new Set(names).size, names.length)
    console.log('Unique places', names.length)
    await tap('around')
    await shot('areas')
    assert.equal(await input.inputValue(), 'SoHo')
    const submit = page.locator('.wheel-actions button[type=submit]')
    assert.ok(await submit.isHidden())
    assert.equal(await page.locator('main .wheel-names button:not([aria-hidden])').count(), 5)
    const box = await input.boundingBox()
    assert.ok(Math.abs(box.y + box.height / 2 - 759 / 2) < 1)
    const wheelLayout = () => page.locator('main .area-wheel').evaluate(el => {
      const rule = el.querySelector('.wheel-line').getBoundingClientRect()
      const sizes = Array.from(el.querySelectorAll('input, button'), node => getComputedStyle(node).fontSize)
      const label = Array.from(el.querySelectorAll('button')).find(b => b.textContent === el.querySelector('input').value)
      return { width:rule.width, height:rule.height, top:rule.top - el.getBoundingClientRect().top,
        labelWidth:label?.getBoundingClientRect().width, sizes:[...new Set(sizes)] }
    })
    const layout = await wheelLayout()
    assert.equal(layout.height, 1)
    assert.equal(box.height, 52)
    assert.ok(Math.abs(layout.top - (2.5 * box.height + .52 * parseFloat(layout.sizes[0]))) < 1)
    assert.ok(Math.abs(layout.width - layout.labelWidth) < 1)
    assert.equal(layout.sizes.length, 1)
    const fixed = await prefix.boundingBox()
    await page.keyboard.press('ArrowDown')
    assert.notEqual(await input.inputValue(), 'SoHo')
    assert.deepEqual(await prefix.boundingBox(), fixed)
    const nextLayout = await wheelLayout()
    assert.deepEqual(nextLayout.sizes, layout.sizes)
    assert.ok(nextLayout.width > layout.width)
    assert.ok(Math.abs(nextLayout.width - nextLayout.labelWidth) < 1)
    await searchCity.click()
    assert.ok(await input.evaluate(el => el === document.activeElement))
    await input.fill('So')
    assert.ok(await submit.isVisible())
    assert.equal(await submit.innerText(), 'Find')
    await page.getByRole('option',{name:'SoHo NY', exact:true}).waitFor()
    assert.deepEqual(await prefix.boundingBox(), fixed)
    assert.deepEqual(await input.boundingBox(), box)
    assert.ok((await wheelLayout()).width < layout.width)
    await shot('inline-matches')
    await page.keyboard.press('ArrowDown')
    assert.equal(await input.getAttribute('aria-activedescendant'),'city-option-0')
    await page.keyboard.press('Enter')
    await ready()
    await tap('around')
    assert.equal(await input.inputValue(), 'SoHo')
    assert.ok(await submit.isHidden())
    await page.mouse.move(box.x + 20, box.y + box.height * 1.5)
    await page.mouse.down()
    await page.mouse.move(box.x + 20, box.y + box.height, {steps: 4})
    assert.ok(Math.abs((await wheelLayout()).width - (layout.width + nextLayout.width) / 2) < 2)
    await page.mouse.move(box.x + 20, box.y + box.height * .5, {steps: 8})
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelector('main #area-search input').value !== 'SoHo')
    assert.deepEqual(await prefix.boundingBox(), fixed)
    const chosen = await input.inputValue()
    await centered.click()
    assert.equal(await location.innerText(), chosen)
    await tap('around')
    assert.equal(await input.inputValue(), chosen)
    await page.getByRole('button', {name:'Chinatown', exact:true}).click()
    await ready()
    await page.locator('.feed-location', { hasText: 'Chinatown' }).waitFor()
    const districts = () => page.locator('main .venue-copy .sm').evaluateAll(
      labels => labels.map(label => label.textContent.split(' · ')[1]),
    )
    assert.equal((await districts())[0], 'Chinatown')
    const { areas } = await import('../web/neighborhoods.js')
    const { venues } = await import('../netlify/server/meal.mjs')
    const { distance } = await import('../web/area.js')
    const { photo, exploreCatalog } = await import('../web/explore.js')
    const available = exploreCatalog(venues).filter(p =>
      photo(p) !== broken && (p.area === 'Chinatown' || distance(areas[3], p) < 3.2))
    const localCount = available.filter(p => p.area === 'Chinatown').length
    assert.ok(localCount > 0)
    assert.ok(await rows.count() >= localCount)
    assert.ok((await districts()).slice(0,localCount).every(label => label === 'Chinatown'))
    await scrollNext()
    assert.equal(await page.locator('main .nearby-label').evaluate(el => getComputedStyle(el).borderTopWidth), '1px')
    // Check the cards we scrolled to, whose indices stay stable.
    const end = await rows.count()
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await noFooter()
    await page.waitForFunction(n =>
      Array.from(document.querySelectorAll('main .venue-row img')).slice(n - 3, n)
        .every(img => img.complete && img.naturalWidth > 0), end,
    )
    await shot('last')
    const labels = await districts()
    assert.ok(labels.every(Boolean), JSON.stringify(labels))
    const next = labels.findIndex(area => area !== 'Chinatown')
    assert.equal(next, available.filter(p => p.area === 'Chinatown').length)
    assert.ok(labels.length > localCount && labels.length <= available.length)
    assert.ok(!labels.slice(next).includes('Chinatown'))
    assert.doesNotMatch(await page.locator('main .feed-list').innerText(), /At 43 Bayard/i)
    assert.equal(await page.locator('main .venue-row > img:not([src^="venue-"])').count(), 0)
    await tap('around')
    await searchCity.click()
    await input.fill('Financial District')
    await input.press('Enter')
    await ready()
    for (const width of [320, 393]) {
      await page.setViewportSize({ width, height: 759 })
      assert.equal((await at('cityMap').boundingBox()).width, mapWidth)
      assert.ok(await page.locator('main .feed-location > span').evaluate(el =>
        el.scrollWidth <= el.clientWidth && el.textContent.includes('Financial District')))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    await tap('around')
    await tap('locate')
    await page.locator('.feed-location', { hasText: 'SoHo' }).waitFor()
    await tap('around')
    const searches = []
    const slowCity = Promise.withResolvers()
    await page.route('**/city-restaurants?*', async route => {
      const id = new URL(route.request().url()).searchParams.get('city')
      searches.push(id)
      if (id !== '2507000') await slowCity.promise
      const places = id==='2507000' ? ['Kitchen','Broken photo','No photo'].map((name,i)=>({
        place:{cityId:id,id:'us-'+i,name,kind:'Italian',area:'Boston, MA',address:'1 Main St, Boston, MA',
          lat:42.36,lon:-71.06,reviewed:true,photos:i === 2 ? [] : [(100+i)+'-1']},
        menu:{sections:[{title:'Pasta',items:[{name:'Gnocchi',price:'$22'}]}],updatedAt:Date.now()},
      })) : []
      const hints = places.map(({place})=>({photo:place.photos[0]}))
      return route.fulfill({body:[...hints,...places,{done:true}].map(v=>JSON.stringify(v)).join('\n')+'\n'})
    })
    let slowPhoto
    await page.route('https://resizer.otstatic.com/**',async route => {
      if (route.request().url().includes('100-1')) return route.fulfill({path:'web/venue-gran.webp'})
      await slowPhoto?.promise
      return route.abort()
    })
    const beforeSearch = await input.boundingBox()
    await searchCity.click()
    assert.deepEqual(await input.boundingBox(), beforeSearch)
    await input.fill('Impossible city name')
    await page.getByText('No matches. Try a US city and state.').waitFor()
    assert.deepEqual(await input.boundingBox(), beforeSearch)
    await submit.click()
    assert.deepEqual(searches,[])
    const preloaded = page.waitForResponse(r=>r.url().includes('photos/100-1'))
    await input.fill('Boston')
    await preloaded
    assert.ok(await input.isVisible())
    assert.deepEqual(await input.boundingBox(), beforeSearch)
    const options = await page.locator('main .area-results').boundingBox()
    assert.ok(Math.abs(options.y - beforeSearch.y - beforeSearch.height) < 1)
    assert.ok(options.y + options.height <= (await page.locator('main .wheel-gps').boundingBox()).y)
    await shot('inline-city')
    assert.deepEqual(searches,['2507000'])
    await page.getByRole('option',{name:/Boston MA/}).click()
    await ready()
    assert.equal(searches.filter(id => id === '2507000').length, 1)
    const pan = page.locator('main .saute-pan')
    await page.locator('main .feed-list:not(:empty) + .feed-status .saute-pan').waitFor()
    assert.equal(await rows.count(),1)
    assert.equal(await location.innerText(),'Boston')
    await rows.first().click()
    await page.getByText('Gnocchi').waitFor()
    await tap('planPick')
    assert.equal(await page.locator('#where').inputValue(),'Boston, MA')
    // Saved-city discovery must start before the session returns, and the
    // first verified result must be searchable while the last photo waits.
    const session = Promise.withResolvers()
    await page.route('**/api', async route => {
      if (route.request().postDataJSON().action === 'session') await session.promise
      return route.fallback()
    })
    slowPhoto = Promise.withResolvers()
    const cityRequest = page.waitForRequest(r => r.url().includes('city-restaurants?city=2507000'))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await cityRequest
    session.resolve()
    await ready()
    assert.equal(await location.innerText(),'Boston')
    await tap('browse')
    await page.getByText('Kitchen',{exact:true}).first().waitFor()
    await page.locator('main .branch', {hasText:'Kitchen'}).locator('img').waitFor()
    assert.equal(await page.locator('main .branch').count(),3)
    assert.equal(await page.locator('main .branch-pin').count(),2)
    slowPhoto.resolve()
    await page.locator('main .branch', {hasText:'Kitchen'}).click()
    await page.locator('main .hero-photo').waitFor()
    await tap('planPick')
    await page.locator('main .picked-place', {hasText:'Kitchen'}).waitFor()
    await tap('explore')
    await tap('around')
    await searchCity.click()
    await input.fill('Juneau, AK')
    await input.press('Enter')
    await pan.waitFor()
    assert.equal(await page.locator('main .feed-status').innerText(),'Add a restaurant manually')
    assert.equal(await pan.evaluate(el=>getComputedStyle(el).opacity),'0')
    await pan.evaluate(el=>el.getAnimations()[0]?.finished)
    assert.equal(await pan.evaluate(el=>getComputedStyle(el).opacity),'1')
    assert.equal(await pan.evaluate(el=>el.querySelector('.saute-skillet').getAnimations().length),0)
    assert.equal(await rows.count(), 0)
    await checkGingham(1)
    await page.emulateMedia({reducedMotion:'no-preference'})
    await page.waitForFunction(()=>document.querySelector('main .saute-skillet').getAnimations().length>0)
    await pan.evaluate(el=>{
      for (const anim of el.getAnimations({subtree:true})) {
        anim.pause()
        anim.currentTime = 920
      }
    })
    await checkGingham(1)
    await shot('saute')
    // A stalled city must still let a host start with a restaurant they know.
    await tap('manual')
    await page.fill('main #custom [name=name]', 'North Kitchen')
    await tap('custom')
    await page.locator('main .picked-place', {hasText:'North Kitchen'}).waitFor()
    assert.equal(await page.locator('main #where').inputValue(), 'Juneau, AK')
    await tap('explore')
    await tap('browse')
    await page.locator('main #restaurant-results .saute-pan').waitFor()
    await page.fill('main #restaurant-query','Harbor House')
    await tap('manual')
    assert.equal(await page.locator('main #custom [name=name]').inputValue(),'Harbor House')
    await tap('browse')
    await tap('explore')
    await tap('cityMap')
    await page.locator('main .map-note .saute-pan').waitFor()
    await tap('explore')
    await page.locator('main .feed-status .saute-pan').waitFor()
    slowCity.resolve()
    await page.getByText('No reservable restaurants with photos nearby. Try another city.').waitFor()
    assert.equal(await pan.count(),0)
    assert.equal(await page.locator('.venue-row').count(), 0)
    await page.getByRole('button', { name: 'Choose area' }).waitFor()
    await noFooter(2)
    await shot('elsewhere')
    await tap('manual')
    await page.locator('main #custom').waitFor()
    await tap('explore')
    // A three-card city expands without a second tap. Skip duplicates and
    // empty pages while stopping at the requested radius.
    const texas = {
      '4815796': [1, 2, 3], // Cockrell Hill
      '4821628': [2, 6, 800], // Duncanville, including a branch beyond 500 miles
      '4819000': [4, 5, 7, 8, 9], // Dallas
      '4833824': [1], // Highland Park
      '4830464': [10], // Grand Prairie
      '4880296': [11, 12, 13, 14, 15, 16], // Wortham, 70.1 miles away
    }
    const requests = []
    const nextCity = Promise.withResolvers()
    const heldMenus = new Map([4, 5].map(n => ['us-tx' + n, Promise.withResolvers()]))
    await page.route('**/api', async route => {
      const gate = heldMenus.get(route.request().postDataJSON()?.pid)
      if (!gate) return route.fallback()
      await gate.promise
      return route.fulfill({json:{sections:[{title:'Dinner',items:[{name:'Soup',price:'$9'}]}]}})
    })
    await page.route('**/city-restaurants?*', async route => {
      const id = new URL(route.request().url()).searchParams.get('city')
      requests.push(id)
      if (id === '4833824') await nextCity.promise
      const places = (texas[id] || []).map(n => ({
        place: {cityId:id, id:'us-tx'+n, name:'Table '+n, kind:'Italian',
          area:id==='4815796'?'Cockrell Hill, TX':'Dallas, TX', address:n+' Main St, TX',
          lat:id==='4880296'?31.7902:32.7382+n/100, lon:id==='4880296'?-96.4616:-96.8886, photos:[(200+n)+'-1'],
          reviewed:true},
      }))
      return route.fulfill({body:[...places,{done:true}].map(v=>JSON.stringify(v)).join('\n')+'\n'})
    })
    await page.route('https://resizer.otstatic.com/**',route=>route.fulfill({path:'web/venue-gran.webp'}))
    await tap('around')
    await searchCity.click()
    await input.fill('Cockrell Hill, TX')
    await input.press('Enter')
    const namesInFeed = () => rows.locator('strong').allTextContents()
    // The menu provider cannot control card order or delay the nearby feed.
    await rows.nth(8).waitFor({state:'attached'})
    const initial = await namesInFeed()
    assert.deepEqual(initial.slice(0,3).sort(), ['Table 1','Table 2','Table 3'])
    assert.deepEqual(initial.slice(3).sort(), ['Table 4','Table 5','Table 6','Table 7','Table 8','Table 9'])
    heldMenus.get('us-tx5').resolve()
    heldMenus.get('us-tx4').resolve()
    assert.deepEqual(requests.slice(0,3).sort(), ['4815796','4819000','4821628'])
    await scroll(100000)
    await pan.waitFor()
    await pan.evaluate(el => el.getAnimations()[0]?.finished)
    await scroll(100000)
    const footer = page.locator('main .feed-status')
    assert.equal(await footer.innerText(), '')
    assert.ok((await footer.boundingBox()).height < 130)
    assert.equal(await pan.evaluate(el => el.querySelector('.saute-skillet').getAnimations().length), 1)
    const loader = await pan.boundingBox()
    assert.ok(loader.y + loader.height <= (await page.locator('main .explore-dock').boundingBox()).y)
    await checkGingham(0)
    await shot('nearby-pan')
    nextCity.resolve()
    await rows.nth(9).waitFor({state:'attached'})
    await pan.waitFor({state:'detached'})
    await noFooter()
    const expanded = await namesInFeed()
    assert.deepEqual(expanded.slice(0,10), [...initial,'Table 10'])
    assert.equal(expanded.length, 10)
    assert.ok(!requests.includes('4880296'))
    assert.equal(await page.locator('main .search-radius, main [data-a=widen]').count(), 0)
    assert.doesNotMatch(await page.locator('main').innerText(), /Within 12 mi/)
    assert.match(await rows.nth(3).innerText(), /Dallas, TX.* mi/)
    assert.equal(await page.locator('main .nearby-label').count(), 1)
    assert.equal(await page.locator('main .nearby-label + button strong').innerText(), initial[3])
    assert.equal(await location.innerText(),'Cockrell Hill')
    // Scrolling past the last nearby result must not fetch the next town.
    const florida = []
    await page.route('**/city-restaurants?*', async route => {
      const cityId = new URL(route.request().url()).searchParams.get('city')
      florida.push(cityId)
      const outer = cityId === '1254387' // Palm River-Clair Mel, 12.4 miles
      const count = outer ? 2 : florida.length <= 20 ? (florida.length <= 4 ? 3 : 2) : 0
      const places = Array.from({length:count}, (_,i) => {
        const n = florida.length * 10 + i
        return {place:{cityId, id:'us-fl'+n, name:'Kitchen '+n, kind:'Italian',
          area:outer?'Palm River-Clair Mel, FL':'Carrollwood, FL', address:n+' Oak St, FL',
          lat:outer?27.9245:28.0582, lon:outer?-82.3794:-82.5158, photos:[(500+n)+'-1'],
          reviewed:true}}
      })
      await route.fulfill({body:[...places,{done:true}].map(v=>JSON.stringify(v)).join('\n')+'\n'})
    })
    await tap('around')
    await searchCity.click()
    await input.fill('Carrollwood, FL')
    await input.press('Enter')
    await rows.nth(43).waitFor({state:'attached'})
    const local = await namesInFeed()
    assert.equal(local.length, 44)
    assert.equal(florida.length, 20)
    await scroll(100000)
    await noFooter()
    assert.equal(await page.locator('main .search-radius, main [data-a=widen]').count(), 0)
    assert.doesNotMatch(await page.locator('main').innerText(), /Widen to|Within 12 mi/)
    assert.equal(florida.length, 20)
    assert.deepEqual(await namesInFeed(), local)
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    )
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'Explore passed')
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 480))
  process.exitCode = 1
})
