import { evaluate, incompatible } from './terms.mjs'
import { orderTiedSeats } from './dining-order.mjs'
import { allergens } from '../../web/allergens.js'
import { futureSeating, futureMessage } from '../../web/meal-time.js'
import { sameVenue } from '../../web/nyc.js'
import { cuisineMatches } from '../../web/dining.js'
import { cityForArea, zoneForArea } from './cities.mjs'
import { directoryVenue } from './nyc.mjs'
import { cachedPolicy } from './string.mjs'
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
const safeURL = (s) => {
  try {
    let u = new URL(s)
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href.slice(0, 450)
  } catch {}
  return ''
}
const familyStyle = {
  recommended: 6,
  rule: 'Family style costs $95 per person before tax and tip. Recommended for parties of 6 or more and required for 12 or more. Confirm availability with the restaurant.',
}
export const venues = [
  {
    id: 'gran',
    name: 'Gran Morsi',
    img: 10,
    address: '22 Warren St, New York',
    kind: 'Italian',
    url: 'https://www.granmorsi.com/menu',
    book: 'https://www.opentable.com/r/gran-morsi-new-york',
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
    book: safeURL(x.book),
  }
}
function reply(x) {
  const start = num(x.start),
    end = num(x.end)
  check(typeof (x.diet ?? '') === 'string' && (x.diet || '').length <= 500, 'Review dietary needs before saving.')
  check(start <= end, 'Choose an end time after the start.')
  return {
    name: clean(x.name, 22) || 'Guest',
    start,
    end,
    budget: num(x.budget || 0, 0, 100000),
    cuisine: clean(x.cuisine, 45),
    diet: clean(x.diet, 500),
    shareAllergies: x.shareAllergies === true,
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
export const menuParty = m => hash(people(m).filter(u => u.menu).map(u => u.id).sort().join(','))
export const awaitingReplies = m => Object.values(m.members).filter(u => u.needsReply).length
// No diner identity, unshared needs, budgets or free-form profile fields leave the meal.
export function reservationNote(m) {
  const counts = new Map()
  for (const u of people(m)) {
    if (u.shareAllergies !== true) continue
    for (const name of allergens(u.diet)) {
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
  if (action === 'message' || action === 'vote' || action === 'decline') m.bookingRev = bookingRevision(m)
  else delete m.bookingRev
  m.rev++
}
export const partyKey = m => hash(people(m).map(u=>u.id).sort().join(','))
export function quoteKey(m){
  const seat=m.booked??match(m).open[0]
  const place=m.places.find(p=>p.id==='gran')
  const info=evaluate(place||{},m.date,seat?.time??m.time,people(m).length)
  return hash(JSON.stringify([m.plan,m.date,seat?.time??m.time,seat?.pid,place?.price,
    partyKey(m),menuParty(m),m.menuVersion||0,info.detail]))
}
const slotKey = (m, p, t) => [m.plan, m.roster || 0, p.id, t].join(':')
function slots(m, p, expired = false) {
  if (!p.checked || awaitingReplies(m) || p.count !== people(m).length) return null
  const stale = Date.now() - p.checked >= (p.source === 'Bilt' ? 5 : 15) * 60000
  return stale === expired ? p.times.filter(t => futureSeating(m.date, t, Date.now(), m.timeZone)) : null
}
export function match(m, { includeExpired = false } = {}) {
  const group = people(m),
    open = [],
    recoverable = [],
    asks = [],
    statuses = {}
  for (const p of m.places) {
    const times = slots(m, p)
    const eligible = t => {
      const info = evaluate(p,m.date,t,group.length)
      if (info.problem || incompatible(info,group)) return 'terms'
      if (group.some(u=>u.budget && Math.max(info.each||0,(info.minimum||0)/group.length)>u.budget)) return 'review'
      return ''
    }
    const conflict = !cachedPolicy(p.id).policyReview && p.threshold <= group.length &&
      group.some(u => u.budget && (p.price || p.minimum / group.length) > u.budget)
    statuses[p.id] = conflict
      ? 'review'
      : times === null
        ? 'unknown'
        : times.length
          ? 'conflict'
          : 'sold'
    if (conflict) continue
    const candidates = times ?? (includeExpired && slots(m, p, true))
    if (!candidates || !candidates.length) {
      statuses[p.id] = eligible(m.time) || statuses[p.id]
      continue
    }
    const options = candidates.filter(t=>!eligible(t))
    if(!options.length) statuses[p.id]=eligible(candidates[0])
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
  open.sort(rank)
  orderTiedSeats(open, m, venues)
  const chosen = open.findIndex(o=>o.pid===m.proposal?.pid && o.time===m.proposal.time)
  if(chosen>0) open.unshift(...open.splice(chosen,1))
  asks.sort((a,b)=>a.requests.length-b.requests.length || a.peak-b.peak || a.total-b.total || rank(a,b))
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
export function getView(m, key, code) {
  check(!m.demo, 'This sample has been retired. Start a new meal.')
  const me = hash(key), u = m.members[me], host = me === m.host
  const ticket = (m.reinvited?.[me] && {}) || m.invites[hash(code)]
  const { id: mid, title, area, date, time, invite, suggest, style, rev, booked } = m
  if (u?.declined || m.invites[declinedLink(m, me)] || (m.reinvited?.[me] && m.declines?.[me])) {
    return {
      id: mid, title, area, date, time, invite, rev, dateVersion: m.dateVersion || 0,
      me: { declined: true, excluded: !!u?.excluded }, guests: [],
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
  }
  if (!u) {
    if (m.rejected?.[me] || (booked && m.pending[me]) || m.pending[me]?.declined || (m.declines?.[me] && !ticket))
      return { id: mid, closed: true, rev }
    if (m.pending[me]) return { id: mid, pending: true, rev, title, area, date, time }
    check(
      ticket && (!ticket.byGuest || invite) && !booked,
      'This invitation is closed. Ask the host for a fresh link.',
    )
    return {
      ...meta,
      invited: true,
      needsAdmission: !invite && !m.reinvited?.[me],
      places: m.places.map(({ name, id, img }) => ({ name, id, img })),
    }
  }
  const { open, ask, requests, statuses, recoverable } = match(m, {
    includeExpired: host && !booked && !m.reserving,
  })
  return {
    ...meta,
    host,
    proposal:open[0] && {pid:open[0].pid,time:open[0].time},
    checking:!!(m.rechecking?.until>Date.now()),
    ...(host && {autoCheck:!!m.autoCheck, recoverNeeded:!!m.recoverNeeded, checkError:m.checkError, confirmation:m.confirmation}),
    me: u,
    version: [m.plan, m.booked?.at || 0, m.reopened?.at || 0].join('-'),
    ...(host ? { reservationNote: reservationNote(m), recoverable } : {}),
    booked: u.needsReply ? undefined : booked,
    closedForMe: !!booked && !!u.needsReply,
    awaiting: awaitingReplies(m),
    acceptedTimes: m.accept.filter(a => a.id === u.id && a.plan === m.plan).map(a => a.time),
    reopened: !m.booked && m.reopened,
    reserving: m.reserving,
    ...(host && m.staging ? { checkout: { partyChanged: !!m.staging.party && m.staging.party !== menuParty(m) || !!m.staging.quote && m.staging.quote!==quoteKey(m), handedOff:m.staging.handedOff, access:m.staging.access, status:m.staging.status, count:m.staging.count, date:m.staging.date, verifiedAt:m.staging.verifiedAt, expiresAt:m.staging.expiresAt } } : {}),
    places: m.places.map(place => {
      // Check freshness before stripping private provider data. Only the host
      // needs the remaining inventory and provider-specific booking options.
      const times = slots(m, place)
      const { biltId, routes, termsData, ...v } = place
      const detailAt = t=>evaluate(place,m.date,t,guests.length)
      const terms=detailAt(open.find(s=>s.pid===v.id)?.time ?? m.time)
      return {
        ...v,
        // Older plans only described the twelve-person requirement.
        ...(v.id === 'gran' && familyStyle),
        ...cachedPolicy(v.id),
        terms:terms.detail,
        ...(terms.source && terms.detail && {termsSource:terms.source, termsChecked:terms.checkedAt}),
        termsUnclear:!!terms.uncertain,
        ...(host && times && {slotTerms:Object.fromEntries(times.map(t=>[t,detailAt(t).detail]))}),
        times: host || !times ? times : open.filter(s => s.pid === v.id).map(s => s.time),
        ...(host && times && routes ? { routes } : {}),
      }
    }),
    messages: m.messages,
    open: open.map(({ pid, time, pref }) => ({
      pid,
      time,
      ...(host ? { pref: pref === open[0].pref ? 1 : 0 } : {}),
    })),
    statuses,
    ask: requests.find(r => r.id === u.id) || null,
    waiting: !!ask,
    requests: host ? approvalRequests(m).map(([, { name, id }]) => ({ name, id })) : [],
    votes: m.votes[u.id] || {},
    menuAgree: people(m).filter((g) => g.menu).length,
  }
}
export function mutate(m, key, x, verified) {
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
  if (a === 'reply' || a === 'join') {
    check((x.dateVersion ?? 0) === (m.dateVersion || 0), 'The date changed. Review the new date and reply again.')
  }
  if (!u && (a === 'join' || a === 'reply')) {
    const link = a === 'join' ? hash(x.code) : declinedLink(m, me)
    const named=m.reinvited?.[me]
    const t = (named && {}) || m.invites[link]
    check(!m.rejected?.[me] && t && !m.booked && (!t.byGuest || m.invite), 'Invitation closed.')
    if (x.declined) {
      // Remember only which invitation can be used to change this reply.
      ;(m.declines ??= {})[me] = link
      delete m.pending[me]
      return
    }
    check(Object.keys(m.members).length + approvalRequests(m).length < 32, 'This group is full.')
    const guest = { ...reply(x), id: id() }
    delete m.declines?.[me]
    delete m.pending[me]
    if (!m.invite && !named) m.pending[me] = guest
    else m.members[me] = guest
  } else {
    check(u, 'Please join this meal first.')
    if (a === 'reopen') {
      check(host && m.booked && m.rev === x.rev && x.cancelled === true,
        'Confirm cancellation with the restaurant before reopening the plan.')
      m.reopened = { at:Date.now(), name:m.places.find(p => p.id === m.booked.pid).name }
      delete m.confirmation
      delete m.proposal
      delete m.reinvited
      delete m.rechecking
      delete m.recoverNeeded
      delete m.checkError
      delete m.booked
      m.plan++
      m.accept = []
      m.denied = []
      m.invites = {}
      for (const [key, guest] of Object.entries(m.pending)) if (guest.declined) delete m.pending[key]
      for (const p of m.places) {
        for (const field of ['checked','source','times','routes','count','biltId']) delete p[field]
      }
      for (const diner of Object.values(m.members)) delete diner.menu
      return
    }
    if (m.booked)
      check(['message', 'menu', 'checkout'].includes(a), 'This meal has already been confirmed.')
    if (['settings', 'permit', 'remove', 'slots', 'confirm', 'checkout', 'edit'].includes(a))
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
          for (const diner of [...Object.values(m.members), ...Object.values(m.pending)]) {
            delete diner.menu
            if (diner !== u && !diner.declined) diner.needsReply = true
          }
        }
        if (m.time !== x.time) {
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
        m.denied = []
        break
      }
      case 'reply': {
        const next = reply(x)
        if (host) next.declined = false
        if (['start', 'end', 'declined'].some(k => next[k] !== u[k])) {
          m.accept = m.accept.filter(v => v.id !== u.id)
          m.denied = m.denied.filter(v => v.id !== u.id)
        }
        if (next.declined) delete u.menu
        Object.assign(u, next)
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
        break
      }
      case 'autoCheck':
        check(host)
        m.autoCheck=x.enabled===true
        delete m.recoverNeeded
        return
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
        delete m.rechecking
        delete m.recoverNeeded
        delete m.checkError
        check(!awaitingReplies(m), 'Wait for replies to the new date before checking tables.')
        check(
          p && x.count === people(m).length && x.date === m.date,
          'Guest count or date changed. Check again.',
        )
        check(Array.isArray(x.times) && x.times.every(t => futureSeating(m.date, t, Date.now(), m.timeZone)), futureMessage)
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
      case 'menu':
        check(m.places.some(v=>v.id==='gran') && (!m.booked||m.booked.pid==='gran'),'Menu unavailable.')
        if(x.ok && people(m).length>=12) check(x.price===114 && x.rev===bookingRevision(m),
          'Review the required menu and automatic gratuity first.')
        u.menu = !!x.ok
        return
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
        check(!reservationNote(m) || x.relayed === true,
          'Add the allergy note to the reservation or contact the restaurant first.')
        check(x.confirmed === true, 'Confirm the booking first.')
        m.booked = { pid: p.id, time: x.time, count: x.count, at: Date.now() }
        return
      }
      default:
        throw Error('Unknown action.')
    }
  }
  if(partyKey(m)!==before){
    if(leader) m.previousLead=leader
    if(priorSize<12 && people(m).length>=12 && m.places.some(p=>p.id==='gran')){
      for(const diner of Object.values(m.members)) delete diner.menu
      m.menuVersion=(m.menuVersion||0)+1
    }
    m.roster=(m.roster||0)+1
    for(const p of m.places) delete p.checked
    delete m.proposal
    delete m.rechecking
    delete m.checkError
  }
  if(m.autoCheck && (before!==partyKey(m)||a==='add'||a==='edit'||a==='proceed')) m.recoverNeeded=true
  if(m.proposal && !match(m).open.some(s=>s.pid===m.proposal.pid && s.time===m.proposal.time)) delete m.proposal
  // A compromise applies to this time and day. Adding another venue or
  // refreshing inventory must not make someone consent to the same shift twice.
  if (a==='edit' || a==='remove' || a==='add') delete m.rechecking
  if (a==='edit') {
    m.plan++
    m.accept = []
  }
}
