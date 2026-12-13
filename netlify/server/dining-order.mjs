import { argsFor } from './member.mjs'
import { diningProfile, benefitFor, recommend } from './dining.mjs'
import { exploreCatalog, contextScore } from '../../web/explore.js'
import { areas, period } from '../../web/neighborhoods.js'
import { nyClock } from '../../web/meal-time.js'
import { bookable } from '../../web/reservations.js'
import { createHash } from 'node:crypto'

const catalogs = new WeakMap()
const active = new WeakMap()

function directory(venues) {
  if (!catalogs.has(venues)) {
    const places = bookable(exploreCatalog(venues)).map((p) => ({
      ...p,
      id: p.id || 'featured-' + p.photo,
    }))
    const districts = Map.groupBy(places, (p) => p.area)
    catalogs.set(venues, { places, districts })
  }
  return catalogs.get(venues)
}

// No discovery request carries a member's merchant names. Match only known
// branches and discard descriptions, transaction amounts and dates immediately.
export async function memberDining(member, venues, now = Date.now()) {
  const { places } = directory(venues)
  async function rows(name, field) {
    const tool = member.tools.find(t => t.name === name && t.inputSchema && (!t.inputSchema.type || t.inputSchema.type === 'object'))
    const args = tool && argsFor(tool, now)
    if (!args || (field === 'transactions' && !(args.start_date && args.end_date))) return
    const result = await member.read(name, args)
    const values = [result].flat()
    if (values.some(v => !v || v.error || v.error_code || v.success === false)) return
    const payloads = values.map(v => v.data ?? v)
    if (payloads.some(v => v.error || v.error_code || v.success === false)) return
    const lists = payloads.map(v => v[field]).filter(Array.isArray)
    if (lists.length) return lists.flat()
  }
  const history = await rows('get_bilt_card_transactions', 'transactions')
  if (!history) return
  const offers = await rows('get_offers', 'offers').catch(error => {
    if (error.retryAt || error.message === 'Connect Bilt again.') throw error
  })
  const profile = diningProfile(places, history, offers, [], now, true)
  if (member.until <= Date.now() || !(profile.branches.length || profile.benefits.length)) return
  return {
    until: member.until, branches: profile.branches, kinds: profile.kinds,
    benefits: profile.benefits.map(({ name, address, expires, through }) => ({ name, address, expires, through })),
  }
}

// A session's optional contribution is limited to one exact meal, diner,
// branch and date. Persist no account data in the meal, only a revocable reference.
const signal = (m, key, pid, kind) => createHash('sha256')
  .update(JSON.stringify([m.id, m.members[key].id, m.date, pid, kind])).digest('hex')
export function groupContribution(m, key, profile) {
  if (!profile) return
  const signals = []
  for (const place of m.places) {
    if (profile.branches.includes(place.id)) signals.push(signal(m,key,place.id,'visit'))
    if (benefitFor(place,profile,m.date)) signals.push(signal(m,key,place.id,'offer'))
  }
  return { mid:m.id, until:profile.until, signals }
}
export async function loadContributions(m, readAccount, now = Date.now()) {
  if (!m?.diningRefs || m.booked) return
  const profiles = new Map()
  active.set(m, profiles)
  await Promise.all(Object.entries(m.diningRefs).map(async ([key, ref]) => {
    const u = m.members[key]
    if (!(ref.until > now) || !u || u.declined || u.needsReply) return
    const account = await readAccount(ref.store).catch(() => null)
    const row = account?.data?.sessions?.find(s => s.bilt && s.until > now &&
      s.biltGroup?.mid === m.id && s.biltGroup.until === ref.until)
    if (!row) return
    const { signals, until } = row.biltGroup
    const matched = kind => m.places.filter(p => signals.includes(signal(m,key,p.id,kind)))
    profiles.set(key, {
      until, branches: matched('visit').map(p => p.id),
      benefits: matched('offer').map(p => ({ name:p.name,address:p.address,expires:until,through:m.date })),
    })
  }))
}

// Rank against neighborhood centers. The phone keeps its own precise location,
// distance bands and list of available photos. Return only public restaurant IDs.
export function exploreOrder(venues, profile, cuisine, now = Date.now()) {
  if (!profile || profile.until <= now || !(profile.kinds?.length || profile.branches?.length || profile.benefits?.length)) return
  const { districts } = directory(venues)
  const { date, time } = nyClock(now)
  const slot = period(Math.floor(time / 60))[0]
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
export function orderTiedSeats(open, meal, venues, now = Date.now(), profileFor = (_, key) => active.get(meal)?.get(key)) {
  const first = open[0]
  if (!first || open.length < 2) return
  const delta = Math.abs(first.time - meal.time)
  const end = open.findIndex((o) => o.pref !== first.pref || Math.abs(o.time - meal.time) !== delta)
  const tied = open.slice(0, end < 0 ? open.length : end)
  const ids = new Set(tied.map((o) => o.pid))
  if (ids.size < 2 && !meal.preferBilt) return
  const diners = Object.entries(meal.members).filter(([, u]) => !u.declined && !u.needsReply)
  const profiles = diners.length < 2 ? [] : diners.map(([key]) => {
    const p = profileFor(venues, key, now)
    return p?.until <= now ? null : p
  })
  if (!meal.preferBilt && !profiles.some(Boolean)) return
  const inApp = seat => {
    const p = meal.places.find(p => p.id === seat.pid)
    const route = p?.routes?.[seat.time]
    return meal.preferBilt && p?.source === 'Bilt' && route?.method === 'api' && !route.payment
  }
  const scores = new Map()
  for (const id of ids) {
    const place = meal.places.find((p) => p.id === id)
    const shared = profiles.length > 0 && profiles.every((p) => p?.branches?.includes(id))
    const perks = profiles.filter((p) => benefitFor(place, p, meal.date, now)).length
    scores.set(id, { shared, perks })
  }
  tied.sort((a, b) => {
    const left = scores.get(a.pid),
      right = scores.get(b.pid)
    return Number(!!inApp(b)) - Number(!!inApp(a)) || Number(right.shared) - Number(left.shared) || right.perks - left.perks
  })
  open.splice(0, tied.length, ...tied)
}
