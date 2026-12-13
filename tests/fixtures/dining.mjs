import { argsFor, decodeToolResult, toolRequest } from '../../netlify/server/member.mjs'
import { diningProfile } from '../../netlify/server/dining.mjs'
import { exploreCatalog } from '../../web/explore.js'
import { cuisineMatches } from '../../web/dining.js'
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
