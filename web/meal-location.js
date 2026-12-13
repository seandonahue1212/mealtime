import { neighborhood } from './districts.js'
import { seatingInstant } from './meal-time.js'

export function bookingSummary(meal) {
  if (!meal.booked) return {}
  const place = meal.places.find(p => p.id === meal.booked.pid)
  return {
    address: place?.name,
    diningArea: place && (neighborhood(place) || place.area),
    timeZone: meal.timeZone,
  }
}

export function namedArea(label) {
  const name = label?.trim()
  return name && !/^(current location|me|US city|pinned area)$/i.test(name) ? name : ''
}

// Attendance isn't tracked. Use past reservations that included this diner.
export function lastMealArea(meals, now = Date.now()) {
  let latest = -Infinity, area = ''
  for (const meal of meals) {
    if (!meal.done || meal.declined || meal.excluded || meal.pending || meal.invited || meal.needsReply) continue
    const label = namedArea(meal.diningArea) || namedArea(meal.area)
    if (!label) continue
    const at = seatingInstant(meal.date, meal.time, meal.timeZone)
    if (at !== false && at < now && at > latest) {
      latest = at
      area = label
    }
  }
  return area
}
