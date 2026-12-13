import test from 'node:test'
import assert from 'node:assert/strict'
import { cityDirectory, cityForArea } from '../netlify/server/cities.mjs'
import { officialBranch, candidateSite } from '../netlify/server/regional.mjs'
import { create } from '../netlify/server/meal.mjs'
const boston = cityForArea('Boston, MA')
const site = 'https://www.bluecafe.com/dinner'
const address = { streetAddress: '11 Main St', addressLocality: 'Boston', addressRegion: 'MA' }
const schema = { '@type': 'Restaurant', name: 'Blue Cafe', address }
const page = (item) => '<script type="application/ld+json">' + JSON.stringify(item) + '</script>'
const menu = '<p>Dinner</p><p>House salad $8</p><p>Chicken $23</p><p>Risotto $16</p>'
const directoryURL = (n) => 'https://www.opentable.com/r/sample-' + n
function store() {
  const cache = new Map()
  return {
    async read(k) {
      return cache.get(k)
    },
    async write(k, v) {
      cache.set(k, structuredClone(v))
    },
  }
}

test('official site must identify a single matching restaurant with a local street', () => {
  const branch = (html) => officialBranch(html, boston, site)
  const official = branch(page({ '@graph': [{ '@type': 'Organization', subOrganization: schema }] }) + menu)
  assert.equal(official.place.address, '11 Main St, Boston, MA')
  assert.equal(official.place.lat, null)
  assert.equal(official.place.book, site)
  assert.equal(official.menu.sections[0].items.length, 3)
  for (const data of [
    { name: 'Blue Retail' },
    { name: 'Blue Cafe Cannabis Lounge' },
    { url: 'https://unrelated.example.com' },
    { address: { ...address, addressLocality: 'Cambridge' } },
    { address: { ...address, addressRegion: 'VA' } },
    { address: { ...address, streetAddress: 'Main Street' } },
    { geo: { latitude: 0, longitude: 0 } },
    { address: { ...address, addressCountry: 'France' } },
  ])
    assert.equal(branch(page({ ...schema, ...data })), undefined)
  assert.equal(branch(page([schema, schema])), undefined)
  assert.equal(branch(page(schema) + '<footer>42 Main Street, Boston, MA</footer>'), undefined)
  for (const url of [
    'https://resy.com/r/blue',
    'http://www.bluecafe.com',
    'https://www.opentable.com/r/x',
    'https://www.allmenus.com/',
  ])
    assert.equal(candidateSite(url), undefined)
})

test('text addresses never borrow adjacent phone digits or use words in a restaurant name as the city', () => {
  const city = cityForArea('Knoxville, TN')
  const html =
    '<title>Dinner | Blue Cafe</title><p>(865) 312-9050</p><p>501 Union Avenue</p><p>Knoxville, Tennessee 37902</p>'
  assert.equal(officialBranch(html, city, site).place.address, '501 Union Avenue, Knoxville, TN')
  assert.equal(
    officialBranch(html.replace('Knoxville, Tennessee', 'Bristol, Tennessee'), city, site),
    undefined,
  )
})

test('official-only verified places survive directory failure, cold shortlist resolution and an empty photo list', async () => {
  const disk = store()
  const directory = cityDirectory(
    disk,
    async () => {
      throw Error('offline')
    },
    async () => page(schema),
    {
      officialSearch: async () => [
        { url: site },
        { url: site + '?tracking=1' },
        { url: 'https://resy.com/r/x' },
      ],
    },
  )
  const stream = []
  await directory.stream(
    boston.cityId,
    (entry) => stream.push(entry),
    () => assert.fail('no preview'),
  )
  assert.equal(stream.length, 1)
  const { place } = stream[0]
  const fake = { id: place.id, name: 'Forged', picture: '1-2' }
  const verified = await cityDirectory(disk).resolve([fake])
  const meal = create(
    { area: boston.label, date: '2099-03-15', time: 1130, start: 1040, end: 1200, places: [fake] },
    'host',
    verified,
  )
  assert.equal(meal.places[0].name, 'Blue Cafe')
  assert.equal(meal.places[0].picture, undefined)
})

test('matching official pages enrich one photo listing, while other branches share at most three nearest menu lookups', async () => {
  const disk = store(),
    lookups = []
  const directory = cityDirectory(
    disk,
    async () => Array.from({ length: 8 }, (_, i) => ({ url: directoryURL(i) })),
    async (url) => {
      if (url === site) return page(schema) + menu
      const n = Number(url.at(-1))
      return page({
        ...schema,
        ...(n && { name: 'Bistro ' + n }),
        address: { ...address, streetAddress: 11 + n + ' Main Street', addressCountry: 'US' },
        url: site,
        acceptsReservations: url,
        geo: { latitude: boston.lat + n / 100, longitude: boston.lon },
        image: ['https://resizer.otstatic.com/v4/photos/' + n + '-1'],
      })
    },
    {
      officialSearch: async () => [{ url: site }],
      menuFor: async (place, preview) => {
        lookups.push([place.address, preview])
        return { sections: [{ title: 'Dinner', items: [{ name: 'Soup' }] }] }
      },
    },
  )
  const stream = []
  await directory.stream(boston.cityId, (entry) => stream.push(entry))
  assert.equal(stream.filter((e) => !e.menuFor).length, 8)
  assert.equal(stream.filter((e) => e.menuFor).length, 4)
  assert.deepEqual(
    lookups,
    [12, 13, 14].map((n) => [n + ' Main Street, Boston, MA', true]),
  )
  const first = await directory.read(stream.find((e) => e.place.address.startsWith('11 ')).place.id)
  assert.equal(first.menu.sections[0].items.length, 3)
  assert.deepEqual(first.place.photos, ['0-1'])
})

test('an off-network listing needs an exact canonical branch, matching restaurant domain and bounded coordinates', async () => {
  const { parseListing } = await import('../netlify/server/cities.mjs')
  const data = {
    ...schema,
    '@id': directoryURL(1),
    acceptsReservations: false,
    url: site,
    address: { ...address, addressCountry: 'US' },
    geo: { latitude: boston.lat, longitude: boston.lon },
  }
  const parse = (overrides) => parseListing(page({ ...data, ...overrides }), boston, 'sample-1')
  assert.equal(parse().place.book, site)
  assert.equal(parse().place.reservation, undefined)
  assert.equal(parse({ url: 'https://different.example/' }), undefined)
  assert.equal(parse({ '@id': directoryURL(2) }), undefined)
  assert.equal(parse({ geo: { latitude: boston.lat + 0.24, longitude: boston.lon } }), undefined)
})

test('an accessible brand label needs both matching domain and local page evidence', () => {
  const site = 'https://www.copperboston.com/menu'
  const html =
    '<nav><a aria-label="Copper_Boston"></a></nav><h2>Dinner</h2><p>Copper Salad $19</p><footer>37 West 2nd Street | Boston, Massachusetts 02110</footer>'
  assert.equal(officialBranch(html, boston, site).place.name, 'Copper')
  assert.equal(officialBranch(html.replace('Copper Salad', 'Caesar Salad'), boston, site), undefined)
  assert.equal(officialBranch(html, boston, 'https://www.otherboston.com/menu'), undefined)
})

test('conflicting street numbers do not produce two branches or borrow photos', async () => {
  const directory = cityDirectory(
    store(),
    async () => [{ url: directoryURL(2) }],
    async (url) =>
      url === site
        ? page(schema)
        : page({
            ...schema,
            url: site,
            acceptsReservations: url,
            geo: { latitude: boston.lat, longitude: boston.lon },
            image: ['https://resizer.otstatic.com/v4/photos/234-1'],
            address: { ...address, streetAddress: '13 Main Street', addressCountry: 'US' },
          }),
    { officialSearch: async () => [{ url: site }] },
  )
  const entries = []
  await directory.stream(boston.cityId, (e) => entries.push(e))
  assert.equal(entries.length, 1)
  assert.equal(entries[0].place.address, '11 Main St, Boston, MA')
  assert.deepEqual(entries[0].place.photos, [])
})
