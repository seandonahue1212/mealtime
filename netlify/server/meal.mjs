import { evaluate, incompatible, pages } from './terms.mjs'
import { orderTiedSeats } from './dining-order.mjs'
import { allergens, bookingDiet } from '../../web/allergens.js'
import { futureSeating, futureMessage, seatingInstant } from '../../web/meal-time.js'
import { sameVenue } from '../../web/nyc.js'
import { publicLinks, reservation } from '../../web/reservations.js'
import { cuisineMatches } from '../../web/dining.js'
import { cityForArea, zoneForArea } from './cities.mjs'
import { directoryVenue } from './nyc.mjs'
import { menuLocation } from './menu-match.mjs'
import { cachedPolicy, lastPolicyChange } from './string.mjs'
import { randomBytes, createHash } from 'node:crypto'
export const id = () => randomBytes(20).toString('hex')
export const hash = (s) => createHash('sha256').update(String(s)).digest('hex')
export function check(ok, msg = 'Not available') {
  if (!ok) throw Error(msg)
}
const clean = (s, n = 60) =>
  String(s ?? '')
    .replace(/[\x00-\x1f]/g, ' ')
    .trim()
    .slice(0, n)
const num = (n, min = 0, max = 1439) => {
  check(Number.isInteger(n) && n >= min && n <= max, 'Check the time or number.')
  return n
}
const familyStyle = {
  recommended: 6,
  rule: 'Family style costs $95 per person before tax and tip. Recommended for parties of 6 or more and required for 12 or more.',
}
export const venues = [
  {
    id: 'gran',
    name: 'Gran Morsi',
    img: 10,
    address: '22 Warren St, New York',
    kind: 'Italian',
    url: 'https://www.granmorsi.com/menu',
    book: 'https://www.granmorsi.com/',
    lat: 40.71424,
    lon: -74.00764,
    price: 95,
    threshold: 12,
    ...familyStyle,
  },
  {
    id: 'pep',
    name: 'Pepolino',
    img: 12,
    address: '281 W Broadway, New York',
    kind: 'Tuscan',
    url: 'https://www.pepolino.com/',
    book: 'https://www.pepolino.com/',
    lat: 40.7209,
    lon: -74.005,
    rule: 'If one diner picks the prix fixe menu, the whole table must participate.',
  },
  {
    id: 'white',
    name: 'One White Street',
    img: 9,
    address: '1 White St, New York',
    kind: 'Contemporary',
    url: 'https://onewhitestreetnyc.com/faqs',
    book: 'https://onewhitestreetnyc.com',
    lat: 40.719,
    lon: -74.0067,
    threshold: 6,
    minimum: 2500,
    rule: 'For 6 or more, the food and beverage minimum is $2,500 per group.',
  },
  {
    id: 'bubby',
    name: 'Bubby’s',
    kind: 'American',
    address: '120 Hudson St, New York',
    img: 11,
    lat: 40.71955,
    lon: -74.0085,
    url: 'https://www.bubbys.com/',
    book: 'https://www.bubbys.com/',
  },
  {id:'odeon',name:'The Odeon',kind:'French',img:13,address:'145 W Broadway, New York',
    lat:40.71697,lon:-74.00788,book:'https://www.theodeonrestaurant.com/'},
  {id:'tamarind',name:'Tamarind Tribeca',kind:'Indian',img:14,address:'99 Hudson St, New York',
    lat:40.71914,lon:-74.00895,book:'https://www.tamarindtribeca.com/'},
  {id:'nobu',name:'Nobu Downtown',kind:'Japanese',img:15,address:'195 Broadway, New York',
    lat:40.71103,lon:-74.00957,book:'https://www.noburestaurants.com/downtown/'},
]
export function venue(x, verified) {
  if (verified?.has(x.id)) return { ...verified.get(x.id) }
  const branch = directoryVenue(x.id)
  if (branch) return { ...(venues.find(v => sameVenue(v, branch)) || branch) }
  check(!/^(nyc-|featured-|us-)/.test(x.id), 'Restaurant unavailable. Choose another location.')
  const v = venues.find(
    (y) => x.id === y.id || sameVenue({ name: clean(x.name), address: clean(x.address, 100) }, y),
  )
  if (v) return { ...v }
  const name = clean(x.name)
  check(name, 'Enter a restaurant name.')
  return {
    name,
    id: id().slice(0, 14),
    img: 13,
    address: clean(x.address, 100),
    kind: clean(x.kind, 35) || 'Restaurant',
    book: reservation(x)?.slice(0, 450) || '',
  }
}
function reply(x) {
  const start = num(x.start),
    end = num(x.end)
  check(typeof (x.diet ?? '') === 'string' && (x.diet || '').length <= 500, 'Review dietary needs before saving.')
  check(start <= end, 'Choose an end time after the start.')
  const diet = clean(x.diet, 500)
  return {
    name: clean(x.name, 22) || 'Guest',
    start,
    end,
    budget: num(x.budget || 0, 0, 100000),
    cuisine: clean(x.cuisine, 45),
    diet,
    bookingDiet: x.shareAllergies === false ? '' : bookingDiet(diet, x.bookingDiet),
    shareAllergies: x.shareAllergies === true || undefined,
    declined: !!x.declined,
  }
}
function locationFields(x, previous) {
  const area = clean(x.area)
  const zone = x.zone === undefined && area === previous?.area ? previous.zone : x.zone
  if (zone == null) {
    check(area, 'Enter a location or choose an area on the map.')
    return { area, zone: null, timeZone:zoneForArea(area) }
  }
  const { lat, lon, radius } = zone
  check(
    [lat, lon, radius].every(Number.isFinite) &&
      Math.abs(lat) <= 85 &&
      Math.abs(lon) <= 180 &&
      radius >= 0.05 &&
      radius <= 1.5,
    'Choose a valid map area with a radius of 0.05 to 1.50 miles.',
  )
  return { area: area || 'Pinned area', timeZone:zoneForArea(area), zone: { lat, lon, radius } }
}
export function create(x, key, verified) {
  const host = hash(key)
  const m = {
    id: id(),
    host,
    rev: 1,
    plan: 1,
    time: num(x.time),
    ...locationFields(x),
    title: clean(x.title, 40) || 'Dinner',
    date: x.date,
    invite: !!x.invite,
    suggest: !!x.suggest,
    style: 'card',
    members: {},
    places: [],
    messages: [],
    invites: {},
    denied: [],
    accept: [],
    votes: {},
    pending: {},
    seen: Date.now(),
  }
  check(futureSeating(m.date, m.time, Date.now(), m.timeZone), futureMessage)
  m.members[host] = { ...reply(x), id: id(), declined: false }
  for (const p of (x.places ?? []).slice(0, 20)) {
    let v = venue(p, verified)
    if (!m.places.some((a) => sameVenue(a, v))) m.places.push(v)
  }
  return m
}
export const people = (m) => Object.values(m.members).filter((a) => !a.declined && !a.needsReply)
// All surfaces use the same service, party and dedicated price check. Only
// restaurant terms and freshness metadata are sent to clients.
export function termsFor(place, date, time, count) {
  // Older plans can have inventory but no discovery record yet. Hold
  // commitments during the first asynchronous check, including on a restart.
  const pending = !place.termsData && !place.termsPending && process.env.STRING_API_KEY?.trim()
  return evaluate(pending ? { ...place, termsPending:true } : place,
    date, time, count, Date.now(), !!cachedPolicy(place.id).policyReview)
}
// A cancellation window or a dietary rule alone cannot establish the
// compulsory spend or the size of ordinary tables at a discovered branch.
const confirmationKey = (m,p,time) => hash(JSON.stringify([
  p.id, m.plan, m.date, time, m.roster, partyKey(m), p.checked, p.termsData?.checkedAt,
]))
export function seatTerms(m, p, time, group = people(m)) {
  const info = termsFor(p, m.date, time, group.length)
  const sources = p.termsData?.sources
  // Old discovery results don't become reviewed policies when a dedicated
  // reservation page is added to the registry.
  if (info.uncertain || info.problem || !sources?.length ||
      (Object.hasOwn(pages,p.id) && sources[0].url === pages[p.id])) return info
  // The same question appears for every shared party, regardless of which
  // diners entered a private limit. Solo hosts know their own preferences.
  const missingSpend = info.each == null && info.minimum == null && (group.length > 1 || group[0]?.budget)
  const missingSize = group.length >= 7 && info.max == null && !info.contact && !info.privateFrom
  const report = p.directTerms?.[time]
  if (report && report.key === confirmationKey(m,p,time)) {
    const each = Math.max(info.each || 0, Math.ceil((info.minimum || 0)*100/group.length)/100, report.cents / 100)
    const cost = each ? '$' + each + ' minimum per person' : 'no minimum spend'
    return { ...info, each, state:'reported', detail:[info.detail,
      'Host confirmed with the restaurant for ' + group.length + ' diners, ' + cost + '.'].filter(Boolean).join(' · ') }
  }
  if (!missingSpend && !missingSize) return info
  return { ...info, uncertain:true, state:'incomplete', detail:[info.detail,
    'Party size or minimum spend unverified.'].filter(Boolean).join(' · ') }
}
export function policyStatus({ status, mode, checkedAt }) {
  return { status, mode, checkedAt }
}
// Approval follows a diner and the actual menu obligation. Inventory refreshes
// and unrelated replies can change the meal revision without changing either.
export function menuAgreement(m, seat = m.booked ?? match(m).open[0]) {
  const place = m.places.find(p => p.id === 'gran')
  if (!place || (m.booked && m.booked.pid !== place.id)) return { participants: [], pending: false }
  const group = people(m)
  const info = termsFor(place, m.date, seat?.pid === place.id ? seat.time : m.time, group.length)
  const required = group.length >= place.threshold
  const fee = info.fee || 0
  const price = Math.round(place.price * (100 + fee)) / 100
  const unavailable = !!(place.termsPending || info.uncertain || info.problem || cachedPolicy(place.id).policyReview ||
    info.minimum || info.deposit || (info.each && info.each !== place.price))
  const change = lastPolicyChange(place.id)
  const version = hash(JSON.stringify(['gran', m.date, m.plan, m.menuVersion || 0, change,
    place.threshold, required, place.price, fee, info.each, info.minimum, info.deposit, unavailable]))
  const quote = { required, price, fee, version, unavailable }
  const participants = unavailable ? [] : group.filter(({ id, menu }) =>
    // Legacy checkboxes only establish interest in the optional $95 menu.
    menu === true ? !required && !change && price === 95 :
      menu?.id === id && menu.version === version && menu.price === price)
  return { quote, participants, pending: required && participants.length < group.length }
}
export const menuParty = m => hash(menuAgreement(m).participants.map(u => u.id).sort().join(','))
export const awaitingReplies = m => Object.values(m.members).filter(u => u.needsReply).length
// No diner identity, unshared needs, budgets or free-form profile fields leave the meal.
export function reservationNote(m) {
  const counts = new Map()
  for (const u of people(m)) {
    // Honor the per-meal choice stored by older versions.
    const selected = u.shareAllergies === true ? u.diet : bookingDiet(u.diet, u.bookingDiet)
    for (const name of allergens(selected)) {
      const key = name.toLowerCase()
      const entry = counts.get(key) || { name, count: 0 }
      entry.count++
      counts.set(key, entry)
    }
  }
  const items = [...counts.values()].map(({ name, count }) => name + (count > 1 ? ' (' + count + ' diners)' : ''))
  return items.length ? 'Food allergies: ' + items.join(', ') + '. Please discuss with diners before serving.' : ''
}
// These updates change the stream cursor without changing a reviewed booking.
export const bookingRevision = m => m.bookingRev ?? m.rev
export function advanceRevision(m, action) {
  if (action === 'checkpoint' || action === 'message' || action === 'vote' || action === 'decline') m.bookingRev = bookingRevision(m)
  else delete m.bookingRev
  m.rev++
}
export const partyKey = m => hash(people(m).map(u=>u.id).sort().join(','))
export function quoteKey(m){
  const seat=m.booked??match(m).open[0]
  const place=m.places.find(p=>p.id==='gran')
  const info=termsFor(place||{},m.date,seat?.time??m.time,people(m).length)
  return hash(JSON.stringify([m.plan,m.date,seat?.time??m.time,seat?.pid,place?.price,
    partyKey(m),menuParty(m),menuAgreement(m,seat).quote?.version,m.menuRound||0,info.detail]))
}
const slotKey = (m, p, t) => [m.plan, m.roster || 0, p.id, t, p.checked].join(':')
const expiresAt = p => p.checked + (p.source === 'Bilt' || p.source === 'String' ? 5 : 15) * 60000
function slots(m, p, expired = false) {
  if (!p.checked || awaitingReplies(m) || p.count !== people(m).length) return null
  const stale = Date.now() >= expiresAt(p)
  return stale === expired ? p.times.filter(t => futureSeating(m.date, t, Date.now(), m.timeZone)) : null
}
function partySizeIssue(p, times, count) {
  if (times?.length) return
  if (times && p.source === 'String' && p.partySizeIssue) return p.partySizeIssue
  // Older Nobu checks only saved checkFailed. Its OpenTable widget at
  // 195 Broadway rejected one diner and offered seats for two on 2026-12-13.
  if (p.checkFailed && p.id === 'nobu' && count === 1) return 'small'
}
export function possibleDuringWindow(m, p, window) {
  // Reuse the actual per-seat rule checks, including private budget limits.
  const status = match({ ...m, places: [p] }, { window }).statuses[p.id]
  return status === 'unknown'
}
export function match(m, { includeExpired = false, window } = {}) {
  const group = people(m),
    uncertain = new Set(),
    open = [],
    recoverable = [],
    asks = [],
    statuses = {}
  for (const p of m.places) {
    const times = slots(m, p)
    const eligible = (t, info = seatTerms(m,p,t,group)) => {
      if (info.problem || incompatible(info,group)) return 'terms'
      if (group.some(u=>u.budget && Math.max(info.each||0,(info.minimum||0)/group.length)>u.budget))
        return info.state === 'reported' && group.length > 1 ? 'terms' : 'review'
      return ''
    }
    statuses[p.id] = times === null ? 'unknown' : times.length ? 'conflict' : 'sold'
    if (window) {
      statuses[p.id] = 'terms'
      for (let t = window.start; t <= window.end; t++) {
        if (!eligible(t)) { statuses[p.id] = 'unknown'; break }
      }
      continue
    }
    const candidates = times ?? (includeExpired && slots(m, p, true))
    if (!candidates || !candidates.length) {
      // A restaurant taking larger groups by phone can have no online
      // inventory. Preserve the direct path without manufacturing a seat.
      const info = seatTerms(m,p,m.time,group)
      statuses[p.id] = eligible(m.time, info) ||
        (info.contact || partySizeIssue(p,times,group.length) ? 'contact' : statuses[p.id])
      continue
    }
    // A listed time requiring another checkout cannot lead the shortlist
    // or trigger a private schedule change. This also covers older links.
    const supported = times ? candidates.filter(t => {
      const route = p.routes?.[t]
      return !(p.source === 'Bilt' && route && (route.method !== 'api' || route.payment)) &&
        !seatTerms(m,p,t,group).cardRequired
    }) : candidates
    if (!supported.length) {
      statuses[p.id] = candidates.every(t => p.routes?.[t]?.payment || seatTerms(m,p,t,group).cardRequired)
        ? 'payment' : 'unsupported'
      continue
    }
    const options = supported.filter(t => {
      const info = seatTerms(m,p,t,group)
      if (info.uncertain) uncertain.add(p.id + '/' + t)
      return !eligible(t, info)
    })
    if(!options.length) statuses[p.id]=eligible(supported[0])
    for (const t of options) {
      const k = slotKey(m, p, t),
        out = group.filter((u) => t < u.start || t > u.end)
      const denied = m.denied.some(a=>out.some(u=>u.id===a.id &&
        (a.time===t || (a.time>u.end && t>u.end) || (a.time<u.start && t<u.start))))
      if (denied) continue
      const missing = out.filter(
        (u) => !m.accept.some((a) => a.time === t && a.id === u.id && a.plan === m.plan),
      )
      // Expired checks can document an external booking, never offer seats or ask for consent.
      if (!times) {
        if (!missing.length) recoverable.push({ pid: p.id, time: t })
        continue
      }
      const pref = group.reduce(
        (s, u) =>
          s +
          (m.votes[u.id]?.[p.id] || 0) +
          (cuisineMatches(p.kind, u.cuisine) ? 1 : 0),
        0,
      )
      if (!missing.length) {
        open.push({ pid: p.id, time: t, pref })
        statuses[p.id] = 'fit'
      } else {
        const requests = missing.map(u => {
          const from = t < u.start ? u.start : u.end
          return { id: u.id, time: t, pid: p.id, from, delta: Math.abs(t - from), key: k }
        })
        const peak = Math.max(...requests.map(r => r.delta))
        if (peak <= 30) asks.push({ requests, peak, time: t, pref,
          total: requests.reduce((sum, r) => sum + r.delta, 0) })
      }
    }
  }
  const rank = (a, b) => Math.abs(a.time - m.time) - Math.abs(b.time - m.time) || b.pref - a.pref
  // Keep a host's explicit proposal. Otherwise prefer seats whose terms
  // don't require another check, including when choosing a private request.
  const needsCheck = s => Number(uncertain.has((s.pid ?? s.requests[0].pid) + '/' + s.time))
  const byTerms = (a, b) => needsCheck(a) - needsCheck(b)
  open.sort(rank)
  orderTiedSeats(open, m, venues)
  if (uncertain.size) open.sort(byTerms)
  const chosen = open.findIndex(o=>o.pid===m.proposal?.pid && o.time===m.proposal.time)
  if(chosen>0) open.unshift(...open.splice(chosen,1))
  asks.sort((a,b)=>byTerms(a,b) || a.requests.length-b.requests.length || a.peak-b.peak || a.total-b.total || rank(a,b))
  const requests = open.length || m.booked || m.reserving || m.rechecking?.until>Date.now() ? [] : (asks[0]?.requests || [])
  return { open, ask: requests[0] ?? null, requests, statuses, recoverable }
}
export const member = (m, key) => m.members[hash(key)]
export function hasReply(m, key) {
  const me = hash(key)
  return !!(m.members[me] || m.pending[me] || m.declines?.[me] || m.reinvited?.[me])
}
// Older restricted invitations put a "no" in the approval queue. Those replies
// came from a host link and must never be presented or admitted as requests.
const approvalRequests = m => Object.entries(m.pending).filter(([, guest]) => !guest.declined)
const declinedLink = (m, me) => m.pending[me]?.declined
  ? Object.keys(m.invites).find(k => !m.invites[k].byGuest)
  : m.declines?.[me]
// Publish the shared decision without the private request, its author or anyone's limits.
export function mealTiming(m, { open, ask }) {
  const option = m.booked || m.reserving || open[0] || ask
  const place = option && m.places.find(p => p.id === option.pid)
  return {
    original: m.time,
    current: option?.time ?? m.time,
    state: m.booked ? 'booked' : m.reserving ? 'reserving' : ask ? 'waiting' : option ? 'proposed' : 'planning',
    checkedAt: place?.checked || Math.max(0, ...m.places.map(p => p.checked || 0)) || null,
    expiresAt: place?.checked && !m.booked && !m.reserving
      ? Math.min(expiresAt(place), seatingInstant(m.date, option.time, m.timeZone)) : null,
  }
}
const checksEnded = 'Automatic checks ended. Reconnect Bilt or enter times directly.'
// Earlier workers cleared the pending flag and left this message only
// when they retired unfinished work. Restore that intent on the next edit.
const pendingCheck = m => !!m.recoverNeeded || (!m.autoCheck && m.checkError === checksEnded)
// Discard partial rows so a new opt-in always checks the current party.
export function pauseChecks(m) {
  if (m.autoUntil <= Date.now()) m.autoEnded = true
  delete m.autoGrant
  delete m.autoLocal
  delete m.autoUntil
  m.autoCheck = false
  if (m.rechecking?.auto) {
    delete m.rechecking
    m.recoverNeeded = true
  }
  if (m.recoverNeeded) m.checkError = checksEnded
}
export function decisionTerms(m, place, { open, ask }) {
  const seat = [m.booked, ask].find(s => s?.pid === place.id) ?? open.find(s => s.pid === place.id)
  return seatTerms(m, place, seat?.time ?? m.time)
}
function recoveryView(m, statuses, decisions) {
  const job = m.rechecking
  const interrupted = job && job.until <= Date.now()
  const retry = interrupted && !job.publicTables && job.retries === 0 && (!job.auto || m.autoCheck)
  const background = m.autoCheck && (m.autoGrant || m.autoLocal) && m.autoUntil > Date.now()
  const pending = pendingCheck(m)
  const paused = m.autoCheck && !background ? (m.autoUntil <= Date.now() ? 'expired' : 'enable') :
    !m.autoCheck && (pending || m.autoEnded) ? 'expired' : undefined
  const progress = { checked: 0, failed: 0, pending: 0, total: m.places.length, remaining: 0 }
  for (const p of m.places) {
    const received = !interrupted && job?.rows?.some(row => row.pid === p.id && row.data)
    if (received) progress.checked++
    else if (p.checkFailed) progress.failed++
    else if (slots(m, p)) progress.checked++
    else if (statuses[p.id] === 'unknown' || m.checkResult?.remaining?.includes(p.id)) progress.remaining++
    if (decisions.get(p).uncertain) progress.pending++
  }
  return {
    progress,
    ...(background && { autoUntil:m.autoUntil }), autoPaused:paused,
    preferBilt: !!m.preferBilt, autoCheck: !!background, recoverNeeded: !!(pending || retry || (paused && job?.auto)),
    checkError: paused && (pending || job?.auto) ? (paused === 'enable' ?
      'Enable background checks to resume or enter times directly.' : checksEnded)
      : interrupted && retry && job.auto && background ? 'Check interrupted. Automatic retry pending.'
      : interrupted ? retry ? 'Check interrupted. Reconnect Bilt to resume or enter times directly.'
      : 'Check interrupted. Check tables again or enter times directly.' : m.checkError,
    confirmation: m.confirmation,
  }
}
export function getView(m, key, code) {
  check(!m.demo, 'This sample has been retired. Start a new meal.')
  const me = hash(key), u = m.members[me], host = me === m.host
  const ticket = (m.reinvited?.[me] && {}) || m.invites[hash(code)]
  const { id: mid, title, area, date, time, invite, suggest, style, rev, booked } = m
  if (u?.declined || m.invites[declinedLink(m, me)] || (m.reinvited?.[me] && m.declines?.[me])) {
    return {
      id: mid, title, area, date, time, invite, rev, agreement:m.agreement, dateVersion: m.dateVersion || 0,
      ...(!booked && !m.reserving && { timing: mealTiming(m, match(m)) }),
      me: { ...(!booked && u), declined: true, excluded: !!u?.excluded }, guests: [],
      needsAdmission: !u && !invite && !m.reinvited?.[me], closedForMe: !!booked,
    }
  }
  const guests = people(m).map(({ name, id }) => ({ name, id }))
  const meta = {
    id: mid,
    title,
    area,
    // Keep older meals editable without rewriting stored plans on read.
    city: cityForArea(area),
    timeZone: m.timeZone,
    zone: m.zone ? { ...m.zone, radius: Math.min(m.zone.radius, 1.5) } : null,
    date,
    time,
    invite,
    suggest,
    style,
    rev,
    bookingRev: bookingRevision(m),
    dateVersion: m.dateVersion || 0,
    booked,
    guests,
    organizer: m.members[m.host].name,
    agreement: m.agreement,
    planIssue: m.planIssue,
  }
  if (!u) {
    if (m.rejected?.[me] || (booked && m.pending[me]) || m.pending[me]?.declined || (m.declines?.[me] && !ticket))
      return { id: mid, closed: true, rev }
    if (m.pending[me]) return { id: mid, pending: true, rev, title, area, date, time, timing: mealTiming(m, match(m)) }
    check(
      ticket && (!ticket.byGuest || invite) && !booked,
      'This invitation is closed. Ask the host for a fresh link.',
    )
    return {
      ...meta,
      timing: mealTiming(m, match(m)),
      invited: true,
      needsAdmission: !invite && !m.reinvited?.[me],
      places: m.places.map(({ name, id, img }) => ({ name, id, img })),
    }
  }
  const { open, ask, requests, statuses, recoverable } = match(m, {
    includeExpired: host && !booked && !m.reserving,
  })
  const menu = menuAgreement(m, booked ?? open[0] ?? null)
  const decisions = new Map(m.places.map(place => [place, decisionTerms(m, place, { open, ask })]))
  const menuRequired = !!menu.quote?.required && (booked ?? open[0])?.pid === 'gran' && !m.reserving
  return {
    ...meta,
    host,
    timing: u.needsReply && booked ? undefined : mealTiming(m, { open, ask }),
    proposal: !booked && !m.reserving && open[0] ? {pid:open[0].pid,time:open[0].time} : undefined,
    checking:!!(m.rechecking?.until>Date.now()),
    ...(host && recoveryView(m, statuses, decisions)),
    me: { ...u, menu: menu.participants.includes(u) },
    version: [m.plan, m.booked?.at || 0, m.reopened?.at || 0,
      ...(booked && menuRequired ? [menu.quote.version, menu.pending, m.menuRound || 0] : [])].join('-'),
    ...(host ? { recoverable } : {}),
    booked: u.needsReply ? undefined : booked,
    closedForMe: !!booked && !!u.needsReply,
    awaiting: awaitingReplies(m),
    acceptedTimes: m.accept.filter(a => a.id === u.id && a.plan === m.plan).map(a => a.time),
    reopened: !m.booked && m.reopened,
    reserving: m.reserving,
    ...(host && m.staging ? { checkout: { partyChanged: !!m.staging.party && m.staging.party !== menuParty(m) || !!m.staging.quote && m.staging.quote!==quoteKey(m), handedOff:m.staging.handedOff, access:m.staging.access, status:m.staging.status, count:m.staging.count, date:m.staging.date, verifiedAt:m.staging.verifiedAt, webhookVerified:m.staging.webhookVerified, pendingProof:m.staging.pendingProof, partialRefund:m.staging.webhookVerified && m.staging.notice?.refund==='PARTIAL', expiresAt:m.staging.expiresAt } } : {}),
    places: m.places.map(place => {
      // Check freshness before stripping private provider data. Only the host
      // needs the remaining inventory and provider-specific booking options.
      const times = slots(m, place)
      const { biltId, routes, termsData, directTerms, partySizeIssue:storedIssue, ...v } = place
      const issue = partySizeIssue(place,times,guests.length)
      const visible = publicLinks(v)
      const site = venues.find(p => p.id === v.id)?.book || menuLocation(v.id)?.url
      if (site) visible.book = site
      const detailAt = t=>seatTerms(m,place,t)
      const { policy, policyReview } = cachedPolicy(v.id)
      const terms = decisions.get(place)
      const byTime = host && times && times.map(time => [time, detailAt(time)])
      return {
        ...visible,
        // Older plans only described the twelve-person requirement.
        ...(v.id === 'gran' && familyStyle),
        ...(policy && { policy:policyStatus(policy) }),
        ...(policyReview && { policyReview }),
        terms:terms.detail,
        termsState:terms.state,
        ...((terms.contact || issue) && {contactRequired:true}),
        ...(issue && {partySizeIssue:issue}),
        termsUnclear:!!(terms.uncertain || v.termsPending),
        ...(byTime && {
          slotTerms:Object.fromEntries(byTime.map(([time, terms]) => [time, terms.detail])),
          slotStates:Object.fromEntries(byTime.map(([time, terms]) => [time, terms.state])),
          ...(byTime.some(([, info]) => info.cardRequired) && {
            cardRequiredAt:byTime.filter(([, info]) => info.cardRequired).map(([time]) => time),
          }),
          slotUnclear:byTime.filter(([, terms]) => terms.uncertain).map(([time]) => time),
        }),
        times: host || !times ? times : open.filter(s => s.pid === v.id).map(s => s.time),
        ...(host && times && routes ? { routes } : {}),
      }
    }),
    messages: m.messages,
    open: (booked || m.reserving ? [] : open).map(({ pid, time, pref }) => ({
      pid,
      time,
      ...(host ? { pref: pref === open[0].pref ? 1 : 0 } : {}),
    })),
    statuses,
    ask: requests.find(r => r.id === u.id) || null,
    waiting: !!ask,
    requests: host ? approvalRequests(m).map(([, { name, id }]) => ({ name, id })) : [],
    votes: m.votes[u.id] || {},
    menuQuote: menu.quote,
    menuAgree: menu.participants.length,
    menuRequired,
    menuPending: menuRequired && menu.pending,
  }
}
// An invitation link can be reused, so it cannot tell us the party size.
// A positive RSVP must name the exact invitation the diner reviewed.
export function agreeOnTable(m, request, place, until) {
  const { count, mode } = request
  check(place && Number.isInteger(count) && count >= 2 && count <= 32 &&
    ['walk','reserve'].includes(mode) && request.confirmed === true &&
    request.time === m.time && request.date === m.date, 'Review the restaurant, time and party size.')
  check(mode !== 'reserve' || until > Date.now(), 'Review live availability again.')
  const agreement = { id:id(), pid:place.id, name:place.name, address:place.address, mode, count,
    date:m.date, time:m.time, until }
  m.agreement = agreement
  m.members[m.host].agreementId = agreement.id
}
export function allConfirmed(m) {
  const a = m.agreement, group = people(m)
  return !!a && !m.booked && !m.reserving && !awaitingReplies(m) && !approvalRequests(m).length &&
    group.length === a.count && group.every(u => u.agreementId === a.id && u.start <= a.time && a.time <= u.end) &&
    m.time === a.time && m.date === a.date && m.places.some(p => p.id === a.pid) &&
    !Object.keys(m.reinvited || {}).some(k => !m.members[k] && !m.declines?.[k])
}
export function finishWalkIn(m) {
  if (m.agreement?.mode !== 'walk' || !allConfirmed(m)) return
  const { pid, time, count } = m.agreement
  const place = m.places.find(p => p.id === pid)
  const info = termsFor(place,m.date,time,count)
  if (!futureSeating(m.date,time,Date.now(),m.timeZone) || info.closed || info.privateFrom ||
      incompatible(info,people(m)) || people(m).some(u => u.budget &&
        Math.max(info.each || 0,(info.minimum || 0)/count) > u.budget) ||
      (pid === 'gran' && menuAgreement(m,{pid,time}).pending)) {
    m.planIssue = 'The walk-in plan needs review. Check the time and group requirements.'
  } else {
    m.booked = { pid, time, count, at:Date.now(), source:'Walk-in' }
  }
  delete m.agreement
}
export function mutate(m, key, x, verified) {
  if (pendingCheck(m)) m.recoverNeeded = true
  const before=partyKey(m), priorSize=people(m).length
  const leader=m.autoCheck && ['join','reply','proceed','permit'].includes(x.action) && match(m).open[0]?.pid
  const me = hash(key),
    host = m.host === me,
    u = m.members[me],
    a = x.action
  if (m.reserving) {
    check(host && a==='resolveBooking' && x.rev===m.rev && typeof x.exists==='boolean' &&
      Date.now()-m.reserving.at>60000, 'Check the reservation in Bilt before making changes.')
    const {pid, time, count} = m.reserving
    if (x.exists) m.booked = {pid,time,count,at:Date.now(),source:'Host'}
    else m.places.forEach(p => { delete p.checked })
    delete m.reserving
    return
  }
  if (host && ['edit','slots','reopen'].includes(a)) delete m.planIssue
  if (a === 'stopAgreement') {
    check(host && m.agreement && x.agreementId === m.agreement.id, 'Review the current plan.')
    delete m.agreement
    return
  }
  if (m.agreement) {
    const plan = m.agreement
    if (a === 'edit' || (a === 'remove' && x.pid === plan.pid)) {
      check(host, 'Host only.')
      delete m.agreement
      m.planIssue = 'The plan changed. Automatic confirmation is off.'
    } else check(!['autoCheck','slots','propose','confirm','proceed'].includes(a),
      'Stop automatic confirmation before changing tables.')
  }
  function checkReplyTime() {
    const plan = m.agreement
    if (plan && !x.declined) {
      check(x.agreementId === plan.id && x.start <= plan.time && x.end >= plan.time,
        'Confirm the proposed venue and time or ask the host to change the plan.')
      check((u && !u.declined) || people(m).length < plan.count,'This table is full.')
    } else if (!x.declined) check(!x.agreementId, 'The plan changed. Review your reply again.')
    check((x.dateVersion ?? 0) === (m.dateVersion || 0), 'The date changed. Review the new date and reply again.')
    if (x.replyTime !== undefined && !m.booked)
      check(x.replyTime === mealTiming(m, match(m)).current, 'The proposed time changed. Review your hours and reply again.')
  }
  if (!u && (a === 'join' || a === 'reply')) {
    const link = a === 'join' ? hash(x.code) : declinedLink(m, me)
    const named=m.reinvited?.[me]
    const t = (named && {}) || m.invites[link]
    check(!m.rejected?.[me] && t && !m.booked && (!t.byGuest || m.invite), 'Invitation closed.')
    checkReplyTime()
    if (x.declined) {
      // Remember only which invitation can be used to change this reply.
      ;(m.declines ??= {})[me] = link
      delete m.pending[me]
      return
    }
    check(Object.keys(m.members).length + approvalRequests(m).length < 32, 'This group is full.')
    const guest = { ...reply(x), id: id() }
    if (m.agreement) guest.agreementId = m.agreement.id
    delete m.declines?.[me]
    delete m.pending[me]
    if (!m.invite && !named) m.pending[me] = guest
    else m.members[me] = guest
  } else {
    check(u, 'Please join this meal first.')
    if (a === 'reopen') {
      check(host && m.booked && m.rev === x.rev && x.cancelled === true,
        'Confirm cancellation with the restaurant before reopening the plan.')
      m.reopened = { at:Date.now(), name:m.places.find(p => p.id === m.booked.pid).name, source:m.booked.source === 'Walk-in' ? 'Walk-in' : 'Host' }
      m.lastCancelled = { ...m.booked, date:m.date, reportedAt:m.reopened.at, confirmation:m.confirmation }
      m.cancelledFor = people(m).map(diner => diner.id)
      delete m.confirmation
      delete m.proposal
      delete m.reinvited
      delete m.rechecking
      delete m.checkResult
      m.recoverNeeded = !!m.autoCheck
      delete m.checkError
      delete m.booked
      // Availability was agreed for this date across restaurants. Retire inventory,
      // invitations and financial consent without asking the same time question again.
      m.accept = m.accept.filter(a => a.plan === m.plan).map(a => ({...a, plan:m.plan+1}))
      m.plan++
      m.invites = {}
      for (const [key, guest] of Object.entries(m.pending)) if (guest.declined) delete m.pending[key]
      for (const p of m.places) {
        for (const field of ['checkFailed','checked','source','times','routes','count','biltId','partySizeIssue']) delete p[field]
      }
      for (const diner of Object.values(m.members)) delete diner.menu
      return
    }
    if (m.booked)
      check(['message', 'menu', 'checkout'].includes(a), 'This meal has already been confirmed.')
    if (['settings', 'permit', 'remove', 'slots', 'confirmTerms', 'confirm', 'checkout', 'edit'].includes(a))
      check(host, 'Host only.')
    if (u.declined || u.needsReply) check(a === 'reply', 'Please confirm attendance first.')
    const p = m.places.find((z) => z.id === x.pid)
    switch (a) {
      case 'link': {
        check(host || m.invite, 'Only the host can invite.')
        check(Object.keys(m.invites).length < 250, 'Too many active links.')
        const code = id()
        m.invites[hash(code)] = { byGuest: !host }
        return { code }
      }
      case 'permit': {
        const entry = approvalRequests(m).find(([, v]) => v.id === x.uid)
        check(entry)
        if (x.ok && m.agreement) check(people(m).length < m.agreement.count &&
          entry[1].agreementId === m.agreement.id, 'This table is full or has changed.')
        if (x.ok) m.members[entry[0]] = entry[1]
        else (m.rejected ??= {})[entry[0]] = true
        delete m.pending[entry[0]]
        break
      }
      case 'proceed':
        check(host && x.rev === bookingRevision(m) && awaitingReplies(m) > 0 &&
          x.count === people(m).length, 'Review the current guest list before proceeding.')
        for (const diner of Object.values(m.members)) {
          if (!diner.needsReply) continue
          delete diner.needsReply
          diner.declined = true
          diner.excluded = true
        }
        break
      case 'settings':
        m.invite = !!x.invite
        m.suggest = !!x.suggest
        if (!m.invite)
          for (const [k, v] of Object.entries(m.invites)) if (v.byGuest) delete m.invites[k]
        return
      case 'edit': {
        const location = locationFields(x, m)
        check(clean(x.title), 'Enter a meal title.')
        check(futureSeating(x.date, x.time, Date.now(), location.timeZone), futureMessage)
        const dateChanged = m.date !== x.date
        const locationChanged = location.area !== m.area || JSON.stringify(location.zone) !== JSON.stringify(m.zone)
        if (!dateChanged && !locationChanged && m.time === x.time) {
          m.title = clean(x.title, 40)
          return
        }
        if (dateChanged) {
          m.dateVersion = (m.dateVersion || 0) + 1
          m.accept = []
          m.denied = []
          for (const diner of [...Object.values(m.members), ...Object.values(m.pending)]) {
            delete diner.menu
            if (diner !== u && !diner.declined) diner.needsReply = true
          }
        }
        if (m.time !== x.time) {
          m.accept = m.accept.filter(a => a.id !== u.id)
          m.denied = m.denied.filter(a => a.id !== u.id)
          u.start = Math.max(0, x.time - 60)
          u.end = Math.min(1439, x.time + 60)
        }
        Object.assign(m, {
          time: num(x.time),
          date: x.date,
          title: clean(x.title, 40),
          ...location,
        })
        m.places.forEach((v) => delete v.checked)
        break
      }
      case 'reply': {
        checkReplyTime()
        if ((u.needsReply || u.declined) && !x.declined)
          check(Number.isInteger(x.start) && Number.isInteger(x.end), 'Review your availability before joining.')
        const next = reply(x.declined ? { ...u, declined: true } : {
          ...u, ...x, declined: false,
          shareAllergies: x.shareAllergies ?? (x.bookingDiet == null && (x.diet ?? u.diet) === u.diet ? u.shareAllergies : undefined),
        })
        if (host) next.declined = false
        if (['start', 'end', 'declined'].some(k => next[k] !== u[k])) {
          m.accept = m.accept.filter(v => v.id !== u.id)
          m.denied = m.denied.filter(v => v.id !== u.id)
        }
        if (next.declined) delete u.menu
        Object.assign(u, next)
        if (m.agreement && !next.declined) u.agreementId = m.agreement.id
        else delete u.agreementId
        delete u.excluded
        delete u.needsReply
        break
      }
      case 'add': {
        check(host || m.suggest, 'Suggestions are closed.')
        check(m.places.length < 20)
        const v = venue(x.place, verified)
        check(
          !m.places.some(z => sameVenue(z, v)),
          'Already on the shortlist.',
        )
        m.places.push({ ...v, by: u.name })
        if (host && x.backupRev != null && m.autoCheck) m.previousLead = v.id
        break
      }
      case 'preferBilt':
        check(host && typeof x.enabled === 'boolean')
        m.preferBilt = x.enabled
        return
      case 'autoCheck':
        check(host && typeof x.enabled === 'boolean')
        delete m.autoEnded
        if (m.rechecking?.auto) {
          delete m.rechecking
          m.recoverNeeded = true
        }
        if (m.recoverNeeded) delete m.checkError
        if (!x.enabled) {
          delete m.recoverNeeded
          delete m.autoGrant
          delete m.autoLocal
          delete m.autoUntil
        }
        m.autoCheck = x.enabled
        return
      case 'confirmTerms': {
        const count = people(m).length
        check(p && !m.rechecking && x.rev === bookingRevision(m) && x.count === count &&
          x.date === m.date && x.checked === p.checked &&
          match(m).open.some(s => s.pid === p.id && s.time === x.time),
          'The table changed. Check availability and review it again.')
        const info = seatTerms(m,p,x.time)
        check(info.state === 'incomplete' && x.confirmed === true,
          'Party size and required spend must be confirmed.')
        check(Number.isSafeInteger(x.cents) && x.cents >= 0 && x.cents <= 10000000 &&
          x.cents >= Math.round((info.each || 0)*100) && x.cents * count >= Math.round((info.minimum || 0)*100),
          'Enter the full minimum per person, including the published requirement.')
        ;(p.directTerms ??= {})[x.time] = {key:confirmationKey(m,p,x.time),cents:x.cents,at:Date.now()}
        if (m.proposal?.pid === p.id && m.proposal.time === x.time &&
            !match(m).open.some(s => s.pid === p.id && s.time === x.time)) delete m.proposal
        return
      }
      case 'propose':
        check(host && x.rev===bookingRevision(m) && match(m).open.some(s=>s.pid===x.pid&&s.time===x.time),
          'The table changed. Review the latest options.')
        m.proposal={pid:x.pid,time:x.time}
        return
      case 'remove':
        check(p, 'Restaurant already removed.')
        if(p.id==='gran') {
          for(const diner of Object.values(m.members)) delete diner.menu
          m.menuVersion=(m.menuVersion||0)+1
        }
        m.places = m.places.filter((v) => v.id !== p.id)
        for (const votes of Object.values(m.votes)) delete votes[p.id]
        break
      case 'slots':
        delete m.autoEnded
        delete m.rechecking
        delete m.recoverNeeded
        delete m.checkError
        check(!awaitingReplies(m), 'Wait for replies to the new date before checking tables.')
        check(
          p && x.count === people(m).length && x.date === m.date,
          'Guest count or date changed. Check again.',
        )
        check(Array.isArray(x.times) && x.times.every(t => futureSeating(m.date, t, Date.now(), m.timeZone)), futureMessage)
        delete p.checkFailed
        delete p.partySizeIssue
        delete p.biltId
        delete p.routes
        Object.assign(p, {
          times: [...new Set(x.times.slice(0, 35).map((n) => num(n)))],
          checked: Date.now(),
          count: x.count,
          source: 'Host',
        })
        break
      case 'respond': {
        const ask = match(m).requests.find(r => r.id === u.id)
        check(
          ask && ask.key === x.keyReply && ask.id === u.id,
          'That proposal has changed. Review the latest options.',
        )
        m[x.yes ? 'accept' : 'denied'].push({ time: ask.time, id: u.id, plan: m.plan })
        return
      }
      case 'vote':
        check(p)
        ;(m.votes[u.id] ??= {})[p.id] = num(x.vote, -1, 1)
        return
      case 'message':
        check(clean(x.text, 420))
        m.messages.push({
          from: u.name,
          uid: u.id,
          text: clean(x.text, 420),
          at: Date.now(),
        })
        m.messages = m.messages.slice(-100)
        return
      case 'menu': {
        const { quote } = menuAgreement(m)
        check(quote && typeof x.ok === 'boolean', 'Menu unavailable.')
        if (!x.ok) {
          if (u.menu) m.menuRound = (m.menuRound || 0) + 1
          delete u.menu
          return
        }
        check(!quote.unavailable, 'The current menu terms are unavailable.')
        if (quote.required || x.price != null || x.version != null)
          check(x.price === quote.price && x.rev === bookingRevision(m) &&
            (x.version == null || x.version === quote.version),
            'Review the current menu and automatic gratuity first.')
        u.menu = { id: u.id, price: quote.price, version: quote.version, at: Date.now() }
        return
      }
      case 'confirm': {
        const existing = x.recordExisting === true
        const { open, recoverable } = match(m, { includeExpired: existing })
        check(
          p &&
            bookingRevision(m) === x.rev &&
            x.count === people(m).length &&
            (!existing || (x.date === m.date && x.checked === p.checked)) &&
            (existing ? recoverable : open).some((y) => y.pid === x.pid && y.time === x.time),
          'The group or table changed. Please recheck it.',
        )
        check(x.confirmed === true, 'Confirm the booking first.')
        m.booked = { pid: p.id, time: x.time, count: x.count, at: Date.now(), source: 'Host' }
        return
      }
      default:
        throw Error('Unknown action.')
    }
  }
  if(partyKey(m)!==before){
    if(leader) m.previousLead=leader
    const threshold = m.places.find(p=>p.id==='gran')?.threshold
    if ((priorSize >= threshold) !== (people(m).length >= threshold)) {
      for(const diner of Object.values(m.members)) delete diner.menu
      m.menuVersion=(m.menuVersion||0)+1
    }
    m.roster=(m.roster||0)+1
    for(const p of m.places) { delete p.checked; delete p.checkFailed }
    delete m.proposal
    delete m.rechecking
    delete m.checkResult
    delete m.checkError
  }
  if((m.autoCheck || m.autoEnded) && (before!==partyKey(m)||a==='add'||a==='edit'||a==='proceed')) m.recoverNeeded=true
  if(m.proposal && !match(m).open.some(s=>s.pid===m.proposal.pid && s.time===m.proposal.time)) delete m.proposal
  // A compromise applies to this time and day. Adding another venue or
  // refreshing inventory must not make someone consent to the same shift twice.
  if (a==='edit' || a==='remove' || a==='add') {
    delete m.rechecking
    delete m.checkResult
    delete m.checkError
    if (a==='edit') for (const p of m.places) delete p.checkFailed
  }
  if (a==='edit') {
    m.plan++
    for (const accepted of m.accept) accepted.plan = m.plan
  }
}
