// Exercise real directory search and navigation with controlled menu response times.
const assert = require('node:assert/strict')
const { chromium, webkit } = require('playwright')
const signup = require('./test-account.cjs')
const url = process.env.URL || 'http://localhost:4130'
assert(['localhost','127.0.0.1'].includes(new URL(url).hostname))

async function review(engine, executablePath) {
  const browser = await engine.launch({executablePath})
  const page = await browser.newPage({ viewport:{width:390,height:780}, isMobile:true, hasTouch:true })
  const errors = [], calls = []
  const gate = Promise.withResolvers()
  try {
    page.setDefaultTimeout(6500)
    page.on('pageerror', err => errors.push(err.message))
    await page.route('**/api', async route => {
      const data = route.request().postDataJSON()
      if (data.action === 'checkPolicy') return route.fulfill({json:{status:'unavailable'}})
      if (data.action !== 'venueMenu') return route.continue()
      calls.push(data)
      if (data.pid === 'nyc-50179899') {
        return route.fulfill({json:{source:'https://husony.com/tasting-menu/',updatedAt:Date.now(),
          sections:[{title:'TASTING MENU',perPerson:'$285',items:[
            {name:'Trout',price:'',description:''},{name:'Squash',price:'',description:''},
          ]}]}})
      }
      if (data.pid === 'nyc-40386976') {
        const sections = data.preview ? [] : [
          {title:'Appetizers',items:[{name:'Guacamole',price:'$11.95',description:''}]},
        ]
        return route.fulfill({json:{sections,external:true,updatedAt:Date.now(),source:'https://lupeskitchen.com/new-york-soho-lupe-s-east-la-kitchen-food-menu'}})
      }
      if (data.pid === 'nyc-50086442') {
        await gate.promise
        return route.fulfill({json:{source:'https://www.crownshy.nyc/menus/',updatedAt:Date.now(),
          sections:[
            {title:'Uncategorised',items:[{name:'Placeholder dish',price:'$4',description:''}]},
            {title:'Dinner',items:[{name:'Test risotto',price:'$22',description:''}]},
          ]}})
      }
      return route.abort('failed')
    })
    const button = a => page.locator('#app [data-a="' + a + '"]').first()
    const tap = a => button(a).click()
    const search = async query => {
      await page.locator('#app #restaurant-query').fill(query)
      await page.locator('#app .branch').first().waitFor()
    }
    const select = async selector => {
      const start = Date.now()
      await page.locator('#app .branch').first().click()
      await page.locator('#app .venue-menu '+selector).first().waitFor({timeout:1400})
      return Date.now()-start
    }
    const link = page.locator('#app .venue-menu a')
    const checkMenuLink = async () => {
      assert.equal(await link.count(), 1)
      assert.equal((await link.textContent()).trim(), 'View menu')
      assert.equal(await link.getAttribute('target'), '_blank')
      assert.match(await link.getAttribute('href'), /^https:\/\//)
      assert.ok(await page.locator('#app .venue-menu > .menu-access:last-child').isVisible())
      assert.ok(await page.locator('#app .venue-menu + a').filter({hasText:'Directions'}).isVisible())
    }
    await page.goto(url)
    await tap('new')
    await page.fill('#plan [name=area]', 'Tribeca')
    await tap('saveplan')
    await signup(page,'Menu review')
    await tap('newplace')
    await search('Keens Steakhouse')
    const saved = await select('li')
    await page.locator('#app').getByText('Six oysters',{exact:true}).waitFor()
    await checkMenuLink()
    assert.equal(await link.getAttribute('href'), 'https://keens.com/dinner/')
    assert(!calls.some(c=>c.pid==='nyc-50162845'))
    await tap('add')
    const preview = page.waitForRequest(r=>r.url().endsWith('/api') && r.postDataJSON()?.pid==='nyc-50086442')
    await search('Crown Shy')
    assert.equal((await preview).postDataJSON().preview,true)
    const direct = await select('a')
    await checkMenuLink()
    assert.equal(await link.getAttribute('href'),'https://www.crownshy.nyc/menus/')
    await page.locator('#app .menu-access [role=status]').getByText('Prepping supper...', {exact:true}).waitFor()
    assert(await button('addBranch').isEnabled())
    assert.equal(calls.filter(c=>c.pid==='nyc-50086442').length,1)
    await tap('add')
    await search('Lilia')
    const fallback = await select('a')
    const finished = page.waitForResponse(r=>r.url().endsWith('/api') && r.request().postDataJSON()?.pid==='nyc-50086442')
    gate.resolve()
    await finished
    await checkMenuLink()
    assert.match(await link.getAttribute('href'), /Lilia/i)
    await page.locator('#app .menu-access [role=status]').getByText(/restaurant’s website/).waitFor()
    assert.equal(await page.locator('#app').getByText('Test risotto').count(),0)
    await tap('add')
    await search('Crown Shy')
    const reopened = await select('li')
    await page.locator('#app').getByText('Test risotto').waitFor()
    assert.equal(await page.locator('#app .menu-section').count(), 1)
    assert.equal(await page.locator('#app .menu-section[open] summary').innerText(), 'Dinner')
    assert.equal(await page.locator('#app').getByText('Placeholder dish').count(), 0)
    assert.equal(calls.filter(c=>c.pid==='nyc-50086442').length,1)
    await tap('add')
    // Explore may already have completed this preview before the search.
    const response = !calls.some(c=>c.pid==='nyc-40386976') && page.waitForResponse(r=>r.url().endsWith('/api') &&
      r.request().postDataJSON()?.pid==='nyc-40386976')
    await search("Lupe's East LA Kitchen")
    if (response) await (await response).finished()
    await select('li')
    await page.locator('#app .venue-menu').getByText('Guacamole').waitFor()
    await checkMenuLink()
    assert.match(await link.getAttribute('href'), /lupeskitchen.com.*food-menu$/)
    await tap('add')
    await select('li')
    assert.deepEqual(calls.filter(c=>c.pid==='nyc-40386976').map(c=>c.preview),[true,false])
    await tap('add')
    await search('Huso')
    await select('li')
    await checkMenuLink()
    assert.equal(await link.getAttribute('href'), 'https://husony.com/tasting-menu/')
    const section = page.locator('#app .venue-menu .menu-section')
    assert.equal(await section.getByText('$285 per person', {exact:true}).count(), 1)
    assert.deepEqual(await section.locator('li').allTextContents().then(rows=>rows.map(s=>s.trim())), ['Trout','Squash'])
    assert.deepEqual(errors,[])
    console.log(engine.name(), 'local click to visible content in ms', {saved,direct,fallback,reopened})
  } finally {
    gate.resolve()
    await browser.close()
  }
}
;(async () => {
  await review(chromium,process.env.BROWSER)
  await review(webkit,process.env.WEBKIT)
})().catch(e=>{console.error(e);process.exitCode=1})
