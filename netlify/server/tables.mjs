import { bookingNames, bookingStreet } from './booking-names.mjs'
import { addressText } from '../../web/nyc.js'

// Only bind provider identifiers from an unambiguous restaurant search result.
// Never treat text in a menu, a suggested search time or a waitlist as inventory.
const key = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
// Preserve number boundaries. 11 12th St and 111 2nd St are different streets.
const street = (s) => addressText(String(s || '').split(',')[0])
  .replace(/\bsaint marks (?=place\b|pl\b)/g, 'st marks ')
  .replace(/\bplace\b/g, 'pl')
  .replace(/\bsquare\b/g, 'sq')
const valid = (v) => v && typeof v === 'object' && v.success !== false && !v.error && !v.error_code
function* objects(v, depth = 0) {
  if (depth > 8 || !valid(v)) return
  if (!Array.isArray(v)) yield v
  for (const x of Object.values(v)) yield* objects(x, depth + 1)
}
function field(row, ...names) {
  for (const name of names) {
    const k = Object.keys(row || {}).find((k) => key(k) === key(name))
    if (k != null && row[k] != null) return row[k]
  }
}
export function restaurant(data, p) {
  const found = new Map()
  const names = bookingNames(p).map(key)
  const streets = [p.address, bookingStreet(p)].filter(Boolean).map(street)
  for (const row of objects(data)) {
    const label = typeof row.markdown_link === 'string' && row.markdown_link.match(/\[([^\]]+)\]\(/)?.[1]
    const name = key(field(row, 'merchantName', 'restaurantName', 'venueName', 'name', 'displayName') || label)
    if (!name || !names.includes(name)) continue
    const address =
      field(row, 'address', 'formattedAddress', 'streetAddress', 'addressLine1') || row.location?.address
    const line =
      typeof address === 'string'
        ? address
        : field(address, 'streetAddress', 'line1', 'street', 'addressLine1', 'formattedAddress')
    const city =
      field(address, 'city') ||
      row.city ||
      row.location?.city ||
      (typeof line === 'string' && line.split(',')[1])
    const expected = p.address?.split(',')[1]
    const normalizeCity = (v) => key(v).replace(/^(nyc|manhattan|newyorkcity|newyorkny.*)$/, 'newyork')
    if (
      !/^\d/.test(p.address) ||
      !streets.includes(street(line)) ||
      !city ||
      !expected ||
      normalizeCity(city) !== normalizeCity(expected)
    )
      continue
    const id = field(
      row,
      'merchantCatalogId',
      'restaurantId',
      'venueId',
      'locationId',
      'id',
      'restaurantUuid',
    )
    if (!(typeof id === 'string' && id.trim()) && !Number.isSafeInteger(id)) continue
    found.set(String(id), { id, row })
  }
  const matches = [...found.values()]
  if (matches.length === 1) return matches[0]
  // Bilt can return two catalog IDs for one exact branch. Ignore only
  // explicit no-inventory duplicates. A search time never authorizes booking.
  const candidates = matches.filter(({row}) => row.booking?.how !== 'no_times')
  if (candidates.length === 1 && candidates[0].row.booking?.how === 'in_app') return candidates[0]
}
const clock = (time) =>
  String(Math.floor(time / 60)).padStart(2, '0') + ':' + String(time % 60).padStart(2, '0')
// Bilt takes local wall times, without a timezone offset. Built-in venues are in NYC.
export function localWindow(plan, place, now = new Date()) {
  let start = Math.max(0, plan.time - 120)
  const end = Math.min(1439, plan.time + 120)
  if (plan.timeZone || /, ?(new york|nyc|manhattan|brooklyn|queens)\b/i.test(place.address)) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: plan.timeZone || 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    )
    const today = [parts.year, parts.month, parts.day].join('-')
    if (plan.date < today) return
    if (plan.date === today) start = Math.max(start, Number(parts.hour) * 60 + Number(parts.minute) + 1)
  }
  return start < end ? { start, end } : undefined
}
// Never put guest information in discovery, inventory requests or redirect URLs.
export function noteRequest(tool, note) {
  if (!note || tool?.name !== 'make_reservation') return
  const supported = /^(specialrequests?|specialinstructions?|reservationnotes?|guestrequests?|guestnotes?|restaurantnotes?|notetorestaurant|notes?|allergies|allergynotes?|dietaryrestrictions)$/i
  const plain = schema => schema && !schema.readOnly && schema.const === undefined &&
    !schema.enum && !schema.pattern && !schema.format && !schema.allOf && !schema.not
  const fits = schema => plain(schema) && !(note.length > schema.maxLength || note.length < schema.minLength)
  const accepts = schema => fits(schema) && [schema.type].flat().includes('string')
  for (const [name, spec] of Object.entries(tool.inputSchema?.properties || {})) {
    if (!supported.test(name.replaceAll('_', '')) || !fits(spec)) continue
    for (const schema of spec.anyOf || spec.oneOf || [spec]) {
      if (accepts(schema)) return { name, value: note }
      if (plain(schema) && schema.type === 'array' && accepts(schema.items) &&
          !(schema.maxItems < 1 || schema.minItems > 1)) return { name, value: [note] }
    }
  }
}
const partyFields = new Set(['partysize','covers','guests','guestcount','numberofguests',
  'diners','numguests','numberofpeople','partycount','size'])
export function availabilityLimit(member) {
  const limits = member?.tools.filter(t => t.purpose === 'availability').slice(0,2).map(tool => {
    const field = Object.entries(tool.inputSchema?.properties || {}).find(([k]) => partyFields.has(key(k)))
    return field?.[1]?.maximum
  })
  if (limits?.length && limits.every(n => Number.isInteger(n) && n > 0)) return Math.max(...limits)
}

export function argumentsFor(tool, plan, place, match, slot, note = '') {
  const spec = tool?.inputSchema
  if (!spec?.properties) return
  const args = {},
    bound = new Set()
  const bind = (label, value) => {
    if (!(typeof value === 'string' && value.trim()) && !Number.isFinite(value)) return
    bound.add(label)
    return value
  }
  const values = {
    query: place.name,
    searchquery: place.name,
    searchterm: place.name,
    name: place.name,
    restaurantname: place.name,
    locationname: place.address?.split(',')[1]?.trim(),
    resultlimit: 5,
    merchantname: place.name,
    search: place.name,
    keyword: place.name,
    term: place.name,
    city: place.address?.split(',')[1]?.trim(),
    location: place.address,
    address: place.address,
    latitude: place.lat,
    longitude: place.lon,
    lat: place.lat,
    lng: place.lon,
    lon: place.lon,
  }
  for (const [name, schema] of Object.entries(spec.properties)) {
    const k = key(name)
    let value
    if (
      [
        'merchantcatalogid',
        'restaurantid',
        'restaurantuuid',
        'venueid',
        'locationid',
        'diningrestaurantid',
        'providerrestaurantid',
      ].includes(k)
    )
      value = bind('venue', field(match?.row, name) ?? match?.id)
    else if (['starttime', 'endtime'].includes(k) && tool.name === 'get_reservation_availability') {
      const window = localWindow(plan, place)
      if (!window) return
      const time = k === 'starttime' ? window.start : window.end
      value = bind('date', plan.date + 'T' + clock(time) + ':00')
    } else if (['date', 'localdate', 'reservationdate', 'diningdate', 'startdate', 'day'].includes(k))
      value = bind('date', plan.date)
    else if (partyFields.has(k)) value = bind('count', plan.count)
    else if (
      ['time', 'starttime', 'localtime', 'reservationtime', 'preferredtime', 'requestedtime'].includes(k)
    )
      value = bind('time', slot?.row.raw_time ?? clock(slot?.minutes ?? plan.time))
    else if (['datetime', 'reservationdatetime', 'startdatetime'].includes(k))
      value = bind('time', bind('date', plan.date + 'T' + clock(slot?.minutes ?? plan.time) + ':00'))
    else if (tool.purpose === 'search' && Object.hasOwn(values, k)) value = values[k]
    else if (k === 'merchantid') value = field(slot?.row, name) ?? field(match?.row, name)
    else if (
      slot &&
      ['reservationid', 'typeid', 'reservationattribute', 'duration', 'table'].includes(k)
    )
      value = field(slot.row, name)
    else if (
      [
        'platform',
        'provider',
        'reservationprovider',
        'bookingprovider',
        'source',
        'providerid',
      ].includes(k)
    )
      value =
        field(slot?.row, name, 'provider') ?? field(match?.row, name, 'provider', 'reservationProvider')
    else if (
      slot &&
      [
        'slotid',
        'availabilityid',
        'reservationtoken',
        'bookingtoken',
        'resytoken',
        'configid',
        'slottoken',
        'token',
        'reservationkey',
        'availabilitytoken',
      ].includes(k)
    )
      value = bind('slot', field(slot.row, name, ...(k === 'slotid' ? ['id'] : [])))
    else if (slot && ['seatingtype', 'tabletype', 'seatingarea', 'experienceid'].includes(k))
      value = field(slot.row, name)
    else if (!slot && schema.default !== undefined) value = schema.default
    if (value == null || typeof value === 'object') continue
    if (schema.type === 'string') value = String(value)
    if (['number', 'integer'].includes(schema.type)) {
      value = Number(value)
      if (
        !Number.isFinite(value) ||
        (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
        value < schema.minimum ||
        value > schema.maximum
      )
        return
    }
    if (schema.enum && !schema.enum.includes(value)) return
    args[name] = value
  }
  const request = slot && noteRequest(tool, note)
  if (request) args[request.name] = request.value
  // The host chooses this field on the review screen. reserve() requires
  // that selection to be one of the options returned by both inventory reads.
  const chooseSeat = tool.name === 'make_reservation' && spec.properties.reservation_attribute &&
    Array.isArray(slot?.row.reservation_attributes) && slot.row.reservation_attributes.length
  if ((spec.required || []).some(k => args[k] == null && !(chooseSeat && k === 'reservation_attribute'))) return
  if (tool.purpose === 'search') return Object.keys(args).length ? args : undefined
  if (slot && bound.has('slot')) return args
  if (bound.has('venue') && bound.has('date') && bound.has('count') && (!slot || bound.has('time')))
    return args
}
function minutes(value, date) {
  if (typeof value !== 'string') return
  const m = value
    .trim()
    .match(/^(?:(\d{4}-\d\d-\d\d)[ T])?(\d{1,2}):(\d\d)(?::00(?:\.0+)?)?\s*(AM|PM|[+-]\d\d:\d\d)?$/i)
  if (!m || (m[1] && m[1] !== date) || +m[3] > 59 || +m[2] > 23) return
  let h = +m[2]
  if (/^[ap]m$/i.test(m[4])) {
    if (!h || h > 12) return
    h = (h % 12) + (/^p/i.test(m[4]) ? 12 : 0)
  }
  return h * 60 + Number(m[3])
}
export function inventory(data, plan, match) {
  const grouped = new Map()
  let recognized = false
  function visit(v, inside = false, depth = 0, parents = []) {
    if (depth > 8) return
    if (Array.isArray(v)) {
      if (inside && !v.length) recognized = true
      for (const child of v) visit(child, inside, depth + 1, parents)
      return
    }
    if (typeof v === 'string' && inside) v = { time: v }
    if (
      !valid(v) ||
      [v.available, v.isAvailable, v.is_available, v.bookable, v.isBookable, v.is_bookable].some(
        (flag) => flag != null && flag !== true,
      ) ||
      /unavailable|sold|wait.?list|closed|cancel|request.only|pending|failed|error/i.test(
        [v.status, v.type, v.slotType, v.availabilityType].join(' '),
      ) ||
      v.waitlist ||
      v.isWaitlist ||
      v.is_waitlist
    )
      return
    const venue = field(v, 'merchantCatalogId', 'restaurantId', 'venueId'),
      date = field(v, 'date', 'reservationDate', 'rawDate'),
      count = field(v, 'partySize', 'covers', 'guestCount')
    if (
      (venue != null && String(venue) !== String(match.id)) ||
      (date && date !== plan.date) ||
      (count != null && Number(count) !== plan.count)
    )
      return
    if (inside || v.available === true || v.isAvailable === true) {
      const time = minutes(
        field(
          v,
          'localTime',
          'time',
          'startTime',
          'dateTime',
          'reservationTime',
          'startDateTime',
          'startsAt',
        ),
        plan.date,
      )
      if (time != null) {
        if (v.raw_time != null && minutes(v.raw_time, plan.date) !== time) return
        if (v.raw_date != null && v.raw_date !== plan.date) return
        const context = parents.findLast(
          (parent) => parent.platform_info || parent.available_reservations,
        )
        if (context && (!v.platform || !v.raw_time || !v.raw_date || context.has_availability === false))
          return
        recognized = true
        const method = context?.platform_info?.[v.platform]?.booking_method
        if (!grouped.has(time)) grouped.set(time, [])
        grouped.get(time).push({ minutes:time, row:v, parents, method, context })
      }
    }
    for (const [name, value] of Object.entries(v)) {
      const list =
        /^(availablereservations|availability|availabilities|slots|times|availabletimes|availabletimeslots|reservationslots|timeslots|availableslots|seatings|availabilityslots)$/.test(
          key(name),
        )
      if (
        list ||
        [
          'data',
          'results',
          'restaurants',
          'options',
          'groups',
          'services',
          'experiences',
          'providers',
          'shifts',
        ].includes(name)
      )
        visit(value, list, depth + 1, [...parents, v])
    }
  }
  visit(data)
  if (!recognized) return null
  const times = new Map()
  for (const [time, rows] of grouped) times.set(time, selectSlot(rows))
  return times
}

// A second platform can advertise the same time via a redirect. Only
// discard explicit web checkouts, never merge attributes between platforms.
function selectSlot(rows) {
  if (rows.length === 1) return rows[0]
  const candidates = rows.filter(({row, method}) => {
    if (typeof row.booking_url !== 'string' || !row.booking_url.trim()) return true
    if (method === 'redirect') return false
    return !(method === 'api' && row.platform === 'open_table' && row.type_id && row.requires_credit_card === true)
  })
  const [only] = candidates
  if (candidates.length === 1 && only.method === 'api' && !only.row.booking_url &&
      rows.every(slot => slot.context === only.context) && bookingRoute(only).method === 'api') return only
  return { ...rows[0], ambiguous:true }
}
export function slotTerms(slot) {
  return [...(slot.parents || []), slot.context?.platform_info?.[slot.row.platform], slot.row].filter(Boolean)
}
// Some platforms specify a guarantee for the whole service, others per seat.
// An external payment must stay with the restaurant's booking provider.
function needsPayment(slot) {
  return slotTerms(slot).some(obj => Object.entries(obj).some(([name, value]) => {
    if (!value || value === 'false') return false
    if (/deposit|prepay|payment|creditcard|cardrequired|requirescard|fee|price|guarantee/.test(key(name))) return true
    return /terms|polic|cancellation|redirectreason/.test(key(name)) &&
      /deposit|prepay|payment|card|fee|guarantee|charge|\$/i.test(JSON.stringify(value))
  }))
}
export function bookingRoute(slot) {
  const { row, context, method } = slot
  const platform = { open_table: 'OpenTable', resy: 'Resy', sevenrooms: 'SevenRooms' }[row.platform]
  if (needsPayment(slot)) return { method: 'direct', platform, payment: true }
  // A simple slots response can also carry explicit checkout instructions.
  // Do not interpret an external booking URL as a reservation token.
  if (slotTerms(slot).some(part => {
    const instruction = field(part, 'bookingMethod')
    return (instruction != null && instruction !== 'api') || field(part,'redirectReason','redirectUrl') ||
      (!context && !instruction && field(part,'bookingUrl'))
  })) return { method:'direct', platform }
  if (!context) return { method: slot.ambiguous ? 'direct' : 'api' }
  if (
    !platform ||
    method !== 'api' ||
    slot.ambiguous ||
    row.requires_credit_card ||
    context.redirect_reason ||
    (row.platform === 'open_table' && !row.type_id)
  )
    return { method: 'direct', platform }
  return { method: 'api', platform }
}
export async function findTables(member, plan, place, expected) {
  const tools = (kind) => member.tools.filter((t) => t.purpose === kind)
  for (const search of tools('search').slice(0, 2)) {
    const q = argumentsFor(search, plan, place)
    if (!q) continue
    // The catalog ID is taken only from the previously matched meal record.
    const reuse = expected && search.name === 'get_restaurant_by_name'
    const hits = reuse ? null : await member.read(search.name, q)
    let match = reuse ? { id: expected, row: { merchant_catalog_id: expected } } : restaurant(hits, place)
    // Some branches only appear under their booking name. Keep the first
    // response in the match so a retry cannot hide an ambiguous branch.
    const alias = !match && bookingNames(place)[1]
    if (alias) {
      const alternate = argumentsFor(search, plan, {...place, name:alias})
      if (alternate && JSON.stringify(alternate) !== JSON.stringify(q))
        match = restaurant([hits, await member.read(search.name, alternate)], place)
    }
    if (!match || (expected != null && match.id !== expected)) continue
    for (const tool of tools('availability').slice(0, 2)) {
      const args = argumentsFor(tool, plan, place, match)
      if (!args) continue
      const availability = await member.read(tool.name, args)
      const slots = inventory(availability, plan, match)
      if (!slots) continue
      if (tool.name === 'get_reservation_availability') {
        for (const t of slots.keys()) {
          const stamp = plan.date + 'T' + clock(t) + ':00'
          if (stamp < args.start_time || stamp > args.end_time) slots.delete(t)
        }
      }
      return { match, slots, at: Date.now() }
    }
  }
}
export function reservationReference(data) {
  const result=Array.isArray(data)?data[0]:data
  const r=result.reservation || result.data?.reservation || result.data || result
  return String(field(r,'reservationId','confirmationNumber','confirmationCode','bookingId')).trim().slice(0,128)
}
// Read only diagnostic fields from an explicit rejection. Provider envelopes
// can also contain account details, booking tokens and the original request.
export function rejectionDetails(data) {
  const result = Array.isArray(data) ? data[0] : data
  const rows = [result.data?.reservation, result.reservation, result.data, result]
    .filter(row => row && typeof row === 'object')
    .flatMap(row => [row.error, row.errors?.[0], row])
  const first = (...names) => {
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const value = field(row, ...names)
      if (typeof value === 'string' && value.trim()) return value.trim()
      if (Number.isSafeInteger(value)) return String(value)
    }
  }
  const code = first('errorCode', 'reasonCode', 'code')
  const message = first('errorMessage', 'reason', 'detail', 'message', 'error')
  return {
    code: code && /^[a-z0-9_.-]{1,80}$/i.test(code) ? code : undefined,
    reason: message?.slice(0, 1024)
      .replace(/food allergies:.*$/is, '[redacted]')
      .replace(/https?:\/\/\S+|\S+@\S+|\bBearer\s+\S+|\b(?:token|password|secret|api[_-]?key)\s*[:=]\s*\S+|\+?\d[\d ().-]{7,}\d/gi, '[redacted]')
      .replace(/\s+/g, ' ').slice(0, 400),
  }
}
export function bookingResult(data, plan, venueId) {
  if (Array.isArray(data) && data.length !== 1) return 'unknown'
  const result = Array.isArray(data) ? data[0] : data
  if (!result || typeof result !== 'object') return 'unknown'
  const r = result.reservation || result.data?.reservation || result.data || result
  const confirmation = field(r, 'reservationId', 'confirmationNumber', 'confirmationCode', 'bookingId')
  if (result.success === false && !confirmation) return 'rejected'
  if (
    result.success !== true ||
    !((typeof confirmation === 'string' && confirmation.trim()) || Number.isSafeInteger(confirmation))
  )
    return 'unknown'
  for (const part of [result, result.data, r].filter(Boolean)) {
    if (!valid(part) || (part.status && !/^(confirmed|booked|success)$/i.test(part.status)))
      return 'unknown'
    const venue = field(part, 'merchantCatalogId', 'restaurantId', 'venueId') ?? part.restaurant?.id
    const date = field(part, 'date', 'reservationDate')
    const count = field(part, 'partySize', 'covers', 'guestCount')
    const time = field(
      part,
      'time',
      'localTime',
      'reservationTime',
      'dateTime',
      'startTime',
      'startDateTime',
    )
    if (
      (venue != null && String(venue) !== String(venueId)) ||
      (date != null && date !== plan.date) ||
      (count != null && Number(count) !== plan.count) ||
      (time != null && minutes(time, plan.date) !== plan.time)
    )
      return 'unknown'
  }
  return 'confirmed'
}
