import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { readPolicyPanels } from '../netlify/server/dinner-panel.mjs'
import { discoverTerms, termsFromHtml } from '../netlify/server/string.mjs'
import { evaluate, termsVersion } from '../netlify/server/terms.mjs'

function stringKey(t) {
  const key = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'stub'
  t.after(() => {
    if (key == null) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = key
  })
}
function fixture(t, origin, html, results = [{ url: origin + '/' }]) {
  stringKey(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (endpoint, { body }) => {
    const { url, query } = JSON.parse(body)
    calls.push({ endpoint, url, query })
    if (query) return Response.json({ results })
    const page = html[url.slice(origin.length)]
    if (!page) return new Response(null, { status: 503 })
    const browser = endpoint.endsWith('/content')
    return new Response(page, {
      headers: {
        'content-type': 'text/html',
        [browser ? 'string-page-status' : 'x-status-code']: '200',
        [browser ? 'string-page-url' : 'x-final-url']: url,
      },
    })
  })
  return calls
}
const decision = (data, count = 7, date = '2027-01-22', time = 1050) =>
  evaluate({ termsData: data }, date, time, count)

test('a verified solo form can resolve missing group information only for one diner', async t => {
  const origin = 'https://www.macaonyc.com'
  const html = {'/':''}
  fixture(t,origin,html,[{url:origin+'/',title:'Macao Trading Company',snippet:'311 Church St, NY'}])
  const form = `<title>Macao Trading Company</title><h1>Macao Trading Company</h1><p>Reservations</p><footer>311 Church Street</footer>
    <form class="reservations-form"><select><option data-reservation-service="opentable"
      data-reservation-id="27787">Macao Trading Company | Asian Fusion Restaurant</option></select>
      <select name="seats"><option value="1">1 Person</option></select></form>`
  const discover = async (markup, suffix) => {
    html['/'] = markup
    return discoverTerms({id:'nyc-40908961', name:'Macao Trading Company', address:'311 Church Street, '+suffix})
  }
  const facts = await discover(form,'New York')
  assert.equal(decision(facts,1).state,'none')
  assert.equal(decision(facts,2).state,'unresolved')
  for (const [i,markup] of [
    form.replace('1 Person','2 People'),
    form.replace('value="1"','disabled value="1"'),
    form.replace('Macao Trading Company |','Other Branch |'),
    form + '<a href="/faq">FAQ</a>',
    form + form,
  ].entries()) {
    assert.equal(decision(await discover(markup,'New York NY '+i),1).state,'unresolved')
  }
})

// Structural extracts of two independent public sources. The FAQ gives the
// schedule. Only the group dining page establishes the commitment.
const faq = `
  <button id="size" aria-controls="a" aria-expanded="false">How do I book for 7 or more guests?</button>
  <div role="region" id="a" aria-labelledby="size" aria-hidden="true">
    <p>For groups of 7 to 24, we offer Center of the Table, a four-course shared dinner.</p>
  </div>
  <button id="rates" aria-controls="b" aria-expanded="false">What does Center of the Table cost?</button>
  <div role="region" id="b" aria-labelledby="rates" aria-hidden="true">
    <p>Current pricing is $99 per guest Tuesday through Thursday and $125 per guest Friday and Saturday. A $500 deposit and signed agreement are required.</p>
  </div>
  <p>Center of the Table and special events have separate cancellation terms.</p>
  <p>We allot two hours for parties of up to four guests.</p>`
const group = `
  <h1>Group Dining &amp; Private Events</h1>
  <h2>Group dining experience for 7 to 24 guests</h2>
  <p>Center of the Table is a shared dinner in the main dining room.</p>
  <p>For groups of seven or more, Center of the Table is served in place of our à la carte menu.</p>
  <p>Pricing</p>
  <p>Tuesday –Thursday: $99 per guest</p>
  <p>Friday–Saturday: $125 per guest</p>
  <p>The minimum table commitment is based on 7 guests: $693 Tuesday–Thursday or $875 Friday–Saturday, plus tax and a 20% service charge.</p>`

test('Holdway offer alone is conditional. The group commitment confirms different weekday and weekend rates', async (t) => {
  const place = {
    name: 'J.C. Holdway',
    address: '501 Union Ave, Knoxville, TN',
    budget: 42,
    book: 'https://example.com/secret',
  }
  const origin = 'https://www.jcholdway.com'
  const calls = fixture(t, origin, {
    '/': `<nav><a href="/reservations">Reservations</a><a href="/parties">Group dining</a>
      <div aria-hidden="true"><a href="/faq">FAQ</a></div>
      <a href="https://example.com/faq">Group dining</a>
      <a href="/reserve?token=secret">Reservations</a></nav>
      <h1>J.C. Holdway</h1><footer>501 Union Avenue</footer>`,
    '/reservations': '<p>Cancel 4 hours in advance.</p><p>No-show fee $25 per person.</p>',
    '/faq': faq,
    '/parties': group,
  })
  const offered = { version: termsVersion, checkedAt: Date.now(), rules: termsFromHtml(faq) }
  assert.equal(decision(offered).state, 'unresolved')
  assert.equal(decision(offered).packagePrice, 125)
  assert.equal(decision(offered).each, undefined)
  assert.equal(decision(offered, 6).state, 'none')
  const data = await discoverTerms(place)
  assert.equal(await discoverTerms({ ...place, budget: 5 }), data)
  assert.equal(calls.length, 5)
  assert(calls.every((c) => /^https:\/\/(browser|request)\.usestring\.ai\//.test(c.endpoint)))
  assert.doesNotMatch(JSON.stringify(calls), /42|secret|example\.com/)
  assert.equal(data.sources.length, 4)
  assert(data.sources.every((s) => s.url.startsWith(origin) && s.excerpt && s.checkedAt))
  const friday = decision(data)
  assert.equal(friday.state, 'confirmed')
  assert.equal(friday.source, origin + '/parties')
  assert.equal(friday.each, 125)
  assert.equal(friday.fee, 20)
  assert.match(friday.detail, /service charge/)
  assert.equal(friday.groupDeposit, 500)
  assert.equal(friday.cancel, undefined)
  assert.equal(friday.penalty, undefined)
  assert.equal(decision(data, 6).cancel, 4)
  assert.equal(decision(data, 6).penalty, 25)
  assert.equal(decision(data, 6).groupDeposit, undefined)
  assert.equal(decision(data, 7, '2027-01-20').each, 99)
  assert.equal(decision(data, 24, '2027-01-23').each, 125)
  for (const count of [6, 25]) assert.equal(decision(data, count).each, undefined)
  assert.equal(decision(data, 7, '2027-01-22', 720).each, undefined)
})

test('Discovery uses schema for a street, never prices. An unsuccessful sibling leaves a material question', async (t) => {
  const place = { name: 'Garden Grill', address: '21 Birch Rd' }
  const calls = fixture(t, 'https://gardengrill.com', {
    '/': `<script type="application/ld+json">{"@type":"Restaurant","address":{"streetAddress":"21 Birch Road"},
      "description":"Maximum party size is 2."}</script>
      <p>Reservations welcome</p><nav><a href="/faq">FAQ</a></nav>`,
  })
  const result = decision(await discoverTerms(place))
  assert.equal(calls.length, 3)
  assert.equal(result.max, undefined)
  assert.equal(result.state, 'unresolved')
  assert(result.uncertain)
})
test('Disagreement, expired evidence, pending checks, no applicable rules and no check are distinct', async (t) => {
  const place = { name: 'Harbor Room', address: '12 Peak Lane' }
  fixture(t, 'https://harborroom.com', {
    '/': '<p>Reservations welcome</p><footer>12 Peak Ln</footer><nav><a href="/faq">FAQ</a><a href="/reservations">Reservations</a></nav>',
    '/faq': '<p>Groups of 7 or more require a $110 per person menu.</p>',
    '/reservations': '<p>Groups of 7 or more require a $100 per person menu.</p>',
  })
  const data = await discoverTerms(place)
  const result = decision(data)
  assert.equal(result.state, 'conflict')
  assert(!result.each && result.uncertain && !result.problem)
  assert.equal(decision(data, 6).state, 'none')
  assert.equal(decision({ ...data, checkedAt: 0 }).state, 'expired')
  assert.equal(decision(undefined).state, 'unchecked')
  assert.equal(evaluate({ termsPending: true }, '2027-01-22', 1170, 6).state, 'unresolved')
})
test('An unverified street is not a negative finding and policy discovery is bounded', async (t) => {
  const origin = 'https://ridgegrill.com'
  const calls = fixture(
    t,
    origin,
    {},
    Array.from({ length: 12 }, (_, i) => ({ url: origin + '/faq-' + i })),
  )
  assert.equal(await discoverTerms({ name: 'Ridge Grill', address: '71 Elm St' }), undefined)
  assert.equal(calls.length, 5)
})
test('Verified public reservations with no applicable restrictions are distinguishable from an outage', async (t) => {
  const origin = 'https://firgrill.com'
  fixture(t, origin, {
    '/': '<p>Reservations welcome. No minimum spend is required.</p><footer>12 Valley Blvd</footer>',
  })
  const data = await discoverTerms({ name: 'Fir Grill', address: '12 Valley Boulevard' })
  assert.deepEqual(data.rules, [])
  assert.equal(decision(data).state, 'none')
  assert(!decision(data).uncertain)
  assert.equal(await discoverTerms({ name: 'Fir Grill', address: '73 Valley Boulevard' }), undefined)
})

test('String activates only public FAQ controls on the resolved page and ignores reservation actions', async (t) => {
  stringKey(t)
  const url = 'https://orchardkitchen.com/faq'
  const label = 'How do I reserve for groups of 8 or more?'
  let clicked = 0,
    closed = false
  const nav = []
  const panel = {
    innerText: 'A set dinner is required at $95 per guest.',
    getClientRects: () => [{}],
    closest: () => null,
    querySelector: () => null,
  }
  const button = {
    textContent: label,
    getClientRects: () => [{}],
    closest: () => null,
    hasAttribute: () => false,
    getAttribute: (key) => ({ 'aria-controls': 'panel', 'aria-expanded': String(clicked > 0) })[key],
    click: () => clicked++,
  }
  const document = {
    readyState: 'complete',
    querySelectorAll: () => [button],
    getElementById: (id) => (id === 'panel' ? panel : null),
  }
  class Fake extends EventEmitter {
    constructor() {
      super()
      queueMicrotask(() => this.emit('open'))
    }
    send(raw) {
      const { id, method, params } = JSON.parse(raw)
      let result = {}
      if (method === 'Target.getTargets')
        result.targetInfos = [{ type: 'page', url: 'about:blank', targetId: 'tab' }]
      if (method === 'Target.attachToTarget') result.sessionId = 'session'
      if (method === 'Page.navigate') nav.push(params.url)
      if (method === 'Runtime.evaluate')
        result.result = { value: runInNewContext(params.expression, { document, location: { href: url } }) }
      queueMicrotask(() => this.emit('message', JSON.stringify({ id, result })))
    }
    terminate() {
      closed = true
    }
  }
  const answers = await readPolicyPanels(url, ['Book groups now', label], AbortSignal.timeout(2000), Fake)
  assert.deepEqual(nav, [url])
  assert.equal(clicked, 1)
  assert(closed)
  assert.deepEqual(answers, [{ label, answer: panel.innerText }])
})

const parsedDecision = (html, ...args) =>
  decision({ version: termsVersion, checkedAt: Date.now(), rules: termsFromHtml(html) }, ...args)
test('Exceptions can direct larger parties to call without erasing a separate firm upper bound', () => {
  const approved = parsedDecision(
    '<p>We cannot accommodate parties of more than eight without prior approval.</p>',
    9,
  )
  assert(approved.contact && !approved.problem)
  const call = parsedDecision(
    '<p>We accept reservations for parties of up to 10 guests.<br>For larger groups, please call.</p>',
    11,
  )
  assert.equal(call.contactFrom, 11)
  assert(!call.problem)
  const cap = parsedDecision(
    '<p>For parties of 5 or more, please call.</p><p>We cannot accommodate parties of more than 12 people.</p>',
    13,
  )
  assert.equal(cap.max, 12)
  assert(cap.problem)
})
test('Explicit smaller weekend cap supersedes the general rule only in that same passage', () => {
  const html =
    '<p>We cannot accommodate parties larger than six. We cannot accommodate parties larger than four on Fridays and Saturdays.</p>'
  assert.equal(parsedDecision(html, 5).max, 4)
  assert.equal(parsedDecision(html, 5, '2027-01-20').max, 6)
})
test('Mandatory menu and optional extras remain separate from a penalty or ordinary tasting offer', () => {
  const meal =
    '<p>Our tasting menu is $90 per person.</p><p>Wine pairings are additional at $45 per person.</p>'
  assert.equal(parsedDecision(meal).each, undefined)
  assert.equal(parsedDecision('<p>We are a tasting menu only.</p>' + meal).each, 90)
  assert.equal(parsedDecision('<p>No-show fee $90 per person.</p>').each, undefined)
  assert.equal(parsedDecision('<p>Groups of 7 or more require a $75 minimum spend per person.</p>').each, 75)
  assert.equal(
    parsedDecision('<p>Groups of 7 or more do not require a $75 minimum spend per person.</p>').each,
    undefined,
  )
})
test('Nested menu prices must be explicit about the party, service and menu choice', () => {
  const html =
    '<p>For parties of 5 to 7 guests, we offer two set menus.</p><p>The entire table is required to select one menu.</p><p>Market Menu | $125 per person</p><p>Tasting Menu | $95 per person</p>'
  assert.equal(parsedDecision(html, 6).each, 95)
  assert.equal(parsedDecision(html, 4).each, undefined)
  assert.equal(parsedDecision(html, 6, '2027-01-22', 720).each, undefined)
})
