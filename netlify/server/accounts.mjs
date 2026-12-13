import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { check, hash, id, hasReply, getView } from './meal.mjs'
import { bookingSummary } from '../../web/meal-location.js'
import { publicLinks } from '../../web/reservations.js'
import { mealSummary } from '../../web/meal-time.js'
import { bookingDiet } from '../../web/allergens.js'

const derive = promisify(scrypt)
const lifetime = 30 * 86400
const validId = (value) => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)

function profile(x) {
  const field = (s = '', max) => {
    check(typeof s === 'string' && s.trim().length <= max, 'Check your profile details.')
    return s.replace(/[\x00-\x1f]/g, ' ').trim()
  }
  const name = field(x.name, 22)
  check(name, 'Enter your first name.')
  const budget = x.budget ?? 0
  check(Number.isInteger(budget) && budget >= 0 && budget <= 100000, 'Check your budget.')
  const diet = field(x.diet, 500)
  const selected = bookingDiet(diet, x.bookingDiet)
  return {
    name, budget, cuisine: field(x.cuisine, 45), diet,
    ...(selected && {bookingDiet:selected}),
    defaultArea: field(x.defaultArea, 60),
  }
}

// A cookie locates an account and proves possession of one independently revocable session.
export function session(cookie = '') {
  const match = cookie.match(/(?:^|; *)mealSession=([a-f0-9]{64})\.([a-f0-9]{40})(?:;|$)/)
  if (!match) return null
  const auth = { store: 'account-' + match[1], token: hash(match[2]) }
  // Only the HttpOnly cookie contains the original high-entropy session secret.
  Object.defineProperty(auth, 'vaultKey', {value: Buffer.from(hash('bilt:v1:' + match[2]), 'hex')})
  return auth
}
// Keep email out of the client identifier, shared meals and browser storage.
function emailId(input) {
  const email = typeof input === 'string' ? input.trim() : ''
  const [local, domain] = email.split('@')
  check(email.length <= 254 && local.length <= 64 && !local.startsWith('.') &&
    !local.endsWith('.') && !local.includes('..') &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+$/i.test(email) &&
    domain.includes('.') && domain.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)),
    'Enter a valid email address.')
  return 'email:' + hash(email.toLowerCase())
}
export function accountStore(x, auth) {
  if (x.action==='guestJoin') return auth?.store || 'account-'+hash(x.guestName)
  if (!['signup','signin','linkEmail'].includes(x.action)) return auth?.store
  return 'account-' + hash(emailId(x.email))
}
export function oldAccountStore(username) {
  check(
    typeof username === 'string' && /^[a-zA-Z0-9_.-]{3,32}$/.test(username),
    'Enter your previous username.',
  )
  return 'account-' + hash(username.toLowerCase())
}
export function authenticated(data, auth) {
  return data?.sessions.some((s) => s.token === auth?.token && s.until > Date.now())
}
export function publicProfile(account) {
  const { defaultTime, ...settings } = account.profile
  return { username: account.username, ...settings,
    ...(account.digest && !account.emailLogin && !account.username.startsWith('email:') && {needsEmail:true}),
    ...(account.favorites?.length && {favorites:account.favorites.map(publicLinks)}) }
}
async function passwordDigest(password, salt) {
  check(
    typeof password === 'string' && password.length >= 12 && password.length <= 256,
    'Use a password with 12–256 characters.',
  )
  return derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
}
export async function verifyOldAccount(x, prior) {
  const digest = await passwordDigest(x.password,prior?.salt ?? id())
  check(prior?.digest && prior.username.toLowerCase() === x.oldUsername.toLowerCase() &&
    timingSafeEqual(digest, Buffer.from(prior.digest,'hex')), 'Check your previous username and password.')
}
export async function signIn(x, previous) {
  const username = emailId(x.email)
  const signup = x.action === 'signup'
  if (signup) check(!previous, 'That email is already in use. Sign in instead.')
  const salt = previous?.salt ?? id()
  const digest = await passwordDigest(x.password, salt)
  let account = previous
  if (signup) {
    account = {
      rev: 0,
      username,
      salt,
      digest: digest.toString('hex'),
      key: id(),
      profile: profile({ name: 'Diner ' + id().slice(0, 4).toUpperCase() }),
      sessions: [],
      meals: [],
    }
    if (validId(x.legacyKey) && Array.isArray(x.meals)) {
      account.legacyKey = x.legacyKey
      account.meals = [...new Set(x.meals.filter(validId))].slice(-60)
    }
  } else {
    check(
      previous?.digest && (previous.username === username || previous.emailLogin === accountStore(x)) &&
        timingSafeEqual(digest, Buffer.from(previous.digest, 'hex')),
      'Check your email and password.',
    )
  }
  return issue(account)
}
export function guestSession(username,name) {
  check(/^guest~[a-f0-9]{40}$/.test(username))
  return issue({username,key:id(),profile:profile({name}),meals:[],rev:0,sessions:[]})
}
// Only a current session can carry a guest or former passwordless identity into signup.
// Keep the diner key so existing seats and invitations survive the change of username.
export function upgradeAccount(account, prior, auth) {
  check(authenticated(prior, auth) && !prior.digest && prior.username.includes('~'),
    'Your session changed. Refresh before creating an account.')
  account.key = prior.key
  account.meals = prior.meals
  account.hidden = prior.hidden
  account.favorites = prior.favorites
  account.profile = { ...prior.profile }
}
function issue(account) {
  const token = id()
  account.sessions = account.sessions.filter((s) => s.until > Date.now()).slice(-9)
  account.sessions.push({ token: hash(token), until: Date.now() + lifetime * 1000 })
  return { account, token }
}
export function setSession(res, secure, account, token) {
  const value = token ? hash(account.username.toLowerCase()) + '.' + token : ''
  res.setHeader(
    'Set-Cookie',
    'mealSession=' +
      value +
      '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      (token ? lifetime : 0) +
      (secure ? '; Secure' : ''),
  )
}
export function updateProfile(account, x) {
  account.profile = profile(x)
}

// A former device key can only reopen its existing seats. New meals use the server key.
export function dinerKey(account, meal) {
  if (!account) return id()
  const old = account.legacyKey
  if (old && !hasReply(meal, account.key) && hasReply(meal, old))
    return old
  return account.key
}
export async function dashboard(account, read) {
  const meals = []
  const incoming=(await Promise.all([account.key,account.legacyKey].filter(Boolean).map(async key=>{
    const list=(await read('inbox-'+hash(key)))?.data?.invites
    return Array.isArray(list)?list:[]
  }))).flat()
  const all=[...new Set([...account.meals,...incoming.filter(mid=>!account.hidden?.includes(mid))])]
  for (let i = 0; i < all.length; i += 6) {
    const batch = await Promise.all(
      all.slice(i, i + 6).map(async (mid) => {
        const meal = (await read(mid))?.data
        if (!meal || meal.demo) return
        const key = dinerKey(account, meal)
        if (!hasReply(meal, key)) return
        if(meal.reinvited?.[hash(key)] && (meal.booked||meal.declines?.[hash(key)]) && !meal.members[hash(key)]) return
        const v = getView(meal, key)
        if (v.closed) return
        const { id, title, area, date, guests, host, pending } = v
        return {
          id,
          title,
          area,
          date,
          guests: guests ?? [],
          host,
          pending,
          ...(v.invited && {invited:true}),
          ...mealSummary(v),
          approvals: v.host && !v.booked ? v.requests.length : 0,
          reopened: !!v.reopened,
          declined: v.me?.declined,
          excluded: !!v.me?.excluded,
          version: v.version,
          needsReply: !!v.me?.needsReply,
          ...bookingSummary(v),
        }
      }),
    )
    meals.push(...batch.filter(Boolean))
  }
  return { account: publicProfile(account), meals }
}
