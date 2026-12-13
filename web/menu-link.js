// Allow long, readable menu slugs without treating opaque IDs as public URLs.
function opaquePath(path) {
  return path.split('/').some(part => {
    if (!/[a-z0-9_-]{40}/i.test(part)) return false
    const slug = part.replace(/\.(?:html?|pdf)$/i, '')
    return !/^[a-z]{1,20}(?:-(?:[a-z]{1,20}|\d{1,4})){3,}$/i.test(slug) ||
      !/(?:^|-)(?:menus?|food|breakfast|lunch|brunch|dinner|drinks?)(?:-|$)/i.test(slug)
  })
}

// Keep booking tokens, private hosts and credentials out of String requests and menu links.
export function publicPage(value) {
  if (!URL.canParse(value)) return
  const u = new URL(value)
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname) ||
    /\.(?:local|internal|localhost|test|invalid|lan|home|arpa|onion)$/.test(u.hostname) ||
    /(?:^|\.)usestring\.ai$/.test(u.hostname) ||
    !/^\/[a-z0-9/_-]*(?:\.(?:html?|pdf))?$/i.test(u.pathname) ||
    opaquePath(u.pathname) ||
    /\b(?:token|invite|login|reset|account|checkout|confirm)\b/i.test(u.pathname)
  )
    return
  return u.origin + u.pathname
}

// Booking, directory and delivery pages are not restaurant websites.
const thirdParty = /(?:^|\.)(?:google|goo|bing|yahoo|duckduckgo|resy|opentable|bilt|dinewithbilt|exploretock|sevenrooms|yelp|tripadvisor|mapquest|facebook|instagram|wheree|zmenu|menuism|menupages|restaurantguru|doordash|ubereats|postmates|grubhub|seamless|toasttab)\.|(?:^|\.)order\.online$/i

export function venuePage(value) {
  const url = publicPage(value)
  if (url && !thirdParty.test(new URL(url).hostname)) return url
}

// Reviewed branch links remain available even when a live lookup is unavailable.
export const branchMenus = new Map([
  ['nyc-50179899', 'https://husony.com/tasting-menu/'],
  ['nyc-50017938', 'https://www.lilianewyork.com/menu/dinner/'],
  ['nyc-50008323', 'https://www.viacarota.com/menu'],
  ['nyc-41541889', 'https://ilovebuvette.com/menus-newyork-location'],
  ['nyc-50086442', 'https://www.crownshy.nyc/menus/'],
  ['nyc-50125881', 'https://www.thaidiner.com/home-1'],
  ['nyc-50093629', 'https://www.theexpat.nyc/'],
  ['nyc-50111191', 'https://bluestonelane.com/cafes/tribeca-cafe-109-w-broadway/'],
])

export function findMenuUrl(place, menu) {
  const site = venuePage(menu?.source) || branchMenus.get(place.id) || venuePage(place.book)
  if (site) return site
  const address = (place.address || '').replace(/\s*\([-\d.]+,\s*[-\d.]+\)$/, '')
  const query = [place.name, address, 'menu'].filter(Boolean).join(' ')
  return 'https://www.google.com/search?q=' + encodeURIComponent(query)
}
