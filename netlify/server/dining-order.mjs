// This adapter has no token, network transport, account details, or checkout access.
// Keep its two simulated tool responses and all derived signals on the server.
import { argsFor, decodeToolResult, toolRequest } from './member.mjs'
import { diningProfile, benefitFor, recommend } from './dining.mjs'
import { exploreCatalog, contextScore } from '../../web/explore.js'
import { cuisineMatches } from '../../web/dining.js'
import { areas, period } from '../../web/neighborhoods.js'
import { nyClock } from '../../web/meal-time.js'
import { bookable } from '../../web/reservations.js'

const tools = [
  {
    name: 'get_bilt_card_transactions',
    purpose: 'history',
    inputSchema: {
      properties: { start_date: {}, end_date: {} },
      required: ['start_date', 'end_date'],
    },
  },
  { name: 'get_offers', purpose: 'offers', inputSchema: { properties: {} } },
]
const day = 86400000
const cuisines = ['Italian', 'American', 'Mexican', 'French', 'Japanese', 'Chinese']
const catalogs = new WeakMap()

function directory(venues) {
  if (!catalogs.has(venues)) {
    const places = bookable(exploreCatalog(venues)).map((p) => ({
      ...p,
      id: p.id || 'featured-' + p.photo,
    }))
    const districts = Map.groupBy(places, (p) => p.area)
    catalogs.set(venues, { places, districts, profiles: new Map() })
  }
  return catalogs.get(venues)
}

// The fixture is fixed independently of the shortlist, votes, budget and location.
// Two diners can have the same visits and different eligible offers.
export function sampleMember(index, places, now) {
  const pick = (id) => places.find((p) => p.id === id)
  const cuisine = cuisines[index % cuisines.length]
  const familiar = places.filter((p) => cuisineMatches(p.kind, cuisine))
  const visits = new Set([
    pick(['gran', 'pep', 'white', 'odeon'][index % 4]),
    pick(['pep', 'gran', 'bubby'][(index >>> 2) % 3]),
    familiar[(index >>> 4) % familiar.length],
    familiar[(index >>> 6) % familiar.length],
  ])
  const perk = pick(['gran', 'pep', 'white', 'odeon', 'bubby', 'nobu'][(index >>> 8) % 6])
  const merchant = (p) => ({ merchant_name: p.name, merchant_address: p.address })
  return {
    tools,
    read(name, args) {
      return decodeToolResult(respond(toolRequest(name, args)))
    },
  }
  function respond({ method, params }) {
    if (method !== 'tools/call') throw Error('Unknown sample method')
    if (params.name === 'get_bilt_card_transactions') {
      const { start_date, end_date } = params.arguments
      const transactions = [...visits]
        .filter(Boolean)
        .map((p, i) => ({
          ...merchant(p),
          amount_cents: 3200 + i * 425,
          transaction_category: 'Dining',
          status: 'POSTED',
          transaction_date: new Date(now - (3 + i * 11) * day).toISOString(),
        }))
        .filter((t) => t.transaction_date >= start_date && t.transaction_date <= end_date)
      return { structuredContent: { success: true, data: { transactions } } }
    }
    if (params.name === 'get_offers') {
      const offers = perk
        ? [
            {
              ...merchant(perk),
              is_eligible: true,
              is_active: true,
              is_redeemed: false,
              benefit_description: 'Synthetic dining credit',
              expiration_date: new Date(now + 30 * day).toISOString().slice(0, 10),
            },
          ]
        : []
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, data: { offers } }) }],
      }
    }
    throw Error('Unknown sample tool')
  }
}

// Synchronous fixture only. Never initiate network reads from a meal calculation.
export function sampleProfile(venues, seed, now = Date.now()) {
  const { places, profiles } = directory(venues)
  // The fixture uses only low bits. Cache by scenario, never by member identity.
  const scenario = parseInt(seed.slice(0, 8), 16) % 1536
  const prev = profiles.get(scenario)
  if (prev && prev.at <= now && now - prev.at < 900000) return prev
  const member = sampleMember(scenario, places, now)
  const data = {}
  for (const tool of member.tools) {
    const args = argsFor(tool, now)
    if (args) data[tool.purpose] = member.read(tool.name, args)
  }
  const profile = diningProfile(places, data.history, data.offers, [], now)
  profiles.set(scenario, profile)
  return profile
}

// Rank against neighborhood centers. The phone keeps its own precise location,
// distance bands and list of available photos. Return only public restaurant IDs.
export function exploreOrder(venues, seed, cuisine, now = Date.now()) {
  const { districts } = directory(venues)
  const { date, time } = nyClock(now)
  const slot = period(Math.floor(time / 60))[0]
  const profile = sampleProfile(venues, seed, now)
  if (!profile.kinds.length && !profile.branches.length) return
  const order = {}
  for (const [area, places] of districts) {
    const center = areas.find((a) => a.label === area) || places[0]
    order[area] = recommend(
      places,
      profile,
      date,
      now,
      cuisine,
      (p) => contextScore(p, center, slot),
      6,
    ).map((p) => p.id)
  }
  return { date, slot, order }
}

// Reorder only the tied leaders. Never change the eligible seats, times or vote scores.
export function orderTiedSeats(open, meal, venues, now = Date.now(), profileFor = sampleProfile) {
  const first = open[0]
  if (!first || open.length < 2) return
  const delta = Math.abs(first.time - meal.time)
  const end = open.findIndex((o) => o.pref !== first.pref || Math.abs(o.time - meal.time) !== delta)
  const tied = open.slice(0, end < 0 ? open.length : end)
  const ids = new Set(tied.map((o) => o.pid))
  if (ids.size < 2) return
  const diners = Object.entries(meal.members).filter(([, u]) => !u.declined && !u.needsReply)
  if (diners.length < 2) return
  const profiles = diners.map(([seed]) => profileFor(venues, seed, now))
  const scores = new Map()
  for (const id of ids) {
    const place = meal.places.find((p) => p.id === id)
    const shared = profiles.every((p) => p?.branches?.includes(id))
    const perks = profiles.filter((p) => benefitFor(place, p, meal.date, now)).length
    scores.set(id, { shared, perks })
  }
  tied.sort((a, b) => {
    const left = scores.get(a.pid),
      right = scores.get(b.pid)
    return Number(right.shared) - Number(left.shared) || right.perks - left.perks
  })
  open.splice(0, tied.length, ...tied)
}
