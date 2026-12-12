import { branchMenus, publicPage, venuePage } from '../../web/menu-link.js'
import { nycMenu } from './nyc-menus.mjs'
import { completeMenu, parseMenu, policyEvidence, savedMenu, seedTime, sources } from './menus.mjs'
import { htmlMenu, structuredMenu, foodPdf, policyText } from './menu-html.mjs'
import { featuredKey } from '../../web/neighborhoods.js'

export { publicPage }

async function readText(response, limit = 2500000) {
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > limit) throw Error('Page too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const hour = 3600000
let resumeAt = 0, browserResumeAt = 0
// Keep background menu refreshes from consuming the Browser request allowance.
// Per-process limits supplement provider quotas and reset on a cold start.
const usage = new Map()
function takeRequest(browser) {
  const day = Math.floor(Date.now() / (24 * hour))
  const previous = usage.get(browser)
  const count = previous?.day === day ? previous.count : 0
  if (count >= (browser ? 180 : 300)) throw Error('Daily request limit')
  usage.set(browser, {day, count: count + 1})
}
async function pause(response, browser) {
  const retry = response.headers.get('retry-after')
  const now = Date.now()
  let seconds = Number(retry) || (Date.parse(retry) - now) / 1000
  if (!(seconds > 0)) {
    const error = await readText(response, 16000)
      .then(JSON.parse)
      .catch(() => null)
    seconds = Number(error?.retry_after_seconds)
  }
  const delay = Number.isFinite(seconds) && seconds > 0 ? seconds : 900
  const until = now + Math.min(delay, 86400) * 1000
  if (browser) browserResumeAt = Math.max(browserResumeAt, until)
  else resumeAt = Math.max(resumeAt, until)
}

function samePage(finalUrl, url) {
  return publicPage(finalUrl)?.replace(/\/$/, '') === url.replace(/\/$/, '')
}

async function request(endpoint, body, signal, policy = false) {
  const key = process.env.STRING_API_KEY?.trim()
  const browser = endpoint === 'content'
  if (Date.now() < (browser ? browserResumeAt : resumeAt)) throw Error('Paused')
  if (key) takeRequest(browser)
  const api = browser ? 'https://browser.usestring.ai/v1/' : 'https://request.usestring.ai/v1/'
  const response = await fetch(api + endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) },
    body: JSON.stringify(body),
    signal,
  })
  if (response.status === 429) await pause(response, browser)
  const headers = response.headers
  const status = headers.get(browser ? 'string-page-status' : 'x-status-code')
  const finalUrl = headers.get(browser ? 'string-page-url' : 'x-final-url')
  const validStatus = (code) =>
    code == null || (policy ? Number(code) === 200 : /^2\d\d$/.test(code))
  if (
    !response.ok ||
    !validStatus(status) ||
    headers.has('x-protocol-fallback-url') ||
    (policy && finalUrl && !samePage(finalUrl, body.url)) ||
    (browser &&
      (!status ||
        !finalUrl ||
        headers.get('string-truncated') === 'true' ||
        headers.get('string-wait-timed-out') === 'true' ||
        !/^text\/html\b/i.test(headers.get('content-type'))))
  ) {
    if (!response.bodyUsed) await response.body?.cancel()
    throw Error('Unavailable')
  }
  const raw = await readText(response)
  if (browser) return { data: policyText(raw) }
  let result
  try {
    result = JSON.parse(raw)
  } catch {
    if (
      endpoint === 'fetch' &&
      /^text\/(markdown|plain)/i.test(response.headers.get('content-type'))
    )
      return { data: raw }
    throw Error('Unreadable response')
  }
  if (
    result.error ||
    !validStatus(result.statusCode) ||
    (policy && result.waitUntilTimedOut) ||
    (policy && result.finalUrl && !samePage(result.finalUrl, body.url))
  )
    throw Error('Unavailable')
  return result
}

async function page(url, signal, policy = false) {
  const result = await request(
    'fetch',
    { url, format: 'markdown', executeJS: true },
    signal,
    policy,
  )
  const text = result.data?.markdown ?? result.markdown ?? result.data
  if (typeof text !== 'string' || !text.trim()) throw Error('No menu text')
  if (policy && /<(?:html|script|style|template)\b/i.test(text)) throw Error('Expected Markdown')
  return text.slice(0, 300000)
}

async function readPolicy(policy, mode) {
  const { url } = policy
  const deadline = AbortSignal.timeout(17000)
  try {
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(12000)])
    const text =
      mode === 'browser'
        ? (await request('content', { url, format: 'html', timeout: '10s' }, signal, true)).data
        : await page(url, signal, true)
    const match = policyEvidence(policy, text)
    if (match.status !== 'unavailable') return { ...match, url, mode, checkedAt: Date.now() }
  } catch {
    // A quota pause, timeout or unreadable response still permits an official-site read.
  }
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
    })
    if (response.status === 200 && /^text\/html\b/i.test(response.headers.get('content-type'))) {
      const match = policyEvidence(policy, policyText(await readText(response)))
      if (match.status === 'verified')
        return { ...match, url, mode: 'restaurant', checkedAt: Date.now() }
    } else await response.body?.cancel()
  } catch {
    // No verification is safer than a stale match or an error payload.
  }
  return { status: 'unavailable', url, mode: null, checkedAt: null, evidence: [] }
}

// Only a catalog ID selects a policy. A meal's user-supplied URL never does.
// Coalesce simultaneous taps, preserving the time of the original read.
const checks = new Map()
export async function checkPolicy(place) {
  const policy = sources.get(place?.id)?.policy
  if (!policy)
    return { status: 'unsupported', url: null, mode: null, checkedAt: null, evidence: [] }
  const mode = process.env.STRING_API_KEY?.trim() ? 'browser' : 'web-access'
  const key = mode + ':' + policy.url
  const prior = checks.get(key)
  if (prior && prior.until > Date.now()) return prior.result
  const entry = { until: Infinity }
  entry.result = readPolicy(policy, mode).then((result) => {
    entry.until = Date.now() + (!result.checkedAt ? 15000 : result.mode === 'restaurant' ? 30000 : 5 * 60000)
    return result
  })
  checks.set(key, entry)
  return entry.result
}

// The only direct requests allowed here are fixed public restaurant URLs from
// the source registry. User links and search results always go through String.
async function featuredMenu(id, source, signal) {
  let html
  try {
    const result = await request(
      'fetch',
      { url: source.url, format: 'json', executeJS: false },
      AbortSignal.timeout(9000),
    )
    html = result.data?.html ?? result.data
    if (typeof html !== 'string' || !html.trim()) throw Error('No HTML')
  } catch {
    if (id === 'russ' || id === 'dante') return []
    const response = await fetch(source.url, { redirect: 'error', signal })
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return []
    html = await readText(response)
  }
  if (id === 'russ' || id === 'dante') {
    const url = foodPdf(html, id, source.url)
    if (!url) return []
    const text = await page(url, signal)
    if (/^%PDF/.test(text)) return []
    // Avoid mixing names and prices across adjacent columns or package deals.
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[\p{Lu}][\p{Lu} &'’,-]{2,55}\s+(?:\|\s*)?\$?\d{1,3}$/u.test(line))
    return parseMenu(lines.join('\n'), id)
  }
  const sections = htmlMenu(html, id)
  if (sections.length) return sections
  return parseMenu(await page(source.url, signal), id)
}

const normalize = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}|['’]/gu, '')
    .replace(/(\d+)(?:st|rd|th|nd)\b/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(
      /\b(street|avenue|west|east|road|boulevard|north|south)\b/g,
      (w) =>
        ({
          street: 'st',
          avenue: 'ave',
          west: 'w',
          east: 'e',
          road: 'rd',
          boulevard: 'blvd',
          north: 'n',
          south: 's',
        })[w],
    )
    .trim()
const contains = (text, value) => (' ' + normalize(text) + ' ').includes(' ' + value + ' ')

// Prefer the matching branch. A brand-wide menu or homepage is useful as
// a link, but never import another branch's prices from it.
function menuResults(results, name, area, site) {
  const brand = name.replaceAll(' ', '')
  const short = name.replace(/^the /, '').replace(/ (restaurant|cafe|bar)$/, '').replaceAll(' ', '')
  const knownHost = site && new URL(site).hostname
  const matches = []
  for (const r of results) {
    const url = venuePage(r.url)
    if (!url) continue
    const { hostname, pathname } = new URL(url)
    const domain = hostname.split('.').at(-2).replaceAll('-', '')
    const official =
      hostname === knownHost ||
      domain === brand ||
      (short.length >= 4 && [short, short + 'nyc', short + 'ny', short + 'newyork'].includes(domain))
    // A map pin may have only a street or city. It cannot establish a branch's prices.
    const branch = /^\d/.test(area) && contains([r.title, r.snippet, pathname].join(' '), area)
    if (!contains(r.title || '', name) && !(official && branch)) continue
    const menu = /menu|food|drinks/i.test(r.title + ' ' + pathname)
    if (!official && !(branch && menu)) continue
    if (!branch) {
      if (!/^\/(?:menus?|food|drinks|dinner|lunch|brunch)?\/?$/i.test(pathname)) continue
      const snippet = normalize([r.title, r.snippet].join(' '))
      if (/\b\d+ (?:\w+ ){0,5}(?:st|ave|rd|blvd|broadway)\b/.test(snippet)) continue
    }
    const score = (official ? 4 : 0) + (branch ? 2 : 0) + (menu ? 1 : 0)
    matches.push({ url, official, branch, score })
  }
  return matches.sort((a, b) => b.score - a.score)
}

async function searchMenus(p, site, suffix, signal) {
  // Older meal suggestions include the public pin after the street label.
  const address = p.address
    ?.replace(/\s*\([-\d.]+,\s*[-\d.]+\)$/, '')
    .replace(/^Near /i, '')
    .trim()
  if (
    !p.name ||
    !address ||
    address === 'Nearby' ||
    /@|https?:|\d{7}/i.test(p.name + ' ' + address)
  )
    return []
  const area = normalize(address.split(',')[0])
  const name = normalize(p.name)
  if (!name || !area) return []
  // String's DuckDuckGo results provide direct URLs instead of expiring search links.
  const query = [p.name, address, suffix].join(' ')
  const { results } = await request('search', { query, engine: 'duckduckgo' }, signal)
  return menuResults(results || [], name, area, site)
}

// Follow one same-site menu link. All attempts share one deadline.
function linkedMenu(markdown, base) {
  for (const [, path] of markdown.matchAll(
    /\[(?:view |see |our )?(?:(?:dinner|lunch|brunch|food|drinks?|cocktails?)(?: menus?)?|menus?)\]\(([^\s)]+)\)/gi,
  )) {
    if (!URL.canParse(path, base)) continue
    const target = publicPage(new URL(path, base))
    if (target && target !== base && new URL(target).origin === new URL(base).origin) return target
  }
}

function readMenu(text, id) {
  if (!text || text.startsWith('%PDF')) return []
  if (/^\s*(?:<!doctype html|<html|<script)/i.test(text)) return htmlMenu(text, id)
  const schemas = text.split(/\r?\n/).filter(line =>
    /^\s*\{/.test(line) && /"@type"\s*:\s*"Menu"/.test(line))
  if (schemas.length) {
    const sections = structuredMenu(schemas)
    if (sections.length) return sections
  }
  return parseMenu(text, id)
}

async function customMenu(p, signal) {
  const tried = new Set()
  async function attempt(url, follow) {
    if (tried.has(url) || signal.aborted || tried.size >= 3) return { sections: [] }
    tried.add(url)
    const text = await page(url, signal).catch(() => '')
    const sections = readMenu(text, p.id)
    if (sections.length) return { sections, source: url }
    // A directory can link to another restaurant on its own domain.
    // Reviewed menu URLs already point at the selected venue.
    if (!follow) return { sections }
    const linked = linkedMenu(text, url)
    if (!linked || tried.has(linked) || tried.size >= 3) return { sections, source: linked }
    tried.add(linked)
    const menu = await page(linked, signal).catch(() => '')
    return { sections: readMenu(menu, p.id), source: linked }
  }
  const reviewed = branchMenus.get(p.id)
  const site = reviewed || venuePage(p.book)
  let source
  if (site) {
    const result = await attempt(site, !reviewed)
    if (result.sections.length) return result
    source = result.source || reviewed
    if (reviewed) return { sections: [], source }
  }
  for (const suffix of ['menu', 'official website']) {
    const candidates = await searchMenus(p, site, suffix, signal).catch(() => [])
    for (const { url, official, branch } of candidates) {
      if (!branch) {
        source ||= url
        continue
      }
      const result = await attempt(url, official)
      if (result.sections.length) return official ? result : { ...result, external: true }
      if (official) source ||= result.source || url
    }
    if (source || site || signal.aborted || tried.size >= 3) break
  }
  return { sections: [], source }
}

async function fetchMenu(p, previous) {
  const source = sources.get(p.id)
  const signal = AbortSignal.timeout(source ? 17000 : 7500)
  if (!source || source.featured) {
    const result = source
      ? { sections: await featuredMenu(p.id, source, signal) }
      : await customMenu(p, signal)
    const { sections } = result
    if (!sections.length && !previous.sections.length && result.source)
      return { ...previous, source: result.source, updatedAt: Date.now() }
    const count = (rows) => rows.reduce((sum, section) => sum + section.items.length, 0)
    if (!sections.length || (source && count(sections) < Math.min(5, count(previous.sections))))
      return previous
    if (
      p.id?.startsWith('nyc-') &&
      previous.sections.length &&
      count(sections) < count(previous.sections)
    )
      return previous
    return {
      sections,
      ...(result.source && { source: result.source }),
      ...(result.external && { external: true }),
      policyCheckedAt: previous.policyCheckedAt,
      updatedAt: Date.now(),
    }
  }
  const url = source.url
  const pages = [url]
  if (source.drinks) pages.push(source.drinks)
  const policy = source.policy
  if (policy && policy.url !== url) pages.push(policy.url)
  const results = await Promise.allSettled(pages.map((u) => page(u, signal, u === policy?.url)))
  const menu = { ...previous }
  if (policy) {
    const text = results[pages.indexOf(policy.url)]?.value || ''
    menu.policyCheckedAt = policyEvidence(policy, text).status === 'verified' ? Date.now() : null
  }
  const parts = results
    .slice(0, source.drinks ? 2 : 1)
    .map((result) => (result.value ? parseMenu(result.value, p.id) : []))
  // A missing food or drinks page must not replace a complete menu with half of it.
  const sections = parts.flat()
  if (
    parts.every((part) => part.length) &&
    (p.id === 'gran' || sections.flatMap((s) => s.items).length >= 5)
  ) {
    menu.sections = sections
    menu.updatedAt = Date.now()
  }
  return menu
}

// One public menu per branch, even when different meals assign different IDs.
function cacheKey(p) {
  if (sources.has(p.id) || p.id?.startsWith('map:') || p.id?.startsWith('nyc-')) return p.id
  if (p.name && (p.address || publicPage(p.book)))
    return JSON.stringify([p.name, p.address, publicPage(p.book)])
  return p.id
}

// Ignore incomplete or incompatible cache records instead of sending malformed
// items to diners or letting an invalid timestamp prevent future refreshes.
function usableMenu(menu) {
  return (
    Number.isSafeInteger(menu?.updatedAt) &&
    Array.isArray(menu.sections) &&
    (menu.sections.length > 0 || !!menu.source) &&
    (menu.source === undefined || venuePage(menu.source) === menu.source) &&
    menu.sections.every(
      (s) =>
        typeof s?.title === 'string' &&
        Array.isArray(s.items) &&
        s.items.length > 0 &&
        s.items.every(
          (item) =>
            typeof item?.name === 'string' &&
            typeof item.price === 'string' &&
            typeof item.description === 'string',
        ),
    )
  )
}

export const stringPausedUntil = () => resumeAt
export const seedRefresh = seedTime + 7 * 24 * hour
export function menuService(load = fetchMenu, now = Date.now, store) {
  const cache = new Map()
  let remaining = 12,
    previews = 0,
    reset = 0

  async function refresh(p, key, entry, preview) {
    if (store && !entry.checked) {
      const saved = await store.read(key).catch(() => null)
      if (
        usableMenu(saved) &&
        (saved.sections.length || !entry.menu.sections.length) &&
        saved.updatedAt <= now() &&
        saved.updatedAt > (entry.menu.updatedAt || 0)
      ) {
        entry.menu = completeMenu(p.id, saved)
        entry.until = saved.updatedAt + 12 * hour
      }
      entry.checked = true
    }
    const time = now()
    if (entry.until > time || (time < resumeAt && !sources.get(p.id)?.featured)) return entry.menu
    if (time >= reset) {
      remaining = 12
      previews = 0
      reset = time + 60000
    }
    if (!sources.has(p.id)) {
      // The budget is shared by all visitors. Always leave room for actual taps.
      if (preview && (previews >= 4 || remaining <= 4)) return { deferred: true }
      if (remaining <= 0) return entry.menu
      if (preview) previews++
      remaining--
    }
    const menu = completeMenu(p.id, await load(p, entry.menu).catch(() => entry.menu))
    const available = menu.sections.length || menu.source
    const changed = available && menu.updatedAt > (entry.menu.updatedAt || 0)
    entry.until = now() + (changed ? 12 * hour : available ? hour / 2 : 60000)
    if (available) entry.menu = menu
    if (changed && store) await store.write(key, menu).catch(() => {})
    return entry.menu
  }

  return async function menuFor(p, preview = false) {
    const featured = featuredKey(p)
    if (featured) p = { id: featured }
    const key = cacheKey(p)
    let entry = cache.get(key)
    if (!entry) {
      if (cache.size >= 300) {
        const oldest = Array.from(cache.keys()).find(
          (k) => !sources.has(k) && !cache.get(k).pending,
        )
        if (oldest) cache.delete(oldest)
        else return nycMenu(p) || savedMenu(p.id)
      }
      const saved = nycMenu(p)
      entry = {
        menu: saved || savedMenu(p.id),
        until: store && (saved || sources.has(p.id)) ? seedRefresh : 0,
      }
      cache.set(key, entry)
    }
    if (entry.until > now()) return entry.menu
    if (!entry.pending) {
      entry.pending = refresh(p, key, entry, preview).finally(() => {
        delete entry.pending
      })
    }
    const menu = await entry.pending
    // A second diner may have tapped while a speculative cache read was pending.
    if (!preview && menu.deferred) return menuFor(p)
    return menu
  }
}
