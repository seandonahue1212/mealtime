import test from 'node:test'
import assert from 'node:assert/strict'
import rows from '../web/nyc.json' with { type: 'json' }
import { cityPlaces, searchCity } from '../web/nyc.js'
import { cells } from '../web/neighborhoods.js'
import { cityTile, directoryVenue } from '../netlify/server/nyc.mjs'
import { isDiningVenue } from '../web/venue-filter.js'
import { venue, venues } from '../netlify/server/meal.mjs'
import { nycMenu } from '../netlify/server/nyc-menus.mjs'
import { menuService, seedRefresh } from '../netlify/server/string.mjs'

const places = cityPlaces(rows, venues)
test('private kitchens and non-dining permits stay out of NYC search, pins and nearby feeds', () => {
  for (const name of [
    'Manhattan School Of Music',
    'New York Law School Cafeteria',
    'Wagner College',
    'CBS Employee Cafeteria',
    'Community Dining Hall',
    'Day Care Center',
    'Regal Cinemas',
    'Citi Field Stand 104',
    'Hotel Pierre - Main Kitchen',
    'Five Iron Golf',
  ])
    assert.equal(isDiningVenue(name), false, name)
  for (const name of [
    'The Expat',
    'Cafeteria',
    'Employees Only',
    'College Point Diner',
    'Church Ave Hot Pizza',
    'Old School Pizzeria',
    'University Delights',
    'Bread Ahead Bakery & School',
    'Hotel Lobby Bistro',
  ])
    assert.equal(isDiningVenue(name), true, name)
  assert.ok(rows.every((row) => isDiningVenue(row[1])))
  assert.equal(directoryVenue('nyc-50142894'), undefined)
  assert.deepEqual(searchCity(places, 'Manhattan School of Music'), [])
  const { x, y } = cells({ lat: 40.812469, lon: -73.961931 }).next().value
  assert.ok(!cityTile(x, y).some((row) => row[0] === '50142894'))
  assert.equal(searchCity(places, '195 Claremont Avenue')[0].name, 'The Expat')
})

test('NYC directory covers all boroughs and keeps unique locations', () => {
  assert.ok(places.length > 30000)
  assert.equal(new Set(places.map((p) => p.id)).size, places.length)
  for (const borough of ['Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island']) {
    const p = places.find((p) => p.area.startsWith(borough) && p.lat)
    const { x, y } = cells(p).next().value
    assert.ok(cityTile(x, y).some((row) => 'nyc-' + row[0] === p.id))
  }
  assert.equal(searchCity(places, 'Gran Morsi').filter((p) => p.name === 'Gran Morsi').length, 1)
  const pizza = searchCity(places, 'L’industrie')
  assert.ok(pizza.length >= 2)
  assert.ok(pizza.some((p) => p.area.startsWith('Brooklyn')))
  assert.ok(pizza.some((p) => p.area.startsWith('Manhattan')))
  assert.equal(searchCity(places, 'Katzs deli 205 E Houston St')[0].id, 'nyc-40732665')
  assert.equal(searchCity(places, '155 W 51st St')[0].name, 'Le Bernardin')
})
test('shortlisting a branch uses only its canonical name, address and coordinates', () => {
  const branch = venue({
    id: 'nyc-40364335',
    name: 'Other name',
    lat: 0,
    lon: 0,
    book: 'https://other.example.com/',
  })
  assert.equal(branch.name, 'Peter Luger Steakhouse')
  assert.ok(branch.lat > 40 && branch.lon < -73)
  assert.equal(branch.book, undefined)
  assert.throws(() => venue({ id: 'nyc-00000000', name: 'Fake' }))
})
test('saved NYC selections are branch-specific or explicitly shared and work offline', async () => {
  const branches = places.filter(nycMenu)
  assert.ok(branches.length > 2000)
  const service = menuService(
    async () => assert.fail('unexpected request'),
    () => seedRefresh - 1000,
    {},
  )
  const katz = await service(venue({ id: 'nyc-40732665' }))
  assert.equal(katz.shared, false)
  assert.equal(katz.sections[0].items[0].price, '$30.95')
  assert.equal(nycMenu(venue({ id: 'nyc-50062888' })), undefined)
  assert.ok((await service(branches.find((p) => p.name === 'Starbucks'))).shared)
  for (const p of branches) {
    const menu = nycMenu(p)
    assert.ok(menu.source.startsWith('https://'))
    assert.ok(menu.sections.every((s) => s.title && s.items.length && s.items.every((i) => i.name)))
  }
})
test('String searches with public branch details, accepts street abbreviations and caches the result', async (t) => {
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    sent.push([url, JSON.parse(body)])
    if (url.endsWith('/search'))
      return Response.json({
        results: [
          {
            title: 'Le Bernardin menu',
            snippet: '185 W 51st St',
            url: 'https://wrong.example.com/menu',
          },
          {
            title: 'Le Bernardin menu',
            snippet: '155 W 51st St',
            url: 'https://match.example.com/menu',
          },
        ],
      })
    return Response.json({ data: { markdown: '## Dinner\n- Sample dish $45' } })
  })
  const load = menuService()
  const p = venue({ id: 'nyc-40383464' })
  const menu = await load({ ...p, by: 'private' })
  assert.equal(menu.sections[0].items[0].name, 'Sample dish')
  assert.deepEqual(await load(p), menu)
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], [
    'https://request.usestring.ai/v1/search',
    { query: p.name + ' ' + p.address + ' menu', engine: 'duckduckgo' },
  ])
  assert.equal(sent[1][1].url, 'https://match.example.com/menu')
})

test('Nobu Downtown is one restaurant across map, search, draft, and manual suggestions', async () => {
  const { create, id, mutate } = await import('../netlify/server/meal.mjs')
  const { sameVenue } = await import('../web/nyc.js')
  const hits = searchCity(places,'Nobu')
  assert.deepEqual(hits.filter(p=>p.address.startsWith('195 Broadway')).map(p=>p.id),['nobu'])
  assert.ok(hits.some(p=>p.name.includes('Fifty Seven')))
  const permit = {id:'nyc-50060822'}
  assert.equal(venue(permit).id,'nobu')
  assert.equal(sameVenue({name:'Nobu',address:'195 Broadway'},venue(permit)),true)
  assert.equal(sameVenue({name:'Nobu',address:'40 W 57th St'},venue(permit)),false)
  const host=id()
  const m=create({name:'Host',date:'2099-01-01',area:'NYC',time:1140,start:1100,end:1200,
    places:[permit,{id:'nobu'}]},host)
  assert.equal(m.places.length,1)
  assert.throws(()=>mutate(m,host,{action:'add',place:{name:'Nobu',address:'195 Broadway'}}),/Already/)
})
