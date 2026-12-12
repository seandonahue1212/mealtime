import test from 'node:test'
import assert from 'node:assert/strict'
import { create, id, mutate } from '../netlify/server/meal.mjs'
import {
  accountStore,
  authenticated,
  dashboard,
  dinerKey,
  publicProfile,
  session,
  setSession,
  signIn,
  updateProfile,
} from '../netlify/server/accounts.mjs'

const signup = { action: 'signup', username: 'Casey_1', password: id(), name: ' Casey ' }
const plan = { start: 1080, end: 1200, time: 1140, date: '2026-12-20', area: 'Tribeca' }

test('passwords and session tokens stay out of saved plaintext and the profile', async () => {
  const { account, token } = await signIn(signup)
  assert.deepEqual(publicProfile(account), {
    username: signup.username,
    name: 'Casey',
    budget: 0,
    cuisine: '',
    diet: '',
    defaultArea: '',
    defaultTime: 1170,
  })
  assert.ok(!JSON.stringify(account).includes(signup.password))
  assert.ok(!JSON.stringify(account).includes(token))
  let cookie
  setSession(
    {
      setHeader(_, value) {
        cookie = value
      },
    },
    true,
    account,
    token,
  )
  assert.match(cookie, /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/)
  const auth = session(cookie)
  assert.equal(auth.store, accountStore({ ...signup, username: 'casey_1' }))
  assert.ok(authenticated(account, auth))
  assert.ok(!authenticated(account, session(cookie.replace(token, id()))))
  await assert.rejects(signIn(signup, account), /taken/)
  const login = { ...signup, action: 'signin' }
  await assert.rejects(signIn({ ...login, password: id() }, account), /username and password/)
  const next = await signIn(login, account)
  assert.notEqual(token, next.token)
  assert.ok(authenticated(account, auth))
  account.sessions[0].until = 0
  assert.ok(!authenticated(account, auth))
})

test('hosting defaults are validated and never overwrite a specific plan', () => {
  const account = { username: 'sam', key: id() }
  const details = { name: 'Sam', defaultArea: ' Soho ', defaultTime: 0 }
  updateProfile(account, details)
  assert.equal(publicProfile(account).defaultArea, 'Soho')
  assert.equal(publicProfile(account).defaultTime, 0)
  const meal = create({ ...plan, ...account.profile }, account.key)
  assert.equal(meal.area, plan.area)
  assert.equal(meal.time, plan.time)
  assert.ok(!JSON.stringify(meal).includes('Soho'))
  for (const defaultTime of [-1, 1.1, 1440, '12:00'])
    assert.throws(() => updateProfile(account, { ...details, defaultTime }), /start time/)
  assert.throws(() => updateProfile(account, { ...details, defaultArea: 'x'.repeat(61) }), /profile/)
})

test('account defaults apply to new meals and existing responses keep their own values', async () => {
  const { account } = await signIn(signup)
  assert.throws(() => updateProfile(account, { name: ' ' }), /first name/)
  assert.throws(() => updateProfile(account, { name: 'Sam', budget: -5 }), /budget/)
  updateProfile(account, { name: 'Sam', cuisine: 'Thai', budget: 42, diet: 'vegan' })
  const meal = create({ ...plan, ...account.profile }, account.key)
  updateProfile(account, { name: 'Sammy', budget: 30 })
  const [host] = Object.values(meal.members)
  assert.equal(host.name, 'Sam')
  assert.equal(host.budget, 42)
  assert.equal(host.diet, 'vegan')
  assert.equal(account.profile.budget, 30)
})

test('former device access restores only owned meals and pending requests', async () => {
  const legacyKey = id()
  const hosted = create({ ...plan, name: 'Casey' }, legacyKey)
  const other = create({ ...plan, name: 'Mia' }, id())
  const host = id()
  const pending = create({ ...plan, name: 'Sam' }, host)
  const { code } = mutate(pending, host, { action: 'link' })
  mutate(pending, legacyKey, { ...plan, action: 'join', code, name: 'Casey' })
  const meals = [hosted, other, pending]
  const { account } = await signIn({ ...signup, legacyKey, meals: meals.map((m) => m.id) })
  assert.equal(dinerKey(account, hosted), legacyKey)
  assert.equal(dinerKey(account, other), account.key)
  const view = await dashboard(account, async (mid) => ({ data: meals.find((m) => m.id === mid) }))
  assert.deepEqual(
    view.meals.map((m) => m.id),
    [hosted.id, pending.id],
  )
  assert.ok(view.meals[0].host)
  assert.ok(view.meals[1].pending)
  assert.ok(!JSON.stringify(view).includes(legacyKey))
})
