import { futureSeating } from '../../web/meal-time.js'
import { cachedPolicy, checkPolicy } from './string.mjs'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { startForOrigin, connect, snapshot, resumeMember } from './member.mjs'
import { checkout, familyPackage, sessionInfo, sessionForOrder, verifySession, hostedAccess } from './checkout.mjs'
import {
  argumentsFor, noteRequest, availabilityLimit,
  findTables,
  bookingResult, rejectionDetails, reservationReference,
  bookingRoute,
  slotTerms,
  localWindow,
} from './tables.mjs'
import { check, id, allConfirmed, quoteKey, menuParty, menuAgreement, reservationNote, match, people, bookingRevision, awaitingReplies, seatTerms, termsFor } from './meal.mjs'
import { recommendations } from '../../scripts/personalize.mjs'

const sessions = new Map(),
  logins = new Map(),
  previews = new Map()
const cloud = !!process.env.PORT && !process.env.MEAL_LOCAL
let enabled = cloud ? process.env.BILT_MCP_ENABLED === 'true' : process.env.BILT_MCP_ENABLED !== 'false'
export const biltConfig = {
  get member() {
    const cutoff = process.env.BILT_MCP_UNTIL || (cloud && '2026-12-14T00:00:00-05:00')
    return enabled && (!cutoff || Date.now() < Date.parse(cutoff))
  },
  set member(value) { enabled = value === true },
  staging: !!(process.env.BILT_CLIENT_ID && process.env.BILT_CLIENT_SECRET),
}
const origin = cloud
  ? 'https://mealtime-supper.netlify.app'
  : 'http://localhost:' + (process.env.PORT || 4130)
const get = (store, token) => {
  const value = store.get(token)
  if (value && value.until > Date.now()) return value
  store.delete(token)
}
setInterval(() => {
  for (const store of [sessions, logins, previews]) for (const token of store.keys()) get(store, token)
}, 30000).unref()

// Only authenticated ciphertext carries credentials and the Explore profile.
// Live table expiry and one-way meal tie signals can be checked without them.
export function sealBilt(auth, account) {
  const token = auth.token
  const row = account.sessions.find(s => s.token === token)
  const member = get(sessions, token)
  const state = memberState(token)
  row.biltTablesUntil = state.tables ? state.until : undefined
  row.biltConnection = state.tables ? member.connection : undefined
  row.biltRetryAt = state.retryAt
  if (!member?.dining || row.biltGroup?.until !== member.until) delete row.biltGroup
  const data = {
    login: get(logins, token),
    member: member && { ...snapshot(member), scope: member.scope, connection: member.connection, dining:member.dining },
    preview: member && get(previews, token),
  }
  row.biltUntil = Math.max(data.login?.until || 0, member?.until || 0) || undefined
  if (!data.login && !member) {
    delete row.bilt
    return
  }
  writeBox(auth,row,data)
}
function writeBox(auth,row,data) {
  row.bilt = seal(auth, auth.store, data)
}
function seal(auth, context, data) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', auth.vaultKey, iv)
  cipher.setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
function readBox(auth,row) {
  return unseal(auth,auth.store,row.bilt)
}
function unseal(auth, context, box) {
  const bytes = Buffer.from(box, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', auth.vaultKey, bytes.subarray(0, 12))
  cipher.setAAD(Buffer.from(context))
  cipher.setAuthTag(bytes.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]))
}
// A draft can finish on another instance. Only the issuing session can carry
// these read-only results into a meal. No reservation token or URL is included.
export function sealTables(auth, plan, place, data, connection) {
  if (!data?.times.length && !data?.partySizeIssue) return
  return seal(auth,'tables:'+auth.store,{plan,name:place.name,address:place.address,data,
    connection:data.source === 'String' ? undefined : connection})
}
export function stageTables(auth, row, m, ticket) {
  if (!m.draftCount || m.plan !== 1 || m.booked || m.reserving || m.agreement ||
      m.rechecking || m.checkResult || m.autoCheck || typeof ticket !== 'string') return false
  let saved
  try { saved = unseal(auth,'tables:'+auth.store,ticket) } catch { return false }
  const {plan, data, name, address, connection} = saved
  const place = m.places.find(p => p.name === name && p.address === address)
  if (!place || place.checked || place.checkFailed || plan.date !== m.date || plan.time !== m.time ||
      plan.timeZone !== m.timeZone || plan.count !== m.draftCount || Date.now()-data.checked >= 120000 ||
      (data.source !== 'String' && (!connection || row.biltConnection !== connection || !(row.biltTablesUntil > Date.now())))) return false
  const pending = m.draftTables ??= {}
  if (pending[place.id]?.checked >= data.checked) return false
  pending[place.id] = {...data,pid:place.id,plan:m.plan}
  applyDraftTables(m)
  return true
}
export function applyDraftTables(m) {
  if (!m.draftTables) return
  if (!m.agreement && !m.booked && !m.reserving && !m.rechecking && !m.autoCheck &&
      !m.checkResult && m.plan === 1 && !awaitingReplies(m)) {
    if (people(m).length < m.draftCount) return
    for (const data of Object.values(m.draftTables)) {
      const p = m.places.find(p => p.id === data.pid)
      if (p && !p.checked && !p.checkFailed && data.count === people(m).length && Date.now()-data.checked < 120000)
        applyLookup(m,data)
    }
  }
  delete m.draftTables
}
// A background check can overlap a disconnect, new preview or opt-out on a
// different instance. Only merge call counters into the latest sealed state.
export function mergeBiltCalls(auth, row, customer) {
  const data = readBox(auth,row)
  if (!data.member || data.member.connection !== customer.connection) return false
  const current = snapshot(customer)
  const prev = data.member
  prev.retryAt = Math.max(prev.retryAt || 0, current.retryAt || 0, row.biltRetryAt || 0)
  // Preserve parallel calls made in the same millisecond.
  const calls = current.lastCalls.slice()
  const known = [...(prev.lastCalls || [])]
  for (const time of current.lastCalls) {
    const i = known.indexOf(time)
    if (i >= 0) known.splice(i,1)
  }
  prev.lastCalls = calls.concat(known).filter(t => t > Date.now()-60000).sort((a,b) => a-b)
  if (prev.seq <= current.seq) {
    prev.seq = current.seq
    prev.session = current.session
  }
  row.biltRetryAt = prev.retryAt || undefined
  writeBox(auth,row,data)
  return true
}
export async function restoreBilt(auth, account) {
  const token = auth.token
  const row = account.sessions.find(s => s.token === token && s.until > Date.now())
  if (!row?.bilt) return disconnectBilt(token)
  try {
    const data = readBox(auth,row)
    const prior = get(sessions, token)
    disconnectBilt(token)
    if (data.login?.until > Date.now()) logins.set(token, data.login)
    if (data.member?.until > Date.now()) {
      if (row.biltConnection === data.member.connection && row.biltRetryAt > (data.member.retryAt || 0))
        data.member.retryAt = row.biltRetryAt
      const reuse = prior && prior.connection === data.member.connection &&
        !(data.member.retryAt > (prior.retryAt || 0)) && snapshot(prior).seq >= data.member.seq
      const member = reuse ? prior : await resumeMember(data.member)
      member.connection = data.member.connection
      member.scope = data.member.scope
      member.dining = data.member.dining
      sessions.set(token, member)
      if (data.preview?.until > Date.now()) previews.set(token, data.preview)
    }
  } catch {
    disconnectBilt(token)
  }
}
export function disconnectBilt(token) {
  for (const store of [sessions, logins, previews]) store.delete(token)
}
export function memberState(token, account) {
  const member = get(sessions, token)
  const paired = account?.sessions.filter(s => s.token !== token && s.bilt && s.until > Date.now() &&
    s.biltTablesUntil > Date.now()).sort((a,b) => Number(a.biltRetryAt > Date.now()) -
      Number(b.biltRetryAt > Date.now()) || b.biltTablesUntil - a.biltTablesUntil)[0]
  return {
    ...biltConfig,
    connected: !!member,
    maxDiners: availabilityLimit(member),
    until: member?.until,
    pairedUntil: paired?.biltTablesUntil,
    pairedRetryAt: paired?.biltRetryAt,
    retryAt: member?.retryAt,
    dining: !!member?.dining,
    diningMeal: account?.sessions.find(s => s.token === token && s.biltGroup?.until > Date.now())?.biltGroup?.mid,
    tables: ['search', 'availability'].every((purpose) =>
      member?.tools.some((t) => t.purpose === purpose),
    ),
    booking: !!member?.booking,
  }
}
export const diningSignals = token => get(sessions, token)?.dining
export function authorize(token, mid, scope, resumeChecks = false) {
  check(biltConfig.member, 'Bilt sign-in is currently unavailable.')
  // The browser can finish sign-in on any local port. Only the two documented
  // development origins and production have automatic companion returns.
  const login = startForOrigin(origin)
  const consent = ['offers', 'historyAndOffers'].includes(scope) ? scope : null
  logins.set(token, { ...login, scope: consent, mid: /^[a-f0-9]{40}$/.test(mid) ? mid : '',
    resumeChecks: resumeChecks === true, until: Date.now() + 600000 })
  return { url: login.url }
}
// The manual return is only for a profile connection. Meal-specific grants
// and automatic checks must still go through the original callback handler.
export async function finishProfileLogin(token, state, code) {
  const login = get(logins, token)
  check(login && login.state === state && !login.mid && !login.scope && !login.resumeChecks,
    'This sign-in has expired or changed. Start again.')
  if (code === null) {
    logins.delete(token)
    return
  }
  check(typeof code === 'string' && /^[A-Za-z0-9._~-]{1,2048}$/.test(code),
    'Copy the full return address from Bilt.')
  return finishLogin(token, new URLSearchParams({state, code}))
}
export async function finishLogin(token, params, onResume) {
  const login = get(logins, token)
  if (!login || login.state !== params.get('state')) return '/#bilt-error'
  logins.delete(token)
  if (!biltConfig.member || params.has('error') || !params.get('code')) return '/#bilt-error/' + login.mid
  try {
    const member = await connect(params.get('code'), login.verifier)
    previews.delete(token)
    member.scope = login.scope
    member.connection = id()
    sessions.set(token, member)
    if (login.resumeChecks && login.mid) onResume?.(login.mid)
    return '/#bilt-connected/' + login.mid
  } catch {
    return '/#bilt-error/' + login.mid
  }
}
export function liveMember(token) {
  const member = get(sessions, token)
  check(member, 'Connect Bilt again to check live tables.')
  return member
}
export async function privateRecommendations(token, date, cuisine) {
  const member = get(sessions, token)
  if (!member?.scope) return {}
  const current = () => get(sessions, token) === member
  return recommendations(member, current, date, cuisine)
}
const planFor = (m) => ({ date: m.date, count: people(m).length, time: m.time, timeZone:m.timeZone })
export async function lookup(member, m, pid) {
  const place = m.places.find((p) => p.id === pid)
  check(place && !m.booked && !m.reserving, 'The meal changed. Check again.')
  return availability(member, planFor(m), place, m.plan)
}
export async function availability(member, plan, place, revision) {
  check(futureSeating(plan.date, plan.time, Date.now(), plan.timeZone) && localWindow(plan, place), 'Choose a future time to check availability.')
  let result
  try {
    result = await findTables(member, plan, place, place.biltId)
  } catch (error) {
    if (error.message === 'Connect Bilt again.' || error.retryAt) throw error
    check(false, 'Bilt could not check this restaurant. Try again.')
  }
  check(result, 'Couldn’t verify times for this restaurant.')
  return {
    pid: place.id,
    ...plan,
    plan: revision,
    routes: Object.fromEntries([...result.slots].map(([time, slot]) => [time, bookingRoute(slot)])),
    checked: result.at,
    restaurant: result.match.id,
    times: [...result.slots.keys()]
      .filter(time => futureSeating(plan.date, time, Date.now(), plan.timeZone))
      .sort((a, b) => Math.abs(a - plan.time) - Math.abs(b - plan.time))
      .slice(0, 35),
  }
}
export function applyLookup(m, data) {
  const p = m.places.find((v) => v.id === data.pid)
  check(
    p && !awaitingReplies(m) &&
      !m.booked &&
      !m.reserving &&
      m.plan === data.plan &&
      data.count === people(m).length &&
      data.date === m.date &&
      data.checked >= (p.checked || 0) &&
      Date.now() - data.checked < 120000,
    'The group or availability changed. Check again.',
  )
  Object.assign(p, {
    checked: data.checked,
    times: data.times,
    count: data.count,
    source: data.source === 'String' ? 'String' : 'Bilt',
    partySizeIssue: data.source === 'String' && !data.times.length ? data.partySizeIssue : undefined,
    biltId: data.restaurant,
    routes: data.routes,
  })
}
export function reviewablePlace(m, x, source, reverify = false) {
  const place = m.places.find((p) => p.id === x.pid)
  check(
    !m.booked &&
      !m.reserving &&
      place?.source === source &&
      (source === 'String' || place.biltId != null) &&
      bookingRevision(m) === x.rev &&
      match(m).open.some((s) => s.pid === x.pid && s.time === x.time),
    'Review the latest table before booking.',
  )
  check(!m.rechecking || m.rechecking.until<=Date.now(),'Wait for the shortlist check to finish.')
  check(!place.termsPending, 'Restaurant terms are unverified.')
  // A fresh dedicated read can settle a dispute. It must succeed before
  // a reservation preview leaves the server.
  const dispute = cachedPolicy(place.id).policyReview
  check((!dispute && !seatTerms(m,place,x.time).uncertain) ||
    (reverify && place.rule && dispute),
    'Current restaurant terms are unverified.')
  check(place.id!=='gran' || !menuAgreement(m, x).pending,
    'Everyone must agree to family style before reserving.')
  return place
}
const allowed = (m, x, reverify) => reviewablePlace(m, x, 'Bilt', reverify)
async function recheck(member, m, x, verify, preview = false) {
  // A public time is a lead only. Match the branch and exact seating through
  // the signed-in booking account independently on both preview and submit.
  const fromPublic = m.places.find(p => p.id === x.pid)?.source === 'String'
  const validate = reverify => reviewablePlace(m, x, fromPublic ? 'String' : 'Bilt', reverify)
  const place = validate(true)
  if (fromPublic) check(member.booking, 'Review the latest table before booking.')
  const plan = { ...planFor(m), time: x.time }
  let found
  try {
    found = await findTables(member, plan, place, fromPublic ? undefined : place.biltId)
  } catch (error) {
    if (error.message === 'Connect Bilt again.' || error.retryAt) throw error
    check(false, 'Bilt could not verify this seating. Try checking again.')
  }
  check(found, 'Bilt could not verify this seating. Try checking again.')
  const slot = found.slots.get(x.time)
  const route = slot && bookingRoute(slot)
  // Public times can include external checkout only. Offer other shared
  // times on this branch, but never substitute one during submission.
  if (preview && fromPublic && route?.method !== 'api') {
    validate()
    const alternatives = match(m).open.filter(s => {
      if (s.pid !== x.pid || seatTerms(m,place,s.time).uncertain) return false
      const other = found.slots.get(s.time)
      return other && bookingRoute(other).method === 'api'
    }).map(s => s.time)
    return { unavailable:true, payment:!!route?.payment, alternatives }
  }
  if (!slot && !fromPublic) {
    place.times = place.times.filter(time => time !== x.time)
    delete place.routes?.[x.time]
    if (m.proposal?.pid === x.pid && m.proposal?.time === x.time) delete m.proposal
    m.checkError = 'That exact seating is no longer available. Check again.'
  }
  check(slot, 'That exact seating is no longer available. Check again.')
  const original = place.routes?.[x.time]
  if (!fromPublic) check(
    original && route.method === original.method && route.platform === original.platform &&
      route.payment === original.payment,
    'The booking method changed. Check availability again.',
  )
  check(route.method === 'api' && !slot.ambiguous, 'This time can’t be booked in Mealtime.')
  if (place.rule) {
    const policy = await verify(place)
    check(policy.status === 'verified',
      'The current group terms could not be confirmed.')
  }
  // Policy recovery can restore a budget limit. Inventory can also expire during either read.
  validate()
  return { ...slotDetails(member, plan, place, found, slot, reservationNote(m)),
    restaurant: found.match.id,
    rev: bookingRevision(m), mid: m.id }
}
function slotDetails(member, plan, place, found, slot, note) {
  const route = bookingRoute(slot)
  check(route.method === 'api' && !slot.ambiguous, 'This time can’t be booked in Mealtime.')
  const seats = slot.row.reservation_attributes || []
  const attribute = member.booking?.inputSchema?.properties?.reservation_attribute
  check(
    Array.isArray(seats) &&
      seats.every(v => attribute && !attribute.readOnly && typeof v === 'string' && v.trim() &&
        v.length < 60 && (!attribute.enum || attribute.enum.includes(v))),
    'This seating type can’t be booked in Mealtime.',
  )
  const field = noteRequest(member.booking, note)?.name
  check(!note || field, 'Bilt cannot send all requests for this table. Choose another time.')
  const args = argumentsFor(member.booking, plan, place, found.match, slot, note)
  check(args, 'This table requires additional information. Choose another time.')
  const terms = []
  for (const obj of [found.match.row, ...slotTerms(slot)]) {
    for (const [k, v] of Object.entries(obj)) {
      // The merchant directory's price band describes the restaurant.
      // Keep checking every seating price and any actual spend conditions.
      if (obj === found.match.row && k === 'price_range' && typeof v === 'string' &&
          !/minimum|required|deposit|prepay|payment|card|fee|guarantee|charge|per person/i.test(v)) continue
      if (
        !/fee|polic(y|ies)|terms|deposit|prepay|payment|price|credit.?card|cancellation|^experience$|seating.?type|table.?type|guarantee/i.test(
          k,
        ) ||
        !v
      )
        continue
      check(
        !/deposit|prepay|payment|credit.?card|fee|price|guarantee/i.test(k) &&
          typeof v === 'string' &&
          v.length <= 1500 &&
          !/deposit|prepay|credit.?card|fee|guarantee|charge|\$/i.test(v),
        'This seating has special terms or payment requirements. Choose another time.',
      )
      terms.push(v)
    }
  }
  return {
    args,
    ...(note ? { note, field } : {}),
    seating: JSON.stringify([slot.row.type_id, slot.row.duration, slot.row.table,
      slot.row.experience_id, slot.row.merchant_id]),
    terms,
    platform: route.platform,
    seats,
    count: plan.count,
    date: plan.date,
    pid: place.id,
    time: plan.time,
  }
}
// Only the server can issue an offer, using live inventory for the whole
// planned party. The browser never supplies a route, slot token or venue ID.
function automaticTerms(place, plan) {
  const info = termsFor(place,plan.date,plan.time,plan.count)
  check(!info.problem && !info.uncertain && !info.contact && !info.deposit && !info.penalty &&
    !info.conditionalDeposit && !info.groupDeposit && !cachedPolicy(place.id).policyReview &&
    !(place.id === 'gran' && plan.count >= place.threshold),
    'These restaurant terms require manual review.')
  return info.detail
}
// Match the host's initial availability window on the invitation form.
export function canOfferTime(plan, time, route) {
  return route?.method === 'api' && !route.payment && Math.abs(time - plan.time) <= 60 &&
    futureSeating(plan.date, time, Date.now(), plan.timeZone)
}
function closestOffer(member, plan, place, found) {
  const times = [...found.slots.keys()]
    .filter(time => canOfferTime(plan, time, bookingRoute(found.slots.get(time))))
    .sort((a,b) => Math.abs(a - plan.time) - Math.abs(b - plan.time) || a - b)
  // Eligibility can change between services. Check each candidate at its
  // actual time, then bind only the reviewed seating to the one-use ticket.
  for (const time of times) {
    const candidate = { ...plan, time }
    try {
      const policy = automaticTerms(place, candidate)
      const {args, ...details} = slotDetails(member, candidate, place, found, found.slots.get(time), '')
      return { policy, details }
    } catch (error) {
      if (time === times.at(-1)) throw error
    }
  }
}
export async function planOffer(member, token, plan, place, verify = checkPolicy) {
  check(member.booking && plan.count >= 2 && futureSeating(plan.date,plan.time,Date.now(),plan.timeZone),
    'Choose a future table for at least two diners.')
  if (place.rule) check((await verify(place)).status === 'verified','Restaurant terms are unverified.')
  const found = await findTables(member,plan,place)
  const offer = found && closestOffer(member, plan, place, found)
  check(offer, 'No bookable table within an hour of your time. Change When or turn off automatic booking.')
  const { policy, details } = offer
  const ticket = id()
  const until = Math.min(member.until, Date.now()+90000)
  previews.set(token, { ticket, until, offer:{ details, policy, restaurant:found.match.id,
    name:place.name, address:place.address, connection:member.connection, timeZone:plan.timeZone } })
  return { ticket, until, deadline:member.until, name:place.name, address:place.address, time:details.time,
    policy, terms:details.terms, seats:details.seats, platform:details.platform }
}
export function takeOffer(member,token,m,place,request) {
  const saved = get(previews,token)
  const offer = saved?.offer, d = offer?.details
  check(d && request.ticket === saved.ticket && member.connection === offer.connection &&
    m.date === d.date && m.time === d.time && m.timeZone === offer.timeZone &&
    place?.name === offer.name && place.address === offer.address &&
    (place.id === d.pid || [place.id,d.pid].every(pid => /^[a-f0-9]{14}$/.test(pid))) &&
    request.count === d.count &&
    (d.seats.length ? d.seats.includes(request.seat) : !request.seat),
    'Review the live table again before sending invitations.')
  previews.delete(token)
  // A custom branch receives a new internal ID at creation. Its exact
  // name, street address and Bilt catalog match remain bound to the offer.
  return { ...offer, details:{...d,pid:place.id}, seat:request.seat }
}
export async function reserveAgreed(member,m,offer,persist,verify = checkPolicy) {
  const a = m.agreement
  check(allConfirmed(m) && a.mode === 'reserve' && a.until > Date.now(), 'Review the plan again.')
  const place = m.places.find(p => p.id === a.pid)
  const plan = planFor(m)
  check(plan.timeZone === offer.timeZone && automaticTerms(place,plan) === offer.policy,
    'The restaurant terms changed.')
  const found = await findTables(member,plan,place,offer.restaurant)
  const slot = found?.slots.get(a.time)
  check(slot, 'The seating is no longer available.')
  const route = bookingRoute(slot)
  applyLookup(m,{ ...plan, pid:a.pid, plan:m.plan, restaurant:found.match.id, checked:found.at,
    times:[a.time], routes:{[a.time]:route} })
  if (place.rule) check((await verify(place)).status === 'verified','Restaurant terms are unverified.')
  allowed(m,{ pid:a.pid, time:a.time, rev:bookingRevision(m) })
  const {args, note, field, ...details} = slotDetails(member,plan,place,found,slot,reservationNote(m))
  check(JSON.stringify(details) === JSON.stringify(offer.details) &&
    automaticTerms(place,plan) === offer.policy && a.until > Date.now(), 'Review the seating and terms again.')
  if (details.seats.length) {
    check(details.seats.includes(offer.seat))
    args.reservation_attribute = offer.seat
  }
  delete m.agreement
  return submitReservation(member,m,details,args,persist)
}
export async function previewBooking(member, token, m, x, verify = checkPolicy) {
  const { args, seating, ...details } = await recheck(member, m, x, verify, true)
  if (details.unavailable) return details
  const ticket = id()
  const until = Math.min(member.until ?? Infinity, Date.now() + 90000)
  previews.set(token, { ticket, details, seating, until })
  // Compare the full note on confirmation, but never send it to the host.
  const { note, field, restaurant, ...review } = details
  return { ...review, ticket, until }
}
// Save a durable lock before sending a non-idempotent request. On an uncertain
// outcome it survives process restarts, so another click cannot book twice.
export async function reserve(member, token, m, x, persist, verify = checkPolicy) {
  const saved = get(previews, token)
  check(
    saved?.details && saved.ticket === x.ticket && x.confirmed === true && saved.details.mid === m.id,
    'Review the reservation again.',
  )
  previews.delete(token)
  const { args, seating, ...details } = await recheck(member, m, saved.details, verify)
  check(
    seating === saved.seating && JSON.stringify(details) === JSON.stringify(saved.details) && saved.until > Date.now(),
    'The restaurant terms changed. Review them again.',
  )
  check(args, 'Review the reservation again.')
  if (details.seats.length) {
    check(details.seats.includes(x.seat), 'Choose one of the available seating types.')
    args.reservation_attribute = x.seat
  }
  return submitReservation(member,m,details,args,persist)
}
// Bind the encrypted diagnostic to this meal, independently of the host's
// session. Automatic bookings can finish on a different server.
function declineVault() {
  const key = process.env.MEAL_RECOVERY_KEY
  if (/^[a-f0-9]{64}$/i.test(key || '')) return { vaultKey: Buffer.from(key, 'hex') }
}
export function readReservationDecline(m) {
  const vault = declineVault()
  if (vault && m.biltDecline) return unseal(vault, 'bilt-decline-v1:' + m.id, m.biltDecline)
}
function saveReservationDecline(m, result, { pid, date, time, count, platform }) {
  const vault = declineVault()
  if (!vault) return
  m.biltDecline = seal(vault, 'bilt-decline-v1:' + m.id, {
    at: Date.now(), pid, date, time, count, platform, ...rejectionDetails(result),
  })
}
async function submitReservation(member,m,details,args,persist) {
  const { pid, time, count } = details
  delete m.biltDecline
  m.reserving = { pid, time, count, at: Date.now() }
  await persist()
  let outcome = 'unknown'
  try {
    const result=await member.reserve(args)
    outcome = bookingResult(
      result,
      details,
      details.restaurant ?? m.places.find((p) => p.id === pid).biltId,
    )
    if(outcome==='confirmed') m.confirmation=reservationReference(result)
    if (outcome === 'rejected') saveReservationDecline(m, result, details)
  } catch {}
  if (outcome === 'unknown') return
  delete m.reserving
  if (outcome === 'confirmed') m.booked = { pid, time, count, at: Date.now(), source: 'Bilt' }
  else {
    const p = m.places.find((p) => p.id === pid)
    delete p.checked
    m.planIssue = 'Bilt declined the reservation. Check available times again.'
  }
  await persist()
  check(outcome === 'confirmed', 'Bilt declined this reservation. Check available times again.')
}
export async function cartFor(m, x, persist, provider = { checkout, sessionInfo, sessionForOrder, hostedAccess }) {
  const diners = people(m)
  const { participants, pending, quote } = menuAgreement(m)
  const count = participants.length
  if(x.action!=='biltStatus') check(
    !m.reserving && !awaitingReplies(m) && m.places.some((p) => p.id === 'gran') && (!m.booked || m.booked.pid === 'gran'),
    'Choose Gran Morsi for this test menu.',
  )
  const launch = x.action === 'biltCheckout'
  const create = launch || x.action === 'biltPrepare'
  const checkPrice = () => check(!cachedPolicy('gran').policyReview &&
    !m.places.find(p=>p.id==='gran')?.termsPending &&
    m.places.find(p=>p.id==='gran')?.price === 95 && menuAgreement(m).quote?.version === quote?.version,
    'The menu price changed. Review the restaurant terms.')
  if (create) {
    checkPrice()
    const info=termsFor(m.places.find(p=>p.id==='gran'),m.date,m.booked?.time ?? match(m).open[0]?.time ?? m.time,diners.length)
    check(!info.uncertain && !info.problem,'Check the current restaurant terms before checkout.')
  }
  if (create) check(count > 0 && !pending,
    'Choose family style first. Parties of 12 or more need everyone to opt in.')
  if (create) check(bookingRevision(m) === x.rev && x.count === count, 'The meal changed. Review the subtotal again.')
  let cart = m.staging
  // Only Bilt sees the host's browser credentials. Its anonymous HTML probe
  // can be protected even when access has been granted to that browser.
  const browser = launch && x.stagingAccess === true
  if (browser) check(cart?.sessionId && cart.status === 'OPEN' && cart.access === 'protected',
    'Verify the test cart with Bilt first.')
  if (cart && !cart.sessionId && provider.sessionForOrder)
    cart.sessionId = await provider.sessionForOrder(cart)
  const verify = async (handoff = false) => {
    const data = await provider.sessionInfo(cart.sessionId)
    let status = verifySession(data, cart)
    const signed = cart.notice
    if (signed && (signed.sessionId !== cart.sessionId ||
        (signed.payment && data.checkoutPaymentId && signed.payment !== data.checkoutPaymentId)))
      check(false,'Verify this checkout with Bilt.')
    // A signed terminal event may arrive before the session read catches up.
    // Block handoff or replacement until the two sources agree.
    const verified = !!signed && signed.status === status &&
      (!signed.payment || signed.payment === data.checkoutPaymentId)
    let pendingProof
    if (status === 'COMPLETED') {
      check(!cart.payment || cart.payment===data.checkoutPaymentId,'Bilt returned a different payment. Check the original order.')
      cart.payment=data.checkoutPaymentId
      if (cart.requireEvent && !signed) pendingProof = 'event'
    }
    if (signed && !verified && status !== 'AUTHORIZED') pendingProof = 'session'
    if (pendingProof) status = 'PROCESSING'
    check(!cart.payment || ['COMPLETED','REVERSED','PROCESSING'].includes(status),
      'Verify this order with Bilt before continuing.')
    // A conditional save at handoff also detects meal edits on another server.
    if (handoff || status !== cart.status || !cart.verifiedAt || verified !== !!cart.webhookVerified ||
        pendingProof !== cart.pendingProof) {
      cart.webhookVerified = verified
      cart.pendingProof = pendingProof
      cart.status = status
      cart.verifiedAt = Date.now()
      if (Number.isFinite(Date.parse(data.expiresAt))) cart.expiresAt = Date.parse(data.expiresAt)
      await persist()
    }
    return status
  }
  async function access() {
    const state = await provider.hostedAccess(cart.sessionId)
    if (cart.access !== state) {
      cart.access = state
      await persist()
    }
    return state === 'available' || (browser && state === 'protected')
  }
  const sameMeal = () => cart.count === count && cart.date === m.date &&
    (!cart.party || cart.party === menuParty(m)) && (!cart.quote || cart.quote===quoteKey(m))
  if (cart?.sessionId) {
    const status = await verify()
    if (!create || ['COMPLETED','AUTHORIZED','PROCESSING'].includes(status) || (launch && status !== 'OPEN'))
      return { status, count: cart.count }
    if (status !== 'OPEN' || (!launch && !sameMeal() && cart.handedOff===false)) {
      m.pastCarts=[...(m.pastCarts||[]).slice(-9),cart]
      cart=null
    }
    else {
      check(sameMeal(), 'The open test cart has a different date or headcount, or different participants. Wait for it to expire.')
      check(!cart.expiresAt || cart.expiresAt > Date.now(), 'Bilt is updating this expired cart. Refresh payment status.')
      const available = await access()
      if (!launch || !available) return { status, count }
    }
  }
  if (!create || cart?.notice) return { status: cart?.status || 'NONE' }
  if (!cart) {
    const seat = m.booked ?? match(m).open[0]
    const item = { sku:familyPackage.integratorSkuId, currency:familyPackage.currency, quantity:count,
      unitPriceCents:familyPackage.unitPriceCents, quoteVersion:quote.version,
      service:m.date + 'T' + new Date((seat?.time ?? m.time) * 60000).toISOString().slice(11,16) }
    // Provisioning a key later cannot upgrade an earlier API-only result.
    // Losing a key must never downgrade the requirements on an open cart.
    cart = m.staging = { order: 'meal-' + id(), item, count, quote:quoteKey(m), handedOff:false,
      requireEvent:!!process.env.BILT_WEBHOOK_PUBLIC_KEY,
      party: menuParty(m), date: m.date, status: 'STARTING' }
    await persist()
  }
  // A timed-out first POST may have succeeded. Recover that exact order even if
  // the party changed, and never launch it for a different group.
  const result = await provider.checkout(cart.count, cart.order, origin + '/auth/bilt/result', cart.item)
  check(!cart.sessionId || result.sessionId === cart.sessionId, 'Checkout session changed.')
  if (!cart.sessionId) {
    cart.sessionId = result.sessionId
    await persist()
  }
  const status = await verify(launch)
  check(sameMeal(), 'The original test cart was recovered. The meal has changed since then.')
  if (status === 'OPEN' && (!launch || !cart.access) && !(await access())) return { status, count }
  if (launch && status === 'OPEN') {
    checkPrice()
    check(!cart.expiresAt || cart.expiresAt > Date.now(), 'This test cart expired. Refresh payment status.')
    check(result.url, 'This checkout was already opened. Return to Bilt or refresh payment status.')
    cart.handedOff=true
    await persist()
    return { status, count, url: result.url }
  }
  return { status, count }
}
