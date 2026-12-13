// Unspecified and legacy areas keep the original New York clock.
const clocks = new Map()
export function nyClock(now = Date.now(), timeZone = 'America/New_York') {
  if (!clocks.has(timeZone))
    clocks.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
      }),
    )
  const formatter = clocks.get(timeZone)
  const p = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]))
  return { date: [p.year, p.month, p.day].join('-'), time: Number(p.hour) * 60 + Number(p.minute) }
}

export function futureSeating(date, time, now = Date.now(), timeZone) {
  const instant = seatingInstant(date, time, timeZone)
  return instant !== false && instant > now
}

export function seatingInstant(date, time, timeZone) {
  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isInteger(time) ||
    time < 0 ||
    time >= 1440
  )
    return false
  const midnight = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return false
  // Try US offsets in chronological order. This rejects skipped spring times
  // and uses the first occurrence when the clock repeats a fall hour.
  for (const offset of [240, 300, 360, 420, 480, 540, 600]) {
    const instant = midnight + (time + offset) * 60000
    const local = nyClock(instant, timeZone)
    if (local.date === date && local.time === time) return instant
  }
  return false
}
export const futureMessage = 'Choose a future date and time at the restaurant.'

// The agenda is assembled both on sign-in and after each local reply.
export function mealSummary(view) {
  const { timing, menuPending, menuRequired } = view
  return {
    time: timing?.current ?? view.booked?.time ?? view.time,
    timing, menuPending, menuRequired,
    menuReply: !!menuPending && !view.me?.menu && !view.me?.needsReply,
    done: !!view.booked,
    ...(view.booked?.source === 'Walk-in' && {walkIn:true}),
    waiting: timing?.state === 'waiting',
    ask: view.booked ? undefined : view.ask?.time,
  }
}
