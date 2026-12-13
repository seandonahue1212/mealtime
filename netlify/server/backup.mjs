import { distance } from '../../web/area.js'
import { sameVenue } from '../../web/nyc.js'
import { applyLookup, lookup } from './bilt.mjs'
import { bookingRevision, check, match, people, venue, awaitingReplies, termsFor } from './meal.mjs'
import { discoverTerms, cachedPolicy } from './string.mjs'
import { pages } from './terms.mjs'
import { localWindow } from './tables.mjs'

export function checkBackup(m, rev) {
  check(!m.booked && !m.reserving && !awaitingReplies(m) && m.places.length < 20 &&
    !(m.rechecking?.until > Date.now()) && bookingRevision(m) === rev,
    'The plan changed. Review the latest shortlist.')
  const { open, ask } = match(m)
  check(!open.length && !ask, 'Review the current seating first.')
}

// Resolve directory IDs on the server. Never forward votes, budgets or diners to discovery.
export async function findBackup(m, ids, verified, customer, policy = discoverTerms, inventory = lookup) {
  const center = m.zone || m.places.find(p => Number.isFinite(p.lat) && Number.isFinite(p.lon))
  if (!center) return {}
  const choices = []
  for (const id of ids) {
    let p
    try { p = venue({ id }, verified) } catch { continue }
    const miles = distance(center, p)
    if (miles === null || miles > (m.zone?.radius ?? 2) || cachedPolicy(p.id).policyReview ||
        [...m.places, ...choices].some(other => sameVenue(p, other))) continue
    choices.push(p)
  }
  const count = people(m).length
  // Prefer nearby branches with published group rules. Check at most three.
  choices.sort((a,b) => Number(!!pages[b.id])-Number(!!pages[a.id]) || distance(center,a)-distance(center,b))
  const suggestions = []
  let timer, closed = false
  async function inspect(p) {
    const window = localWindow(m, p)
    if (!window) return
    const trial = { ...m, places:[p] }
    const [terms, found] = await Promise.allSettled([policy(p),
      customer ? inventory(customer, trial, p.id) : null])
    if (closed) return
    if (terms.value) p.termsData = terms.value
    if (found.value) applyLookup(trial, found.value)
    else {
      // Only test the group's feasibility here. Never publish simulated inventory.
      Object.assign(p, { checked:Date.now(), count, times:Array.from(
        {length:window.end-window.start+1}, (_,i) => window.start+i) })
    }
    const slot = match(trial).open.find(s => !termsFor(p, m.date, s.time, count).uncertain)
    if (!slot) return
    suggestions.push({ id:p.id, name:p.name, address:p.address, miles:distance(center,p),
      known:!!(pages[p.id] || p.termsData), ...(found.value && {time:slot.time, checked:p.checked}) })
  }
  try {
    await Promise.race([Promise.allSettled(choices.slice(0,3).map(inspect)),
      new Promise(resolve => { timer = setTimeout(resolve, 15000) })])
  } finally { closed = true; clearTimeout(timer) }
  suggestions.sort((a,b) => Number(!!b.checked)-Number(!!a.checked) || Number(b.known)-Number(a.known) ||
    Math.abs(a.time-m.time)-Math.abs(b.time-m.time) || a.miles-b.miles)
  return suggestions[0] || {}
}
