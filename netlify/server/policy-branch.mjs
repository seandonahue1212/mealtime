// Restrict policy discovery to a restaurant-owned domain and one branch.
// A plausible domain can supply a candidate page, never a street match.
import { venuePage } from '../../web/menu-link.js'
import { addressText, normalize } from '../../web/nyc.js'
import { menuLocation } from './menu-match.mjs'

const compact = (text) => normalize(text).replaceAll(' ', '')
const streetText = (text) =>
  addressText(text.replace(/\bsaint\b/gi, 'st'))
    .replace(/\b(north|south)(east|west)\b/g, (_, a, b) => a[0] + b[0])
    .replace(
      /\b(drive|lane|place|highway|parkway|court|suite)\b/g,
      (word) =>
        ({
          drive: 'dr',
          lane: 'ln',
          place: 'pl',
          highway: 'hwy',
          parkway: 'pkwy',
          court: 'ct',
          suite: 'ste',
        })[word],
    )
const host = (url) => new URL(url).hostname.replace(/^www\./, '')
const addressPattern = /\b\d+ (?:[\p{L}\d]+ ){0,4}(?:st|ave|rd|blvd|broadway|pl|ln|dr|way|hwy|pkwy|ct)\b/u
const publicPolicy = (input) => {
  const url = venuePage(input)
  if (
    !url ||
    /(?:\.shop|\.store|\.directory)$|(?:^|\.)(?:usarestaurants|restaurantji|wanderlog|mapquest|findmeglutenfree|allmenus|sirved|menuwithprice|instagram|eventbrite|tripadvisor|facebook|theinfatuation|doordash|toasttab)\./i.test(
      host(url),
    ) ||
    /\b(?:privacy|legal|accessibility|careers|terms-of-use|cookie|returns|shop|cart)\b/i.test(
      new URL(url).pathname,
    ) ||
    /\.pdf$|\b(?:checkout|gift|order|tickets|sign-in|account|catering|delivery|book-now|reserve-now)\b/i.test(
      new URL(url).pathname,
    )
  )
    return
  return url
}
const topic = (text) => {
  const label = normalize(text)
  if (/\b(?:large (?:parties|groups)|group (?:reservations|dining|menus?)|parties|large party)\b/.test(label))
    return 4
  if (/\b(?:faqs?|frequently asked|polic(?:y|ies))\b/.test(label)) return 3
  if (/\b(?:reservations?|reserve|booking|book a table)\b/.test(label)) return 2
  if (/\b(?:contact|about|visit|dinner menu|hours location|information|details)\b/.test(label)) return 1
  return 0
}

const generic =
  /^(?:the|of|at|by|and|grill|bar|restaurant|restaurants|cafe|dining|cuisine|kitchen|house|brewery|hotel|bistro|cocina|steakhouse|food|drink|sushi|room|diner|lounge|eatery|distillery|cocktail)$/
function brandProfile(name) {
  const words = normalize(name.replace(/[+&]/g, ' and ')).split(' ')
  const keys = words.filter((word) => !generic.test(word) && word.length >= 3)
  const sections = name.split(/\s+(?:at|by)\s+/i).map(compact)
  const names = [
    compact(name),
    words.join(''),
    keys.join(''),
    ...sections,
    compact(name.replace(/ (?:&|and) (?:Bar|Grill|Kitchen)$/i, '')),
  ]
  function matches(text) {
    const value = compact(text)
    return names.some((n) => n.length >= 4 && value.includes(n))
  }
  function related(url, title) {
    const domain = host(url).split('.').at(-2).replaceAll('-', '')
    const path = normalize(new URL(url).pathname)
    const titleMatches = matches(title)
    const parts = host(url).split('.').at(-2).split('-')
    const parent = sections.length > 1 && sections.at(-1) === domain
    const named = names.some((n) => n.length >= 4 && (domain.startsWith(n) || domain.endsWith(n)))
    const key = keys.find((k) => k.length >= 4 && (domain.startsWith(k) || domain.endsWith(k)))
    // A directory can copy the restaurant name, title and entire street.
    // Require evidence in the domain even when the venue slug is exact.
    const exactSlug = compact(path) === compact(name) && parts.some((k) => k.length >= 3 && keys.includes(k))
    return (
      (titleMatches && (named || key || parent || exactSlug)) ||
      (key && domain.length >= 5 && compact(title).includes(key))
    )
  }
  return { matches, related }
}

export function branchIdentity(place) {
  const address = place.address
    ?.replace(/\s*\([-\d.]+,\s*[-\d.]+\)$/, '')
    .replace(/^Near /i, '')
    .trim()
  const name = menuLocation(place.id)?.name || place.name
  if (!address || !name || /@|https?:|\d{7}|[\r\n]/i.test(name + ' ' + address)) return
  const street = streetText(address.split(',')[0]).replace(/ (?:ste|unit|floor) .*/, '')
  if (!/^\d+\w* .+/.test(street)) return
  function compare(text) {
    const value = ' ' + streetText(text) + ' '
    const exact = value.includes(' ' + street + ' ')
    const remaining = value.replaceAll(new RegExp(' ' + street + '(?= )', 'gu'), ' ')
    // Ignore phone numbers and hours running into street-like prose, while
    // retaining a distinct street address even when it is in a footer.
    const conflict = addressPattern.test(
      remaining.replace(/\b(?:\d{1,2} (?:pm|am)|(?:19|20)\d{2} (?:family|established))\b/g, ' '),
    )
    return { exact, conflict }
  }
  const profile = brandProfile(name)
  const brand = compact(name)
  const short = compact(
    normalize(name)
      .replace(/^the /, '')
      .replace(/ (restaurant|kitchen|cafe|bar|grill|bistro)$/, ''),
  )
  const city = compact(address.split(',')[1] || '')
  const location = menuLocation(place.id)
  function candidates(results) {
    const targets = []
    for (const item of (results || []).slice(0, 20)) {
      const url = publicPolicy(item?.url)
      if (!url) continue
      const domain = host(url).split('.').at(-2).replaceAll('-', '')
      const named = compact(String(item.title || '')).includes(brand)
      const namedDomain = [brand, short].some(
        (word) =>
          word &&
          (domain === word ||
            (word.length >= 4 &&
              domain.startsWith(word) &&
              [
                city,
                city.slice(0, 3),
                'nyc',
                'ny',
                'restaurant',
                'kitchen',
                'dining',
                'cafe',
                'bar',
                'grill',
              ].includes(domain.slice(word.length)))),
      )
      const official = location?.host === host(url) || namedDomain
      const evidence = compare([item.title, item.snippet].join(' '))
      const related = profile.related(url, String(item.title || ''))
      if (
        evidence.conflict ||
        (!official && !related && !(named && evidence.exact && short.length >= 4 && domain.includes(short)))
      )
        continue
      const path = new URL(url).pathname
      const rank = topic(path) || (path === '/' ? 1 : 0)
      if (!rank && !evidence.exact && !related) continue
      targets.push({
        url,
        exact: official && evidence.exact,
        verifyName: !official,
        topic: topic(path),
        score:
          (official ? 16 : 0) +
          (evidence.exact ? 8 : 0) +
          rank +
          (compact(name).includes(domain) && domain.length >= 5 ? 2 : 0),
      })
    }
    return targets.sort((a, b) => b.score - a.score)
  }
  function matches(target, text, title) {
    if (
      /domain (?:is )?(?:for sale|available|parked)|buy this domain|domain auction|namecheap auctions|expired domain/i.test(
        title + ' ' + text,
      )
    )
      return false
    const { exact, conflict } = compare(text)
    if (conflict || (!exact && !target.exact)) return false
    // Less conventional domains need the name in the official title and
    // the street in the document itself. Avoid listing and review mirrors.
    if (target.verifyName) {
      return profile.matches(title)
    }
    return true
  }
  return { name, address, candidates, matches }
}

// Follow named, public, same-site navigation only. Never follow a widget,
// submit a form or recover a URL from structured data or a diner-supplied link.
export function policyLinks($, source) {
  const links = new Map()
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')
    if (!href || /[?#]/.test(href) || $(el).closest('form,template,[hidden]').length) return
    if (!URL.canParse(href, source)) return
    const url = publicPolicy(new URL(href, source).href)
    if (!url || host(url) !== host(source)) return
    const path = new URL(url).pathname
    const rank = Math.max(topic(path), topic($(el).text()))
    if (
      !rank ||
      (/\b(?:private|wedding|events?)\b/.test(normalize(path)) &&
        !/\b(?:groups?|large parties|large party)\b/.test(normalize(path)))
    )
      return
    links.set(url, { url, exact: true, rank })
  })
  return [...links.values()].sort((a, b) => b.rank - a.rank)
}

// A footer or structured restaurant record can establish the branch even
// when the policy text itself omits the street. Never parse a script as rules.
export function branchText($) {
  const streets = []
  $('script[type="application/ld+json"]').each((_, element) => {
    let json
    try {
      json = JSON.parse($(element).text())
    } catch {
      return
    }
    for (const record of [json].flat().flatMap((item) => item?.['@graph'] || item)) {
      if (
        !/^(?:FoodEstablishment|Restaurant|LocalBusiness|CafeOrCoffeeShop|BarOrPub)$/.test(record?.['@type'])
      )
        continue
      if (typeof record.address?.streetAddress === 'string') streets.push(record.address.streetAddress)
    }
  })
  $('script,style,nav,template,form,iframe,[hidden],[aria-hidden=true]').remove()
  $('p,br,div,address,li,span,a,h1,h2,h3,h4,h5,h6').before(' ').after(' ')
  return [$('body').text(), ...streets].join(' ')
}
