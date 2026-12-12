import { diningProfile, unmatched, merchant, recommend } from '../web/dining.js'
import { venues as regular } from '../netlify/server/meal.mjs'
import { featured } from '../web/neighborhoods.js'
const venues = [...regular, ...featured]

// Only populate fields which a read-only tool actually advertises.
function argsFor(tool, now, restaurant = '') {
  const spec = tool.inputSchema || {},
    args = {}
  const date = (days) => {
    const iso=new Date(now - days * 86400000).toISOString()
    return tool.name==='get_bilt_card_transactions' ? iso : iso.slice(0,10)
  }
  for (const [k, p] of Object.entries(spec.properties || {})) {
    const key = k.replaceAll('_', '').toLowerCase()
    if (
      restaurant &&
      ['query', 'searchquery', 'searchterm', 'restaurantname', 'name'].includes(key)
    )
      args[k] = restaurant
    else if (p.default != null) args[k] = p.default
    else if (['startdate', 'fromdate', 'datefrom'].includes(key)) args[k] = date(90)
    else if (['enddate', 'todate', 'dateto'].includes(key)) args[k] = date(0)
    else if (['pagesize', 'limit', 'count'].includes(key))
      args[k] = Math.min(p.maximum || 50, tool.purpose === 'search' ? 12 : 50)
    else if (tool.purpose === 'search') {
      if (
        ['city', 'location', 'locationquery', 'neighborhood'].includes(key) &&
        p.type === 'string'
      )
        args[k] = 'Tribeca, New York'
      if (['latitude', 'lat'].includes(key)) args[k] = 40.717
      if (['longitude', 'lng', 'lon'].includes(key)) args[k] = -74.007
      if (['query', 'searchquery', 'searchterm'].includes(key)) args[k] = 'Tribeca, New York'
    }
    if (p.enum && !p.enum.includes(args[k])) delete args[k]
  }
  if (restaurant && !Object.values(args).includes(restaurant)) return null
  if ((spec.required || []).some((k) => args[k] === undefined)) return null
  return args
}
async function collect(member, now = Date.now(), offersOnly = false) {
  const data = {},
    succeeded = []
  for (const purpose of (offersOnly ? ['offers'] : ['history', 'offers', 'search'])) {
    if (member.manual?.[purpose]) {
      data[purpose] = member.manual[purpose]
      succeeded.push(purpose)
      continue
    }
    const tools = member.tools
      .filter((t) => t.purpose === purpose)
      .sort((a, b) => Number(b.name === 'get_offers') - Number(a.name === 'get_offers'))
    for (const t of tools.slice(0, 2)) {
      const args = argsFor(t, now)
      if (!args) continue
      try {
        const value = await member.read(t.name, args)
        const results = Array.isArray(value) ? value : [value]
        if (!results.some(v => v && typeof v === 'object' && v.success !== false && !v.error && !v.error_code)) continue
        ;(data[purpose] ??= []).push(value)
        if (!succeeded.includes(purpose)) succeeded.push(purpose)
        if (purpose !== 'offers') break
      } catch {
        /* A missing card or tool must not block the other reads. */
      }
    }
  }
  // Resolve at most three unrecognized dining merchants inside Bilt itself.
  // Never pass a transaction description or amount to a search service.
  if (!offersOnly && !member.manual?.search) {
    const search = member.tools.find((t) => t.purpose === 'search')
    if (search) {
      const names = unmatched(venues, data.history)
      const lookups = await Promise.all(
        names.map(async (name) => {
          const args = argsFor(search, now, name)
          if (!args) return
          try {
            return await member.read(search.name, args)
          } catch {
            return null
          }
        }),
      )
      data.search = [data.search, ...lookups]
    }
  }
  const profile = diningProfile(venues, data.history, data.offers, data.search, now)
  return { profile, succeeded }
}
// One read per connection, including concurrent page loads. Only recognized
// directory matches and cuisine signals are needed for nearby ranking.
async function recommendations(member, current, date, cuisine) {
  if (!current() || !['offers', 'historyAndOffers'].includes(member.scope)) return {}
  if (!member.summary) {
    const source = {
      tools: member.tools,
      read(name, args) {
        if (!current()) throw Error('Connection closed.')
        return member.read(name, args)
      },
    }
    member.summary = collect(source, Date.now(), member.scope === 'offers').then(({profile}) => {
      const known = new Set(venues.map(p => merchant(p.name)))
      return {
        at: profile.at,
        kinds: profile.kinds,
        visited: profile.visited.filter(name => known.has(name)),
        benefits: profile.benefits.filter(p => known.has(merchant(p.name))),
        extra: [],
      }
    })
  }
  const profile = await member.summary
  if (!current() || !(profile.kinds.length || profile.visited.length || profile.benefits.length)) return {}
  const order = recommend(regular, profile, date, Date.now(), cuisine).map(p => p.id)
  return {order, profile}
}
export { argsFor, collect, recommendations }
