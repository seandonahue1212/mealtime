import { normalize, sameVenue } from '../../web/nyc.js'
import { bookingNames, bookingPage } from './booking-names.mjs'

export const listing = (value) =>
  typeof value === 'string' &&
  value.match(/^https:\/\/(?:www\.)?opentable\.com\/r\/([a-z0-9_-]{1,150})\/?(?:[?#].*)?$/i)?.[1]
export const urlFor = (slug) => 'https://www.opentable.com/r/' + slug

const cityName = city => normalize(city).replace(/^(nyc|manhattan|new york city)$/, 'new york')
export function listingBranch($, place, slug) {
  if (!slug) return
  const names = bookingNames(place)
  const [, city, region] = place.address.split(',').map(part => part.trim())
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    let data
    try { data = JSON.parse($(script).text()) } catch { continue }
    if (data?.['@type'] !== 'Restaurant') continue
    // A few older, reviewed listings use an exact /name URL instead of /r/name.
    const bookable = listing(data.acceptsReservations) === slug ||
      (slug === bookingPage(place) && data.acceptsReservations === slug)
    if (!bookable && !(data.acceptsReservations === false && listing(data['@id']) === slug)) continue
    const { streetAddress, addressLocality, addressRegion, addressCountry } = data.address || {}
    if (addressCountry === 'US' && typeof data.name === 'string' && typeof addressLocality === 'string' &&
        typeof streetAddress === 'string' && /^\d/.test(streetAddress) &&
        cityName(addressLocality) === cityName(city) && (!region || region.split(' ')[0] === addressRegion) &&
        names.some(name => sameVenue({name:data.name, address:streetAddress}, {...place,name})))
      return {name:data.name, bookable}
  }
}

// A solo option addresses only the group-policy gap. Restrictive terms,
// conflicting forms or incomplete markup leave the policy check unresolved.
export function soloListing($, place, url) {
  if (!url || url !== bookingPage(place) || !listingBranch($,place,listing(url) || url)?.bookable) return
  const widget = $('#restaurantProfileDtpDayPicker-label').closest('[data-test="bookable-cta-container"]')
  const solo = widget.find('select#restaurantProfileDtpPartySizePicker option[value="1"]')
  const description = $('[data-test="restaurant-description"]')
  if (widget.length !== 1 || widget.find('select#restaurantProfileDtpPartySizePicker').length !== 1 ||
      solo.length !== 1 || solo.text().trim() !== '1 person' ||
      !widget.find('#restaurantProfileDtpDayPicker-label').text().trim() ||
      !description.text().trim() || solo.closest('[disabled],[hidden],[aria-disabled=true],[aria-hidden=true],template').length) return
  const terms = description.add(widget).add($('[data-test*="policy"],[data-test*="important"],[data-test*="notice"]'))
    .clone().find('script,style,template').remove().end().text()
  if (/too (?:small|large)|minimum|deposit|credit card|pre-?pay|cancellation fee|no[- ]show|no solo|at least (?:two|[2-9])/i.test(terms)) return
  // Recommendations for larger parties are common in the restaurant bio.
  // Keep actual reservation limits and mandatory terms blocking.
  if (/(?:reservations?|bookings?|only (?:accept|seat|take))[^.!?]{0,45}(?:parties|tables) of (?:two|[2-9])(?:\+| or more| only)|(?:parties|tables) of (?:two|[2-9]) only|(?:must|required|mandatory)[^.!?]{0,50}(?:menu|spend|payment|card|guarantee)/i.test(terms)) return
  return 'Reservation form · 1 person'
}
