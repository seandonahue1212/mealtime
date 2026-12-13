import { createHash } from 'node:crypto'
import { load } from 'cheerio/slim'
import rows from '../../web/us-cities.json' with { type: 'json' }
import { cityPlace } from '../../web/cities.js'
import { normalize, searchCity } from '../../web/nyc.js'
import { distance } from '../../web/area.js'
import { reviewedCuisine } from './nyc.mjs'
import {
  candidateSite,
  fullStreet,
  officialBranch,
  sameBranch,
  siteMatches,
  conflictingBranch,
  host,
} from './regional.mjs'
import { venuePage } from '../../web/menu-link.js'
import { publicLinks } from '../../web/reservations.js'
import { isDiningVenue } from '../../web/venue-filter.js'
import { structuredMenu } from './menu-html.mjs'
import { listing, urlFor } from './opentable.mjs'
import { listingSearch, listingPage, publicRestaurantSearch } from './string.mjs'

export { listing, urlFor }

const byId = new Map(rows.map((row) => [row[0], row]))
const labels = new Map(rows.map((row) => [(row[1] + ', ' + row[2]).toLowerCase(), row]))
export function cityForArea(area) {
  const row = labels.get(area?.toLowerCase())
  return row && cityPlace(row)
}
// Resolve a nationwide hit from the published address, never from a search
// snippet or device location. The branch parser still verifies the street.
function branchCity(address, text) {
  if (address?.addressLocality && address.addressRegion)
    return cityForArea(address.addressLocality + ', ' + address.addressRegion)
  const line = typeof address === 'string' && address.trim() ? address : text
  for (const match of line?.matchAll(/([\p{L}.'’-]+(?: +[\p{L}.'’-]+){0,5}),? +([A-Z]{2}),? +\d{5}\b/gu) || []) {
    const parts = match[1].split(/ +/)
    while (parts.length) {
      const city = cityForArea(parts.join(' ') + ', ' + match[2])
      if (city) return city
      parts.shift()
    }
  }
}
export const zoneForArea = (area) => cityForArea(area)?.timeZone
const field = (s, n) =>
  typeof s === 'string' ? s.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, n) : ''

export function parseListing(html, target, slug) {
  const $ = load(html)
  const schemas = $('script[type="application/ld+json"]')
    .toArray()
    .map((node) => $(node).text())
  for (const raw of schemas) {
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      continue
    }
    if (data?.['@type'] !== 'Restaurant') continue
    const city = target || branchCity(data.address)
    if (!city) continue
    const book = venuePage(data.url?.replace?.(/^http:/, 'https:'))
    const name = field(data.name, 60)
    const { streetAddress, addressLocality, addressRegion, addressCountry } = data.address || {}
    const street = field(streetAddress, 80),
      locality = field(addressLocality, 55)
    const lat = data.geo?.latitude,
      lon = data.geo?.longitude
    // Off-network restaurants may still match on Bilt. Require their
    // canonical listing, name, street, locality and a matching public site.
    const baseName = name.split(/\s+[-–]\s+/)[0]
    const site = book && siteMatches(baseName, book, city) ? book : undefined
    if (
      listing(data.acceptsReservations) !== slug &&
      !(data.acceptsReservations === false && listing(data['@id']) === slug && site)
    )
      continue
    if (
      !isDiningVenue(name, data.servesCuisine, data.description) ||
      /permanently closed|\bbakery\b/i.test(name) ||
      addressCountry !== 'US' ||
      addressRegion !== city.state ||
      !fullStreet(street) ||
      !locality ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 85 ||
      Math.abs(lon) > 180
    )
      continue
    const miles = distance(city, { lat, lon })
    if (miles > 12) continue
    const photos = []
      .concat(data.image || [])
      .flatMap((src) =>
        typeof src === 'string'
          ? src.match(/^https:\/\/resizer\.otstatic\.com\/v4\/photos\/(\d+-\d+)(?:\?|$)/)?.slice(1) || []
          : [],
      )
    const area = locality + ', ' + city.state
    const address = street + ', ' + area
    const id =
      'us-' +
      createHash('sha256')
        .update(urlFor(slug) + '|' + address)
        .digest('hex')
        .slice(0, 20)
    const kind = field([].concat(data.servesCuisine)[0], 35).split(',')[0] || 'Restaurant'
    // OpenTable's single-search API takes 1–20. A venue's own picker can
    // narrow that range. Off-network directory entries supply no limit.
    const sizes = $('#restaurantProfileDtpPartySizePicker option:not([disabled])').toArray()
      .map(node => Number($(node).attr('value'))).filter(n => Number.isInteger(n) && n > 0)
    const place = {
      id,
      name,
      address,
      area,
      lat,
      lon,
      kind,
      reviewed: true,
      ...(sizes.length && listing(data.acceptsReservations) === slug && {maxDiners: Math.max(...sizes)}),
      ...(book && { book }),
      photos: photos.slice(0, 3),
      cityId: city.cityId,
    }
    const sections = structuredMenu([raw], $, 'opentable').slice(0, 12)
    const menu = sections.length ? { sections, source: book, updatedAt: Date.now() } : undefined
    return { place, menu }
  }
}

// Previously cached listings included provider URLs. Only publish the restaurant website.
function publicEntry(entry) {
  const place = publicLinks(entry.place)
  place.kind = reviewedCuisine(place) || place.kind
  return { ...entry, place: { ...place, reviewed: true } }
}

// Share a bounded search across concurrent diners. Persist public branches separately
// so a later menu tap or meal creation can resolve an ID on a cold server.
export function cityDirectory(
  store,
  search = listingSearch,
  fetchPage = listingPage,
  { officialSearch = search === listingSearch ? publicRestaurantSearch : undefined, menuFor } = {},
) {
  const pending = new Map()
  async function populate(city, send, preview, startSearch, name, key) {
    const context = (p) => city || cityForArea(p.area)
    const matchesQuery = (p) => !name || searchCity([p], name, city).length > 0
    function inMarket(place) {
      if (!city) return !!context(place)
      const miles = distance(city, place)
      return miles == null ? place.area === city.label : miles <= 12
    }
    const same = (a, b) => sameBranch(a, b, context(b))
    const saved = await store.read(key).catch(() => null)
    // Older city snapshots can outlive a change to the venue filter.
    const cached =
      saved?.entries
        .filter(
          ({ place }) =>
            isDiningVenue(place.name, place.kind) &&
            fullStreet(place.address?.split(',')[0]) &&
            matchesQuery(place) && inMarket(place),
        )
        .map(publicEntry) || []
    const now = Date.now()
    if (saved?.until > now && (cached.length || !saved.entries.length)) {
      cached.forEach(send)
      return
    }
    // Charge only the request that starts a fresh provider search. Do this
    // before sending any rows so the endpoint can still return Retry-After.
    startSearch?.()
    // Start with two previously verified branches while refreshing a recent city.
    // Never extend the snapshot's lifetime by copying these into the new results.
    const starters = saved?.until > now - 12 * 3600000 ? cached.slice(0, 2) : []
    starters.forEach(send)
    const alreadyShown = (entry) => starters.some(({ place }) => same(place, entry.place))
    const entries = [],
      tried = new Set(),
      reserved = []
    const signal = AbortSignal.timeout(15000)
    let failed = false,
      previews = 0
    async function candidates(nearby) {
      const hits = await search(city?.label, signal, nearby, name)
      return [...new Set(hits.map((hit) => listing(hit.url)).filter(Boolean))].map((slug) => ({
        slug,
        url: urlFor(slug),
      }))
    }
    async function save(candidate) {
      const entry = publicEntry(candidate)
      const { place } = entry
      if (reserved.some((e) => same(e.place, place))) return
      // Reused stock photos cannot stand in for two branches.
      const photo = place.photos[0]
      if (photo && reserved.some((e) => e.place.photos[0] === photo)) place.photos = []
      reserved.push(entry)
      if (place.photos.length && previews < 2 && !alreadyShown(entry)) {
        preview(photo)
        previews++
      }
      await store.write(place.id, entry)
      entries.push(entry)
      if (!alreadyShown(entry)) send(entry)
    }
    let checkedSites, candidatesBySite
    const domains = new Set()
    async function loadPages(tasks, official = false) {
      const matches = []
      async function worker() {
        while (tasks.length && !signal.aborted && tried.size < 20) {
          const { url, slug } = tasks.shift()
          if (tried.has(url)) continue
          tried.add(url)
          try {
            const raw = await fetchPage(url, signal)
            const entry = official ? officialBranch(raw, city, url, branchCity) : parseListing(raw, city, slug)
            if (!entry || !matchesQuery(entry.place)) continue
            if (official) matches.push(entry)
            else {
              // Unrelated restaurant sites should never hold up a photo result.
              if (checkedSites) {
                await candidatesBySite
                if (!entry.place.photos.length || (entry.place.book && domains.has(host(entry.place.book)))) {
                  const sites = await checkedSites
                  if (sites.some(e => conflictingBranch(entry.place, e.place, context(entry.place)))) continue
                  const branch = sites.find(e => e.place.photos.length && same(e.place, entry.place))
                  if (branch) entry.place.photos = [...new Set([...entry.place.photos, ...branch.place.photos])].slice(0, 3)
                }
              }
              await save(entry)
            }
          } catch {
            failed = true
          }
        }
      }
      await Promise.all(Array.from({ length: official ? 3 : 5 }, worker))
      return matches
    }
    const safely = (task) =>
      task.catch(() => {
        failed = true
        return []
      })
    async function directoryPages() {
      const tasks = (await candidates(false)).slice(0, 10)
      if (name) return loadPages(tasks.slice(0, 5))
      const more = () => candidates(true).then((list) => loadPages(list.slice(0, 5)))
      if (tasks.length < 3) await Promise.all([loadPages(tasks), safely(more())])
      else {
        await loadPages(tasks)
        if (entries.length < 3 && !signal.aborted && tried.size < 20) await more()
      }
    }
    async function officialPages() {
      const hits = await officialSearch(city?.label, signal, name)
      const urls = [...new Set(hits.map((hit) => candidateSite(hit.url)).filter(Boolean))]
      const pages = urls.slice(0, name ? 5 : 10)
      for (const url of pages) domains.add(host(url))
      return pages.map((url) => ({ url }))
    }
    // Prefer photo-bearing directory records. A matching official page can
    // complete a menu without adding a duplicate branch to the feed.
    if (officialSearch) {
      candidatesBySite = safely(officialPages())
      checkedSites = safely(candidatesBySite.then((tasks) => loadPages(tasks, true)))
    }
    const [, official] = await Promise.all([safely(directoryPages()), checkedSites || []])
    async function enrich(entry, menu) {
      const updated = { place: entry.place, menu }
      await store.write(entry.place.id, updated)
      entry.menu = menu
      send({ ...updated, menuFor: entry.place.id })
    }
    // A menu page can finish before the same branch's gallery.
    official.sort((a, b) => b.place.photos.length - a.place.photos.length)
    for (const entry of official) {
      const match = entries.find((e) => same(e.place, entry.place))
      if (!match) await safely(save(entry))
      else if (!match.menu && entry.menu) {
        match.place.book ||= entry.place.book
        await safely(enrich(match, entry.menu))
      }
    }
    if (!name && menuFor && !signal.aborted) {
      const miles = (e) => distance(city, e.place) ?? Infinity
      const nearest = entries
        .filter((e) => !e.menu && e.place.book)
        .sort((a, b) => miles(a) - miles(b))
        .slice(0, 3)
      // Share the ordinary preview cache and in-flight requests. Enrichment
      // failures must never erase a valid branch or hold up the stream.
      const budget = AbortSignal.any([signal, AbortSignal.timeout(6000)])
      const timeout = new Promise((resolve) => budget.addEventListener('abort', resolve, { once: true }))
      await Promise.allSettled(
        nearest.map(async (entry) => {
          const menu = await Promise.race([menuFor(entry.place, true), timeout])
          if (!menu?.sections?.length) return
          await enrich(entry, menu)
        }),
      )
    }
    if (!entries.length && cached.length) return cached.slice(starters.length).forEach(send)
    if (!entries.length && (failed || signal.aborted)) throw Error('Search unavailable')
    const until = Date.now() + (entries.length && !failed ? 12 * 3600000 : 5 * 60000)
    await store.write(key, { until, entries }).catch(() => {})
  }
  async function stream(id, receive, preview, startSearch, query = '') {
    const row = byId.get(id)
    const name = normalize(query)
    if (!row && (id || !name)) throw Error('Unknown city')
    const key = name
      ? 'restaurant-photos-' + (id || 'us') + '-' + createHash('sha256').update(name).digest('hex')
      : 'city-' + id
    let lookup = pending.get(key)
    if (!lookup) {
      const entries = [],
        listeners = new Set(),
        previews = new Set()
      const done = populate(
        row && cityPlace(row),
        (entry) => {
          entries.push(entry)
          for (const send of listeners) send(entry)
        },
        (token) => {
          for (const hint of previews) hint(token)
        },
        startSearch, name, key,
      ).finally(() => pending.delete(key))
      lookup = { entries, listeners, previews, done }
      pending.set(key, lookup)
    }
    lookup.entries.forEach(receive)
    lookup.listeners.add(receive)
    if (preview) lookup.previews.add(preview)
    await lookup.done
  }
  async function read(id) {
    if (typeof id !== 'string' || !/^us-[a-f0-9]{20}$/.test(id)) return
    const entry = await store.read(id).catch(() => null)
    if (entry && isDiningVenue(entry.place.name, entry.place.kind)) return publicEntry(entry)
  }
  async function resolve(places) {
    const verified = new Map()
    await Promise.all(
      places.slice(0, 20).map(async (p) => {
        const entry = await read(p.id)
        if (entry) {
          const place = entry.place
          const picture = place.photos.includes(p.picture) ? p.picture : place.photos[0]
          verified.set(p.id, { ...place, picture })
        }
      }),
    )
    return verified
  }
  return { stream, read, resolve, known: (id) => byId.has(id) }
}
