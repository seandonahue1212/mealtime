import { venues, check } from './meal.mjs'
const cache = new Map()
export async function inspectRule(pid) {
  const p = venues.find((v) => v.id === pid)
  check(p?.url, 'No published policy linked.')
  if (cache.has(pid) && Date.now() - cache.get(pid).at < 3600000) return cache.get(pid)
  const key = process.env.STRING_API_KEY
  const fallback = {
    at: Date.now(),
    live: false,
    rule: p.rule || 'Confirm details with the restaurant.',
    url: p.url,
  }
  cache.set(pid, fallback)
  try {
    const resp = await fetch(
      key ? 'https://browser.usestring.ai/v1/content' : 'https://request.usestring.ai/v1/fetch',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: 'Bearer ' + key } : {}),
        },
        body: JSON.stringify({ url: p.url, format: 'markdown', ...(!key ? { executeJS: true } : {}) }),
        signal: AbortSignal.timeout(19000),
      },
    )
    if (!resp.ok) throw Error('String ' + resp.status)
    let raw = await resp.text()
    try {
      const v = JSON.parse(raw)
      raw = v.data?.markdown || v.markdown || v.data || raw
    } catch {}
    const text = String(raw).replace(/[*_#]/g, '').replace(/\s+/g, ' ')
    const rules = {
      gran: [/\$95 per person/i, /recommended for parties of 6/i, /required for parties of 12/i],
      pep: [/entire table is required/i],
      white: [/parties of 6 or more/i, /\$2,500/i],
    }
    if (!rules[pid]?.every((r) => r.test(text))) throw Error('Policy needs review')
    const result = {
      ...fallback,
      live: true,
      engine: key ? 'String Browser' : 'String Web Access · JS rendering',
      evidence: rules[pid].map((r) => text.match(r)[0]),
    }
    cache.set(pid, result)
    return result
  } catch (e) {
    fallback.reason = e.message.startsWith('String ') ? e.message : 'Policy needs review'
    return fallback
  }
}
