import { loadPhoto, readListings, townListings } from './city-feed.js'
import { sameVenue } from './nyc.js'

// A city in either field scopes this search only. A neighborhood stays a
// local filter, and a name without a city has no Explore radius.
export function searchScope(index, text, district) {
  const query = text.trim()
  const area = district.trim()
  // The Census list has namesakes for NYC boroughs in other states.
  // Explicit city/state pairs always use their own records.
  const borough = (area || query).match(/^(brooklyn|manhattan|queens|(?:the )?bronx|staten island)(?:,? ny)?$/i)
  if (borough && index) return {
    city: index.search('NYC', 1, true)[0],
    name: area ? query : '',
    area: borough[1].toLowerCase().replace(/^the /, ''),
  }
  const city = index?.search(area || query, 1, true)[0]
  if (city) return { city, name: area ? query : '', area: '' }
  return { name: query, area: area.toLowerCase() }
}

// Keep the current lookup across filter edits and incremental local updates.
// Publish each branch as its own photo decodes, independently of slower hits.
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
    const pending = []
    const pictures = new Set()
    async function verify(place) {
      const candidate = await loadPhoto(place, null, 'high', state.controller.signal)
      if (state !== current || !candidate || pictures.has(candidate.picture)) return
      pictures.add(candidate.picture)
      state.places.push(candidate)
      update()
    }
    function receive(batch) {
      if (state !== current) return
      for (const {place, menu, menuFor} of batch) {
        if (!place?.reviewed || !place.photos?.length) continue
        if (menu?.sections?.length) warmMenu(place, menu)
        if (!menuFor) pending.push(verify(place))
        else if (state.places.some(p => p.id === menuFor)) update()
      }
    }
    timer = setTimeout(async () => {
      try {
        if (name) await readListings(city?.cityId, receive, name, state.controller.signal)
        else await townListings(city.cityId, receive)
      } catch (error) {
        state.error = error.cause === 429 ? 'Try again in a minute.' : 'Search unavailable. Try again.'
      } finally {
        await Promise.allSettled(pending)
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
    if (!places.some(v => (v.area === p.area || (v.lat != null && p.lat != null)) && sameVenue(v, p)))
      places.push(p)
  }
  return places
}
