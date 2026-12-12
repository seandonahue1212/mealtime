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
export function bookable(places, selected = '') {
  return places.filter(place => {
    const channel = provider(place)
    return channel && (!selected || selected === channel)
  })
}

let selected = ''
export const bookingFilter = () => selected
export const matchingPlaces = places => bookable(places, selected)

export function filterControl() {
  return '<select class="booking-filter" aria-label="Filter by booking provider">' +
    [['', 'All reservable'], ['Resy', 'Resy'], ['OpenTable', 'OpenTable']]
      .map(([value, label]) =>
        '<option value="' + value + '"' + (value === selected ? ' selected' : '') + '>' + label + '</option>')
      .join('') + '</select>'
}
export function bindFilter(root, refresh) {
  const control = root.querySelector('.booking-filter')
  control.onchange = () => {
    selected = control.value
    refresh()
    root.querySelector('.booking-filter')?.focus({preventScroll:true})
  }
}
