import assert from 'node:assert/strict'
import test from 'node:test'
import { load } from 'cheerio'
import { branchIdentity, policyLinks } from '../netlify/server/policy-branch.mjs'
import { discoverTerms, termsFromHtml } from '../netlify/server/string.mjs'

test('unusual brand domains require the restaurant title and an unambiguous street', () => {
  const branch = branchIdentity({ name: 'Juniper Table', address: '23 SE Elm Avenue, Portland, OR' })
  const targets = branch.candidates([
    { url: 'https://junipertable.shop/', title: 'Juniper Table' },
    { url: 'https://listings.example.com/juniper-table', title: 'Juniper Table' },
    { url: 'https://portlandrestaurants.com/juniper-table', title: 'Juniper Table', snippet: '23 SE Elm Ave' },
    { url: 'https://junipertablepdx.com/faq', title: 'Juniper Table' },
  ])
  assert.equal(targets.length, 1)
  const [target] = targets
  assert(target.verifyName)
  assert(branch.matches(target, '23 Southeast Elm Avenue', 'Juniper Table FAQ'))
  assert(!branch.matches(target, '23 SE Elm Ave', 'Visitor Guide'))
  assert(!branch.matches(target, '23 SE Elm Ave and 89 Maple Road', 'Juniper Table'))
  assert(!branch.matches(target, '23 SE Elm Ave', 'Juniper Table domain is for sale'))
})

test('group policy links outrank about pages. Ignore privacy policies and external widgets', () => {
  const $ = load(
    '<a href="/about">About</a><a href="/privacy-policy">Policy</a>' +
      '<a href="https://resy.com/reservations">Book a table</a><a href="/private-events-large-parties/">Groups</a>',
  )
  assert.deepEqual(
    policyLinks($, 'https://garden.com/').map((x) => x.url),
    ['https://garden.com/private-events-large-parties/', 'https://garden.com/about'],
  )
})

test('a wrong street triggers the second search within the existing page budget', async (t) => {
  const prior = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'fixture'
  t.after(() => {
    if (prior == null) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = prior
  })
  let queries = 0,
    reads = 0
  t.mock.method(globalThis, 'fetch', async (endpoint, { body }) => {
    const { query, url } = JSON.parse(body)
    if (query)
      return Response.json({ results: [{ url: 'https://rushgarden.com/' + (++queries === 1 ? '' : 'faq') }] })
    reads++
    return new Response(
      url.endsWith('faq')
        ? '<p>Maximum party size is 6.</p><footer>14 Oak Street</footer>'
        : '<footer>74 Mint Ave</footer>',
      {
        headers: { 'content-type': 'text/html', 'string-page-status': '200', 'string-page-url': url },
      },
    )
  })
  const data = await discoverTerms({ name: 'Rush Garden', address: '14 Oak St, Boston, MA' })
  assert.equal(queries, 2)
  assert.equal(reads, 2)
  assert.equal(data.rules.find((r) => r.type === 'max').value, 6)
})

test('only FAQ answers and scoped call instructions survive unrelated navigation and hidden dialog content', () => {
  const rules = termsFromHtml(
    '<nav><p>Maximum party size is 1.</p></nav>' +
      '<div class="w-dropdown-toggle">What is the largest group?</div><nav class="w-dropdown-list"><p>Maximum party size is 8.</p></nav>' +
      '<div class="modal" aria-hidden="true"><div class="modal-body"><p>Maximum party size is 2.</p>' +
      '<p>Parties of 9+, please call <a href="tel:5551234567">5551234567</a></p></div></div>',
  )
  assert.deepEqual(
    rules.map((r) => [r.type, r.value]),
    [
      ['max', 8],
      ['contactFrom', 9],
    ],
  )
  assert(!JSON.stringify(rules).includes('5551234567'))
})

test('a sole fixed menu sets a dinner floor independently of pairings and penalties', () => {
  const prices = (text) =>
    termsFromHtml('<p>' + text + '</p>').filter((r) => r.type === 'each').map((r) => r.value)
  assert.deepEqual(prices('Our only dining option is a set menu for $134 per guest. Pairing $75.'), [134])
  assert.deepEqual(prices('We only offer chef omakase course $175＋ per person'), [175])
  assert.deepEqual(prices('Our only dining option is a set menu for $134 per guest on Sundays.'), [])
  assert.deepEqual(prices('We offer an optional set menu for $134 per guest.'), [])
  assert.deepEqual(prices('We only offer a set menu. Late cancellations cost $25 per guest.'), [])
})
