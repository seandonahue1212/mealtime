import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { discoverTerms, termsFromHtml } from '../netlify/server/string.mjs'
import { evaluate, incompatible, pages, termsVersion } from '../netlify/server/terms.mjs'
import { readDinnerPanel } from '../netlify/server/dinner-panel.mjs'

// Small structural reproductions of the official pages. Evaluate under an
// unfamiliar ID so the saved rules and catalog cannot make a parser test pass.
const date = '2026-12-16'
function parsed(html, key) {
  return {
    id: 'unseeded',
    termsData: { version: termsVersion, checkedAt: Date.now(), rules: termsFromHtml(html, pages[key]) },
  }
}
const white = `
  <h4>Corkage policy?</h4><p>$75 per bottle, with a maximum of four bottles.</p>
  <h4>Large parties?</h4><p>Parties of six or more have a food and beverage minimum spend of $2,500.</p>
  <h4>Cancellation policy?</h4><p>Cancel with at least 24 hours notice.</p>`
test('One White Street has no four-person cap and only charges a group minimum from six', () => {
  const p = parsed(white, 'white')
  const five = evaluate(p, date, 1170, 5)
  assert(!five.max && !five.problem && !five.minimum)
  assert.equal(five.cancel, 24)
  const six = evaluate(p, date, 1170, 6)
  assert(!six.max && !six.problem)
  assert.equal(six.minimum, 2500)
  assert.match(six.detail, /416\.67 each/)
  assert.match(evaluate(p, date, 1170, 7).detail, /357\.15 each/)
  const rule = p.termsData.rules.find((r) => r.type === 'minimum')
  assert.equal(rule.heading, 'Large parties?')
  assert.equal(rule.url, pages.white)
  assert.match(rule.excerpt, /six or more/)
})
test('private events and a conditional Pepolino deposit do not become a universal cancellation policy', () => {
  const p = parsed(
    `<h2>Private Dining & Events</h2><p>Minimum spend of $2,000 per table.</p>
    <p>For reservations made through RESY for <strong>8 guests or more,</strong> or for private/party bookings,
    a deposit is required.<br>After cancellation it may become a gift card with at least 24 hours notice.
    Otherwise non-refundable.</p>`,
    'pep',
  )
  assert(!evaluate(p, date, 1155, 7).detail)
  const info = evaluate(p, date, 1155, 8)
  assert(!info.cancel && !info.minimum && !info.each)
  assert.match(info.detail, /Resy parties of 8\+ or private bookings/)
  assert.match(info.detail, /24 hours.*dining credit.*nonrefundable/)
})
test('Bubby’s unconfirmed holiday notice only raises a question for potentially affected dates and services', () => {
  const p = parsed(
    `<h1>Reservations</h1>
    <p>We are walk-in only for Saturday and Sunday brunch from 8 am–3:40 pm.</p>
    <p>Our kitchen closes daily from 3:45–4:30 pm.</p>
    <p>Brunch is walk-in only from December 19 to January 1. On Christmas Eve we close at 4:00 pm. We are closed all day on Christmas.</p>`,
    'bubby',
  )
  assert(!evaluate(p, date, 720, 2).uncertain)
  assert(evaluate(p, '2026-12-12', 720, 2).walk)
  assert(evaluate(p, date, 960, 2).closed)
  assert(!evaluate(p, date, 990, 2).closed)
  for (const [day, t] of [
    ['2026-12-21', 720],
    ['2026-12-24', 1170],
    ['2026-12-25', 1170],
    ['2027-01-01', 720],
  ]) {
    const info = evaluate(p, day, t, 2)
    assert(info.uncertain && !info.problem)
  }
  assert(!evaluate(p, '2026-12-21', 1170, 2).uncertain)
  const dated = parsed('<p>Brunch is walk-in only from December 19, 2026 to January 1, 2027.</p>', 'bubby')
  assert(evaluate(dated, '2026-12-21', 720, 2).walk)
  assert(!evaluate(dated, '2027-12-21', 720, 2).walk)
})
test('Gran Morsi’s gratuity starts at 12 and the corkage limit is irrelevant', () => {
  const p = parsed(
    `<p><strong>Do you host groups?</strong></p>
    <p>We suggest family style. There is an automatic gratuity of 20% for groups of twelve or more.
    For groups over 20 guests please email us.</p>
    <p>We allow a maximum of four 750ml bottles.</p>`,
    'gran',
  )
  assert(!evaluate(p, date, 1100, 11).fee)
  const info = evaluate(p, date, 1100, 12)
  assert.equal(info.fee, 20)
  assert(!info.problem)
  assert(evaluate(p, date, 1100, 21).contact)
})
test('The Odeon has an explicit diner maximum. Huso requires its dinner menu and lists specific exclusions', () => {
  const odeon = parsed(
    '<p>The Odeon does not accept reservations for parties larger than 6 guests.</p>',
    'odeon',
  )
  assert(!evaluate(odeon, date, 1170, 6).problem)
  assert.match(evaluate(odeon, date, 1170, 7).problem, /up to 6/)
  const huso = parsed(
    `<h2>Tasting menu</h2><p>Wednesday - Sunday</p><p>5:00 pm - 8:30 pm</p>
    <p>$285 per person</p><h2>Beverages</h2>
    <p>For this special menu, we are unable to accommodate dairy-free, vegetarian, vegan, no-sesame, and no-seafood.</p>
    <p>All guests are required to participate in our tasting menu ($285 per person).</p>`,
    'nyc-50179899',
  )
  const info = evaluate(huso, date, 1170, 3)
  assert.equal(info.each, 285)
  assert.equal(info.excluded.length, 5)
  assert(incompatible(info, [{ diet: 'sesame allergy' }]))
  assert(!incompatible(info, [{ diet: 'no peanuts' }]))
  assert(!evaluate(huso, date, 720, 3).each)
  assert(!evaluate(huso, '2026-12-14', 1170, 3).each)
})
test('disputes suspend the affected rule even if another source or a stale parser would reject the table', () => {
  const p = parsed(white, 'white')
  Object.assign(p, { id: 'white', threshold: 6, minimum: 3000 })
  let info = evaluate(p, date, 1170, 6)
  assert(info.uncertain && !info.minimum && !info.problem)
  p.minimum = 2500
  info = evaluate(p, date, 1170, 6, Date.now(), true)
  assert(info.uncertain && !info.minimum)
  const max = parsed('<p>Maximum party size is 4.</p>', 'odeon')
  max.id = 'odeon'
  info = evaluate(max, date, 1170, 8)
  assert(info.uncertain && !info.max && !info.problem)
  delete max.termsData.version
  assert(evaluate(max, date, 1170, 5).uncertain)
  assert(!evaluate(max, date, 1170, 5).problem)
})
function useString(t) {
  const prior = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'test'
  t.after(() => {
    if (prior == null) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = prior
  })
}
test('String discovery can clear obsolete facts on a successful empty policy read, never an error or a redirect', async (t) => {
  useString(t)
  let url = pages.white,
    html = '<h4>Corkage</h4><p>Please ask the sommelier.</p>'
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(html, {
        headers: { 'content-type': 'text/html', 'string-page-url': url, 'string-page-status': '200' },
      }),
  )
  const get = (name) => discoverTerms({ id: 'white', name, address: '1 White St' })
  const data = await get('White')
  assert.equal(data.version, termsVersion)
  assert.deepEqual(data.rules, [])
  url = pages.gran
  assert.equal(await get('Redirect'), undefined)
  url = pages.white
  html = '<p>Access denied</p>'
  assert.equal(await get('Failed'), undefined)
})
test('the String Browser fallback only reads an activated dinner tab, then closes the session', async (t) => {
  useString(t)
  const panel =
    '<h2>Dinner Prix-Fixe</h2><p>$70 per person<br>If one guest selects the prix-fixe menu, the entire table is required to do the same.</p>'
  const before = parsed('<div class="w-tab-pane">' + panel + '</div>', 'pep')
  assert(!evaluate(before, date, 1170, 2).wholeTable)
  let closed = false
  const calls = []
  class Fake extends EventEmitter {
    constructor(url) {
      super()
      assert.match(url, /^wss:\/\/browser\.usestring\.ai\//)
      queueMicrotask(() => this.emit('open'))
    }
    send(raw) {
      const { id, method, params } = JSON.parse(raw)
      calls.push({ method, params })
      const result =
        method === 'Target.getTargets'
          ? { targetInfos: [{ type: 'page', url: 'about:blank', targetId: 'initial' }] }
          : method === 'Target.attachToTarget'
            ? { sessionId: 'only' }
            : method === 'Runtime.evaluate'
              ? { result: { value: params.expression.includes('tab.click()') ? true : panel } }
              : {}
      queueMicrotask(() => this.emit('message', JSON.stringify({ id, result })))
    }
    terminate() {
      closed = true
    }
  }
  const html = await readDinnerPanel(AbortSignal.timeout(1000), Fake)
  const after = parsed(html, 'pep')
  assert.equal(evaluate(after, date, 1170, 2).wholeTable, 70)
  assert(!evaluate(after, date, 720, 2).wholeTable)
  assert(!evaluate(after, date, 1170, 2).each)
  assert.deepEqual(
    calls.filter((c) => c.method === 'Page.navigate').map((c) => c.params.url),
    [pages.pep],
  )
  assert.equal(calls.filter((c) => c.params.expression?.includes('tab.click()')).length, 1)
  assert(closed)
})

test('an exact search snippet cannot resolve a body containing two locations', async (t) => {
  useString(t)
  const p = { id: 'city-test', name: 'Grid Kitchen', address: '105 Madison Avenue, New York' }
  const url = 'https://gridkitchen.com/reservations'
  t.mock.method(globalThis, 'fetch', async (endpoint) =>
    endpoint.endsWith('/search')
      ? Response.json({ results: [{ url, title: p.name, snippet: p.address }] })
      : new Response(
          '<h2>105 Madison Ave</h2><p>Reservations welcome.</p><h2>13 Orchard St</h2><p>Maximum party size is 2.</p>',
          { headers: { 'content-type': 'text/html', 'string-page-url': url, 'string-page-status': '200' } },
        ),
  )
  assert.equal(await discoverTerms(p), undefined)
})

test('online and patio capacity do not override dining room limits or a larger group contact path', () => {
  const p = parsed(
    `<p>Indoor dining maximum party size: 8<br>Outdoor dining maximum party size: 4</p>
    <p>Online reservations for up to 5 guests.</p><p>For groups of nine or more, please call us.</p>
    <p>Monday - Friday 5pm to 10pm<br>Sunday - closed</p>`,
    'white',
  )
  assert.equal(evaluate(p, date, 1170, 7).max, 8)
  assert(!evaluate(p, date, 1170, 7).problem)
  const nine = evaluate(p, date, 1170, 9)
  assert(nine.contact && nine.uncertain && !nine.problem)
  assert.equal(nine.contactFrom, 9)
  assert(evaluate(p, '2026-12-20', 1170, 7).closed)
})

test('different party bands, buyouts, lunch and dinner retain separate scopes', () => {
  const p = parsed(
    `<h2>Parties of 7 to 12</h2><p>Dinner</p>
    <p>There is a choice of either an $80 or $100 per person prix fixe menu.</p>
    <h2>Reservations</h2>
    <p>For parties of 13-16, we have a minimum spend of $1,700.</p>
    <p>For parties of 17 or more a buyout is required.</p>`,
    'gran',
  )
  assert(!evaluate(p, date, 720, 9).each)
  assert.equal(evaluate(p, date, 1170, 9).each, 80)
  assert(!evaluate(p, date, 1170, 6).each)
  assert(!evaluate(p, date, 1170, 13).each)
  assert.equal(evaluate(p, date, 1170, 13).minimum, 1700)
  const privateOnly = evaluate(p, date, 1170, 17)
  assert(!privateOnly.minimum)
  assert.equal(privateOnly.privateFrom, 17)
})

test('unavailable String sessions close on failure and never navigate a fallback booking site', async (t) => {
  useString(t)
  let closed = false
  class Offline extends EventEmitter {
    constructor() {
      super()
      queueMicrotask(() => this.emit('open'))
    }
    send() {
      queueMicrotask(() => this.emit('close'))
    }
    terminate() {
      closed = true
    }
  }
  await assert.rejects(readDinnerPanel(AbortSignal.timeout(500), Offline), /session ended/)
  assert(closed)
})

test('happy-hour and bar-only walk-ins leave dinner reservations open', () => {
  const p = parsed(
    '<p>The bar is walk-in only.</p><p>Happy hour is walk in only.</p><p>We allow two 750ml bottles per booking.</p>',
    'white',
  )
  const info = evaluate(p, date, 1170, 6)
  assert(!info.walk && !info.problem)
  assert.equal(info.bottleCap, 2)
})

test('a closed FAQ panel triggers a check only for the affected group', () => {
  const p = parsed(
    '<button aria-expanded="false" aria-controls="party">How do I book for 7 or more guests?</button>' +
      '<div id="party" aria-hidden="true"><p>Dinner requires a minimum spend of $125 per guest.</p></div>',
    'white',
  )
  assert(!evaluate(p, date, 1170, 6).uncertain)
  const info = evaluate(p, date, 1170, 7)
  assert(info.uncertain && !info.each && !info.problem)
})

test('dining room capacity exceptions apply only to the days specified', () => {
  const p = parsed(
    '<p>Dining room maximum party size is 12ppl, except on Fridays & Saturdays the max is 8ppl.<br>Tavern maximum party size is 8.</p>',
    'odeon',
  )
  assert.equal(evaluate(p, date, 1170, 10).max, 12)
  assert.equal(evaluate(p, '2026-12-18', 1170, 10).max, 8)
})

test('a mandatory package without a clear amount needs a check only above its threshold', () => {
  const p = parsed('<p>For groups of 9 or more, a special menu is required.</p>', 'white')
  assert(!evaluate(p, date, 1170, 8).uncertain)
  const info = evaluate(p, date, 1170, 9)
  assert(info.uncertain && !info.each && !info.problem)
})

test('public booking form terms are distinct from control values and private event prices', () => {
  const p = parsed(
    '<form><input value="Maximum party size is 2"><textarea>Maximum party size is 1.</textarea>' +
      '<p>Parties larger than 18 guests require a full-restaurant buyout.</p></form>' +
      '<h2>Private events</h2><p>For parties of 3 - 9 guests:</p><p>$200 per-person minimum.</p>',
    'white',
  )
  const small = evaluate(p, date, 1170, 6)
  assert(!small.problem && !small.each)
  assert.equal(evaluate(p, date, 1170, 19).privateFrom, 19)
})

test('published reservation FAQs require the question to be present on the page', () => {
  const faq =
    '<script type="application/ld+json">' +
    JSON.stringify({
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Do you take reservations?',
          acceptedAnswer: { text: 'For parties of 9 or more, please call us.' },
        },
      ],
    }) +
    '</script>'
  assert(!evaluate(parsed(faq, 'white'), date, 1170, 9).contact)
  assert(evaluate(parsed(faq + '<h3>Do you take reservations?</h3>', 'white'), date, 1170, 9).contact)
})

test('a family-style recommendation does not block the confirmed package or hide a changed cutoff', () => {
  const rule = (threshold) => parsed(
    '<p>For groups of six or more, we recommend our Family Style Package, and for groups of ' +
    threshold + ' and more we require our Family Style Package.</p>', 'gran')
  const place = { ...rule('twelve'), id:'gran', price:95, threshold:12 }
  assert(!evaluate(place, date, 1170, 6).uncertain)
  assert(!evaluate(place, date, 1170, 12).uncertain)
  assert.equal(evaluate(place, date, 1170, 12).each, 95)
  assert(evaluate(rule('twelve'), date, 1170, 12).uncertain)
  for (const n of [10,14]) {
    const changed = { ...place, termsData:rule(n).termsData }
    assert.equal(evaluate(changed, date, 1170, 12).state, 'conflict')
  }
})
