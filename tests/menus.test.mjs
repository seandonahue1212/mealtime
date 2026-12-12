import test from 'node:test'
import assert from 'node:assert/strict'
import { venues } from '../netlify/server/meal.mjs'
import { parseMenu, savedMenu, sources } from '../netlify/server/menus.mjs'
import { menuService, publicPage } from '../netlify/server/string.mjs'

test('every catalog venue has a public source and a uniform cold-start menu', () => {
  for (const { id } of venues) {
    assert.ok(publicPage(sources.get(id).url))
    const menu = savedMenu(id)
    assert.equal(menu.updatedAt, null)
    assert.ok(menu.sections.length)
    for (const { title, items } of menu.sections) {
      assert.ok(title && items.length)
      for (const item of items) {
        assert.ok(item.name)
        assert.equal(typeof item.description, 'string')
        assert.equal(typeof item.price, 'string')
      }
    }
  }
})

test('menu layouts normalize to the same sections and items', () => {
  const examples = [
    ['gran', 'Pizza\n**Garden**\nherbs, tomato 23'],
    ['white', '## Pizza\n$23\nGarden\nherbs, tomato\n$23'],
    ['odeon', '## Pizza\n* Garden\nherbs, tomato\n$23'],
    ['bar', '## Pizza\n| Garden | herbs, tomato | $23 |'],
    ['bar', '## Pizza\n- **Garden** — herbs, tomato — $23'],
  ]
  for (const [id, body] of examples) {
    assert.deepEqual(
      parseMenu(body, id),
      [{ title: 'Pizza', items: [{ name: 'Garden', price: '$23', description: 'herbs, tomato' }] }],
      id,
    )
  }
  assert.deepEqual(parseMenu('## Antipasti\nPolenta\nCheese and truffle', 'pep')[0].items, [
    { name: 'Polenta', description: 'Cheese and truffle', price: '' },
  ])
  assert.deepEqual(parseMenu('## Cocktails\n## Sunset - 21\n## Sunset - 21', 'tamarind')[0].items, [
    { name: 'Sunset', description: '', price: '$21' },
  ])
  assert.deepEqual(parseMenu('SHUKO\nProduct name | Product price 1\nPeppers | 16', 'nobu')[0].items, [
    { name: 'Peppers', description: '', price: '$16' },
  ])
})

test('avoids policies, navigation, markup, duplicate and unrelated prices', () => {
  const page =
    'Contact 212-123-4567\nGift cards $25\nSlide 1 of 4\n<script> $5\n$95 per person\n## Starters\n$30'
  assert.deepEqual(parseMenu(page, 'gran'), [])
  const items = parseMenu('## Drinks\n* Tea — $4.50\n* Tea — $4.50\n* Coffee — £6', 'custom')[0].items
  assert.deepEqual(
    items.map((i) => i.price),
    ['$4.50', '£6'],
  )
})

test('concurrent diners share a lookup and failures keep the previous menu', async () => {
  let calls = 0,
    time = 1000
  const service = menuService(
    async () => {
      calls++
      if (calls > 1) throw Error('unavailable')
      return { sections: parseMenu('Beer\nIPA $7'), updatedAt: time }
    },
    () => time,
  )
  const p = { id: 'bar' }
  const [a, b] = await Promise.all([service(p), service(p)])
  assert.deepEqual(a, b)
  assert.equal(a.sections[0].items[0].name, 'IPA')
  assert.equal(calls, 1)
  time += 13 * 3600000
  assert.deepEqual(await service(p), a)
  assert.deepEqual(await service(p), a)
  assert.equal(calls, 2)
})

test('the backend checks terms and returns only parsed menu fields', async (t) => {
  const venue = venues.find((p) => p.id === 'gran')
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push([url, JSON.parse(options.body)])
    return Response.json({
      statusCode: 200,
      data: {
        markdown:
          'Pizza\nMargherita\ntomato 24\n$95 per person family-style menu\nRecommended for parties of 6 or more\nRequired for parties of 12 or more',
      },
      engine: 'private',
      headers: { key: 'secret' },
    })
  })
  const m = await menuService()({ ...venue, guests: ['private'] })
  const pizza = m.sections.find(s => s.title === 'Pizza')
  assert.deepEqual(pizza.items, [{ name: 'Margherita', description: 'tomato', price: '$24' }])
  assert.deepEqual(m.sections.map(s => s.title), savedMenu('gran').sections.map(s => s.title))
  assert.ok(m.policyCheckedAt && m.updatedAt)
  assert.deepEqual(requests, [
    ['https://request.usestring.ai/v1/fetch', { url: venue.url, format: 'markdown', executeJS: true }],
  ])
  assert.doesNotMatch(JSON.stringify(m), /string|private|secret|engine|evidence/i)
})

test('custom bar uses a public URL without query secrets or private meal fields', async (t) => {
  for (const link of [
    'http://bar.com',
    'https://localhost',
    'https://192.168.1.5/',
    'https://user:pw@bar.com',
    'https://bar.com:3000/',
    'https://bar.local/',
    'https://bar.com/invite/abc',
  ]) {
    assert.equal(publicPage(link), undefined)
  }
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    sent.push(JSON.parse(opts.body))
    return Response.json({ data: '## Drinks\n- Lime soda $6' })
  })
  const m = await menuService()({
    id: 'bar',
    book: 'https://bar.example.com/menu?token=private#test',
    by: 'private',
  })
  assert.equal(m.sections[0].items[0].name, 'Lime soda')
  assert.deepEqual(sent, [{ url: 'https://bar.example.com/menu', executeJS: true, format: 'markdown' }])
})

test('search skips the wrong branch and ignores provider errors', async (t) => {
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    sent.push(JSON.parse(opts.body))
    if (sent.length === 1)
      return Response.json({
        results: [
          { title: 'Red Bar menu', snippet: '145 Center St', url: 'https://other.example.com/menu' },
          { title: 'Red Bar menu', snippet: '45 Center St', url: 'https://red.example.com/menu' },
        ],
      })
    return Response.json({ statusCode: 403, data: 'String Browser $99' })
  })
  const m = await menuService()({ id: 'bar', name: 'Red Bar', address: '45 Center St', by: 'Sam' })
  assert.deepEqual(sent[0], { query: 'Red Bar 45 Center St menu', engine: 'duckduckgo' })
  assert.equal(sent[1].url, 'https://red.example.com/menu')
  assert.deepEqual(m, savedMenu('bar'))
})

test('a home page can lead to a same-site menu, with no recursive crawl', async (t) => {
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    sent.push(JSON.parse(opts.body).url)
    if (sent.length === 1)
      return Response.json({ data: '[Menu](https://other.com/menu) [Dinner Menu](/dinner)' })
    return new Response('## Mains\nRisotto $21\n[Menu](/other)')
  })
  const m = await menuService()({ id: 'bar', book: 'https://bar.example.com/' })
  assert.deepEqual(sent, ['https://bar.example.com/', 'https://bar.example.com/dinner'])
  assert.equal(m.sections[0].items[0].name, 'Risotto')
})

test('a quota error returns saved selections and pauses further network requests', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'Keyless limit reached', retry_after_seconds: 90 }, { status: 429 }),
  )
  const isolated = await import('../netlify/server/string.mjs?quota')
  const service = isolated.menuService()
  for (const p of venues.slice(0, 3)) assert.deepEqual(await service(p), savedMenu(p.id))
  assert.equal(mock.mock.callCount(), 1)
})

test('text-only menus recognize dotted prices and reject carousel counters and checkout lines', () => {
  const menu = parseMenu('Previous\n01\nNext\n02\nitems\n$0\n## Breakfast\nEgg Sandwich...15\nEspresso…..4\nToast … 7.50','nyc-test')
  assert.deepEqual(menu.flatMap(s => s.items.map(i => [i.name,i.price])), [
    ['Egg Sandwich','$15'],['Espresso','$4'],['Toast','$7.50']
  ])
})

test('public Markdown menus retain schema.org item prices and omit unpriced siblings', async t => {
  const data = JSON.stringify({'@type':'Menu', name:'Dinner',hasMenuSection:{name:'Fish',hasMenuItem:[
    {name:'Salmon',offers:{price:27,priceCurrency:'USD'}},{name:'Market price'}
  ]}})
  t.mock.method(globalThis,'fetch',async()=>new Response('## Menu\n'+data))
  const result = await menuService()({id:'nyc-50086442',name:'Crown Shy'})
  assert.equal(result.source,'https://www.crownshy.nyc/menus/')
  assert.deepEqual(result.sections,[{title:'Fish',items:[{name:'Salmon',price:'$27',description:''}]}])
})

test('a third-party listing cannot redirect a menu lookup to another restaurant', async t => {
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {query,url:target} = JSON.parse(options.body)
    if(query) return Response.json({results:[{title:'Local Cafe Menu',snippet:'67 Main Street',url:'https://directory.example.com/local/menu'}]})
    calls.push(target)
    return new Response(target.endsWith('menu') ? '[Dinner menu](/other)' : 'Pasta $22')
  })
  const result = await menuService()({id:'a',name:'Local Cafe', address:'67 Main St'})
  assert.deepEqual(result.sections,[])
  assert.deepEqual(calls,['https://directory.example.com/local/menu'])
})
