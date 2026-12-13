import { randomBytes, createHash } from 'node:crypto'
const base = 'https://www.bilt.com/realms/BILT/protocol/openid-connect/'
const resource = 'https://mcp.bilt.com/mcp',
  client_id = 'hackathon-connector',
  redirect_uri = 'http://localhost:45454/callback'
const nonce = () => randomBytes(36).toString('base64url')
// Never derive a redirect destination from a URL or port supplied in OAuth state.
const appOrigins = new Map([
  ['local.', 'http://localhost:4130'],
  ['local.4131.', 'http://localhost:4131'],
  // Keep callbacks from older installations bound to their original site.
  ['site.nyc.', 'https://mealtime-nyc.netlify.app'],
])
export function startForOrigin(origin) {
  for (const [prefix, target] of appOrigins) if (target === origin) return start(prefix)
  return start('manual.')
}
export function callbackOrigin(state) {
  const prefix = state.match(/^(.+\.)[\w-]{48}$/)?.[1]
  return appOrigins.get(prefix)
}
export function start(prefix = '') {
  const state = prefix + nonce(),
    verifier = nonce()
  return {
    state,
    verifier,
    url:
      base +
      'auth?' +
      new URLSearchParams({
        client_id,
        redirect_uri,
        state,
        response_type: 'code',
        scope: 'member:account:manage',
        resource,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }),
  }
}
export function purpose(name) {
  if (/^(get|list|search|find|check)_/.test(name)) {
    if (/^(get|list)_(offers|dining_offers|restaurant_offers|dining_rewards)$/.test(name))
      return 'offers'
    if (name === 'get_restaurant_by_name') return 'search'
    if (/transaction/.test(name) && !/(detail|dispute|payment|pending|rent|mortgage)/.test(name))
      return 'history'
    if (
      /(dining|restaurant|reservation|resy|opentable|sevenrooms)/.test(name) &&
      /availab|slots/.test(name)
    )
      return 'availability'
    if (
      /^(search|find|list|get)_(restaurants|dining_places|dining_partners|dining_restaurants|dining_locations|dining_venues|dining_search|restaurant_search|dining)$/.test(
        name,
      )
    )
      return 'search'
  }
}
const credentials = new WeakMap()
export const snapshot = member => credentials.get(member)?.()
export async function connect(code, code_verifier) {
  const r = await fetch(base + 'token', {
    signal: AbortSignal.timeout(12000),
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id,
      redirect_uri,
      resource,
      code_verifier,
      grant_type: 'authorization_code',
    }),
  })
  if (!r.ok) throw Error('Sign in again with Bilt.')
  const { access_token, expires_in } = await r.json()
  if (!access_token) throw Error('Missing member token')
  const until = Date.now() + Math.min(900, expires_in || 900) * 1000
  return resumeMember({ access_token, until })
}
export async function resumeMember(saved) {
  const { access_token, until } = saved
  if (!access_token || !(until > Date.now())) throw Error('Connect Bilt again.')
  let { session, seq = 0, version = '2025-06-18', tools, booking, lastCalls = [], retryAt = 0 } = saved
  function wait(delay = 60) {
    if (Number.isFinite(delay)) retryAt = Math.max(retryAt, Date.now() + Math.ceil(delay * 1000))
    const seconds = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))
    throw Object.assign(Error('Wait ' + seconds + ' seconds before checking Bilt again.'), { retryAt })
  }
  function retry(message, header) {
    const value = String(message).replaceAll('\\','').match(/retry_after_seconds["'\s:=]+(\d+(?:\.\d+)?)/i)?.[1]
    const seconds = Number(header || value) || (Date.parse(header) - Date.now()) / 1000
    wait(seconds > 0 ? seconds : 60)
  }
  async function rpc(method, params = {}, notify = false, signal) {
    const body = { jsonrpc: '2.0', method, params, ...(notify ? {} : { id: ++seq }) }
    const result = await fetch(resource, {
      method: 'POST',
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(16000)]) : AbortSignal.timeout(16000),
      headers: {
        Authorization: 'Bearer ' + access_token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session ? { 'Mcp-Session-Id': session } : {}),
        ...(seq > 1 || notify ? { 'MCP-Protocol-Version': version } : {}),
      },
    })
    if (result.status === 429) retry(await result.text(), result.headers.get('Retry-After'))
    if ([401, 403, 404].includes(result.status)) throw Error('Connect Bilt again.')
    if (!result.ok)
      throw Error('Member MCP returned ' + result.status + '. Reconnect or continue without Bilt.')
    session = result.headers.get('mcp-session-id') || session
    if (notify) {
      await result.body?.cancel()
      return
    }
    function parse(msg) {
      const detail = JSON.stringify(msg)
      if (/RATE_LIMITED/.test(detail)) retry(detail, result.headers.get('Retry-After'))
      if (params.name === 'get_bilt_card_transactions' && (msg.error || msg.result?.isError) &&
          /\bCARD_NOT_FOUND\b/.test(detail))
        throw Object.assign(Error('Bilt Card unavailable.'), { code:'CARD_NOT_FOUND' })
      if (msg.error || msg.result?.isError)
        throw Error(
          /ACCESS_NOT_ENABLED/.test(JSON.stringify(msg))
            ? 'Bilt has not enabled this account.'
            : 'Bilt could not run that request. Check the tool fields and account access.',
        )
      return msg.result
    }
    if (result.headers.get('content-type')?.includes('text/event-stream')) {
      let buf = '',
        decoder = new TextDecoder()
      for await (const bytes of result.body) {
        buf += decoder.decode(bytes, { stream: true })
        let lines = buf.split(/\r?\n/)
        buf = lines.pop()
        for (const line of lines)
          if (line.startsWith('data:')) {
            let msg = JSON.parse(line.slice(5))
            if (msg.id === body.id) return parse(msg)
          }
      }
      throw Error('No response from Bilt.')
    }
    return parse(await result.json())
  }
  if (!tools) {
    const init = await rpc('initialize', {
      protocolVersion: version,
      capabilities: {},
      clientInfo: { name: 'Mealtime', version: '1.0' },
    })
    version = init.protocolVersion
    await rpc('notifications/initialized', {}, true)
    let cursor
    tools = []
    do {
      const page = await rpc('tools/list', cursor ? { cursor } : {})
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor && tools.length < 500)
    booking = tools.find(
      (t) => t.name === 'make_reservation' && t.annotations?.readOnlyHint !== true,
    )
    tools = tools
      .filter((t) => purpose(t.name) && t.annotations?.readOnlyHint !== false)
      .map(({ name, inputSchema }) => ({ name, inputSchema, purpose: purpose(name) }))
  }
  async function call(name, args, signal) {
    signal?.throwIfAborted()
    if (Date.now() >= until) throw Error('Connect Bilt again.')
    const now = Date.now()
    if (retryAt > now) wait(0)
    lastCalls = lastCalls.filter((t) => t > now - 60000)
    if (lastCalls.length >= 50) wait((lastCalls[0] + 60000 - now) / 1000)
    lastCalls.push(now)
    const { method, params } = toolRequest(name, args)
    const r = await rpc(method, params, false, signal)
    return decodeToolResult(r)
  }
  const member = {
    tools,
    until,
    booking,
    get retryAt() { return retryAt > Date.now() ? retryAt : undefined },
    async read(name, args, signal) {
      if (!tools.some((t) => t.name === name)) throw Error('Read-only dining features only.')
      return call(name, args, signal)
    },
    // Kept separate from read() and never exposed as a general-purpose RPC.
    async reserve(args) {
      if (!booking) throw Error('Reservation access unavailable.')
      return call('make_reservation', args)
    },
  }
  credentials.set(member, () => ({ access_token, until, session, version, seq, tools, booking, lastCalls, retryAt }))
  return member
}

export function toolRequest(name, args) {
  return { method: 'tools/call', params: { name, arguments: args } }
}

// Only populate fields which a read-only tool actually advertises.
export function argsFor(tool, now, restaurant = '') {
  const spec = tool.inputSchema || {},
    args = {}
  const date = (days) => {
    const iso = new Date(now - days * 86400000).toISOString()
    return tool.name === 'get_bilt_card_transactions' ? iso : iso.slice(0, 10)
  }
  for (const [k, p] of Object.entries(spec.properties || {})) {
    const key = k.replaceAll('_', '').toLowerCase()
    if (
      restaurant &&
      ['query', 'searchquery', 'searchterm', 'restaurantname', 'name'].includes(key)
    )
      args[k] = restaurant
    else if (restaurant && key === 'locationname') args[k] = 'New York'
    else if (restaurant && key === 'resultlimit') args[k] = Math.min(p.maximum || 5, 5)
    else if (['startdate', 'fromdate', 'datefrom'].includes(key)) args[k] = date(90)
    else if (['enddate', 'todate', 'dateto'].includes(key)) args[k] = date(0)
    else if (['pagesize', 'limit', 'count'].includes(key))
      args[k] = Math.min(p.maximum || 50, tool.purpose === 'search' ? 12 : 50)
    else if (p.default != null) args[k] = p.default
    else if (tool.purpose === 'search') {
      if (
        ['city', 'location', 'locationquery', 'neighborhood'].includes(key) &&
        p.type === 'string'
      )
        args[k] = 'Tribeca, New York'
      if (['latitude', 'lat'].includes(key)) args[k] = 40.717
      if (['longitude', 'lng', 'lon'].includes(key)) args[k] = -74.007
      if (['query', 'searchquery', 'searchterm'].includes(key)) args[k] = 'Tribeca, New York'
    }
    if (p.enum && !p.enum.includes(args[k])) delete args[k]
  }
  if (restaurant && !Object.values(args).includes(restaurant)) return null
  if ((spec.required || []).some((k) => args[k] === undefined)) return null
  return args
}

// MCP permits structuredContent or JSON serialized in text blocks.
export function decodeToolResult(r) {
  if (!r || r.isError) throw Error('Bilt could not run that request.')
  return r.structuredContent ?? (r.content || [])
    .filter(c => c.type === 'text')
    .map(c => {
      try { return JSON.parse(c.text) } catch { return c.text }
    })
}
