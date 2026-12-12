// NYC is the app's dining market. Device and server clocks may use other zones.
const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
})
export function nyClock(now = Date.now()) {
  const p = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]))
  return { date: [p.year, p.month, p.day].join('-'), time: Number(p.hour) * 60 + Number(p.minute) }
}

export function futureSeating(date, time, now = Date.now()) {
  const instant = seatingInstant(date, time)
  return instant !== false && instant > now
}

export function seatingInstant(date, time) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isInteger(time) || time < 0 || time >= 1440) return false
  const midnight = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return false
  // Test both NYC offsets. Neither matches a skipped spring hour. Use the
  // first occurrence in a repeated fall hour so a past time cannot be reused.
  for (const offset of [240, 300]) {
    const instant = midnight + (time + offset) * 60000
    const local = nyClock(instant)
    if (local.date === date && local.time === time) return instant
  }
  return false
}
export const futureMessage = 'Choose a future date and time in New York.'
