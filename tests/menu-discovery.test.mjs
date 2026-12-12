import test from 'node:test'
import assert from 'node:assert/strict'
import { directoryVenue } from '../netlify/server/nyc.mjs'
import { menuResults } from '../netlify/server/menu-match.mjs'
import { menuService, publicPage } from '../netlify/server/string.mjs'
import { parseMenu } from '../netlify/server/menus.mjs'
import { findMenuUrl } from '../web/menu-link.js'

const lupe = directoryVenue('nyc-40386976')
const url = 'https://lupeskitchen.com/new-york-soho-lupe-s-east-la-kitchen-food-menu'
const result = { title: "Lupe's East LA Kitchen - Food Menu", url, snippet: 'Chips and salsa' }
const markdown = '## Appetizers\n![photo](https://example.org/img)\n### Guacamole\n\n$11.95\nFresh daily.\n### Nachos\n$14.95'

test('a registered location can match a menu slug when the search snippet lists only food', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, {body}) => {
    const {query, url} = JSON.parse(body)
    requests.push(query || url)
    return Response.json(query ? { results: [result] } : {data: {markdown}})
  })
  const service = menuService()
  const menu = await service(lupe, true)
  assert.equal(findMenuUrl(lupe, menu), url)
  assert.deepEqual(menu.sections, [{ title: 'Appetizers', items: [
    {name:'Guacamole', price:'$11.95', description:'Fresh daily.'},
    {name:'Nachos', price:'$14.95', description:''},
  ] }])
  assert.equal(await service(lupe), menu)
  assert.deepEqual(requests, ["Lupe's East LA Kitchen " + lupe.address + ' menu', url])
})

test('long food slugs survive sanitizing, private or opaque paths do not', () => {
  assert.equal(publicPage(url + '?token=private#secret'), url)
  const second = 'https://example.org/a-very-long-seasonal-dinner-menu-for-our-guests.pdf'
  assert.equal(publicPage(second), second)
  for (const path of ['invite/' + url.split('/').pop(), 'a'.repeat(42), 'a'.repeat(40) + '-dinner-menu',
    'menu-4bc7bcff-738f-4b09-925c-4ce127e92ee5', 'menu/' + 'w9_'.repeat(18)]) {
    assert.equal(publicPage('https://example.org/' + path), undefined)
  }
})

test('neighborhood evidence requires the registered site and name and cannot override another street', () => {
  for (const change of [
    {url:url.replace('soho','brooklyn')}, {url:url.replace('lupeskitchen.com','other.example.org')},
    {title:'Another Cafe menu'}, {snippet:'120 Sixth Avenue, New York'}, {snippet:'145 Canal St'},
  ]) assert.deepEqual(menuResults([{...result,...change}], lupe, lupe.address), [])
  const alternate = {...result, url:'https://lupeskitchen.com/menu', snippet:'110 6th Ave, New York'}
  assert.equal(menuResults([alternate], lupe, lupe.address)[0].branch, true)
  assert.deepEqual(menuResults([alternate], lupe, lupe.address.replace('Manhattan', 'Brooklyn')), [])
})

test('custom matching folds initials, accents and ampersands but requires a matching street number', () => {
  const p = {name:'L.A. Café & Bar', address:'45 West 7th Street'}
  const entry = {title:'LA Cafe and Bar menu', url:'https://directory.example.org/menu', snippet:'45 W 7th St.'}
  assert.equal(menuResults([entry], p, p.address)[0].branch, true)
  assert.deepEqual(menuResults([{...entry, snippet:'145 W 7th St'}], p, p.address), [])
})

test('heading prices never cross into another heading, package, or unpriced dish', () => {
  const menu = parseMenu('## Starters\n### Soup\n### House Salad\n**$8.50**\n## Dinner\n### Prix Fixe\n$99\n### Burrito\n$15\n### Churros\n$6')
  assert.deepEqual(menu.map(s=>[s.title, ...s.items.map(i=>i.name + i.price)]), [
    ['Starters','House Salad$8.50'], ['Dinner','Burrito$15','Churros$6']
  ])
})

test('a completed empty or link-only preview permits one coalesced foreground retry', async () => {
  for (const source of [undefined, url]) {
    let calls = 0
    const stored = []
    const load = async () => ++calls === 1
      ? {sections:[], source, updatedAt:source ? 900 : null}
      : {sections:parseMenu(markdown), source:url, updatedAt:1000}
    const service = menuService(load, () => 1000, {
      read:async () => null, write:async (_, menu) => stored.push(menu),
    })
    await service(lupe, true)
    await service(lupe, true)
    assert.equal(calls, 1)
    assert.equal(stored.length, 0)
    const [first, second] = await Promise.all([service(lupe), service(lupe)])
    assert.equal(first.sections[0].items.length, 2)
    assert.equal(first, second)
    assert.equal(calls, 2)
    assert.deepEqual(stored, [first])
  }
})

test('a second miss backs off, including when only a link is cached on disk', async () => {
  let time = 1000, calls = 0, record
  const store = {read:async () => record, write:async (_, menu) => { record = menu }}
  const create = () => menuService(async () => {
    calls++
    return {sections:[], source:url, updatedAt:time}
  }, () => time, store)
  const service = create()
  await service(lupe, true)
  await service(lupe)
  await service(lupe)
  await create()(lupe)
  assert.equal(calls, 2)
  time += 61000
  await create()(lupe)
  assert.equal(calls, 3)
})

test('a second restaurant can verify its street on the menu page when the snippet omits it', async t => {
  const cafe = directoryVenue('nyc-50007352')
  const source = 'https://chambers.nyc/menu'
  let street = '99 Wrong Street'
  t.mock.method(globalThis, 'fetch', async (_, {body}) => {
    const {query} = JSON.parse(body)
    return Response.json(query
      ? {results:[{title:'Chambers Menu', url:source}]}
      : {data:'## Dinner\nRoast Chicken $35\n\n' + street})
  })
  const unverified = await menuService()(cafe)
  assert.equal(unverified.source, source)
  assert.deepEqual(unverified.sections, [])
  street = cafe.address + '\n99 Wrong Street'
  assert.deepEqual((await menuService()(cafe)).sections, [])
  street = cafe.address
  const menu = await menuService()(cafe)
  assert.equal(menu.sections[0].items[0].name, 'Roast Chicken')
})

test('a food menu outranks a drinks page for the same branch', () => {
  const drink = {title: "Lupe's East LA Kitchen - Drink Menu", url:url.replace('food','drink')}
  assert.equal(menuResults([drink,result], lupe, lupe.address)[0].url, url)
})
