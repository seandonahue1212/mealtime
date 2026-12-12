import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { menuStore } from '../netlify/server/menu-cache.mjs'
import { htmlMenu, foodPdf } from '../netlify/server/menu-html.mjs'
import { menuService, publicPage, seedRefresh } from '../netlify/server/string.mjs'
import { savedMenu, sources } from '../netlify/server/menus.mjs'
import { mapVenue } from '../netlify/server/discover.mjs'
import { venues, venue } from '../netlify/server/meal.mjs'
import { featured, localCatalog } from '../web/neighborhoods.js'
import { photo, publicPlace } from '../web/explore.js'

test('every opening venue has a sized image and instant menu, also after adding to a meal', async () => {
  const all = localCatalog(venues)
  assert.equal(all.length, sources.size)
  assert.ok(all.length > 22)
  const load = async () => assert.fail('unexpected scrape')
  const menuFor = menuService(load, () => seedRefresh - 1000, {})
  for (const p of all) {
    const key = p.photo
    assert.ok(publicPage(sources.get(key).url), key)
    const saved = savedMenu(key)
    assert.equal(saved.source, sources.get(key).url)
    assert.ok(saved.sections.flatMap((s) => s.items).length >= 5, key)
    assert.deepEqual(await menuFor({ id: key }), saved)
    const added = venue(publicPlace(p))
    assert.deepEqual(await menuFor(added), saved)
    assert.equal(photo(added), photo(p))
    const bytes = await readFile(new URL('../web/' + photo(p), import.meta.url))
    assert.ok(bytes.length <= 150 * 1024, key)
    const { width, height, format } = await sharp(bytes).metadata()
    assert.deepEqual([width, height, format], [864, 560, 'webp'])
  }
})

test('disk cache survives restarts, shares public branches and retains stale results', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'mt-cache-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  let time = Date.now(),
    calls = 0
  const place = {
    id: 'one',
    name: 'Example',
    address: '23 Main St',
    book: 'https://example.com/menu?token=private',
  }
  const menu = { sections: savedMenu('gran').sections, updatedAt: time, policyCheckedAt: null }
  const start = () =>
    menuService(
      async () => {
        calls++
        if (calls > 1) throw Error('offline')
        return menu
      },
      () => time,
      menuStore(false, directory),
    )
  assert.deepEqual(await start()(place), menu)
  assert.deepEqual(await start()({ ...place, id: 'two' }), menu)
  assert.equal(calls, 1)
  const files = await readdir(directory)
  assert.equal(files.length, 1)
  assert.doesNotMatch(
    files[0] + (await readFile(join(directory, files[0]), 'utf8')),
    /private|example|Main St/i,
  )
  time += 13 * 3600000
  assert.deepEqual(await start()(place), menu)
  assert.equal(calls, 2)
  assert.deepEqual(await start()({ ...place, address: '24 Main St' }), savedMenu('one'))
})

test('malformed or future-dated cache entries cannot hide the saved menu', async () => {
  const time = seedRefresh + 1000
  const seed = savedMenu('gran')
  for (const saved of [
    { sections: [null], updatedAt: time },
    { sections: [{ title: 'Pizza', items: [null] }], updatedAt: time },
    { ...seed, updatedAt: time + 1000000 },
  ]) {
    let calls = 0
    const menuFor = menuService(
      async () => {
        calls++
        throw Error('offline')
      },
      () => time,
      { read: async () => saved },
    )
    assert.deepEqual(await menuFor({ id: 'gran' }), seed)
    assert.equal(calls, 1)
  }
})

test('public tile previews verify the named row and discard client fields', async () => {
  const tile = async () => ({ places: [['Cafe', 'Café', 40.714, -74.007]], streets: [] })
  const ref = {
    x: 4823,
    y: 6159,
    index: 0,
    name: 'Cafe',
    book: 'https://example.org',
    area: 'Home',
  }
  assert.equal(await mapVenue({ ...ref, name: 'Fake' }, tile), undefined)
  assert.deepEqual(await mapVenue(ref, tile), {
    id: 'map:40.714:-74.007:Cafe',
    name: 'Cafe',
    address: 'New York',
  })
})

test('menu HTML respects item boundaries and skips unrelated scripts and package prices', () => {
  const menu = {
    '@type': 'Menu',
    hasMenuSection: {
      name: 'Pasta',
      hasMenuItem: [
        { name: 'Ravioli', offers: { price: '25.00', priceCurrency: 'USD' } },
        { name: 'No price' },
        { name: '$50 per person', offers: { price: '50', priceCurrency: 'USD' } },
      ],
    },
  }
  const html = '<script type="application/ld+json">' + JSON.stringify(menu) + '</script>'
  assert.deepEqual(htmlMenu(html + html, 'locanda'), [
    { title: 'Pasta', items: [{ name: 'Ravioli', price: '$25', description: '' }] },
  ])
  const row =
    '<div class="menu_item"><h4 class="menu_item_title">Eggs<span class="menu_item_price">$19</span></h4></div>'
  assert.equal(
    htmlMenu('<h3 class="menu_section_title">Breakfast</h3>' + row, 'pastis')[0].items[0].name,
    'Eggs',
  )
  const base = 'https://www.russanddaughterscafe.com/'
  assert.equal(foodPdf('<a href="/s/menu.pdf">Food Menu</a>', 'russ', base), base + 's/menu.pdf')
  assert.equal(
    foodPdf('<a href="https://other.example/s/menu.pdf">Food Menu</a>', 'russ', base),
    undefined,
  )
})

test('featured refresh uses the fixed branch URL and reuses the result after selection', async (t) => {
  const p = featured.find((v) => v.photo === 'locanda')
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://request.usestring.ai/v1/fetch')
    assert.equal(JSON.parse(options.body).url, sources.get(p.photo).url)
    const data = {
      '@type': 'Menu',
      name: 'Lunch',
      hasMenuItem: Array.from({ length: 6 }, (_, i) => ({
        name: 'Dish ' + i,
        offers: { price: 12, priceCurrency: 'USD' },
      })),
    }
    return Response.json({
      data: '<script type="application/ld+json">' + JSON.stringify(data) + '</script>',
    })
  })
  const menuFor = menuService()
  const menu = await menuFor({ id: p.photo })
  assert.equal(menu.source, sources.get(p.photo).url)
  assert.equal(menu.sections[0].items[0].name, 'Dish 0')
  assert.deepEqual(await menuFor(venue(publicPlace(p))), menu)
  assert.equal(mock.mock.callCount(), 1)
})

test('custom search retries a second matching source and strips pins and tokens', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body)
    requests.push(body)
    if (body.query)
      return Response.json({
        results: [
          {
            title: 'Cafe Bleu Menu',
            snippet: '45 West 7th Street',
            url: 'https://cafe.example.com/menu',
          },
          {
            title: 'Cafe Bleu Menu',
            snippet: '45 W 7th St',
            url: 'https://cafe.example.com/dinner.pdf?tag=old',
          },
        ],
      })
    if (body.url.endsWith('/menu'))
      return new Response('Blocked $100', { headers: { 'x-status-code': '403' } })
    if (body.url.endsWith('.pdf')) return new Response('## Dinner\nRisotto $23')
    return new Response('Home')
  })
  const menu = await menuService()({
    id: '123',
    name: 'Café Bleu',
    address: 'Near 45 W 7th St, New York (40.71,-74.01)',
    book: 'https://cafe.example.com/?token=secret',
  })
  assert.equal(menu.sections[0].items[0].name, 'Risotto')
  assert.deepEqual(
    requests.map((b) => b.url || b.query),
    [
      'https://cafe.example.com/',
      'Café Bleu 45 W 7th St, New York menu',
      'https://cafe.example.com/menu',
      'https://cafe.example.com/dinner.pdf',
    ],
  )
})

test('a provider outage only allows direct fetches to the configured public site', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push(url)
    if (opts.method === 'POST') return new Response(null, { status: 503 })
    assert.equal(opts.redirect, 'error')
    const rows = Array.from(
      { length: 6 },
      (_, i) =>
        '<li class="rm-menu-item"><span class="rm-item-name">Pasta ' +
        i +
        '</span><span class="rm-item-price">23</span></li>',
    )
    return new Response(rows.join(''), { headers: { 'Content-Type': 'text/html' } })
  })
  const menuFor = menuService()
  const menu = await menuFor({ id: 'rosemary', book: 'https://example.org/ignored' })
  assert.equal(menu.sections[0].items[0].name, 'Pasta 0')
  assert.deepEqual(
    await menuFor({ id: 'user', book: 'https://example.org/menu' }),
    savedMenu('user'),
  )
  const api = 'https://request.usestring.ai/v1/fetch'
  assert.deepEqual(requests, [api, sources.get('rosemary').url, api])
})

test('full neighborhoods and search pages load without throttling or duplicating a tap', async () => {
  const calls = []
  const service = menuService(async p => {
    calls.push(p.id)
    return { sections: savedMenu('gran').sections, updatedAt: Date.now() }
  })
  const listings = Array.from({length: 40 + 40 + 25}, (_, i) => ({id: 'nyc-' + (70000000 + i), name:'Cafe'}))
  const results = await Promise.all([...listings.map(p => service(p)), service(listings.at(-1))])
  assert.ok(results.every(menu => menu.sections.length))
  assert.deepEqual(calls, listings.map(p => p.id))
  assert.deepEqual(results.at(-1), results.at(-2))
})

test('a failed search can recover on a later visit without repeated requests on every tap', async () => {
  let calls = 0, time = 1000
  const service = menuService(async () => {
    if (++calls === 1) throw Error('timeout')
    return {sections:savedMenu('gran').sections,updatedAt:time}
  }, () => time)
  const p = {id:'local-cafe'}
  await service(p)
  await service(p)
  assert.equal(calls,1)
  time += 61000
  assert.ok((await service(p)).sections.length)
  assert.equal(calls,2)
})
