import { createHash, randomBytes } from 'node:crypto'
import { hash, check } from './meal.mjs'

export const callback = '/auth/whop/callback'
const nonce = () => randomBytes(32).toString('base64url')
export function whopConfig(env = process.env, cloud = false) {
  const client = env.WHOP_CLIENT_ID || env.WHOP_APP_ID
  if (!/^app_[a-zA-Z0-9]+$/.test(client || '')) return
  const origin = cloud ? 'https://mealtime-supper.netlify.app' : 'http://localhost:' + (env.PORT || 4130)
  const api = env.WHOP_ENV === 'production' ? 'https://api.whop.com' : 'https://sandbox-api.whop.com'
  return { client, api, redirect: origin + callback, secure: cloud }
}

// PKCE-only public client. A short-lived HTTP-only cookie binds this browser to the exchange.
// No Whop access, refresh or ID token is persisted.
export function begin(config) {
  const verifier = nonce(),
    state = nonce()
  const params = new URLSearchParams({
    client_id: config.client,
    redirect_uri: config.redirect,
    response_type: 'code',
    state,
    nonce: nonce(),
    scope: 'openid profile',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  return {
    url: config.api + '/oauth/authorize?' + params,
    cookie: flowCookie(config, state + '.' + verifier),
  }
}
export function flowCookie(config, value = '') {
  return (
    'mealWhop=' +
    value +
    '; Path=' +
    callback +
    '; HttpOnly; SameSite=Lax; Max-Age=' +
    (value ? 600 : 0) +
    (config.secure ? '; Secure' : '')
  )
}
export async function identify(config, params, cookie = '', send = fetch) {
  const flow = cookie.match(/(?:^|; *)mealWhop=([\w-]{43})\.([\w-]{43})(?:;|$)/)
  const code = params.get('code')
  check(flow && params.get('state') === flow[1] && code && !params.has('error'))
  const request = async (path, init) => {
    const r = await send(config.api + '/oauth/' + path, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    check(r.ok)
    return r.json()
  }
  const { access_token } = await request('token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: config.client,
      redirect_uri: config.redirect,
      code,
      code_verifier: flow[2],
    }),
  })
  check(typeof access_token === 'string' && access_token)
  const user = await request('userinfo', { headers: { Authorization: 'Bearer ' + access_token } })
  check(/^user_[a-zA-Z0-9_-]{1,128}$/.test(user.sub || ''))
  // Separate from the password namespace, even if a display name is already taken.
  return {
    username: 'whop~' + hash(config.api + '/' + user.sub).slice(0, 24),
    name: (
      String(user.name || user.preferred_username || '')
        .trim()
        .split(/\s+/)[0] || 'Diner'
    ).slice(0, 22),
  }
}
