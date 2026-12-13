import { distance } from './area.js'
import { loadCities } from './cities.js'
import { sameVenue } from './nyc.js'
import { isDiningVenue } from './venue-filter.js'

// A typed match, a selection and a fast trip to Search share one stream.
// The server receives a public city ID only, never keystrokes or GPS.
const feeds = new Map()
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
async function readListings(cityId, receive) {
  const response = await fetch('/city-restaurants?city=' + encodeURIComponent(cityId) + '&preview=1', {
    signal: AbortSignal.timeout(23000),
    credentials: 'omit',
    priority: 'high',
  })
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
    for (const line of lines) {
      const entry = JSON.parse(line)
      if (entry.done) return
      if (entry.error) throw Error()
      receive(entry)
    }
  }
}

async function appendNearby(feed, center, cities, warmMenu, update) {
  const candidates = []
  function flush() {
    candidates.sort((a, b) => distance(center, a) - distance(center, b))
    for (const p of candidates) {
      if (feed.places.some(v => v.picture === p.picture || sameVenue(v, p))) continue
      feed.places.push(p)
    }
    candidates.length = 0
  }
  // Sort quick responses together, but don't hold up a ready page for a slow town.
  let timer
  try {
    await Promise.all(cities.map(async city => {
      const source = cityFeed(city.cityId, warmMenu)
      await source.ready
      feed.error ||= source.error
      feed.rejected ||= source.rejected
      // Never import another search's own nearby pages.
      for (const p of source.places.slice(0, source.localCount)) {
        if ((distance(center, p) ?? Infinity) <= 12) candidates.push(p)
      }
      if (candidates.length && cities.length > 1) {
        timer ??= setTimeout(() => {
          flush()
          update()
        }, 350)
      }
    }))
  } finally {
    clearTimeout(timer)
    flush()
  }
}

export function cityFeed(cityId, warmMenu) {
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
  let neighbors
  const feed = {
    places: [],
    loading: true,
    hasMore: true,
    until: Infinity,
    // Only Explore requests another page. Typing and warming a neighboring
    // city's listings must never start a recursive search.
    async more(center) {
      if (feed.loading || !feed.hasMore) return
      feed.loading = true
      feed.until = Infinity
      update()
      try {
        const first = !neighbors
        neighbors ??= (await loadCities()).nearby(center).filter(p =>
          p.cityId !== cityId && p.state === center.state && distance(center, p) <= 12)
        // Check two towns together on the first page, then one per scroll.
        await appendNearby(feed, center, neighbors.splice(0, first ? 2 : 1), warmMenu, update)
        feed.hasMore = !feed.rejected && neighbors.length > 0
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
  if (feeds.size >= 10) feeds.delete(feeds.keys().next().value)
  feeds.set(cityId, feed)
  const update = () => listeners.forEach((fn) => fn())
  function finish() {
    feed.loading = false
    feed.until = Date.now() + (feed.places.length ? 1800000 : 0)
    update()
  }
  feed.ready = readListings(cityId, ({ place, menu, photo }) => {
    if (photo) {
      previews.set(photo, requestPhoto(photo, 'high'))
      return
    }
    // A browser may replay a city response cached before the filter changed.
    if (!isDiningVenue(place.name, place.kind)) return
    photos.push(
      loadPhoto(place, previews, photos.length < 2 ? 'high' : 'auto').then((p) => {
        if (!p || feed.places.some((v) => v.picture === p.picture)) return
        feed.places.push(p)
        update()
      }),
    )
    warmMenu(place, menu)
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
