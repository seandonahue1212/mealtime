import listings from '../../scripts/explore-sources.json' with { type: 'json' }
import { venuePage } from '../../web/menu-link.js'
import { normalize, addressText } from '../../web/nyc.js'

// The Explore registry ties a public site and neighborhood to a permit. A
// brand's domain alone isn't evidence that its prices apply to this location.
const host = url => new URL(url).hostname.replace(/^www\./, '')
const locations = new Map()
for (const { permit, site, area, name } of listings) {
  const url = venuePage(site)
  if (url) locations.set('nyc-' + permit, { host: host(url), area: normalize(area), name, url })
}
export const menuLocation = id => locations.get(id)

const contains = (text, words) => (' ' + text + ' ').includes(' ' + words + ' ')
const streetPattern = /\b\d+ (?:[\p{L}\d]+ ){0,5}(?:st|ave|rd|blvd|broadway|pl|place|lane|ln|drive|dr|way|parkway|pkwy)\b/u
const restaurantName = text => normalize(text.replace(/\b([a-z])\.\s+(?=[a-z]\.)/gi, '$1'))
const generalPath = /^\/(?:(?:menus?|food|drinks|dinner|lunch|brunch|breakfast|tasting|prix-fixe|omakase|a-la-carte|seasonal|all-day|chefs-tasting)(?:-menus?)?)?\/?$/i

export function menuResults(results, p, address, site) {
  const location = menuLocation(p.id)
  const name = restaurantName(location?.name || p.name)
  const street = str => {
    const value = addressText(str)
    return /\bManhattan\b/i.test(address)
      ? value.replace(/\b(?:ave of the americas|sixth ave)\b/g, '6 ave')
      : value
  }
  const area = street(address.split(',')[0])
  if (!name || !area) return []
  const conflicting = text => streetPattern.test((' ' + text + ' ').replaceAll(' ' + area + ' ', ' '))
  const brand = name.replaceAll(' ', '')
  const short = name.replace(/^the /, '').replace(/ (restaurant|cafe|bar)$/, '').replaceAll(' ', '')
  const knownHost = site && host(site)
  const matches = []
  for (const r of results) {
    const url = venuePage(r?.url)
    if (!url) continue
    const { pathname } = new URL(url)
    const hostname = host(url)
    const domain = hostname.split('.').at(-2).replaceAll('-', '')
    const registered = hostname === location?.host
    const official = registered || hostname === knownHost || domain === brand ||
      (short.length >= 4 && [short, short + 'nyc', short + 'ny', short + 'newyork'].includes(domain))
    const title = String(r.title || '')
    const named = contains(restaurantName(title), name)
    const menu = /\b(?:menus?|food|drinks?|dinner|lunch|brunch|breakfast|omakase|prix[ -]fixe|[àa][ -]la[ -]carte)\b/i.test(title + ' ' + pathname)
    const evidence = [title, String(r.snippet || ''), pathname].map(street)
    const exact = /^\d/.test(area) && evidence.some(part => contains(part, area))
    if (evidence.some(conflicting)) continue
    // When the snippet contains only dish names, accept a location-specific
    // menu on the registered site. Never infer this from an unrelated domain.
    const local = registered && named && menu && contains(normalize(pathname), location.area)
    const branch = exact || local
    if (!named && !(official && exact)) continue
    if (!official && !(branch && menu)) continue
    if (!branch && !generalPath.test(pathname)) continue
    // A registered /menu page can supply the missing street in its own
    // text. A brand link without that evidence remains a link only.
    const verify = !branch && registered && named && menu && /^\d/.test(area)
      ? text => {
          const lines = text.replace(/https?:\/\/\S+/gi, '').split(/\r?\n/).map(street)
          return lines.some(line => contains(line, area)) && !lines.some(conflicting)
        }
      : undefined
    const drinks = /\b(?:drinks?|cocktails?|wine)\b/i.test(title + ' ' + pathname)
    const score = (official ? 16 : 0) + (branch ? 8 : verify ? 4 : 0) +
      (menu && !drinks ? 2 : 0) + (exact ? 1 : 0)
    matches.push({ url, official, branch, verify, score })
  }
  return matches.sort((a, b) => b.score - a.score)
}
