import assert from 'node:assert/strict'
import test from 'node:test'
import { create, mutate, getView, match, hash, people, bookingRevision } from '../netlify/server/meal.mjs'
import { beginCheck, gather, finishCheck } from '../netlify/server/recovery.mjs'
import { extractTerms, evaluate, termsVersion } from '../netlify/server/terms.mjs'
import { discoverTerms } from '../netlify/server/string.mjs'
import { alerts, notices, subscription } from '../netlify/server/alerts.mjs'
import { cartFor } from '../netlify/server/bilt.mjs'
import { partyPricing } from '../web/party-terms.js'

const date = '2099-01-17'
function meal(ids = ['gran', 'pep']) {
  return create(
    {
      places: ids.map((id) => ({ id })),
      date,
      time: 1170,
      area: 'Tribeca',
      invite: true,
      start: 1100,
      end: 1250,
      name: 'Host',
    },
    'host',
  )
}
function add(m, key = 'guest', start = 1100, end = 1170, params = {}) {
  const { code } = mutate(m, 'host', { action: 'link' })
  mutate(m, key, { action: 'join', code, name: 'Guest', start, end, ...params })
}
const slots = (m, pid, times) =>
  mutate(m, 'host', { action: 'slots', pid, times, count: people(m).length, date })
test('a refusal holds in that direction across restaurants and fresh checks', () => {
  const m = meal()
  add(m)
  slots(m, 'gran', [1185, 1200])
  const ask = getView(m, 'guest').ask
  mutate(m, 'guest', { action: 'respond', keyReply: ask.key, yes: false })
  slots(m, 'pep', [1175, 1200])
  assert(!match(m).ask)
  slots(m, 'pep', [1095])
  assert.equal(match(m).ask.time, 1095)
  assert.throws(() => mutate(m, 'guest', { action: 'respond', keyReply: ask.key, yes: true }))
})
test('one 15 minute change beats two five minute changes, then shared proposal survives reads', () => {
  const m = meal()
  add(m, 'a', 1100, 1170)
  add(m, 'b', 1160, 1200)
  add(m, 'c', 1160, 1200)
  slots(m, 'pep', [1155, 1185])
  assert.deepEqual(
    match(m).requests.map((r) => r.time),
    [1185],
  )
  slots(m, 'gran', [1160, 1170])
  const action = { action: 'propose', rev: m.rev, pid: 'gran', time: 1160 }
  assert.throws(() => mutate(m, 'a', action))
  mutate(m, 'host', action)
  for (const key of ['host', 'a', 'b', 'c']) assert.equal(getView(m, key).proposal.time, 1160)
  add(m, 'd')
  assert(!match(m).open.length && !m.proposal)
})
test('one batch publishes once, later exact fit suppresses interruption and stale results are discarded', async () => {
  const m = meal()
  add(m)
  const job = beginCheck(m, m.rev)
  const result = await gather(
    job,
    m,
    {},
    async (member, plan, pid) => {
      if (pid === 'pep') await new Promise((resolve) => setTimeout(resolve, 25))
      assert.equal(match(m).ask, null)
      return { pid, times: [pid === 'gran' ? 1185 : 1170], checked: Date.now(), count: 2, plan: 1, date }
    },
    async () => undefined,
  )
  assert.equal(match(m).open.length, 0)
  assert(finishCheck(m, job, result))
  assert.equal(match(m).open[0].pid, 'pep')
  assert(!getView(m, 'guest').ask)
  const old = beginCheck(m, m.rev)
  add(m, 'third')
  mutate(m, 'third', { action: 'reply', declined: true, start: 1100, end: 1200 })
  assert(!finishCheck(m, old, result))
  assert(!match(m).open.length)
  const retry = beginCheck(m, m.rev)
  assert(finishCheck(m, retry, result.slice(0, 1)))
  assert.match(m.checkError, /1 place/)
  assert.equal(getView(m, 'guest').ask.time, 1185)
})
test('branch policies filter by service, group size, pre-tip cap and explicit diet', () => {
  const m = meal(['nyc-50179899', 'bubby', 'odeon', 'white', 'gran', 'pep'])
  add(m, 'guest', 600, 1200, { budget: 100 })
  slots(m, 'nyc-50179899', [1170])
  assert.equal(match(m).statuses['nyc-50179899'], 'review')
  mutate(m, 'guest', { action: 'reply', name: 'Guest', diet: 'Vegan', start: 600, end: 1200 })
  assert.equal(match(m).statuses['nyc-50179899'], 'terms')
  assert(!JSON.stringify(getView(m, 'host')).includes('"diet":"Vegan"'))
  assert.match(evaluate({ id: 'bubby' }, date, 660, 2).problem, /Walk-ins/)
  assert(!evaluate({ id: 'bubby' }, date, 1170, 2).problem)
  assert.match(evaluate({ id: 'pep' }, '2099-12-01', 720, 2).detail, /December/)
  assert.equal(evaluate({ id: 'white' }, date, 1170, 6).cancel, 24)
  for (let i = 0; i < 5; i++) add(m, 'd' + i)
  slots(m, 'odeon', [1170])
  assert.equal(match(m).statuses.odeon, 'terms')
  const gran = m.places.find((p) => p.id === 'gran')
  assert.match(partyPricing(gran, 12).detail, /\$1,368 before tax/)
  assert.equal(evaluate(gran, date, 1170, 12).fee, 20)
  assert.match(evaluate(gran, date, 1170, 21).detail, /Contact/)
  assert(!evaluate(gran, date, 1170, 21).problem)
})
test('String matches a new branch and ignores navigation, private events, optional prices and wrong streets', async (t) => {
  const prior = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'test'
  t.after(() => {
    if (prior == null) delete process.env.STRING_API_KEY
    else process.env.STRING_API_KEY = prior
  })
  const url = 'https://orchardkitchen.com/reservations'
  const p = { id: 'custom', name: 'Orchard Kitchen', address: '18 Madison Ave, New York', diet: 'secret' }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (endpoint, { body }) => {
    assert(!body.includes('secret'))
    calls.push(endpoint)
    if (endpoint.endsWith('/search'))
      return Response.json({
        results: [
          { url: url + '-other', title: p.name, snippet: '99 Madison Ave' },
          { url, title: p.name, snippet: p.address },
        ],
      })
    assert.equal(JSON.parse(body).url, url)
    return new Response(
      '<nav>Maximum party size is 2</nav><h2>Dinner</h2><p>Wednesday-Sunday 5pm-10pm</p>' +
        '<p>For parties of 6 or more a set menu is required at $135 per person.</p>' +
        '<p>Optional wine $70 per guest.</p><p>Maximum party size is 10.</p>' +
        '<p>We cannot accommodate vegan or dairy-free diets.</p>' +
        '<p>Cancel 48 hours in advance.</p><p>No-show fee $35 per person.</p>' +
        '<h2>Private events</h2><p>Minimum spend of $3,000</p>',
      { headers: { 'content-type': 'text/html', 'string-page-status': '200', 'string-page-url': url } },
    )
  })
  p.termsData = await discoverTerms(p)
  assert.equal(await discoverTerms(p), p.termsData)
  assert.equal(calls.length, 2)
  const info = evaluate(p, date, 1170, 6)
  assert.equal(info.each, 135)
  assert.equal(info.max, 10)
  assert.equal(info.penalty, 35)
  assert.equal(info.cancel, 48)
  assert(!info.minimum)
  assert(info.excluded.includes('vegan'))
  assert(!evaluate(p, date, 720, 6).each)
  assert(!evaluate(p, date, 1170, 5).each)
  assert(!evaluate(p, '2099-01-19', 1170, 6).each)
  assert(evaluate(p, date, 1170, 6, Date.now() + 13 * 3600000).uncertain)
  p.termsData.rules.push(...extractTerms('Dinner menu required at $160 per guest.'))
  assert(evaluate(p, date, 1170, 6).uncertain)
})
test('alerts contain no names or preferences, target only a current private request, deduplicate and revoke', async () => {
  const m = meal()
  add(m)
  slots(m, 'gran', [1185])
  const key = hash('guest'),
    event = notices(m).get(key)
  assert(event && !notices(m).has(hash('host')))
  const auth = { store: 'account', token: 's' }
  const store = new Map([
    [m.id, m],
    ['account', { sessions: [{ token: 's', until: Date.now() + 60000 }] }],
  ])
  const sent = []
  const push = alerts({
    read: async (k) => ({ data: store.get(k) }),
    save: async (k, v) => store.set(k, v),
    queued: (_, task) => task(),
    send: async (_, body, options) => sent.push({ data: JSON.parse(body), ttl: options.TTL }),
  })
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/example',
    keys: { auth: 'a'.repeat(22), p256dh: 'x'.repeat(87) },
  }
  assert.throws(() => subscription({ ...sub, endpoint: 'https://example.com/' }))
  await push.subscribe(key, auth, sub)
  await push.deliver(key, m.id, event)
  await push.deliver(key, m.id, event)
  assert.deepEqual(sent, [{ data: { mid: m.id, question: true }, ttl: 240 }])
  slots(m, 'gran', [1170])
  await push.deliver(key, m.id, 'ask-expired')
  assert.equal(sent.length, 1)
  store.get('account').sessions = []
  await push.deliver(key, m.id, 'other')
  assert.equal(sent.length, 1)
})
test('unlaunched cart can be replaced for new participants, launched cart cannot, status survives venue removal', async () => {
  const m = meal()
  add(m)
  mutate(m, 'host', { action: 'menu', ok: true })
  let counter = 0,
    status = 'OPEN',
    checkoutPaymentId
  const provider = {
    async checkout() {
      return { sessionId: 'session' + ++counter, url: 'https://example.com' }
    },
    async sessionInfo(sessionId) {
      return { sessionId, status, checkoutPaymentId, amounts: { subtotalCents: 9500, currency: 'USD' } }
    },
    async hostedAccess() {
      return 'available'
    },
  }
  const run = (action) =>
    cartFor(m, { action, count: 1, rev: bookingRevision(m) }, async () => m.rev++, provider)
  await run('biltPrepare')
  mutate(m, 'host', { action: 'menu', ok: false })
  mutate(m, 'guest', { action: 'menu', ok: true })
  assert(getView(m, 'host').checkout.partyChanged)
  await run('biltPrepare')
  assert.equal(counter, 2)
  assert.equal(m.pastCarts.length, 1)
  provider.checkout = async () => ({ sessionId: 'session2', url: 'https://example.com' })
  assert((await run('biltCheckout')).url)
  add(m, 'third')
  await assert.rejects(run('biltPrepare'), /different participants/)
  mutate(m, 'host', { action: 'remove', pid: 'gran' })
  status = 'COMPLETED'
  assert.equal((await run('biltStatus')).status, 'PROCESSING')
  checkoutPaymentId = 'private-receipt'
  assert.equal((await run('biltStatus')).status, 'COMPLETED')
  assert(!JSON.stringify(getView(m, 'host')).includes(checkoutPaymentId))
  assert(!getView(m, 'guest').checkout)
  checkoutPaymentId = 'mismatch'
  await assert.rejects(run('biltStatus'), /different payment/)
})

test('a second unseen menu scopes effective dates and a group minimum without treating a deposit as a menu price', () => {
  const rules = extractTerms(
    'Effective January 1, 2028 groups of eight or more have a minimum spend of $1,200.\nA $35 per person deposit is required.\nWeekend brunch is walk-ins only.',
  )
  const p = { id: 'newplace', termsData: { version:termsVersion, rules, checkedAt: Date.now() } }
  assert(!evaluate(p, '2027-12-29', 1170, 8).minimum)
  assert(!evaluate(p, date, 1170, 7).minimum)
  const info = evaluate(p, date, 1170, 8)
  assert.equal(info.deposit, 35)
  assert.equal(info.minimum, 1200)
  assert(!info.each && !info.walk)
  assert(evaluate(p, date, 690, 8).walk)
  p.termsData.rules = extractTerms('Minimum spend changed from $1,200 to $2,400.')
  assert(evaluate(p, date, 1170, 8).uncertain)
})

test('moving from eleven to twelve invalidates lower-price menu consent and stale confirmations', () => {
  const m = meal()
  for (let i = 1; i <= 10; i++) add(m, 'guest' + i)
  mutate(m, 'host', { action: 'menu', ok: true })
  add(m, 'twelfth')
  assert.equal(getView(m, 'host').menuAgree, 0)
  assert.throws(() => mutate(m, 'host', { action: 'menu', ok: true, price: 95, rev: m.rev }))
  mutate(m, 'host', { action: 'menu', ok: true, price: 114, rev: m.rev })
  assert.equal(getView(m, 'host').menuAgree, 1)
})
