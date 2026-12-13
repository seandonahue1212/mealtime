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

// A town can be requested by Search and by several neighboring feeds.
// Share only the public listings. Each feed applies its own distance limit.
const towns = new Map()
async function townListings(id, receive) {
  let row = towns.get(id)
  if (!row || row.until <= Date.now()) {
    row = { batches: [], listeners: new Set(), until: Infinity }
    if (towns.size >= 12) towns.delete(towns.keys().next().value)
    towns.set(id, row)
    row.done = readListings(id, batch => {
      row.batches.push(batch)
      for (const listener of row.listeners) listener(batch)
    }).then(() => {
      row.until = Date.now() + 600000
    }).catch(error => {
      towns.delete(id)
      throw error
    })
  }
  for (const batch of row.batches) receive(batch)
  row.listeners.add(receive)
  try { await row.done }
  finally { row.listeners.delete(receive) }
}

export function cityFeed(city, warmMenu, preferences = () => ({})) {
  const cityId = city.cityId
  const initial = city.radius > 0 ? Math.min(city.radius, maxExploreMiles) : 12
  const key = JSON.stringify([cityId, city.lat, city.lon, initial])
  const cached = feeds.get(key)
  if (cached && cached.until > Date.now()) return cached
  if (!document.querySelector('link[rel=preconnect][href="https://resizer.otstatic.com"]')) {
    const link = document.createElement('link')
    link.rel = 'preconnect'
    link.href = 'https://resizer.otstatic.com'
    document.head.append(link)
  }
  const listeners = new Set(), previews = new Map(), deferred = []
  const update = () => listeners.forEach(fn => fn())
  let after = -1, neighbors = [], eager = 0
  const feed = {
    // Search can use a verified street address immediately. Only restaurants
    // with usable photos are eligible for the visual feed.
    listings: [], places: [], radius: initial,
    loading: true, hasMore: true, atBoundary: false, until: Infinity,
    get nextRadius() {
      return feed.radius < maxExploreMiles ? Math.min(maxExploreMiles, feed.radius + 6) : null
    },
    async widen() {
      if (!feed.atBoundary || !feed.nextRadius || feed.loading || feed.rejected) return
      after = feed.radius
      feed.radius = feed.nextRadius
      feed.atBoundary = false
      feed.hasMore = true
      return feed.more()
    },
    async more() {
      if (feed.loading || !feed.hasMore) return
      feed.loading = true
      feed.until = Infinity
      update()
      try {
        const first = after < 0
        const pending = []
        const before = feed.listings.length
        if (!neighbors.length) {
          neighbors = (await loadCities()).nearby(city, Infinity, { after, radius:feed.radius })
            .filter(p => p.cityId !== cityId)
          after = feed.radius
          deferred.sort((a,b) => a.miles - b.miles)
          while (deferred.length && deferred[0].miles <= feed.radius) {
            pending.push(add(deferred.shift().entry))
          }
        }
        if (!first) {
          const areas = new Set(feed.listings.map(p => p.area))
          neighbors.sort((a,b) => Number(areas.has(b.label)) - Number(areas.has(a.label)))
        }
        if (before === feed.listings.length && neighbors.length)
          pending.push(...neighbors.splice(0, first ? 2 : 1).map(town => collect(town.cityId)))
        await Promise.all(pending)
        feed.atBoundary = !neighbors.length
        feed.hasMore = !feed.rejected && !feed.atBoundary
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

  async function add({place, menu}) {
    if (feed.listings.some(p => sameVenue(p, place))) return
    const listing = { ...place, photos: [] }
    feed.listings.push(listing)
    if (menu?.sections?.length) warmMenu(place, menu)
    update()
    if (!place.photos?.length || distance(city, place) == null) return
    // Verify the first screen and its immediate buffer. Let native lazy
    // loading fetch more distant cards only as the reader approaches.
    const limit = globalThis.navigator?.connection?.saveData ? 1 : 12
    const candidate = eager++ < limit
      ? await loadPhoto(place, previews, eager <= 2 ? 'high' : 'auto')
      : { ...place, picture: place.photos.find(listingPhoto) }
    if (!candidate?.picture || feed.places.some(v => v.picture === candidate.picture)) return
    Object.assign(listing, candidate)
    feed.places.push(listing)
    update()
  }
  async function collect(id) {
    const pending = []
    try {
      await townListings(id, batch => {
        const priority = cityPriority(city, preferences())
        const entries = batch.filter(({place, menuFor}) => !menuFor && place && isDiningVenue(place.name, place.kind))
        entries.sort((a,b) => priority(a.place, b.place))
        for (const {photo} of batch) {
          if (id === cityId && photo && !globalThis.navigator?.connection?.saveData &&
              previews.size < 2 && !entries.some(({place}) => place.photos?.includes(photo)))
            previews.set(photo, requestPhoto(photo, city.gps ? 'auto' : 'high'))
        }
        for (const entry of entries) {
          const {place} = entry
          const miles = distance(city, place)
          if (miles == null) {
            if (!city.radius && place.reviewed && place.area === city.label) pending.push(add(entry))
          } else if (miles <= feed.radius) pending.push(add(entry))
          else if (miles <= maxExploreMiles) deferred.push({entry, miles})
        }
        // The server can enrich a branch later in the same stream. Accept
        // only IDs that have already passed the branch and range checks.
        for (const {menuFor, menu} of batch) {
          if (!menuFor || !menu?.sections?.length) continue
          const branch = feed.listings.find(p => p.id === menuFor)
          if (branch) {
            warmMenu(branch, menu)
            update()
          } else {
            const held = deferred.find(item => item.entry.place.id === menuFor)
            if (held) held.entry = {...held.entry, menu}
          }
        }
      })
    } catch (error) {
      feed.error = true
      if (error.cause || error instanceof TypeError) {
        feed.rejected = true
        feed.hasMore = false
      }
    }
    await Promise.allSettled(pending)
  }
  // Reuse only exact localities that fit the new origin and selected radius.
  for (const source of feeds.values()) {
    if (source.until <= Date.now()) continue
    for (const place of source.places) {
      if (place.area !== city.label || (distance(city, place) ?? Infinity) > initial) continue
      if (feed.places.some(p => p.picture === place.picture || sameVenue(p, place))) continue
      feed.places.push(place)
      feed.listings.push(place)
      if (feed.places.length === 2) break
    }
    if (feed.places.length === 2) break
  }
  if (feeds.size >= 10) feeds.delete(feeds.keys().next().value)
  feeds.set(key, feed)
  function finish() {
    feed.loading = false
    feed.until = Date.now() + (feed.listings.length ? 1800000 : feed.error ? 0 : 60000)
    update()
  }
  feed.ready = collect(cityId).then(() => {
    previews.clear()
    feed.localCount = feed.places.length
    finish()
    return feed.places
  })
  return feed
}
