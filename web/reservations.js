import { reviewedBranches } from './booking-links.js'
import { venuePage } from './menu-link.js'

// Discovery is branch based. Booking eligibility is checked separately for each seating.
export function listed(place) {
  const key = place.photo || place.id?.replace(/^featured-/, '')
  return reviewedBranches.has(key) || place.reviewed === true
}
export function bookable(places) {
  return places.filter(listed)
}

// Never reuse a provider URL from a saved meal, favorite or custom suggestion.
export function reservation(place) {
  return venuePage(place.book)
}
export function publicLinks({ book, reservation: oldLink, ...place }) {
  const site = venuePage(book)
  if (site) place.book = site
  return place
}
