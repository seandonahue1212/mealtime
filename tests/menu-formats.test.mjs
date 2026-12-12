import test from 'node:test'
import assert from 'node:assert/strict'
import { restaurantMenu } from '../netlify/server/menu-formats.mjs'
import { menuService } from '../netlify/server/string.mjs'
import { directoryVenue } from '../netlify/server/nyc.mjs'
import { entreeTier, pricedItems } from '../web/menu-guide.js'
import { findMenuUrl } from '../web/menu-link.js'

const tasting = `# Tasting Menu – Example
[Menu](#)
## TASTING MENU
5:00 PM - 8:30 PM
12-Courses
$285 Per Person
By Executive Chef
## FALL TASTING MENU
-   —
-   Trout, Carrot, Dill
-   •
-   Squash, Sage
-   •
-   Squash, Sage
## SUPPLEMENTS
-   White Truffle Pairing
-   $140
## BEVERAGES
-   Wine pairing
-   $225
##### Contact
-   [Home](/)
`

function mockPages(t, respond) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /^https:\/\/request\.usestring\.ai\/v1\/(fetch|search)$/)
    const {query, url: target, format} = JSON.parse(options.body)
    if (target) assert.equal(format, 'markdown')
    calls.push(query || target)
    const response = respond(query || target)
    return Response.json(query ? { results: response } : { data: { markdown: response } })
  })
  return calls
}

test('Huso loads from String and caches courses with one display-only price', async t => {
  const huso = directoryVenue('nyc-50179899')
  const source = 'https://husony.com/tasting-menu/'
  assert.equal(findMenuUrl(huso), source)
  const calls = mockPages(t, () => tasting)
  let cached
  const store = {read: async () => cached, write: async (_, menu) => { cached = menu }}
  const read = () => menuService(undefined, Date.now, store)(huso)
  const menu = await read()
  assert.deepEqual(menu.sections, [{title:'FALL TASTING MENU', perPerson:'$285', items:[
    {name:'Trout, Carrot, Dill', description:'', price:''},
    {name:'Squash, Sage', description:'', price:''},
  ]}])
  assert.deepEqual(pricedItems(menu), [])
  assert.equal(entreeTier(menu, huso.id), '')
  assert.deepEqual(await read(), menu)
  assert.deepEqual(calls, [source])
})

test('numbered courses, course headings and separate à la carte sections keep their own prices', () => {
  const sections = restaurantMenu(`## Prix Fixe — $95 per guest
### First Course
Leek tart
### Second Course
Braised beef
## Omakase
1. Sea bream
2. Yellowtail
## Mains
Roast chicken $38`)
  assert.deepEqual(sections.map(s => [s.title, s.perPerson, ...s.items.map(i => i.name)]), [
    ['Prix Fixe', '$95', 'Leek tart', 'Braised beef'],
    ['Omakase', undefined, 'Sea bream', 'Yellowtail'],
    ['Mains', undefined, 'Roast chicken'],
  ])
  assert.deepEqual(pricedItems({sections}).map(i=>i.amount), [38])
})

test('requires consistent unpriced food lists and ignores navigation, policies and prose', () => {
  assert.deepEqual(restaurantMenu(`# Menu
- Home
- About
## Seasonal menu
- [Reservations](/book)
- $200 per person
- Dietary restrictions
- Wine pairings
- Sign up.
- Terms of Use
- Newsletter
- Facebook
- Salmon
## Contact
- New York
- Broadway`), [])
  const sections = restaurantMenu('## Small Plates\n* Mushrooms\n* Crab toast\n## Desserts\n- Sorbet\n- Cake')
  assert.deepEqual(sections.map(s=>s.items.length), [2,2])
  assert.deepEqual(pricedItems({sections}), [])
})

test('bare package amounts and supplements never become individual meal prices', () => {
  const sections = restaurantMenu('## Prix Fixe $95\n- Soup\n- Fish\n## Supplements\nTruffle $40')
  assert.equal(sections[0].title, 'Prix Fixe')
  assert.equal(sections[0].perPerson, undefined)
  assert.equal(sections[0].items.length, 2)
  assert.equal(sections[1].items[0].price, '$40')
  assert.deepEqual(pricedItems({sections}), [])
})

test('food links win over navigation and drinks, with a bounded same-site fallback', async t => {
  const book = 'https://example.org/'
  const calls = mockPages(t, url => ({
    [book]: '[Drinks](/bar) [Menu](#) [Dinner](https://other.org/dinner) [Tasting Menu](/fall.pdf?token=no) [Omakase](/sushi) [Lunch](/lunch)',
    [book+'fall.pdf']: '%PDF',
    [book+'sushi']: tasting,
  })[url])
  const menu = await menuService()({id:'example',book})
  assert.deepEqual(calls, [book, book+'fall.pdf', book+'sushi'])
  assert.equal(menu.source, book+'sushi')
  assert.equal(menu.sections[0].perPerson, '$285')
})

test('a linked tasting menu must still verify a branch missing from search', async t => {
  const cafe = directoryVenue('nyc-50007352')
  const source = 'https://chambers.nyc/menu'
  let street = '99 Wrong Street'
  mockPages(t, target => {
    if (!target.startsWith('https:')) return [{title:'Chambers Menu', url:source}]
    if (target === source) return '[Tasting Menu](/tasting-menu)'
    return tasting + '\n' + street
  })
  assert.deepEqual((await menuService()(cafe)).sections, [])
  street = cafe.address
  const menu = await menuService()(cafe)
  assert.equal(menu.sections[0].perPerson, '$285')
  assert.equal(menu.source, 'https://chambers.nyc/tasting-menu')
})

test('nested restaurant schema without offers supplies names and never assumes a price', async t => {
  const data = {'@type':'Restaurant', hasMenu:{'@type':'Menu', hasMenuSection:{
    name:'Dinner', hasMenuSection:{name:'Pasta',hasMenuItem:[{name:'Ravioli'},{name:'Tagliatelle'}]}
  }}}
  mockPages(t, () => JSON.stringify(data))
  const menu = await menuService()({id:'custom', book:'https://example.org/'})
  assert.equal(menu.sections[0].title,'Pasta')
  assert.deepEqual(menu.sections[0].items.map(i=>i.name), ['Ravioli','Tagliatelle'])
  assert.deepEqual(pricedItems(menu), [])
})
