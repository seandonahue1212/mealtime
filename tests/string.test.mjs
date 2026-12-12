import assert from 'node:assert/strict'
import test from 'node:test'
import { venues } from '../netlify/server/meal.mjs'
import { savedMenu, sources } from '../netlify/server/menus.mjs'

const excerpts = {
  gran: [
    '$95 per person family-style menu',
    'Recommended for parties of 6 or more',
    'Required for parties of 12 or more',
  ],
  pep: ['if one guest selects the prix-fixe menu, the entire table is required to do the same'],
  white: [
    'Parties of 6 or more are considered a large group reservation which has a food and beverage minimum spend of $2,500',
  ],
}
const place = (id) => venues.find((p) => p.id === id)
const gran = place('gran')
const webAccess = 'https://request.usestring.ai/v1/fetch'
const browser = 'https://browser.usestring.ai/v1/content'

// Give each test its own in-memory cache and provider pause state.
async function service(t, authenticated = false) {
  const previous = process.env.STRING_API_KEY
  if (authenticated) process.env.STRING_API_KEY = 'test-key'
  else delete process.env.STRING_API_KEY
  t.after(() => {
    if (previous === undefined) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = previous
  })
  return import('../netlify/server/string.mjs?' + encodeURIComponent(t.name))
}

function rendered(id, overrides = {}, html = '<p>' + excerpts[id].join('</p><p>') + '</p>') {
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'String-Page-Url': place(id).url,
      'String-Page-Status': '200',
      ...overrides,
    },
  })
}

test('only fixed public policy pages are checked, independent of the menu cache', async (t) => {
  const { checkPolicy, menuService, seedRefresh } = await service(t)
  const calls = []
  const menu = menuService(undefined, () => seedRefresh - 1, {})
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push([url, body, options.headers.Authorization])
    const p = venues.find((v) => v.url === body.url)
    const text = '**' + excerpts[p.id].join('**\n**') + '**. Contact private@example.com'
    return new Response(text, {
      headers: { 'Content-Type': 'text/markdown', 'X-Status-Code': '200', 'X-Final-Url': p.url },
    })
  })
  for (const id of Object.keys(excerpts)) {
    assert.deepEqual(await menu(place(id)), savedMenu(id))
    const untrusted = { id, url: 'https://example.org/?secret=1', guests: ['Private'] }
    const [a, b] = await Promise.all([checkPolicy(untrusted), checkPolicy(place(id))])
    assert.deepEqual(a, b)
    assert.ok(a.checkedAt)
    assert.deepEqual(a, {
      status: 'verified',
      mode: 'web-access',
      url: place(id).url,
      evidence: excerpts[id],
      checkedAt: a.checkedAt,
    })
    assert.deepEqual(calls.at(-1), [
      webAccess,
      { url: place(id).url, format: 'markdown', executeJS: true },
      undefined,
    ])
    assert.deepEqual(await checkPolicy(place(id)), a)
  }
  assert.deepEqual(await checkPolicy({ id: 'unknown', url: gran.url }), {
    status: 'unsupported',
    mode: null,
    checkedAt: null,
    url: null,
    evidence: [],
  })
  assert.equal(calls.length, 3)
})

test('authenticated Browser reads rendered menu tabs without exposing credentials or scripts', async (t) => {
  const { checkPolicy } = await service(t, true)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push([url, body, options.redirect, options.headers.Authorization])
    const id = venues.find((p) => p.url === body.url).id
    const html =
      '<script>private</script><div hidden><p>' +
      excerpts[id].join('</p><p>').replace('family-style', 'family&#8209;style') +
      '</p></div>'
    return rendered(id, {}, html)
  })
  for (const id of Object.keys(excerpts)) {
    const result = await checkPolicy(place(id))
    assert.deepEqual(result.evidence, excerpts[id])
    assert.equal(result.mode, 'browser')
    assert.equal(result.status, 'verified')
    assert.doesNotMatch(JSON.stringify(result), /test-key|private|script/)
    assert.deepEqual(calls.at(-1), [
      browser,
      { url: place(id).url, format: 'html', timeout: '10s' },
      'error',
      'Bearer test-key',
    ])
  }
})

test('different numbers, negation and unrelated price mentions fail verification', async (t) => {
  const { checkPolicy } = await service(t)
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  let page
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: { markdown: page } }))
  for (const [id, from, to] of [
    ['gran', 'of 12', 'of 120'],
    ['gran', 'Required', 'Not required'],
    ['gran', '$95', '$109'],
    ['pep', 'is required', 'is no longer required'],
    ['white', '$2,500', '$2,500.50'],
    ['white', '$2,500', '$3,000. Private room costs $2,500'],
  ]) {
    time += 301000
    page = excerpts[id].join('\n').replace(from, to)
    assert.deepEqual(await checkPolicy(place(id)), {
      status: 'changed',
      mode: 'web-access',
      checkedAt: time,
      url: place(id).url,
      evidence: [],
    })
  }
})

test('failed Browser rechecks and unavailable official pages never report old evidence', async (t) => {
  const { checkPolicy } = await service(t, true)
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  const pages = [
    rendered('gran'),
    rendered('gran', { 'String-Page-Status': '404' }),
    rendered('gran', { 'String-Page-Url': 'https://example.org/' }),
    rendered('gran', { 'String-Wait-Timed-Out': 'true' }),
    rendered('gran', { 'String-Truncated': 'true' }),
    rendered('gran', {}, '<script>' + excerpts.gran.join(' ') + '</script>'),
    rendered('gran', {}, 'x'.repeat(2500001)),
    new Response('private', { status: 401 }),
    null,
  ]
  let i = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === gran.url) return new Response(null, { status: 503 })
    const page = pages[i++]
    if (!page) throw new DOMException('private', 'TimeoutError')
    return page
  })
  assert.equal((await checkPolicy(gran)).status, 'verified')
  for (let index = 1; index < pages.length; index++) {
    time += 301000
    assert.deepEqual(await checkPolicy(gran), {
      status: 'unavailable',
      mode: null,
      checkedAt: null,
      url: gran.url,
      evidence: [],
    })
    assert.equal(i, index + 1)
  }
})

test('Web Access rejects redirect, protocol downgrade and blocked page responses', async (t) => {
  const { checkPolicy } = await service(t)
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  const data = excerpts.gran.join('\n')
  const pages = [
    Response.json({ data, finalUrl: 'https://example.com/menu' }),
    Response.json({ data, statusCode: 403 }),
    new Response(data, { headers: { 'X-Protocol-Fallback-Url': 'http://www.granmorsi.com/menu' } }),
    new Response('Access denied'),
  ]
  t.mock.method(globalThis, 'fetch', async (url) =>
    url === gran.url ? rendered('gran', {}, 'Required for parties of 20') : pages.shift(),
  )
  for (let i = 0; i < 4; i++) {
    time += 16000
    assert.equal((await checkPolicy(gran)).status, 'unavailable')
  }
  assert.equal(pages.length, 0)
})

test('a quota pause stops provider calls and attributes fixed-site checks to the restaurant', async (t) => {
  const { checkPolicy, menuService, stringPausedUntil } = await service(t)
  let time = Date.UTC(2026, 11, 12, 12)
  t.mock.method(Date, 'now', () => time)
  const retry = time + 22647000
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    if (url === webAccess)
      return new Response('quota', {
        status: 429,
        headers: { 'Retry-After': new Date(retry).toUTCString() },
      })
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers, undefined)
    return rendered(venues.find((p) => p.url === url).id)
  })
  assert.deepEqual(await checkPolicy({ id: gran.id, url: 'https://example.org/secret' }), {
    status: 'verified',
    mode: 'restaurant',
    checkedAt: time,
    url: gran.url,
    evidence: excerpts.gran,
  })
  assert.equal(stringPausedUntil(), retry)
  assert.deepEqual(await menuService()(place('white')), savedMenu('white'))
  assert.equal((await checkPolicy(place('pep'))).mode, 'restaurant')
  assert.deepEqual(calls, [webAccess, gran.url, place('pep').url])
  time = retry
  await checkPolicy(gran)
  assert.deepEqual(calls.slice(3), [webAccess, gran.url])
})

test('Browser outages allow only the fixed restaurant URL without a key or private details', async (t) => {
  const { checkPolicy } = await service(t, true)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.headers?.Authorization, options.body])
    if (url === browser) throw new DOMException('timeout', 'TimeoutError')
    return rendered('white')
  })
  const { url } = place('white')
  const result = await checkPolicy({ id: 'white', url: 'https://example.org/private' })
  assert.equal(result.mode, 'restaurant')
  assert.deepEqual(result.evidence, excerpts.white)
  assert.deepEqual(calls[1], [url, undefined, undefined])
  assert.equal(calls.length, 2)
})

test('a partial menu never replaces saved food and drinks, and policy URLs come from the catalog', async (t) => {
  const { menuService } = await service(t)
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { url } = JSON.parse(options.body)
    sent.push(url)
    if (url === sources.get('tamarind').drinks) throw Error('offline')
    if (url === place('white').url) return new Response(excerpts.white[0])
    return new Response('## Mains\nRice $14\nFish $27\nEggs $12\nTea $6\nSoup $8')
  })
  const menuFor = menuService()
  assert.deepEqual(await menuFor(place('tamarind')), savedMenu('tamarind'))
  const menu = await menuFor({ id: 'white', url: 'https://example.org/secret' })
  assert.ok(menu.policyCheckedAt)
  assert.deepEqual(sent.slice(-2), [sources.get('white').url, place('white').url])
})

test('menu rate limits do not block Browser and temporary fallbacks recover promptly', async t => {
  const { menuService, checkPolicy } = await service(t, true)
  let time = Date.now(), browserCalls = 0
  t.mock.method(Date, 'now', () => time)
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === webAccess) return new Response(null, {status:429,headers:{'Retry-After':'900'}})
    if (url === browser && ++browserCalls === 1) throw Error('outage')
    return rendered('gran')
  })
  await menuService()(place('white'))
  assert.equal((await checkPolicy(gran)).mode, 'restaurant')
  assert.equal(browserCalls, 1)
  time += 31000
  assert.equal((await checkPolicy(gran)).mode, 'browser')
  assert.equal(browserCalls, 2)
})

test('Browser uses a fixed daily request allowance and falls back to the official source', async t => {
  const { checkPolicy } = await service(t, true)
  let time = Date.UTC(2026, 11, 12), calls = 0
  t.mock.method(Date, 'now', () => time)
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === browser) calls++
    else assert.equal(url,gran.url)
    return rendered('gran')
  })
  for (let i=0; i<180; i++) {
    assert.equal((await checkPolicy(gran)).mode,'browser')
    time += 301000
  }
  assert.equal((await checkPolicy(gran)).mode,'restaurant')
  assert.equal(calls,180)
  time = Date.UTC(2026,11,13)
  assert.equal((await checkPolicy(gran)).mode,'browser')
})
