import { bookingLinks } from './booking-links.js'

// Never infer table service from a chain name, a menu or a custom link.
export function reservation(place) {
  const key = place.photo || place.id?.replace(/^featured-/, '')
  return bookingLinks.get(key) || place.reservation
}
export function provider(place) {
  return bookingProvider(reservation(place))
}
export function bookingProvider(link) {
  if (!link?.startsWith('https://')) return
  if (/^https:\/\/(www\.)?resy\.com\//.test(link)) return 'Resy'
  if (/^https:\/\/(www\.)?opentable\.com\//.test(link)) return 'OpenTable'
}
export function bookable(places) {
  return places.filter(provider)
}
