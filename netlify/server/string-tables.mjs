import { load } from 'cheerio/slim'
import { normalize, sameVenue } from '../../web/nyc.js'
import { futureSeating } from '../../web/meal-time.js'
import { people } from './meal.mjs'
import { listingSearch, availabilityPage } from './string.mjs'
import { listing, urlFor } from './cities.mjs'
import { localWindow } from './tables.mjs'

const cityName = city => normalize(city).replace(/^(nyc|manhattan|new york city)$/, 'new york')
function matchesBranch($, place, slug) {
  const [, city, region] = place.address.split(',').map(part => part.trim())
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    let data
    try { data = JSON.parse($(script).text()) } catch { continue }
    if (data?.['@type'] !== 'Restaurant' || listing(data.acceptsReservations) !== slug) continue
    const { streetAddress, addressLocality, addressRegion, addressCountry } = data.address || {}
    if (addressCountry === 'US' && typeof data.name === 'string' && typeof addressLocality === 'string' &&
        typeof streetAddress === 'string' && /^\d/.test(streetAddress) &&
        cityName(addressLocality) === cityName(city) && (!region || region.split(' ')[0] === addressRegion) &&
        sameVenue({name:data.name, address:streetAddress}, place)) return true
  }
  return false
}

// Only affirmative, enabled reservation controls count. A blank widget, search
// snippet, alternate date or waitlist tells us nothing about available seats.
export function publicTimes(html, slug, place, plan, window) {
  const $ = load(html)
  if (!matchesBranch($, place, slug)) return []
  const date = new Date(plan.date + 'T00:00:00Z')
  const label = options => date.toLocaleDateString('en-US', {timeZone:'UTC', day:'numeric', ...options})
  const selected = label({month:'short', year:'numeric'})
  const day = label({month:'long'})
  const times = new Set()
  const widget = $('#restaurantProfileDtpDayPicker-label').closest('[data-test="bookable-cta-container"]')
  if (widget.length !== 1 || widget.find('#restaurantProfileDtpDayPicker-label').text().trim() !== selected ||
      widget.find('#restaurantProfileDtpPartySizePicker option[selected]').attr('value') !== String(plan.count)) return []
  for (const el of widget.find('[data-test="time-slots"] a[role="button"]').toArray()) {
    const button = $(el)
    if (button.closest('[hidden],[disabled],[aria-disabled="true"],[aria-hidden="true"]').length) continue
    const time = button.text().trim()
    const match = time.match(/^(1[0-2]|[1-9]):([0-5]\d) (AM|PM)$/)
    if (!match || normalize(button.attr('aria-label') || '') !==
        normalize(`Reserve table at ${place.name} at ${time} on ${day}, for a party of ${plan.count}`)) continue
    const minutes = (+match[1] % 12 + (match[3] === 'PM' ? 12 : 0)) * 60 + Number(match[2])
    if (minutes >= window.start && minutes <= window.end &&
        futureSeating(plan.date, minutes, Date.now(), plan.timeZone)) times.add(minutes)
  }
  return [...times].sort((a,b) => Math.abs(a-plan.time) - Math.abs(b-plan.time)).slice(0,35)
}

export async function stringLookup(_, meal, pid) {
  const place = meal.places.find(p => p.id === pid)
  if (!place || !/^\d[^,]*,\s*\S/.test(place.address) || /[@:/]|\d{7}/.test(place.name + ' ' + place.address)) return
  const plan = {date:meal.date, time:meal.time, timeZone:meal.timeZone, count:people(meal).length}
  const window = localWindow(plan, place)
  if (!window || !futureSeating(plan.date, plan.time, Date.now(), plan.timeZone)) return
  const signal = AbortSignal.timeout(18000)
  const city = place.address.split(',').slice(1).join(',').trim()
  const hits = await listingSearch(city, signal, false, place.name)
  const slug = hits?.map(hit => listing(hit.url)).find(Boolean)
  if (!slug) return
  const clock = [Math.floor(plan.time / 60), plan.time % 60].map(n => String(n).padStart(2,'0')).join(':')
  const url = new URL(urlFor(slug))
  url.searchParams.set('dateTime', plan.date + 'T' + clock + ':00')
  url.searchParams.set('covers', plan.count)
  const checked = Date.now()
  const html = await availabilityPage(url.href, signal)
  const times = publicTimes(html, slug, place, plan, window)
  if (times.length) return {pid, plan:meal.plan, count:plan.count, date:plan.date, source:'String', checked, times}
}
