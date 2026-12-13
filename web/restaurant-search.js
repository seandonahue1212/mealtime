import { readListings, townListings } from './city-feed.js'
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
// Never wait for a photo download before publishing an address.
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
    function receive(batch) {
      if (state !== current) return
      for (const {place, menu, menuFor} of batch) {
        if (!place?.reviewed) continue
        if (menu?.sections?.length) warmMenu(place, menu)
        if (!menuFor) state.places.push(place)
      }
      update()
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
    if (!places.some(v => (v.area === p.area || (v.lat != null && p.lat != null)) && sameVenue(v, p)))
      places.push(p)
  }
  return places
}
