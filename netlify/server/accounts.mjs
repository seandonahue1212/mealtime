import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { check, hash, id, member, getView } from './meal.mjs'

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
  const defaultTime = x.defaultTime ?? 1170
  check(Number.isInteger(defaultTime) && defaultTime >= 0 && defaultTime < 1440, 'Check your start time.')
  return {
    name, budget, cuisine: field(x.cuisine, 45), diet: field(x.diet, 100),
    defaultArea: field(x.defaultArea, 60), defaultTime,
  }
}

// A cookie locates an account and proves possession of one independently revocable session.
export function session(cookie = '') {
  const match = cookie.match(/(?:^|; *)mealSession=([a-f0-9]{64})\.([a-f0-9]{40})(?:;|$)/)
  return match && { store: 'account-' + match[1], token: hash(match[2]) }
}
export function accountStore(x, auth) {
  if (x.action !== 'signup' && x.action !== 'signin') return auth?.store
  check(
    typeof x.username === 'string' && /^[a-zA-Z0-9_.-]{3,32}$/.test(x.username),
    'Use 3–32 letters, numbers, dots, underscores or hyphens for your username.',
  )
  return 'account-' + hash(x.username.toLowerCase())
}
export function authenticated(data, auth) {
  return data?.sessions.some((s) => s.token === auth?.token && s.until > Date.now())
}
export function publicProfile(account) {
  const { username, profile } = account
  return { username, ...profile }
}
export async function signIn(x, previous) {
  const signup = x.action === 'signup'
  check(
    typeof x.password === 'string' && x.password.length >= 12 && x.password.length <= 256,
    'Use a password with 12–256 characters.',
  )
  if (signup) check(!previous, 'That username is taken. Choose another or sign in.')
  const salt = previous?.salt ?? id()
  const digest = await derive(x.password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
  let account = previous
  if (signup) {
    account = {
      rev: 0,
      username: x.username,
      salt,
      digest: digest.toString('hex'),
      key: id(),
      profile: profile(x),
      sessions: [],
      meals: [],
    }
    if (validId(x.legacyKey) && Array.isArray(x.meals)) {
      account.legacyKey = x.legacyKey
      account.meals = [...new Set(x.meals.filter(validId))].slice(-60)
    }
  } else {
    check(
      previous && timingSafeEqual(digest, Buffer.from(previous.digest, 'hex')),
      'Check your username and password.',
    )
  }
  return issue(account)
}
export function whopSignIn(identity, previous) {
  check(identity.username.startsWith('whop~') && (!previous || previous.username === identity.username))
  return issue(previous ?? { rev: 0, username: identity.username, key: id(), profile: profile(identity), sessions: [], meals: [] })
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
  if (old && !member(meal, account.key) && (member(meal, old) || meal.pending[hash(old)]))
    return old
  return account.key
}
export async function dashboard(account, read) {
  const meals = []
  for (let i = 0; i < account.meals.length; i += 6) {
    const batch = await Promise.all(
      account.meals.slice(i, i + 6).map(async (mid) => {
        const meal = (await read(mid))?.data
        if (!meal || meal.demo) return
        const key = dinerKey(account, meal)
        if (!member(meal, key) && !meal.pending[hash(key)]) return
        const v = getView(meal, key)
        if (v.closed) return
        const { id, title, area, date, guests, host, waiting, pending } = v
        return {
          id,
          title,
          area,
          date,
          guests: guests ?? [],
          host,
          waiting,
          pending,
          time: v.booked?.time ?? v.open?.[0]?.time ?? meal.time,
          done: !!v.booked,
          ask: v.booked ? undefined : v.ask?.time,
          approvals: v.host && !v.booked ? v.requests.length : 0,
          reopened: !!v.reopened,
          declined: v.me?.declined,
          address: v.booked && v.places.find((p) => p.id === v.booked.pid)?.name,
        }
      }),
    )
    meals.push(...batch.filter(Boolean))
  }
  return { account: publicProfile(account), meals }
}
