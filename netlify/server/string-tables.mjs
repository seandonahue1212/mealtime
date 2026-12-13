import { load } from 'cheerio/slim'
import { normalize } from '../../web/nyc.js'
import { futureSeating } from '../../web/meal-time.js'
import { people } from './meal.mjs'
import { listingSearch, availabilityPage } from './string.mjs'
import { listing, urlFor, listingBranch } from './opentable.mjs'
import { bookingNames, bookingPage } from './booking-names.mjs'
import { localWindow } from './tables.mjs'

// Only affirmative, enabled reservation controls count. A blank widget, search
// snippet, alternate date or waitlist tells us nothing about available seats.
function inventory(html, slug, place, plan, window) {
  const $ = load(html)
  const branch = listingBranch($, place, slug)
  if (!branch) return
  if (!branch.bookable) return {times:[]}
  const labels = [...new Set([branch.name,place.name])]
  const date = new Date(plan.date + 'T00:00:00Z')
  const label = options => date.toLocaleDateString('en-US', {timeZone:'UTC', day:'numeric', ...options})
  const selected = label({month:'short', year:'numeric'})
  const day = label({month:'long'})
  const times = new Set()
  const widget = $('#restaurantProfileDtpDayPicker-label').closest('[data-test="bookable-cta-container"]')
  if (widget.length !== 1 || widget.find('#restaurantProfileDtpDayPicker-label').text().trim() !== selected ||
      widget.find('#restaurantProfileDtpPartySizePicker option[selected]').attr('value') !== String(plan.count)) return {times:[]}
  // Only the selected branch's own reservation widget can establish a size
  // restriction. A recommendation, hidden warning or empty list cannot.
  const slots = widget.find('[data-test="time-slots"]')
  if (slots.length === 1 && !slots.find('a[role="button"]').length &&
      !slots.closest('[hidden],[aria-hidden="true"]').length) {
    const notice = normalize(slots.clone().find('script,style,template,[hidden],[aria-hidden="true"]').remove().end().text())
    for (const size of ['small','large']) {
      const message = label => normalize(`Unfortunately, your party is too ${size} to make an online reservation at ${label}. We recommend contacting the restaurant directly.`)
      if (labels.some(label => notice === message(label))) return {times:[], partySizeIssue:size}
    }
  }
  for (const el of widget.find('[data-test="time-slots"] a[role="button"]').toArray()) {
    const button = $(el)
    if (button.closest('[hidden],[disabled],[aria-disabled="true"],[aria-hidden="true"]').length) continue
    const time = button.text().trim()
    const match = time.match(/^(1[0-2]|[1-9]):([0-5]\d) (AM|PM)$/)
    const action = normalize(button.attr('aria-label') || '')
    if (!match || !labels.some(label => action ===
        normalize(`Reserve table at ${label} at ${time} on ${day}, for a party of ${plan.count}`))) continue
    const minutes = (+match[1] % 12 + (match[3] === 'PM' ? 12 : 0)) * 60 + Number(match[2])
    if (minutes >= window.start && minutes <= window.end &&
        futureSeating(plan.date, minutes, Date.now(), plan.timeZone)) times.add(minutes)
  }
  return {times:[...times].sort((a,b) => Math.abs(a-plan.time) - Math.abs(b-plan.time)).slice(0,35)}
}

export function publicInventory(...args) {
  return inventory(...args) ?? {times:[]}
}

export function publicTimes(...args) {
  return publicInventory(...args).times
}

async function readListing(plan, place, signal) {
  if (!place || !/^\d[^,]*,\s*\S/.test(place.address) || /[@:/]|\d{7}/.test(place.name + ' ' + place.address)) return
  const window = localWindow(plan, place)
  if (!window || !futureSeating(plan.date, plan.time, Date.now(), plan.timeZone)) return
  const city = place.address.split(',').slice(1).join(',').trim()
  const clock = [Math.floor(plan.time / 60), plan.time % 60].map(n => String(n).padStart(2,'0')).join(':')
  async function read(address) {
    const url = new URL(address)
    url.searchParams.set('dateTime', plan.date + 'T' + clock + ':00')
    url.searchParams.set('covers', plan.count)
    const checked = Date.now()
    const html = await availabilityPage(url.href, signal)
    const result = inventory(html, listing(address) || address, place, plan, window)
    if (result) return {checked, count:plan.count, ...result}
  }
  // Try one other branch only when the first page fails identity checks.
  // Empty inventory and a party restriction are both conclusive for this search.
  const known = bookingPage(place)
  if (known) {
    const result = await read(known)
    if (result) return result
  }
  const hits = await listingSearch(city, signal, false, place.name)
  const slugs = [...new Set(hits?.map(hit => listing(hit.url)).filter(Boolean))]
  if (!known && slugs.length) {
    const result = await read(urlFor(slugs.shift()))
    if (result) return result
  }
  // Unrelated search results consumed the entire lookup deadline in the
  // December audit. Name overlap only selects a lead. Verify it as usual.
  const words = bookingNames(place).flatMap(name => normalize(name).split(' '))
    .filter(word => word.length >= 4 && !['restaurant','york','cafe'].includes(word))
  const next = slugs.find(slug => slug !== listing(known) &&
    words.some(word => normalize(slug).split(' ').includes(word)))
  if (next) return read(urlFor(next))
}

export async function stringAvailability(plan, place, signal) {
  const timeout = AbortSignal.timeout(18000)
  const result = await readListing(plan, place, signal ? AbortSignal.any([signal, timeout]) : timeout)
  if (!result?.times.length && !result?.partySizeIssue) return
  const { count, checked, times, partySizeIssue } = result
  return {pid:place.id, count, date:plan.date, source:'String', checked, times, partySizeIssue}
}

export async function stringLookup(_, meal, pid, signal) {
  const plan = {date:meal.date, time:meal.time, timeZone:meal.timeZone, count:people(meal).length}
  const result = await stringAvailability(plan,meal.places.find(p=>p.id===pid),signal)
  if (result) return {...result,plan:meal.plan}
}
