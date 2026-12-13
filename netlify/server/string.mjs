import { countString, classify } from './string-usage.mjs'
import { load } from 'cheerio'
import { AsyncLocalStorage } from 'node:async_hooks'
import { extractTerms, pages, termsVersion } from './terms.mjs'
import { menuLocation, menuResults } from './menu-match.mjs'
import { branchMenus, publicPage, venuePage } from '../../web/menu-link.js'
import { normalize } from '../../web/nyc.js'
import { nycMenu } from './nyc-menus.mjs'
import { completeMenu, parseMenu, policyEvidence, savedMenu, seedTime, sources } from './menus.mjs'
import { htmlMenu, structuredMenu, foodPdf, policyText } from './menu-html.mjs'
import { restaurantMenu } from './menu-formats.mjs'
import { branchIdentity, branchText, policyLinks } from './policy-branch.mjs'
import { featuredKey } from '../../web/neighborhoods.js'
import { hiddenDinnerPanel, readDinnerPanel, readPolicyPanels } from './dinner-panel.mjs'
import { policyCache } from './policy-cache.mjs'
import { bookingPage, sameBookingPage } from './booking-names.mjs'
import { soloListing } from './opentable.mjs'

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
// Reservation policy verification has its own daily allowance.
const usage = new Map()
function takePolicyRequest(browser) {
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

// Count actual outbound menu attempts separately from browser previews,
// policy checks and location searches. No restaurant or account identifiers.
const menuAttempts = new AsyncLocalStorage()
async function request(endpoint, body, signal, policy = false) {
  const key = process.env.STRING_API_KEY?.trim()
  const browser = endpoint === 'content'
  if (Date.now() < (browser ? browserResumeAt : resumeAt)) throw Error('Paused')
  if (key && policy) takePolicyRequest(browser)
  const api = browser ? 'https://browser.usestring.ai/v1/' : 'https://request.usestring.ai/v1/'
  const counters = menuAttempts.getStore()
  if (counters) counters[endpoint === 'search' ? 'searchAttempts' : 'fetchAttempts']++
  const response = await fetch(api + endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(key && { Authorization: 'Bearer ' + key }) },
    body: JSON.stringify(body),
    signal,
  })
  countString(classify(endpoint,response))
  if (response.status === 429) await pause(response, browser)
  const headers = response.headers
  const status = headers.get(browser ? 'string-page-status' : 'x-status-code')
  const finalUrl = headers.get(browser ? 'string-page-url' : 'x-final-url')
  const reviewedListing = body.format === 'raw' && sameBookingPage(body.url, finalUrl)
  const validStatus = (code) =>
    code == null || (policy ? Number(code) === 200 : /^2\d\d$/.test(code))
  if (
    !response.ok ||
    !validStatus(status) ||
    headers.has('x-protocol-fallback-url') ||
    (body.format === 'raw' && finalUrl && !reviewedListing && (!publicPage(finalUrl) ||
      new URL(finalUrl).hostname.replace(/^www\./, '') !== new URL(body.url).hostname.replace(/^www\./, ''))) ||
    (policy && body.url && finalUrl && !reviewedListing && !samePage(finalUrl, body.url)) ||
    (policy && body.format === 'raw' && (!status || !finalUrl || !/^text\/html\b/i.test(headers.get('content-type')))) ||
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
  if (body.format === 'raw') return raw
  if (browser) return { data: policyText(raw), html:raw }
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

const unavailablePolicy = url => ({ status:'unavailable', url, mode:null, checkedAt:null, evidence:[] })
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
      if (match.status !== 'unavailable')
        return { ...match, url, mode: 'restaurant', checkedAt: Date.now() }
    } else await response.body?.cancel()
  } catch {
    // No verification is safer than a stale match or an error payload.
  }
  return unavailablePolicy(url)
}

// Only a catalog ID selects a policy. A meal's user-supplied URL never does.
// Coalesce simultaneous taps, preserving the time of the original read.
const checks = new Map()
const policies = policyCache()
export const cachedPolicy = policies.current
export const lastPolicyChange = policies.lastChange
export const syncPolicies = policies.sync
export async function checkPolicy(place) {
  const policy = sources.get(place?.id)?.policy
  if (!policy)
    return { status: 'unsupported', url: null, mode: null, checkedAt: null, evidence: [] }
  const mode = process.env.STRING_API_KEY?.trim() ? 'browser' : 'web-access'
  const id = place.id
  const cached = cachedPolicy(id).policy
  if (cached) return cached
  if (!checks.has(id)) {
    const check = readPolicy(policy, mode).then(async result => {
      await policies.record(id, result).catch(() => {})
      // A slow shared write must never extend the lifetime of a booking check.
      return cachedPolicy(id).policy ?? unavailablePolicy(policy.url)
    }).finally(() => checks.delete(id))
    checks.set(id, check)
  }
  return checks.get(id)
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
  const name = menuLocation(p.id)?.name || p.name
  // String's DuckDuckGo results provide direct URLs instead of expiring search links.
  const query = [name, address, suffix].join(' ')
  const { results } = await request('search', { query, engine: 'duckduckgo' }, signal)
  return menuResults(results || [], p, address, site)
}

// Prefer a concrete food menu to generic navigation or a drinks list.
// Follow only siblings on the same site, within the existing three-page budget.
function linkedMenus(markdown, base) {
  const links = new Map()
  for (const [, label, path] of markdown.matchAll(/\[([^\]\n]{1,75})\]\(([^\s)]+)\)/g)) {
    if (/^[?#]/.test(path) || !URL.canParse(path, base)) continue
    const name = label.toLowerCase().replace(/[*_]/g, '').trim()
      .replace(/^(?:(?:view|see|download|explore|our|the) )+/, '')
      .replace(/\s*\(?pdf\)?$/, '').trim()
    const food = /^(?:(?:seasonal|sample|spring|summer|fall|winter|daily) )?(?:tasting|chef['’]s (?:tasting|menu)|omakase|prix[ -]fixe|set|[àa] la carte|all[ -]day|breakfast|dinner|lunch|brunch|food)(?: menus?)?$/
    const score = food.test(name) ? 3 : /^(?:seasonal |sample )?menus?$/.test(name) ? 2 :
      /^(?:drinks?|cocktails?|beverages?)(?: menus?)?$/.test(name) ? 1 : 0
    if (!score) continue
    const target = publicPage(new URL(path, base))
    if (target && !samePage(target, base) && new URL(target).origin === new URL(base).origin)
      links.set(target, Math.max(score, links.get(target) || 0))
  }
  return [...links.keys()].sort((a, b) => links.get(b) - links.get(a))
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
  return restaurantMenu(text, id)
}

async function customMenu(p, signal) {
  const tried = new Set()
  async function attempt(url, follow, verify) {
    if (tried.has(url) || signal.aborted || tried.size >= 3) return { sections: [] }
    tried.add(url)
    const text = await page(url, signal).catch(() => '')
    const verified = !verify || verify(text)
    const sections = verified ? readMenu(text, p.id) : []
    if (sections.length) return { sections, source: url }
    // A directory can link to another restaurant on its own domain.
    if (!follow) return { sections }
    const links = linkedMenus(text, url)
    for (const linked of links) {
      if (signal.aborted || tried.size >= 3) break
      if (tried.has(linked)) continue
      tried.add(linked)
      const menu = await page(linked, signal).catch(() => '')
      if (verify && !verify(menu)) continue
      const items = readMenu(menu, p.id)
      if (items.length) return { sections: items, source: linked }
    }
    return { sections, source: links[0] }
  }
  const saved = nycMenu(p)
  const reviewed = branchMenus.get(p.id) || (saved && !saved.shared && saved.source)
  const site = reviewed || venuePage(p.book)
  let source
  if (site) {
    const result = await attempt(site, !reviewed || branchMenus.has(p.id))
    if (result.sections.length) return result
    source = result.source || reviewed
    if (reviewed) return { sections: [], source }
  }
  for (const suffix of ['menu', 'official website']) {
    const candidates = await searchMenus(p, site, suffix, signal).catch(() => [])
    for (const { url, official, branch, verify } of candidates) {
      if (!branch && !verify) {
        source ||= url
        continue
      }
      const result = await attempt(url, official, verify)
      if (result.sections.length) return official ? result : { ...result, external: true }
      if (official) source ||= result.source || url
    }
    if (source || site || signal.aborted || tried.size >= 3) break
  }
  return { sections: [], source: source || menuLocation(p.id)?.url }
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
    const hasPrices = rows => rows.some(s => s.items.some(item => item.price))
    if (!sections.some(s => s.perPerson) && !hasPrices(sections) && hasPrices(previous.sections))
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
        (s.perPerson === undefined || (typeof s.perPerson === 'string' && /^\$\d{1,4}(?:\.\d{2})?$/.test(s.perPerson))) &&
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
  const stats = { shortlists:0, previews:0, foreground:0, hits:0, joined:0, deferred:0, loads:0, fetchAttempts:0, searchAttempts:0 }
  let lastReport = now()
  async function refresh(p, key, entry, preview) {
    function useSaved(saved) {
      if (
        usableMenu(saved) &&
        (saved.sections.length || !entry.menu.sections.length) &&
        saved.updatedAt <= now() &&
        saved.updatedAt > (entry.menu.updatedAt || 0)
      ) {
        entry.menu = completeMenu(p.id, saved)
        entry.until = saved.updatedAt + (saved.sections.length ? 12 * hour : 60000)
        entry.previewMiss = false
      }
      return entry.until > now()
    }
    if (store && !store.acquire && !entry.checked) {
      useSaved(await store.read(key).catch(() => null))
      entry.checked = true
    }
    const time = now()
    if (entry.until > time || (time < resumeAt && !sources.get(p.id)?.featured)) return entry.menu
    let publish
    if (store?.acquire) {
      publish = await store.acquire(key, preview, now, useSaved).catch(() => null)
      if (!publish) {
        if (entry.until > now()) stats.hits++
        else stats.deferred++
        return entry.menu
      }
    }
    stats.loads++
    const result = await menuAttempts.run(stats, async () => load(p, entry.menu)).catch(() => entry.menu)
    const menu = completeMenu(p.id, result)
    const available = menu.sections.length || menu.source
    const changed = available && menu.updatedAt > (entry.menu.updatedAt || 0)
    const saveLink = !preview && entry.previewMiss && menu.source && !menu.sections.length
    // A preview miss only throttles other previews. Persisting it would
    // suppress the first explicit request on a different server instance.
    const miss = preview && !menu.sections.length
    const until = now() + (!menu.sections.length ? 60000 : changed ? 12 * hour : hour / 2)
    if (publish) {
      const saved = miss ? null : available ? menu : entry.menu
      const written = await publish(saved, changed && !miss ? 0 : until, miss).catch(() => false)
      // An expired owner cannot populate the local cache with a stale result either.
      if (!written) return entry.menu
    } else if (store && !miss && (changed || saveLink)) await store.write(key, menu).catch(() => {})
    entry.previewMiss = miss
    entry.until = until
    if (available) entry.menu = menu
    return entry.menu
  }

  async function menuFor(p, preview = false) {
    if (store?.acquire && now() - lastReport >= 60000) {
      console.info('menu-usage', JSON.stringify(stats))
      for (const k of Object.keys(stats)) stats[k] = 0
      lastReport = now()
    }
    stats[preview ? 'previews' : 'foreground']++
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
    if (entry.pending) {
      stats.joined++
      if (preview || !entry.previewing) return entry.pending
      await entry.pending
      if (entry.pending) return entry.pending
    }
    if (!preview && entry.previewMiss) entry.until = 0
    if (entry.until > now()) {
      stats.hits++
      return entry.menu
    }
    entry.previewing = preview
    entry.pending = refresh(p, key, entry, preview).finally(() => {
      delete entry.pending
    })
    return entry.pending
  }
  menuFor.stats = () => ({ ...stats })
  // Count a persisted transition from no choices to a non-empty shortlist.
  menuFor.recordShortlist = () => { stats.shortlists++; countString('shortlist') }
  return menuFor
}

// The directory supplies canonical city labels and normalized restaurant names.
export async function listingSearch(label, signal, nearby = false, name = '') {
  const query = name
    ? 'site:opentable.com/r/ ' + name + ' restaurant ' + (label || 'USA')
    : nearby
    ? 'site:opentable.com/r/ "Book now at" near ' + label
    : 'site:opentable.com/r/ restaurants ' + label.replace(',', '') + ' reservations'
  return (await request('search', {query, engine:'duckduckgo'}, signal)).results
}
export async function publicRestaurantSearch(label, signal, name = '') {
  const query = name
    ? name + ' restaurant ' + (label || 'USA') + ' official website menu'
    : 'restaurants in ' + label + ' official website dinner menu'
  return (await request('search', {query, engine:'duckduckgo'}, signal)).results
}
export const availabilityPage = (url, signal) => request('fetch', { url, format:'raw', executeJS:true }, signal)
export const listingPage = (url, signal) => request('fetch', { url, format:'raw', executeJS:false }, signal)

// Keep headings and paragraphs distinct. In particular, an inline <strong>
// around a number or <br> within a deposit policy does not start a new rule.
function policyBlocks(html) {
  const $ = load(html)
  // Webflow uses nav elements for FAQ disclosure answers too. Preserve
  // only paragraphs paired with an adjacent, visible question.
  $('nav.w-dropdown-list').each((_, node) => {
    const question = $(node).prev('.w-dropdown-toggle').text().trim()
    if (question.endsWith('?') && !$(node).closest('form,[hidden],[aria-hidden=true]').length)
      $(node).replaceWith($(node).find('p'))
  })
  // A closed public contact dialog can direct large parties to call.
  // Never import hidden pricing, exclusions, form fields or phone numbers.
  const callNotices = []
  $('.modal[aria-hidden=true] .modal-body p').each((_, p) => {
    if ($(p).closest('form,[hidden]').length || !$(p).find('a[href^="tel:"]').length) return
    const notice = $(p)
      .text()
      .match(/^\s*\(?((?:parties|groups) of \d+(?:\+| or more),? please call) [\d() .+-]+\s*$/i)
    if (notice) callNotices.push({ text: notice[1] })
  })
  // Keep static policy paragraphs printed on a booking form, never its
  // controls, values or submitted data. FAQ answers must also be published
  // in the page's structured data and match a visible question.
  $(
    'style,nav,footer,template,svg,noscript,iframe,[hidden],input,select,textarea,[contenteditable],form button',
  ).remove()
  $('form').each((_, form) => {
    const paragraphs = $(form)
      .find('p')
      .filter((_, el) =>
        /\b(?:parties|groups|reservations) (?:of |for |larger than |over )?\d+/.test(
          $(el).text().toLowerCase(),
        ),
      )
    $(form).replaceWith(paragraphs)
  })
  const published = []
  $('script[type="application/ld+json"]').each((_, script) => {
    let faq
    try {
      faq = JSON.parse($(script).text())
    } catch {
      return
    }
    if (faq?.['@type'] !== 'FAQPage' || !Array.isArray(faq.mainEntity)) return
    for (const item of faq.mainEntity.slice(0, 40)) {
      const text = item?.acceptedAnswer?.text
      if (
        typeof text !== 'string' ||
        text.length > 3500 ||
        typeof item.name !== 'string' ||
        !/\breservations?\b/i.test(item.name)
      )
        continue
      const answer = load(text)
      answer('script,style,form,iframe,[hidden],[aria-hidden="true"]').remove()
      answer('br,p').after(' ')
      published.push({
        question: item.name.trim(),
        answer: answer('body').text().replace(/\s+/g, ' ').trim(),
      })
    }
  })
  // Some FAQs server-render the complete question and answer pair. Only
  // accept a unique, bidirectional ARIA association on a public disclosure.
  const regions = new Map()
  $('[role=region][aria-labelledby][id]').each((_, node) => {
    const id = node.attribs.id
    regions.set(id, regions.has(id) ? null : node)
  })
  $('button[aria-controls][id]').each((_, button) => {
    const panel = regions.get(button.attribs['aria-controls'])
    if (
      !panel ||
      panel.attribs['aria-labelledby'] !== button.attribs.id ||
      $(button).closest('form,[aria-hidden=true]').length ||
      !$(button).text().trim().endsWith('?')
    )
      return
    if (!$(panel).text().trim()) return
    $(panel).removeAttr('aria-hidden')
    $(button).removeAttr('aria-expanded')
  })
  $('script,head,[aria-hidden="true"],.w-tab-pane:not(.w--tab-active)').remove()
  const blocks = []
  let length = 0,
    pending = ''
  function flush(level) {
    const text = pending
      .replace(/[\u200b-\u200d]/g, ' ')
      .replace(/[^\S\u2028]+/g, ' ')
      .trim()
    pending = ''
    if (text) blocks.push({ text, level })
  }
  const stack = $('body').contents().toArray().reverse()
  while (stack.length && length < 180000) {
    const node = stack.pop()
    if (!node) {
      flush()
      continue
    }
    if (node.type === 'text') {
      pending += node.data
      length += node.data.length
      continue
    }
    if (node.type !== 'tag') continue
    if (
      node.name === 'button' &&
      (node.attribs['aria-expanded'] === 'false' ||
        (node.attribs.role === 'tab' && node.attribs['aria-selected'] === 'false')) &&
      node.attribs['aria-controls']
    ) {
      flush()
      const text = $(node).text().trim()
      if (
        text.endsWith('?') ||
        /\b(?:large parties|group dining|group reservations|minimum spend)\b/i.test(text)
      ) {
        length += text.length
        blocks.push({ text, level: 6, collapsed: true })
        continue
      }
    }
    if (
      /^h[1-6]$|^(?:p|li|dt|dd|summary|blockquote|tr)$/.test(node.name) &&
      !$(node).find('p,li,div,h1,h2,h3,h4,h5,h6').length
    ) {
      flush()
      $(node).find('td,th').after(' ')
      $(node).find('br').replaceWith('\u2028')
      pending = $(node).text()
      length += pending.length
      flush(/^h/.test(node.name) ? +node.name[1] : undefined)
      continue
    }
    if (/^(?:br|div|section|article|aside|address|header|main|li|ul|ol|table)$/.test(node.name)) {
      flush()
      stack.push(null)
    }
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i])
  }
  flush()
  for (const { question, answer } of published) {
    if (blocks.some((b) => b.text === question) && !blocks.some((b) => b.text === answer))
      blocks.push({ text: question, level: 1 }, { text: answer })
  }
  if (callNotices.length) blocks.push({ text: 'Reservations', level: 1 }, ...callNotices)
  return blocks
}

export function termsFromHtml(html, url) {
  return extractTerms(policyBlocks(html), url)
}

// Only the branch's own single-location reservation form can establish
// that it takes requests for one. A separate inventory read must still
// verify the exact party, time and payment requirements before booking.
function acceptsSolo($, place) {
  const form = $('form.reservations-form')
  if (form.length !== 1) return false
  const locations = form.find('option[data-reservation-id]')
  if (locations.length !== 1 || locations.attr('data-reservation-service') !== 'opentable' ||
      !/^\d+$/.test(locations.attr('data-reservation-id')) ||
      normalize(locations.text().split('|')[0]) !== normalize(place.name)) return false
  const solo = form.find('select[name=seats] option[value="1"]')
  return solo.length === 1 && /^1 (person|guest|diner)$/i.test(solo.text().trim()) &&
    !solo.add(locations).closest('[disabled],[hidden],[aria-disabled=true],template').length
}

// Each lookup gets at most two searches, four document reads and a single
// interactive String Browser session. Reuse only results for the same street.
const termsReads = new Map()
async function readBranch(place, known, signal, booking) {
  const branch = branchIdentity(place)
  if (!known && !branch) return
  let targets = known ? [{ url: known }] : []
  const searches = known ? [] : ['restaurant reservations', 'official website FAQ']
  async function search() {
    const query = [branch.name, branch.address, searches.shift()].join(' ')
    const response = await request('search', { query, engine: 'duckduckgo' }, signal, true).catch(() => null)
    if (response) targets.push(...branch.candidates(response.results))
  }
  const sources = [],
    rules = [],
    seen = new Set()
  // The listing is an independent, branch-specific booking form. Keep the
  // restaurant's own policy search and any explicit or incomplete terms.
  const form = booking && request('fetch', {url:booking, format:'raw', executeJS:true}, AbortSignal.timeout(18000), true)
    .then(html => soloListing(load(html), place, booking))
    .then(excerpt => excerpt && {url:booking, mode:'web-access', checkedAt:Date.now(), excerpt})
    .catch(() => undefined)
  let reads = booking ? 1 : 0,
    interactive = false,
    partial = false
  async function read(target, child = false) {
    if (signal.aborted || reads >= 4 || !venuePage(target.url)) return
    const url = target.url
    reads++
    const mode = child ? 'web-access' : 'browser'
    const html = await (
      child
        ? request('fetch', { url, format: 'raw', executeJS: false }, signal, true)
        : request('content', { url, format: 'html', timeout: '8s' }, signal, true).then((r) => r.html)
    ).catch(() => null)
    if (!html) return
    const $ = load(html)
    // The reviewed policy registry already selects the dedicated source.
    const links = Object.hasOwn(pages, place.id) ? [] : policyLinks($, url)
    const solo = !child && acceptsSolo($, place) // branchText removes forms
    const blocks = policyBlocks(html)
    const body = blocks.map((b) => b.text).join('\n')
    if (
      !body ||
      /access denied|just a moment|verify (?:you are|you're) human|page not found|enable javascript to (?:continue|run)|checking your browser/i.test(
        body,
      )
    )
      return
    if (!known || child) {
      if (!branch?.matches(target, branchText($), $('title').text())) return
    }
    const questions = blocks.filter(
      (b) => b.collapsed && /\b(?:parties|groups?|guests?|minimum spend|prix fixe)\b/i.test(b.text),
    )
    if (
      !interactive &&
      url !== pages.pep &&
      questions.length &&
      !signal.aborted &&
      Date.now() >= browserResumeAt
    ) {
      interactive = true
      try {
        takePolicyRequest(true)
        const answers = await readPolicyPanels(
          url,
          questions.map((q) => q.text),
          signal,
        )
        for (const { label, answer } of answers || []) {
          const question = questions.find((b) => b.text === label)
          if (!question) continue
          question.collapsed = false
          blocks.splice(blocks.indexOf(question) + 1, 0, { text: answer, interactive: true })
        }
      } catch {
        /* unopened material panels remain unresolved */
      }
    }
    const facts = extractTerms(blocks, url)
    const excerpt = blocks.find((b) =>
      /reservations?|part(?:y|ies)|group dining|polic(?:y|ies)|FAQ|corkage|walk[ -]?ins?/i.test(b.text),
    )?.text
    sources.push({ url, mode, checkedAt: Date.now(), excerpt: (excerpt || body).slice(0, 200) })
    if (
      url === pages.pep &&
      !facts.some((r) => r.type === 'wholeTable' && r.service === 'dinner') &&
      hiddenDinnerPanel($) &&
      !signal.aborted &&
      Date.now() >= browserResumeAt
    ) {
      interactive = true
      try {
        takePolicyRequest(true)
        const panel = await readDinnerPanel(signal)
        if (panel)
          facts.push(
            ...termsFromHtml(panel, url)
              .filter((r) => r.type === 'wholeTable' && r.service === 'dinner')
              .map((r) => ({ ...r, interactive: true })),
          )
      } catch {
        /* keep the static evidence */
      }
      if (!facts.some((r) => r.type === 'wholeTable' && r.service === 'dinner'))
        facts.push({ type: 'unresolved', service: 'dinner', url, excerpt: 'Dinner Prix-Fixe' })
    }
    rules.push(...facts)
    const explicit =
      /\b(?:no (?:minimum|deposit|set menu|party size limit)|(?:minimum spend|deposit) is not required|no restrictions)\b/i.test(
        body,
      )
    return {
      links,
      solo,
      relevant: !!(facts.some((r) => r.type !== 'closed') || explicit || Object.hasOwn(pages, place.id)),
      url,
    }
  }
  const unique = (target) => {
    const key = target.url.replace(/\/$/, '')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }
  let root
  // A plausible result is only a lead. If its page belongs to another street,
  // use the remaining search allowance instead of accepting the first hit.
  do {
    if (searches.length) await search()
    for (const target of targets) {
      if (!unique(target)) continue
      root = await read(target)
      if (root || reads >= 4 || signal.aborted) break
    }
  } while (!root && searches.length && reads < 4 && !signal.aborted)
  if (!root) {
    const source = await form
    if (!source) return
    return {version:termsVersion, mode:source.mode, checkedAt:source.checkedAt, sources:[source], soloForm:true,
      rules:[{type:'unresolved', from:2, url:source.url, excerpt:source.excerpt}]}
  }
  let relevant = root.relevant
  const sameSite = (t) =>
    new URL(t.url).hostname.replace(/^www\./, '') === new URL(root.url).hostname.replace(/^www\./, '')
  const siblings = targets
    .filter((t) => t.exact && t.topic && sameSite(t))
    .map((t) => ({ ...t, rank: t.topic }))
  const queue = [...root.links, ...siblings].filter(unique)
  // About/contact pages are a fallback, not mandatory evidence. Never
  // consume the last read on them while a policy page remains in the queue.
  while (queue.length && reads < 4 && !signal.aborted) {
    queue.sort((a, b) => b.rank - a.rank)
    const pending = queue.filter((t) => t.rank > 1).length
    if (!pending && relevant) break
    const batch = queue.splice(0, Math.min(4 - reads, pending || 1))
    const results = await Promise.all(batch.map((target) => read(target, true)))
    for (const [index, result] of results.entries()) {
      if (!result) partial ||= batch[index].rank > 1
      else {
        relevant ||= result.relevant
        queue.push(...result.links.filter(unique))
      }
    }
  }
  const incomplete = partial || queue.some((t) => t.rank > 1) || rules.length >= 40
  if (!relevant || incomplete) {
    // Missing group terms alone don't block a solo request. A failed policy
    // read, explicit rules and minimum-spend checks still apply to everyone.
    const source = !incomplete && !root.solo && await form
    if (source) sources.push(source)
    const scope = !incomplete && (root.solo || source) ? { from: 2 } : {}
    rules.unshift({ type: 'unresolved', ...scope, url: root.url, excerpt: sources[0].excerpt })
  }
  // A separate group policy may establish that an advertised package
  // actually replaces regular service. Reconcile only identical schedules.
  const reconciled = rules.filter(
    (r) =>
      !(
        r.type === 'unresolved' &&
        r.package &&
        rules.some(
          (other) =>
            other.type === 'each' &&
            other.package === r.package &&
            other.value === r.value &&
            other.from === r.from &&
            other.to === r.to &&
            other.service === r.service &&
            String(other.days) === String(r.days),
        )
      ),
  )
  return {
    version: termsVersion,
    rules: reconciled.slice(0, 40),
    ...(booking && sources.some(s => s.url === booking) && {soloForm:true}),
    checkedAt: sources[0].checkedAt,
    mode: 'browser',
    sources,
  }
}

export async function discoverTerms(p) {
  if (!process.env.STRING_API_KEY?.trim() || !p?.address || !p.name) return
  const known = Object.hasOwn(pages, p.id) ? pages[p.id] : branchMenus.get(p.id)
  const booking = bookingPage(p)
  const key = JSON.stringify([termsVersion, known || '', booking, p.name, p.address])
  const now = Date.now(),
    old = termsReads.get(key)
  if (old && old.until > now) return old.read
  const read = readBranch(p, known, AbortSignal.timeout(12500), booking).catch(() => undefined)
  if (termsReads.size >= 500) termsReads.delete(termsReads.keys().next().value)
  const entry = { read, until: now + 30000 }
  termsReads.set(key, entry)
  const facts = await read
  // A missed booking form can recover on the next check. Never keep a
  // transient missing-evidence result for the full group-policy cache period.
  if (facts && !(booking && !facts.soloForm && facts.rules.some(r => r.type === 'unresolved')))
    entry.until = now + (facts.rules.some((r) => ['unresolved', 'ambiguous'].includes(r.type)) ? 600000 : 12 * hour)
  return facts
}
