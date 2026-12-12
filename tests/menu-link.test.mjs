import assert from 'node:assert/strict'
import test from 'node:test'
import { menuService } from '../netlify/server/string.mjs'
import { findMenuUrl } from '../web/menu-link.js'

// A saved plan can still contain a branch that left discovery.
const branch = {id:'nyc-50111191',name:'Bluestone Lane',address:'109 West Broadway, Manhattan, NY 10013'}
const tribeca = 'https://bluestonelane.com/cafes/tribeca-cafe-109-w-broadway/'
const custom = { ...branch, id: 'suggestion' }

test('109 West Broadway has an immediate branch link even without a String response', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push([url, JSON.parse(opts.body).url])
    return new Response(null, { status: 503 })
  })
  assert.equal(findMenuUrl(branch, null), tribeca)
  const result = await menuService()(branch)
  assert.equal(result.source, tribeca)
  assert.deepEqual(calls, [['https://request.usestring.ai/v1/fetch', tribeca]])
})

test('String finds the official branch after a directory-only search and caches the link without prices', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const body = JSON.parse(opts.body)
    calls.push(body.query || body.url)
    if (url.endsWith('/fetch')) return Response.json({ data: 'Seasonal dishes, prices vary' })
    const title = 'Bluestone Lane Menu'
    const snippet = '109 W Broadway'
    if (body.query.endsWith(' menu'))
      return Response.json({ results: [
        { title, snippet, url: 'https://www.yelp.com/menu/bluestone' },
        { title, snippet, url: 'https://request.usestring.ai/v1/search/link/temporary' },
        { title, snippet: '11 Times Square', url: 'https://bluestonelane.com/cafes/times-square/' },
      ] })
    return Response.json({ results: [
      { title, url: 'https://bluestonelane.com/' },
      { title: 'Tribeca Café — 109 W Broadway - Bluestone Lane', url: tribeca + '?tracking=1' },
    ] })
  })
  const cache = new Map()
  const store = {
    async read(key) { return cache.get(key) },
    async write(key, menu) { cache.set(key, menu) },
  }
  const load = () => menuService(undefined, Date.now, store)(custom)
  const menu = await load()
  assert.deepEqual(menu.sections, [])
  assert.equal(findMenuUrl(custom, menu), tribeca)
  assert.deepEqual(await load(), menu)
  const query = custom.name + ' ' + custom.address
  assert.deepEqual(calls, [query + ' menu', query + ' official website', tribeca])
})

test('a same-site menu outranks the homepage, even when the menu cannot be parsed', async (t) => {
  const p = { id: 'example', name: 'Blue Cafe', address: '23 West 4th St' }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.endsWith('/search'))
      return Response.json({ results: [
        { title: p.name, snippet: p.address, url: 'https://bluecafe.com/' },
      ] })
    if (JSON.parse(opts.body).url === 'https://bluecafe.com/')
      return Response.json({ data: '[Menu](https://other.com/menu) [Food Menu](/dinner.pdf?x=1)' })
    return Response.json({ data: '%PDF' })
  })
  const menu = await menuService()(p)
  assert.equal(findMenuUrl(p, menu), 'https://bluecafe.com/dinner.pdf')
})

test('a brand menu can be linked without borrowing prices from an unconfirmed branch', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [
    { title: 'Bluestone Lane Menu', snippet: '145 Center St', url: 'https://bluestonelane.com/menu' },
    { title: 'Bluestone Lane Menu', url: 'https://bluestonelane.com/menus/' },
  ] }))
  const menu = await menuService()(custom)
  assert.equal(findMenuUrl(custom, menu), 'https://bluestonelane.com/menus/')
  assert.equal(mock.mock.callCount(), 1)
})

test('Google is a last resort after the venue site, without booking tokens or pin coordinates', () => {
  const p = { ...custom, address: custom.address + ' (40.7,-74.0)' }
  assert.equal(findMenuUrl({ ...p, book: tribeca + '?token=secret' }), tribeca)
  const search = 'https://www.google.com/search?q=' + encodeURIComponent(p.name + ' ' + custom.address + ' menu')
  for (const book of ['https://resy.com/venues/x', 'https://www.opentable.com/r/x', 'https://localhost/', 'javascript:alert(1)']) {
    assert.equal(findMenuUrl({ ...p, book }, { source: 'https://request.usestring.ai/v1/search/link/temp' }), search)
  }
})
