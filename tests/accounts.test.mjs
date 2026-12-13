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
  upgradeAccount,
  guestSession,
} from '../netlify/server/accounts.mjs'

const signup = { action: 'signup', email: 'Casey+1@Example.com', password: id() }
const plan = { start: 1080, end: 1200, time: 1140, date: '2099-12-20', area: 'Tribeca' }

test('saved booking allergies are limited to current dietary entries', () => {
  const account = { username:'Sam' }
  updateProfile(account, { name:'Sam', diet:'Egg allergy, Kiwi, Vegan', bookingDiet:'Kiwi, Vegan, Fish' })
  assert.equal(publicProfile(account).bookingDiet, 'Kiwi')
  updateProfile(account, { ...account.profile, diet:'Egg allergy' })
  assert.equal(publicProfile(account).bookingDiet, undefined)
})

test('passwords and session tokens stay out of saved plaintext and the profile', async () => {
  const { account, token } = await signIn(signup)
  assert.deepEqual(publicProfile(account), {
    username: account.username,
    name: account.profile.name,
    budget: 0,
    cuisine: '',
    diet: '',
    defaultArea: '',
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
  assert.equal(auth.store, accountStore({ ...signup, email: '  casey+1@example.com ' }))
  assert.ok(authenticated(account, auth))
  assert.ok(!authenticated(account, session(cookie.replace(token, id()))))
  await assert.rejects(signIn(signup, account), /already in use/)
  const login = { ...signup, action: 'signin' }
  await assert.rejects(signIn({ ...login, password: id() }, account), /email and password/)
  const next = await signIn(login, account)
  assert.notEqual(token, next.token)
  assert.ok(authenticated(account, auth))
  account.sessions[0].until = 0
  assert.ok(!authenticated(account, auth))
})

test('hosting keeps the usual area but ignores legacy start times', () => {
  const details = { name: 'Sam', defaultArea: ' Soho ', defaultTime: 0 }
  const account = { username: 'sam', key: id(), profile: details }
  assert.equal('defaultTime' in publicProfile(account), false)
  updateProfile(account, details)
  assert.equal(publicProfile(account).defaultArea, 'Soho')
  assert.equal('defaultTime' in account.profile, false)
  const meal = create({ ...plan, ...account.profile }, account.key)
  assert.equal(meal.area, plan.area)
  assert.equal(meal.time, plan.time)
  assert.ok(!JSON.stringify(meal).includes('Soho'))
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

test('Encrypted Bilt login and member survive a cold start only for the issuing session', async t => {
  const bilt = await import('../netlify/server/bilt.mjs')
  const old = bilt.biltConfig.member
  bilt.biltConfig.member = true
  t.after(() => { bilt.biltConfig.member = old })
  const { account,token } = await signIn(signup)
  let cookie
  setSession({setHeader:(_,v)=>{cookie=v}},true,account,token)
  const auth = session(cookie)
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'fetch',async (url,req) => {
    if (String(url).endsWith('/token')) return Response.json({access_token:'fictional-secret', expires_in:600})
    const {method} = JSON.parse(req.body)
    return Response.json({result:method==='tools/list' ? {tools:[{name:'get_offers'}]} : {protocolVersion:'2025-06-18'}})
  })
  const state = new URL(bilt.authorize(auth.token,'','offers').url).searchParams.get('state')
  const restart = async () => {
    bilt.sealBilt(auth,account)
    bilt.disconnectBilt(auth.token)
    await bilt.restoreBilt(session(cookie),JSON.parse(JSON.stringify(account)))
  }
  await restart()
  assert.equal(await bilt.finishLogin(auth.token,new URLSearchParams({code:'fake',state})), '/#bilt-connected/')
  await restart()
  assert.equal(bilt.liveMember(auth.token).scope, 'offers')
  assert.ok(!('personalized' in bilt.memberState(auth.token)))
  assert.doesNotMatch(JSON.stringify(account), /fictional-secret|verifier|access_token/)
  const other = session(cookie.replace(token,id()))
  account.sessions.push({...account.sessions[0],token:other.token})
  await bilt.restoreBilt(other,account)
  assert.equal(bilt.memberState(other.token).connected,false)
  now += 601000
  await bilt.restoreBilt(auth,account)
  assert.equal(bilt.memberState(auth.token).connected,false)
  bilt.sealBilt(auth,account)
  assert.equal(account.sessions[0].bilt,undefined)
})

test('active guests and former passwordless accounts keep their seats and preferences on signup', async () => {
  for (const username of ['guest~' + id(), 'legacy~' + id().slice(0, 24)]) {
    const {account: prior, token} = guestSession('guest~' + id(), 'Sam')
    prior.username = username
    assert.throws(() => accountStore({...signup, email:username}))
    let cookie
    setSession({setHeader: (_, value) => { cookie = value }}, true, prior, token)
    const auth = session(cookie)
    const meal = create({...plan, name:'Sam'}, prior.key)
    prior.meals = [meal.id]
    prior.hidden = [id()]
    prior.favorites = [{id:'gran'}]
    prior.sessions[0].bilt = 'private'
    updateProfile(prior, {name:'Sam', budget:50, diet:'vegan', defaultArea:'Tribeca'})
    const {account} = await signIn(signup)
    const fresh = structuredClone(account)
    assert.throws(() => upgradeAccount(account, prior, session(cookie.replace(token, id()))))
    assert.deepEqual(account, fresh)
    upgradeAccount(account, prior, auth)
    assert.equal(account.profile.name, 'Sam')
    assert.equal(account.profile.budget, 50)
    assert.equal(account.profile.diet, 'vegan')
    assert.equal(account.profile.defaultArea, 'Tribeca')
    assert.deepEqual(account.hidden, prior.hidden)
    assert.deepEqual(account.favorites, prior.favorites)
    assert.deepEqual(account.sessions, fresh.sessions)
    const login = await signIn({...signup, action:'signin'}, account)
    const view = await dashboard(login.account, async mid => mid === meal.id ? {data:meal} : null)
    assert.equal(view.meals[0].host, true)
    assert.equal(view.meals[0].id, meal.id)
    prior.sessions[0].until = 0
    assert.throws(() => upgradeAccount(fresh, prior, auth))
  }
})

test('only email credentials are accepted and the email stays out of diner profiles', async () => {
  const x = { action:'signup', email:'   Ava+neighborhood@Example.COM ', password:id() }
  const {account} = await signIn(x)
  assert.match(account.profile.name,/^Diner [A-F0-9]{4}$/)
  assert.doesNotMatch(JSON.stringify(account), /ava\+|example\.com/i)
  assert.equal(accountStore(x), accountStore({...x,email:'ava+neighborhood@example.com'}))
  assert.notEqual(accountStore(x), accountStore({...x,email:'ava@example.com'}))
  for (const email of [null,undefined,'someone','@example.com','a@.com','a@b','abc@@a.org','a b@example.com','a@domain-.com','a@domain.org\nX','a'.repeat(65)+'@example.com']) {
    for (const action of ['signin','signup']) assert.throws(()=>accountStore({...x,action,username:'Ava',email}), /email/)
  }
  await assert.rejects(signIn({...x,action:'signin',email:'different@example.org'},account),/email and password/)
  await assert.rejects(signIn({...x,password:'short'}),/12/)
  const signed = await signIn({...x,email:x.email.trim().toLowerCase(),action:'signin'},account)
  assert.equal(signed.account.key,account.key)
})
