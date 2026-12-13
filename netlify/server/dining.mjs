import { clean, key, kindKey, cuisineMatches, arrange } from '../../web/dining.js'
import { nyClock } from '../../web/meal-time.js'
// This module never adds private fields to restaurant objects sent to a meal.
const dayMs = 86400000
const merchant = (s) => key(clean(s).replace(/^(tst|sq|toast)\s*\*\s*/i, ''))
const street = (s) =>
  key(
    clean(s)
      .split(',')[0]
      .toLowerCase()
      .replace(
        /\b(street|avenue|west|east|road|boulevard)\b/g,
        (w) =>
          ({ street: 'st', avenue: 'ave', west: 'w', east: 'e', road: 'rd', boulevard: 'blvd' })[w],
      ),
  )
const sameName = (a, b) => merchant(a.name) === merchant(b.name)
function city(address) {
  const s = key(address?.split(',')[1])
  return ['nyc', 'newyorkny', 'newyorkcity', 'manhattan'].includes(s) ? 'newyork' : s
}
function exact(a, b) {
  const first = city(a.address),
    second = city(b.address)
  return (
    sameName(a, b) &&
    !!street(a.address) &&
    street(a.address) === street(b.address) &&
    (!first || !second || first === second)
  )
}
function* records(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 9 || value.success === false || value.error || value.error_code) return
  if (!Array.isArray(value)) yield value
  for (const child of Object.values(value)) yield* records(child, depth + 1)
}
function venueInfo(o) {
  const m = o.restaurant || o.merchant || o.venue || o
  const name = clean(
    o.merchantName ||
      o.merchant_name ||
      o.restaurantName ||
      o.restaurant_name ||
      m.name ||
      m.displayName ||
      (typeof m.markdown_link === 'string' && m.markdown_link.match(/\[([^\]]+)\]\(/)?.[1]) ||
      (typeof m === 'string' ? m : ''),
    60,
  )
  const addr =
    m.address || o.merchantAddress || o.merchant_address || o.address || m.location?.address
  const city = clean(m.city || o.merchantCity || o.merchant_city || addr?.city || o.city, 40)
  const line = clean(
    addr?.streetAddress ||
      addr?.addressLine1 ||
      addr?.line1 ||
      addr?.street ||
      addr?.formattedAddress ||
      addr ||
      m.streetAddress,
    100,
  )
  const address =
    city && !key(line).includes(key(city)) ? [line, city].filter(Boolean).join(', ') : line
  const kind = clean(
    m.cuisineType ||
      m.cuisine_type ||
      m.cuisine ||
      m.cuisines?.[0]?.name ||
      m.cuisines?.[0] ||
      o.cuisine ||
      o.cuisineType,
    35,
  )
  return { name, kind, address: address.slice(0, 100) }
}
function localMatch(p, candidates) {
  const matches = candidates.filter((v) => sameName(v, p))
  if (!matches.length) return
  if (/^\d/.test(p.address)) return matches.find((v) => exact(v, p))
  if (p.address && city(matches[0].address) && city(',' + p.address) !== city(matches[0].address))
    return null
  return matches.length === 1 ? matches[0] : null
}
function* charges(history, pool, now, strict = false) {
  for (const o of records(history)) {
    const amount = o.amount_cents ?? o.amountCents ?? o.transaction_amount ?? o.transactionAmount ?? o.amount
    if (!['string', 'number'].includes(typeof amount) || !Number.isFinite(Number(amount)) || !(amount > 0)) continue
    // A provider may return records outside the requested date range.
    const date = o.transactionDate ?? o.transaction_date ?? o.postedDate ?? o.posted_date ?? o.date
    if (strict && (!date || !/^(posted|settled|completed)$/i.test(o.status))) continue
    if (date != null) {
      const time = Date.parse(date)
      if (!(time >= now - 90 * dayMs && time <= now)) continue
    }
    if (
      o.pending ||
      o.isPending ||
      o.is_pending ||
      /credit|refund|revers|declin|pending|cancel|payment|dispute|void|failed/i.test(
        [o.status, o.type, o.transactionType, o.transaction_type].join(' '),
      )
    )
      continue
    const p = venueInfo(o)
    if (!p.name && o.description) {
      p.name = pool.find((v) => merchant(v.name) === merchant(o.description))?.name || ''
    }
    const category = [
      o.category?.name,
      o.category,
      o.merchantCategory,
      o.merchant?.category,
      o.mcc,
      o.merchantCategoryCode,
      o.merchant_category_code,
      o.transactionCategory,
      o.transaction_category,
      o.merchant_category,
    ].join(' ')
    const dining =
      /restaurant|dining|eating place|food (and|&) drink|cafe|coffee shop|581[24]/i.test(category)
    if (!p.name || /grocery|supermarket|gas station|pharmacy/i.test(category)) continue
    yield { p, dining }
  }
}
function unmatched(catalog, history, now = Date.now()) {
  const names = new Map()
  for (const { p, dining } of charges(history, catalog, now)) {
    if (dining && !p.kind && !localMatch(p, catalog) && !/[0-9]{5}|@|https?:/i.test(p.name))
      names.set(merchant(p.name), p.name)
  }
  return [...names.values()].slice(0, 3)
}
function diningProfile(catalog, history, offers, search, now = Date.now(), strict = false) {
  const pool = [...catalog],
    extra = [],
    seen = new Set(),
    visited = [],
    branches = [],
    kinds = [],
    benefits = []
  function add(p) {
    if (
      !merchant(p.name) ||
      !/^\d/.test(p.address) ||
      extra.length >= 16 ||
      pool.some((v) => sameName(p, v))
    )
      return
    const place = { ...p, kind: p.kind || 'Restaurant', img: extra.length % 2 ? 13 : 14 }
    pool.push(place)
    extra.push(place)
    return place
  }
  for (const o of records(search)) {
    const p = venueInfo(o)
    if ((o.restaurantName || o.restaurant || o.name || o.displayName || o.markdown_link) && p.name) add(p)
  }
  for (const { p, dining } of charges(history, pool, now, strict)) {
    if (strict && (!dining || !city(p.address) || !/^\d/.test(p.address) || !pool.some(v => exact(v,p)))) continue
    const match = localMatch(p, pool)
    if (!match && !dining && !p.kind) continue
    const place = match || (dining ? add(p) : null)
    const cuisine = kindKey(place?.kind || p.kind)
    if (cuisine && cuisine !== 'restaurant' && !kinds.includes(cuisine)) kinds.push(cuisine)
    if (!place) continue
    if (place.id && !branches.includes(place.id)) branches.push(place.id)
    if (seen.has(merchant(place.name))) continue
    seen.add(merchant(place.name))
    visited.push(merchant(place.name))
  }
  for (const o of records(offers)) {
    if (
      o.eligible !== true &&
      o.isEligible !== true &&
      o.is_eligible !== true &&
      o.eligibility?.eligible !== true
    )
      continue
    if (
      o.eligible === false ||
      o.isEligible === false ||
      o.is_eligible === false ||
      o.is_active === false ||
      o.eligibility?.eligible === false ||
      o.active === false ||
      o.isActive === false ||
      o.redeemed || o.isRedeemed || o.is_redeemed ||
      ((o.requiresActivation || o.requires_activation) &&
        !(o.activated === true || o.isActivated === true || o.is_activated === true)) ||
      /expired|inactive|redeemed|unavailable|ineligible/i.test(o.status)
    )
      continue
    const p = venueInfo(o)
    if (benefits.some((b) => exact(b, p))) continue
    const from = o.validFrom || o.startDate || o.startsAt || o.valid_from || o.start_date || o.starts_at
    const through =
      o.validUntil ||
      o.expirationDate ||
      o.expiresAt ||
      o.endDate ||
      o.expiration_date ||
      o.expires_at ||
      o.end_date ||
      o.valid_until
    // No purchase amount or payment method is known while planning. Do not
    // guess whether an activation, spending condition or card requirement is met.
    if (strict && (
      !city(p.address) || !/^\d/.test(p.address) || !through ||
      !(o.is_active === true || o.isActive === true || o.active === true) ||
      !(o.is_redeemed === false || o.isRedeemed === false || o.redeemed === false) ||
      !(o.requires_activation === false || o.requiresActivation === false ||
        o.activated === true || o.isActivated === true || o.is_activated === true) ||
      Object.entries(o).some(([name,value]) =>
        /spend|purchase|minimum|threshold|payment|card|qualifying|terms|conditions|restrictions|requirements|days?ofweek|weekdays?/.test(key(name)) && !!value) ||
      /payment|spend|purchase|minimum|using|pay with|card|weekdays?|weekends?|only on/i.test(
        [o.description,o.benefit_description,o.benefitDescription,o.title,o.benefit?.description].join(' ')) ||
      !pool.some(v => exact(v,p))
    )) continue
    const starts = from ? Date.parse(from) : now
    const expires = through
      ? Date.parse(through) + (/^\d{4}-\d{2}-\d{2}$/.test(through) ? dayMs - 1 : 0)
      : now + dayMs
    if (!(starts <= now && expires > now)) continue
    const text = clean(
      o.benefitDescription ||
        o.benefit_description ||
        o.rewardDescription ||
        o.reward_description ||
        o.benefit?.description ||
        o.description ||
        o.title,
      175,
    )
    if (!text || key(text) === key(p.name)) continue
    const place =
      pool.find((v) => exact(v, p)) || (o.restaurant || o.restaurantName || p.kind ? add(p) : null)
    if (!place) continue
    const conditions = clean(o.terms || o.conditions || o.termsAndConditions || o.terms_and_conditions, 200)
    benefits.push({
      name: place.name,
      address: place.address,
      text,
      conditions,
      expires: Math.min(expires, now + dayMs),
      through: strict && !/^\d{4}-\d{2}-\d{2}$/.test(through)
        ? nyClock(expires - dayMs).date : through ? new Date(expires).toISOString().slice(0, 10) : '',
    })
  }
  return { at: now, extra, visited, branches, kinds: kinds.slice(0, 12), benefits: benefits.slice(0, 10) }
}
function benefitFor(p, profile, date, now = Date.now()) {
  return profile?.benefits?.find(
    (b) =>
      exact(b, p) &&
      b.expires > now &&
      (!date || date <= (b.through || new Date(b.expires).toISOString().slice(0, 10))),
  )
}
// Keep visits branch-specific even when two restaurants share a name.
function recommend(catalog, profile, day, now = Date.now(), cuisine = '', context = () => 0, limit = Infinity) {
  const pool = [...catalog, ...(profile?.extra || [])]
  const familiar = new Set(), perks = new Set()
  const score = p => {
    const seen = profile?.branches && p.id
      ? profile.branches.includes(p.id)
      : profile?.visited.includes(merchant(p.name))
    const benefit = benefitFor(p, profile, day, now)
    if (seen) familiar.add(p)
    if (benefit) perks.add(p)
    const preference = cuisineMatches(p.kind, cuisine) ? 4 : profile?.kinds.includes(kindKey(p.kind)) ? 3 : 0
    return context(p) + (seen ? 0.18 : preference + (benefit ? 0.16 : 0))
  }
  // Prefer discovery. Show at most one repeat and one perk in the first three when possible.
  const skip = (p, picks) => picks.length < 3 && (
    (familiar.has(p) && (!picks.length || picks.some(pick => familiar.has(pick)))) ||
    (perks.has(p) && picks.some(pick => perks.has(pick))))
  return arrange(pool, day, score, limit, skip)
}

// Allow only display fields and ranking signals from the private response.
function validateProfile(raw, now = Date.now()) {
  const fail = () => {
    throw Error('Dining preferences are unavailable.')
  }
  if (!raw || !Number.isSafeInteger(raw.at) || raw.at > now + 300000 || raw.at <= now - 14 * dayMs)
    fail()
  for (const field of ['kinds', 'visited', 'benefits', 'extra'])
    if (!Array.isArray(raw[field])) fail()
  const label = (s, n) => clean(s, n) || fail()
  const restaurant = (v) => ({ name: label(v?.name, 60), address: label(v?.address, 100) })
  const extra = raw.extra.slice(0, 16).map((v, i) => ({
    ...restaurant(v),
    kind: label(v.kind, 35),
    img: i % 2 ? 13 : 14,
  }))
  const offersAt = Number.isSafeInteger(raw.offersAt) && raw.offersAt >= raw.at && raw.offersAt <= now + 300000
    ? raw.offersAt : raw.at
  const benefits = raw.benefits
    .slice(0, 10)
    .filter((v) => Number.isSafeInteger(v?.expires) && v.expires > now)
    .map((v) => ({
      ...restaurant(v),
      text: label(v.text, 175),
      conditions: clean(v.conditions, 200),
      expires: Math.min(offersAt + dayMs, v.expires),
      through: /^\d{4}-\d{2}-\d{2}$/.test(v.through) ? String(v.through) : '',
    }))
  return {
    at: raw.at,
    ...(offersAt > raw.at ? {offersAt} : {}),
    extra,
    benefits,
    kinds: raw.kinds.slice(0, 12).map(key).filter(Boolean),
    visited: raw.visited.slice(0, 30).map(merchant).filter(Boolean),
  }
}
export { merchant, diningProfile, benefitFor, recommend, validateProfile, unmatched }
