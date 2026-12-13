// Treat String results as leads. Require the restaurant's own page to identify
// one branch. Never use a city center or a search snippet as its location.
import { load } from 'cheerio/slim'
import { createHash } from 'node:crypto'
import { listingPhoto } from '../../web/listing-photo.js'
import { distance } from '../../web/area.js'
import { normalize, addressText, sameVenue } from '../../web/nyc.js'
import { venuePage } from '../../web/menu-link.js'
import { isDiningVenue } from '../../web/venue-filter.js'
import { structuredMenu } from './menu-html.mjs'
import { restaurantMenu } from './menu-formats.mjs'

const states = Object.fromEntries(
  'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|PR Puerto Rico|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'
    .split('|')
    .map((s) => [s.slice(0, 2), s.slice(3)]),
)
const compact = (value) => normalize(String(value || '')).replaceAll(' ', '')
export const host = (url) => new URL(url).hostname.replace(/^www\./, '')
const domain = (url) => host(url).split('.').at(-2).replaceAll('-', '')
export function candidateSite(url) {
  const site = venuePage(url)
  if (
    !site ||
    /^(restaurants|restaurantji|menupix|menuradar|allmenus|mapquest|chamberofcommerce|wanderlog|visit\w+)$/.test(
      domain(site),
    )
  )
    return
  if (
    /\/(?:restaurants|category|business-sub|directory|articles|blog|reviews|best-|top-)(?:\/|\.|$)/i.test(
      new URL(site).pathname,
    )
  )
    return
  return site
}
export function fullStreet(value) {
  return (
    typeof value === 'string' &&
    value.length <= 80 &&
    /^\d+[a-z]?(?:-\d+)?\s+.*\p{L}/iu.test(value) &&
    !/[<>@]|https?:/i.test(value)
  )
}
function brand(name, city) {
  return compact(name)
    .replace(/^the/, '')
    .replace(new RegExp(compact(city.name) + '$'), '')
    .replace(/(?:indianrestaurant|restaurant|kitchenandbar|barandgrill)$/, '')
}
export function siteMatches(name, site, city) {
  const key = brand(name, city),
    stem = domain(site)
  return (
    key.length >= 3 &&
    [
      key,
      'the' + key,
      key + compact(city.name),
      key + compact(city.state),
      key + 'restaurant',
      key + 'restaurants',
      key + 'nyc',
      compact(name),
    ].includes(stem)
  )
}
// Suppress a contradictory directory record when the restaurant's domain,
// name and street agree but the house number does not. Never combine them.
export function conflictingBranch(p, official, city) {
  if (
    !p.book ||
    host(p.book) !== host(official.book) ||
    p.area !== official.area ||
    brand(p.name, city) !== brand(official.name, city)
  )
    return false
  const parts = (v) => addressText(v.address.split(',')[0]).split(' ')
  const [left, ...a] = parts(p),
    [right, ...b] = parts(official)
  return left !== right && a.join(' ') === b.join(' ')
}
export function sameBranch(left, right, city) {
  if (normalize(left.area) !== normalize(right.area)) return false
  if (sameVenue(left, right)) return true
  const street = (p) =>
    addressText(p.address.split(',')[0]).replace(
      /\b(highway|parkway|drive|lane)\b/g,
      (s) => ({ highway: 'hwy', parkway: 'pkwy', drive: 'dr', lane: 'ln' })[s],
    )
  return (
    street(left) === street(right) &&
    ((left.book && right.book && host(left.book) === host(right.book)) ||
      brand(left.name, city) === brand(right.name, city))
  )
}
const streetSuffix =
  '(?:street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|way|highway|hwy|pike|lane|ln|court|ct|square|sq|parkway|pkwy|place|pl|trail|terrace|circle|broadway)'
function localStreets(text, city) {
  const town = city.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(
    "(?<![\\d-])(\\d{1,6}[a-z]?(?:-\\d{1,6})? +(?:[\\p{L}\\d.'’-]+ +){0,6}" +
      streetSuffix +
      '\\.?)(?: +[NSEW]{1,2}\\.?)?[,\\s|·•]*(?:I +)?' +
      town +
      '[,\\s]+(?:' +
      city.state +
      '|' +
      states[city.state] +
      ')\\b',
    'giu',
  )
  return [...text.matchAll(pattern)].map((m) => m[1])
}
const list = (value) => [].concat(value || [])
function siteMenu(schemas, $, lines) {
  const sections = structuredMenu(schemas, $).slice(0, 12)
  if (sections.length) return sections
  if (!/\b(menu|dinner|starters|appetizers|entrees)\b/i.test(lines.join(' '))) return []
  // Keep repeated dish/price pairs, never attach a package amount to a dish.
  const dishes = lines.filter((line) => /^.{2,90}\$\s*\d{1,3}(?:\.\d{2})?$/.test(line))
  const spaced = lines.filter((line) => /^[\p{L}][\p{L} &*'’–-]{2,70}\s{2,}\d{1,3}$/u.test(line))
  if (spaced.length >= 4) dishes.push(...spaced.map((line) => line.replace(/\s{2,}(\d+)$/, ' $$$1')))
  return dishes.length >= 3 ? restaurantMenu(dishes.join('\n')).slice(0, 12) : []
}
// Only consider photos published on the verified single-branch page.
// Prefer labeled images of this restaurant over generic website graphics.
function officialPhotos($, node, name) {
  const photos = new Set()
  function add(value) {
    const url = typeof value === 'string' ? value : value?.contentUrl || value?.url
    if (typeof url !== 'string' || !url.startsWith('https://')) return
    const token = url.split(/[?#]/)[0]
    if (listingPhoto(token)) photos.add(token)
  }
  list(node.image).forEach(add)
  const images = $('img[alt]').toArray().slice(0, 80).map(img => ({
    label: $(img).attr('alt'),
    url: $(img).attr('data-src') || $(img).attr('src'),
  }))
  for (const img of images) if (compact(img.label).includes(compact(name))) add(img.url)
  add($('meta[property="og:image"]').attr('content'))
  for (const img of images)
    if (/\b(?:dining|restaurant|interior|patio|tables?|dinner|food|lunch|brunch|pasta|pizza|steak)\b/i.test(img.label)) add(img.url)
  return [...photos].slice(0, 3)
}
export function officialBranch(html, city, url, resolveCity) {
  const site = candidateSite(url)
  if (!site) return
  const $ = load(html)
  const canonical = $('link[rel="canonical"]').attr('href')
  if (canonical && (!URL.canParse(canonical, site) || host(new URL(canonical, site)) !== host(site))) return
  const schemas = $('script[type="application/ld+json"]')
    .toArray()
    .map((n) => $(n).text())
  const nodes = schemas.flatMap((raw) => {
    try {
      const json = JSON.parse(raw)
      return list(json?.['@graph'] || json)
    } catch {
      return []
    }
  })
  const businesses = [...nodes, ...nodes.flatMap((n) => list(n?.subOrganization))].filter((n) =>
    list(n?.['@type']).some((t) =>
      ['Restaurant', 'CafeOrCoffeeShop', 'FoodEstablishment', 'LocalBusiness', 'BarOrPub'].includes(t),
    ),
  )
  const labels = $('a[aria-label],img[alt]')
    .toArray()
    .slice(0, 80)
    .map((n) => ($(n).attr('aria-label') || $(n).attr('alt') || '').replaceAll('_', ' '))
  $('style,script,noscript,template,nav,form,svg,iframe').remove()
  $('br,p,li,div,address,section,h1,h2,h3,h4,h5,h6').after('\n')
  const lines = ($('body').length ? $('body') : $.root())
    .text()
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const text = lines.join(' ').replace(/\s+/g, ' ')
  if (/permanently closed|closed permanently/i.test(text) || businesses.length > 1) return
  const node = businesses[0] || {}
  if (node.url && (!URL.canParse(node.url, site) || host(new URL(node.url, site)) !== host(site))) return
  const address = node.address
  if (!city) {
    city = resolveCity?.(address, text)
    if (!city) return
  }
  const streetMap = new Map()
  const add = (street) => {
    if (fullStreet(street)) streetMap.set(addressText(street), street)
  }
  if (address && typeof address === 'object') {
    const country = address.addressCountry?.name || address.addressCountry
    if (country && !/^(US|USA|United States(?: of America)?)$/i.test(country)) return
    if (
      compact(address.addressLocality) !== compact(city.name) ||
      ![city.state, states[city.state]].some((s) => compact(s) === compact(address.addressRegion)) ||
      !fullStreet(address.streetAddress)
    )
      return
    add(address.streetAddress)
  }
  if (typeof address === 'string' && address.trim()) {
    const evidence = localStreets(address, city)
    if (!evidence.length) return
    evidence.forEach(add)
  }
  localStreets(lines.map((s) => s.replace(/\s+/g, ' ')).join('\n'), city).forEach(add)
  if (streetMap.size !== 1) return
  const street = [...streetMap.values()][0]
  const titles = [
    $('meta[property="og:site_name"]').attr('content'),
    $('title').text(),
    $('h1').first().text(),
  ]
  // Some sites omit the display name from their title. Accept a published
  // brand label only when the domain and the page text corroborate it.
  const normalized = ' ' + normalize(text) + ' '
  const brandLabel = labels
    .map((s) => s.trim().split(' '))
    .find(
      (parts) =>
        parts.length === 2 &&
        compact(parts[1]) === compact(city.name) &&
        compact(parts[0]).length >= 4 &&
        compact(parts[0]) + compact(city.name) === domain(site) &&
        normalized.includes(' ' + normalize(parts[0]) + ' '),
    )
  const name =
    node.name ||
    titles
      .filter(Boolean)
      .flatMap((s) => s.split(/\s+[|–—-]\s+/))
      .map((s) => s.trim())
      .find((s) => siteMatches(s, site, city)) ||
    brandLabel?.[0]
  if (
    typeof name !== 'string' ||
    /[<>@]|https?:/i.test(name) ||
    name.length > 60 ||
    !isDiningVenue(name, node.servesCuisine, text) ||
    !siteMatches(name, site, city) ||
    /\bbakery\b/i.test(name) ||
    (!/Restaurant|FoodEstablishment|CafeOrCoffeeShop|BarOrPub/.test(node['@type']) &&
      !/\b(restaurant|reserve a table|dinner|lunch|brunch|appetizers|chef|dining|raw ?bar|entrées|entrees)\b/i.test(text + ' ' + titles.join(' ')))
  )
    return
  const lat = node.geo?.latitude == null ? null : Number(node.geo.latitude)
  const lon = node.geo?.longitude == null ? null : Number(node.geo.longitude)
  if (
    (lat !== null || lon !== null) &&
    (!Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 85 ||
      Math.abs(lon) > 180 ||
      distance(city, { lat, lon }) > 12)
  )
    return
  const addressLine = street + ', ' + city.label
  const id =
    'us-' +
    createHash('sha256')
      .update(host(site) + '|' + addressText(addressLine))
      .digest('hex')
      .slice(0, 20)
  const kind =
    list(node.servesCuisine)
      .find((v) => typeof v === 'string')
      ?.slice(0, 35) || 'Restaurant'
  const place = {
    id,
    name,
    kind,
    area: city.label,
    address: addressLine,
    lat,
    lon,
    cityId: city.cityId,
    book: site,
    photos: officialPhotos($, node, name),
    reviewed: true,
  }
  const sections = siteMenu(schemas, $, lines)
  return { place, ...(sections.length && { menu: { sections, source: site, updatedAt: Date.now() } }) }
}
