import { distance } from './area.js'
import { cuisineMatches } from './dining.js'
import { loadCities } from './cities.js'
import { sameVenue } from './nyc.js'
import { isDiningVenue } from './venue-filter.js'

// A typed match, a selection and a fast trip to Search share one stream.
// The server receives a public city ID only, never keystrokes or GPS.
const feeds = new Map()
const maxExploreMiles = 500
// Outside the NYC boundary map, use half-mile bands around the device.
// A manually selected city center is not the diner's location.
export function cityPriority(center, { favorites = [], cuisine } = {}) {
  const saved = new Set(favorites.map(p => p.id))
  const band = p => center.gps ? Math.floor((distance(center, p) ?? Infinity) * 2) : 0
  return (a, b) => band(a) - band(b) ||
    Number(saved.has(b.id)) - Number(saved.has(a.id)) ||
    Number(cuisineMatches(b.kind, cuisine)) - Number(cuisineMatches(a.kind, cuisine))
}
export function listingPhoto(token) {
  if (/^\d+-\d+$/.test(token))
    return 'https://resizer.otstatic.com/v4/photos/' + token + '?width=960&height=720'
}
function requestPhoto(token, priority) {
  const url = listingPhoto(token)
  if (!url) return
  const img = new Image()
  img.referrerPolicy = 'no-referrer'
  img.fetchPriority = priority
  img.src = url
  return img
}
async function loadPhoto(place, previews, priority) {
  for (const token of place.photos) {
    const img = previews.get(token) || requestPhoto(token, priority)
    if (!img) continue
    let timer
    try {
      await Promise.race([
        img.decode(),
        new Promise((_, reject) => {
          timer = setTimeout(reject, 6000)
        }),
      ])
      if (img.naturalWidth >= 300 && img.naturalHeight >= 180) return { ...place, picture: token }
    } catch {
      /* Try the next photo from this branch. */
    } finally {
      clearTimeout(timer)
    }
  }
}
async function readListings(cityId, receive, retry = true) {
  const response = await fetch('/city-restaurants?city=' + encodeURIComponent(cityId) + '&preview=1', {
    signal: AbortSignal.timeout(23000),
    credentials: 'omit',
    priority: 'high',
  })
  if (retry && response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'))
    if (seconds > 0 && seconds <= 60) {
      await new Promise(resolve => setTimeout(resolve, seconds * 1000))
      return readListings(cityId, receive, false)
    }
  }
  if (!response.ok) throw Error('City request rejected', { cause: response.status })
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw Error('Incomplete city search')
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()
    const batch = []
    for (const line of lines) {
      const entry = JSON.parse(line)
      if (entry.done || entry.error) {
        if (batch.length) receive(batch)
        if (entry.error) throw Error()
        return
      }
      batch.push(entry)
    }
    if (batch.length) receive(batch)
  }
}

async function appendNearby(feed, cities, warmMenu, receive) {
  await Promise.all(cities.map(async city => {
    // Keep embedded menus. Explore schedules missing menus only for distinct,
    // in-range candidates that fit in the lookahead window.
    const source = cityFeed(city, (place, menu) => {
      if (menu?.sections?.length) warmMenu(place, menu)
    })
    let received = 0
    function collect() {
      // Never import another search's own nearby pages.
      const end = source.localCount ?? source.places.length
      while (received < end) receive(source.places[received++])
    }
    const unsubscribe = source.subscribe(collect)
    try {
      collect()
      await source.ready
    } finally {
      unsubscribe()
    }
    feed.error ||= source.error
    feed.rejected ||= source.rejected
  }))
}

export function cityFeed(city, warmMenu, preferences = () => ({})) {
  const cityId = city.cityId ?? city
  const cached = feeds.get(cityId)
  if (cached && cached.until > Date.now()) return cached
  // Open the photo connection while String is finding branches.
  if (!document.querySelector('link[rel=preconnect][href="https://resizer.otstatic.com"]')) {
    const link = document.createElement('link')
    link.rel = 'preconnect'
    link.href = 'https://resizer.otstatic.com'
    document.head.append(link)
  }
  const listeners = new Set(),
    previews = new Map(),
    photos = []
  let radius = 0, neighbors = []
  const deferred = []
  const feed = {
    places: [],
    loading: true,
    hasMore: true,
    atBoundary: false,
    until: Infinity,
    // Only Explore requests another page. Typing and warming a neighboring
    // city's listings must never start a recursive search.
    async more(center) {
      if (feed.loading || !feed.hasMore) return
      feed.loading = true
      feed.until = Infinity
      update()
      try {
        // Keep the active feed cached even when we pass ten city lookups.
        if (feeds.get(cityId) === feed) {
          feeds.delete(cityId)
          feeds.set(cityId, feed)
        }
        const first = radius === 0
        // Only build the next band when requested. Nearby towns across a
        // state line should come before distant towns in the same state.
        if (first || feed.atBoundary) {
          const after = first ? -1 : radius
          radius = first ? 12 : Math.min(radius + 6, maxExploreMiles)
          neighbors = (await loadCities()).nearby(center, Infinity, { after, radius })
            .filter(p => p.cityId !== cityId)
        }
        function add(p) {
          if (feed.places.some(v => v.picture === p.picture || sameVenue(v, p))) return
          feed.places.push(p)
          update()
        }
        // A town just inside the boundary can return restaurants just outside
        // it. Keep their verified photos even after that town leaves the cache.
        const before = feed.places.length
        if (feed.atBoundary) {
          deferred.sort((a, b) => a.miles - b.miles)
          while (deferred.length && deferred[0].miles <= radius) add(deferred.shift().place)
        }
        // After the closest two towns, follow actual restaurant addresses
        // before trying more towns that may have no listings.
        if (!first) {
          const areas = new Set(feed.places.map(p => p.area))
          neighbors.sort((a, b) => Number(areas.has(b.label)) - Number(areas.has(a.label)))
        }
        if (feed.places.length === before && neighbors.length) {
          await appendNearby(feed, neighbors.splice(0, first ? 2 : 1), warmMenu, place => {
            const miles = distance(center, place) ?? Infinity
            if (miles <= radius) add(place)
            else if (miles <= maxExploreMiles) deferred.push({ place, miles })
          })
        }
        feed.atBoundary = !neighbors.length
        feed.hasMore = !feed.rejected && (neighbors.length > 0 || radius < maxExploreMiles)
      } catch {
        feed.error = true
        feed.hasMore = false
      } finally {
        finish()
      }
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  // A neighboring search may already have verified restaurants in this city.
  // Only reuse exact localities, never a different town's general nearby list.
  for (const [id, source] of feeds) {
    if (source.until <= Date.now()) continue
    for (const place of source.places) {
      if (place.cityId !== id || place.area !== city.label || distance(city, place) > 50) continue
      if (feed.places.some(p => p.picture === place.picture || sameVenue(p, place))) continue
      feed.places.push(place)
      if (feed.places.length === 2) break
    }
    if (feed.places.length === 2) break
  }
  if (feeds.size >= 10) feeds.delete(feeds.keys().next().value)
  feeds.set(cityId, feed)
  const update = () => listeners.forEach((fn) => fn())
  function finish() {
    feed.loading = false
    feed.until = Date.now() + (feed.places.length ? 1800000 : 0)
    update()
  }
  feed.ready = readListings(cityId, batch => {
    // Rank just the entries already in hand. Never wait for the next chunk.
    const priority = cityPriority(city, preferences())
    const entries = batch.filter(({place}) => place && isDiningVenue(place.name, place.kind))
    entries.sort((a, b) => priority(a.place, b.place))
    for (const { photo } of batch) {
      if (photo && !entries.some(({place}) => place.photos.includes(photo)))
        previews.set(photo, requestPhoto(photo, city.gps ? 'auto' : 'high'))
    }
    for (const { place, menu } of entries) {
      if (feed.places.some(p => sameVenue(p, place))) continue
      photos.push(
        loadPhoto(place, previews, photos.length < 2 ? 'high' : 'auto').then((p) => {
          if (!p || feed.places.some((v) => v.picture === p.picture)) return
          feed.places.push(p)
          update()
        }),
      )
      warmMenu(place, menu)
    }
  })
    .catch(error => {
      feed.error = true
      // A rate-limited or offline client shouldn't try every remaining city.
      feed.rejected = !!error.cause || error instanceof TypeError
      if (feed.rejected) feed.hasMore = false
    })
    .then(async () => {
      await Promise.allSettled(photos)
      previews.clear()
      feed.localCount = feed.places.length
      feed.error ||= !feed.places.length && photos.length > 0
      finish()
      return feed.places
    })
  return feed
}
