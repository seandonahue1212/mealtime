import test from 'node:test'
import assert from 'node:assert/strict'
import {
  authorize,
  biltConfig,
  disconnectBilt,
  finishLogin,
  liveMember,
  memberState,
  privateRecommendations,
} from '../netlify/server/bilt.mjs'
import { cuisineMatches } from '../web/dining.js'
import { recommendations } from '../scripts/personalize.mjs'

test('Bilt reports source availability without disclosing personal records or inventing matches', async () => {
  const tools = [
    { name: 'get_bilt_card_transactions', purpose: 'history' },
    { name: 'get_offers', purpose: 'offers' },
  ]
  const read = (scope, history, offers) => recommendations({
    tools, scope, read: async name => name === 'get_offers' ? offers : history,
  }, () => true, '2026-12-12', '')
  assert.deepEqual(await read('tables'), {})
  assert.deepEqual(await read('offers', null, { error: 'private' }), { sources: { offers: 'unavailable' } })
  assert.deepEqual(await read('historyAndOffers', { transactions: [] }, ['failure', { message: 'private' }]),
    { sources: { history: 'checked', offers: 'unavailable' } })
  assert.deepEqual(await read('historyAndOffers', [{ success: false }], { success: true, data: { offers: [] } }),
    { sources: { history: 'unavailable', offers: 'checked' } })
  assert.deepEqual(await read('historyAndOffers',
    [{ success: false, error_code: 'CARD_NOT_FOUND', message: 'private' }], { offers: [] }),
    { sources: { history: 'noCard', offers: 'checked' } })
})

test('cuisine labels use full categories and recognized aliases', () => {
  assert.ok(cuisineMatches('Tuscan', 'Italian'))
  assert.ok(cuisineMatches('Asian/Asian Fusion', 'Asian Fusion'))
  assert.ok(cuisineMatches('Pizza', 'Pizza'))
  assert.ok(!cuisineMatches('Tuscan', 'Pizza'))
  assert.ok(!cuisineMatches('Latin American', 'American'))
  assert.ok(!cuisineMatches('New American', 'American'))
})

test('Bilt consent is bound to one login and only its ranking signals are reused', async (t) => {
  const prior = biltConfig.member
  biltConfig.member = true
  const token = 'private-test'
  const calls = []
  t.after(() => {
    disconnectBilt(token)
    biltConfig.member = prior
  })
  let closeDuringRead = false
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    if (String(url).endsWith('/token')) return Response.json({ access_token: 'synthetic' })
    const { method, params } = JSON.parse(request.body)
    let result = {}
    if (method === 'initialize') result.protocolVersion = '2025-06-18'
    if (method === 'tools/list')
      result.tools = ['get_bilt_card_transactions', 'get_offers'].map((name) => ({ name }))
    if (method === 'tools/call') {
      calls.push(params.name)
      if (closeDuringRead) disconnectBilt(token)
      result.structuredContent =
        params.name === 'get_offers'
          ? { offers: [] }
          : {
              transactions: [
                { merchantName: 'Gran Morsi', amountCents: 987654, category: 'dining' },
                {
                  merchantName: 'Unlisted Diner',
                  amount: 67,
                  category: 'dining',
                  address: '42 Main St',
                },
              ],
            }
    }
    return Response.json({ result })
  })
  const login = async (scope) => {
    const { url } = authorize(token, '', scope)
    const state = new URL(url).searchParams.get('state')
    assert.match(
      await finishLogin(token, new URLSearchParams({ state, code: 'test' })),
      /bilt-connected/,
    )
  }
  const read = () => privateRecommendations(token, '2026-12-12', '')
  await login('tables')
  assert.equal(liveMember(token).scope, null)
  assert.deepEqual(await read(), {})
  assert.deepEqual(calls, [])
  await login('offers')
  assert.deepEqual(await read(), { sources: { offers: 'checked' } })
  assert.deepEqual(calls, ['get_offers'])
  await login('historyAndOffers')
  assert.equal(liveMember(token).scope, 'historyAndOffers')
  assert.ok(!('personalized' in memberState(token)))
  const [result, second] = await Promise.all([read(), read()])
  assert.equal(result.order[0], 'pep')
  assert.deepEqual(result.sources, { history: 'checked', offers: 'checked' })
  assert.deepEqual(second, result)
  assert.deepEqual(calls, ['get_offers', 'get_bilt_card_transactions', 'get_offers'])
  assert.doesNotMatch(JSON.stringify(result), /987654|unlisted|amount|access_token|42 Main St/i)
  assert.deepEqual(await privateRecommendations('other', '2026-12-12', ''), {})
  disconnectBilt(token)
  assert.deepEqual(await read(), {})
  await login('historyAndOffers')
  closeDuringRead = true
  assert.deepEqual(await read(), {})
  assert.equal(calls.at(-1), 'get_bilt_card_transactions')
})
