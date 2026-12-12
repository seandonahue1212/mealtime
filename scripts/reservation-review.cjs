// Check combined restaurant discovery and booking links without visiting a booking service.
const assert = require('node:assert/strict')
const {chromium, webkit} = require('playwright')
const url = process.env.URL
assert(['localhost','127.0.0.1'].includes(new URL(url).hostname))

async function review(engine, executablePath) {
  const browser = await engine.launch({executablePath})
  try {
    const p = await browser.newPage({ viewport:{width:375,height:760},isMobile:true,hasTouch:true })
    p.setDefaultTimeout(10000)
    const errors = []
    p.on('pageerror',e => errors.push(e.message))
    await p.addInitScript(() => Object.defineProperty(navigator,'geolocation',{value:undefined}))
    await p.route('**/api',route => ['venueMenu','checkPolicy'].includes(route.request().postDataJSON().action)
      ? route.fulfill({json:{sections:[]}}) : route.continue())
    const tap = action => p.locator('#app [data-a="'+action+'"]').first().click()
    const noProviderChoice = async () => {
      assert.equal(await p.locator('#app .booking-filter').count(), 0)
      assert.doesNotMatch(await p.locator('#app').innerText(), /All reservable|OpenTable|Resy/i)
    }
    const screen = name => process.env.OUT && p.screenshot({path:process.env.OUT+'/'+engine.name()+name+'.png'})
    const { exploreCatalog } = await import('../web/explore.js')
    const { venues } = await import('../netlify/server/meal.mjs')
    const { bookable } = await import('../web/reservations.js')
    const { cityPlaces } = await import('../web/nyc.js')
    const directory = cityPlaces(require('../web/nyc.json'),venues)
    const total = bookable(directory).length.toLocaleString('en-US') + ' restaurants'
    await p.goto(url)
    await p.locator('#app .venue-row').first().waitFor()
    await noProviderChoice()
    const expected = bookable(exploreCatalog(venues)).filter(v => v.area==='Tribeca')
    const names = await p.locator('#app .venue-copy strong').allTextContents()
    assert.deepEqual(names.slice(0,expected.length).sort(), expected.map(v=>v.name).sort())
    if (engine===chromium) {
      await tap('cityMap')
      await p.locator('#app .city-list .branch').first().waitFor()
      await noProviderChoice()
      await p.locator('#app .area-map[data-loaded]').waitFor()
      await screen('map')
      await tap('explore')
    }
    await tap('browse')
    await p.getByText(total,{exact:true}).waitFor()
    await noProviderChoice()
    await p.fill('#app [name=kind]', 'Italian')
    await p.locator('#app .branch').first().waitFor()
    assert.match(await p.locator('#app .branch').first().innerText(),/Italian/i)
    await tap('explore')
    await tap('new')
    await p.fill('#plan [name=area]', 'Tribeca')
    await tap('newplace')
    await noProviderChoice()
    const input = p.locator('#app #restaurant-query')
    await input.fill('Lupes East LA')
    await p.locator('#app .branch').filter({hasText:'Lupe'}).first().waitFor()
    await screen('add')
    await tap('branch:0')
    assert.match(await p.locator('#app a[href*="resy.com"]').first().getAttribute('href'),/lupes-east-l-a-kitchen/)
    await tap('add')
    await input.fill('bakery')
    await p.locator('#app #restaurant-results').getByText(/No matches/).waitFor()
    assert.deepEqual(errors,[])
    console.log(engine.name(), 'combined reservations passed')
  } finally { await browser.close() }
}
;(async () => {
  await review(chromium, process.env.BROWSER)
  await review(webkit, process.env.WEBKIT)
})().catch(e=>{console.error(e);process.exitCode=1})
