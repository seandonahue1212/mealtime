import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { check, hash, id, hasReply, getView } from './meal.mjs'
import { bookingSummary } from '../../web/meal-location.js'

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
  return {
    name, budget, cuisine: field(x.cuisine, 45), diet: field(x.diet, 500),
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
export function accountStore(x, auth) {
  if (x.action==='guestJoin') return auth?.store || 'account-'+hash(x.guestName)
  if (x.action === 'redeemDevice') {
    check(typeof x.device === 'string' && /^whop~[a-f0-9]{24}\.[a-f0-9]{40}$/.test(x.device),
      'Enter the complete device code from your Whop profile.')
    return 'account-' + hash(x.device.split('.')[0])
  }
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
  const { defaultTime, ...settings } = account.profile
  return { username: account.username, ...settings, ...(account.favorites?.length && {favorites:account.favorites}) }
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
// Pair a second device without transferring Whop credentials, Bilt access or
// an existing session cookie. A conditional account save consumes the code.
export function deviceCode(account,auth) {
  check(account.username.startsWith('whop~') && authenticated(account,auth), 'Sign in with Whop first.')
  const code = account.username + '.' + id()
  account.pairing = {digest:hash(code), until:Date.now()+120000, issuer:auth.token}
  return code
}
export function redeemDevice(account, code) {
  const p = account?.pairing
  check(p && code.startsWith(account.username + '.') && account.username.startsWith('whop~') && p.until > Date.now() &&
    authenticated(account,{token:p.issuer}) && p.digest === hash(code), 'Code invalid or expired. Request another device code.')
  delete account.pairing
  return issue(account)
}
export function guestSession(username,name) {
  check(/^guest~[a-f0-9]{40}$/.test(username))
  return issue({username,key:id(),profile:profile({name}),meals:[],rev:0,sessions:[]})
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
          ...(v.invited && {invited:true}),
          time: v.booked?.time ?? v.open?.[0]?.time ?? meal.time,
          done: !!v.booked,
          ask: v.booked ? undefined : v.ask?.time,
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
