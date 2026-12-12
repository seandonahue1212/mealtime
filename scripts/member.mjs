import { randomBytes, createHash } from 'node:crypto'
const base = 'https://www.bilt.com/realms/BILT/protocol/openid-connect/'
const resource = 'https://mcp.bilt.com/mcp',
  client_id = 'hackathon-connector',
  redirect_uri = 'http://localhost:45454/callback'
const nonce = () => randomBytes(36).toString('base64url')
export function start() {
  const state = nonce(),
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
    if (/transaction/.test(name) && !/(detail|dispute|payment|pending|rent|mortgage)/.test(name))
      return 'history'
    if (/(dining|restaurant)/.test(name) && /availab/.test(name)) return 'availability'
    if (
      /^(search|find|list|get)_(restaurants|dining_restaurants|dining_locations|dining_venues|dining_search|restaurant_search|dining)$/.test(
        name,
      )
    )
      return 'search'
  }
}
export async function connect(code, code_verifier) {
  const r = await fetch(base + 'token', {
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
  let session,
    seq = 0,
    lastCalls = []
  async function rpc(method, params = {}, notify = false) {
    const body = { jsonrpc: '2.0', method, params, ...(notify ? {} : { id: ++seq }) }
    const result = await fetch(resource, {
      method: 'POST',
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(16000),
      headers: {
        Authorization: 'Bearer ' + access_token,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session ? { 'Mcp-Session-Id': session } : {}),
        ...(seq > 1 || notify ? { 'MCP-Protocol-Version': version } : {}),
      },
    })
    if (!result.ok)
      throw Error('Member MCP returned ' + result.status + '. Reconnect or continue without Bilt.')
    session = result.headers.get('mcp-session-id') || session
    if (notify) {
      await result.body?.cancel()
      return
    }
    function parse(msg) {
      if (msg.error || msg.result?.isError)
        throw Error('Bilt could not run that request. Check the tool fields and account access.')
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
  let version = '2025-06-18'
  const init = await rpc('initialize', {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: 'Mealtime', version: '1.0' },
  })
  version = init.protocolVersion
  await rpc('notifications/initialized', {}, true)
  let tools = [],
    cursor
  do {
    const page = await rpc('tools/list', cursor ? { cursor } : {})
    tools.push(...page.tools)
    cursor = page.nextCursor
  } while (cursor && tools.length < 500)
  tools = tools
    .filter((t) => purpose(t.name) && t.annotations?.readOnlyHint !== false)
    .map(({ name, inputSchema }) => ({ name, inputSchema, purpose: purpose(name) }))
  return {
    tools,
    until: Date.now() + Math.min(900, expires_in || 900) * 1000,
    async read(name, args) {
      if (!tools.some((t) => t.name === name)) throw Error('Read-only dining features only.')
      const now = Date.now()
      lastCalls = lastCalls.filter((t) => t > now - 60000)
      if (lastCalls.length >= 50) throw Error('Wait a minute before checking again.')
      lastCalls.push(now)
      const r = await rpc('tools/call', { name, arguments: args })
      return (
        r.structuredContent ??
        r.content
          .filter((c) => c.type === 'text')
          .map((c) => {
            try {
              return JSON.parse(c.text)
            } catch {
              return c.text
            }
          })
      )
    },
  }
}
