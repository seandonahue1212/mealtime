import { loadPhoto, readListings, townListings } from './city-feed.js'
import { hasPhoto } from './explore.js'
import { normalize, sameVenue } from './nyc.js'
import { districtNames } from './districts.js'

// A city in either field scopes this search only. A neighborhood stays a
// local filter, and a name without a city has no Explore radius.
export function searchScope(index, text, district) {
  const query = text.trim()
  const area = district.trim()
  // The Census list has namesakes for NYC boroughs in other states.
  // Explicit city/state pairs always use their own records.
  const borough = normalize(area || query).match(
    /^(brooklyn|manhattan|queens|(?:the )?bronx|staten island)(?: (?:ny|new york))?$/,
  )
  if (borough && index) return {
    city: index.search('NYC', 1, true)[0],
    name: area ? query : '',
    area: borough[1].replace(/^the /, ''),
  }
  const city = index?.search(area || query, 1, true)[0]
  if (city) return { city, name: area ? query : '', area: '' }
  return { name: query, area: area.toLowerCase() }
}

// In New York, favor local neighborhoods over same-name towns (Chelsea, etc.).
// An explicit city and state always resolve together.
export function addSearchScope(index, text, localNYC = true) {
  const query = text.trim()
  const scope = searchScope(index, query, '')
  if (!index) return scope
  const parts = query.match(/^(.+?)(?:\s+in\s+|,\s*)(.+)$/i)
  const location = (parts?.[2] || query).toLowerCase()
  if (districtNames.has(location) && (localNYC || !scope.city)) {
    return {city:index.search('NYC', 1, true)[0], name:parts?.[1] || '', area:location}
  }
  if (parts && !scope.city) {
    const scoped = searchScope(index, parts[1], parts[2])
    if (scoped.city) return scoped
  }
  return scope
}

// Keep the current lookup across filter edits and incremental local updates.
// Show verified addresses immediately. Photos can upgrade a row in place.
export function restaurantLookup(update, warmMenu) {
  let current, timer
  function cancel() {
    clearTimeout(timer)
    current?.controller.abort()
    current = null
  }
  function lookup({city, name}) {
    const key = JSON.stringify([city?.cityId, name.toLowerCase()])
    if (key === current?.key) return current
    cancel()
    if (!city && name.length < 2) return
    if (name && (!/[\p{L}\d]/u.test(name) || /[@:/\p{C}]/u.test(name))) return
    const state = current = { key, places: [], loading:true, controller:new AbortController() }
    const pictures = new Set()
    async function attachPhoto(place, row) {
      const candidate = await loadPhoto(place, null, 'high', state.controller.signal)
      if (state !== current || !candidate || pictures.has(candidate.picture)) return
      pictures.add(candidate.picture)
      Object.assign(row, candidate)
      update()
    }
    function receive(batch) {
      if (state !== current) return
      let changed = false
      for (const {place, menu, menuFor} of batch) {
        if (!place?.reviewed) continue
        if (menu?.sections?.length) warmMenu(place, menu)
        if (!menuFor) {
          // Town listings are shared with Explore. Keep pending or failed
          // image tokens out of this row without mutating the shared record.
          const row = { ...place, photos: [], picture: undefined }
          state.places.push(row)
          if (place.photos?.length) void attachPhoto(place, row)
        }
        changed = true
      }
      if (changed) update()
    }
    timer = setTimeout(async () => {
      try {
        if (name) await readListings(city?.cityId, receive, name, state.controller.signal)
        else await townListings(city.cityId, receive)
      } catch (error) {
        state.error = error.cause === 429 ? 'Try again in a minute.' : 'Search unavailable. Try again.'
      } finally {
        state.loading = false
        if (state === current) update()
      }
    }, 450)
    return state
  }
  return { lookup, cancel }
}

export function combineBranches(local, remote) {
  if (!remote?.length) return local
  const places = [...local]
  for (const p of remote) {
    const index = places.findIndex(v => (v.area === p.area || (v.lat != null && p.lat != null)) && sameVenue(v, p))
    if (index < 0) places.push(p)
    else if (!hasPhoto(places[index]) && hasPhoto(p)) places[index] = p
  }
  return places
}
