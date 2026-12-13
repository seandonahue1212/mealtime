// Rules are scoped to a verified branch. Keep each source passage with its
// facts. Never derive a hard limit from a dish, a suggestion or a dollar sign.
const numbers = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  twenty: 20,
}
const clean = (s) =>
  s
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty)\b/gi,
      (w) => numbers[w.toLowerCase()],
    )
    .replace(/\s+/g, ' ')
    .trim()
const money = (v) => Number(v?.replace(/,/g, ''))
const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const minute = (h, m, ampm) => ((+h % 12) + (ampm === 'pm' ? 12 : 0)) * 60 + (+m || 0)
function weekdays(line) {
  if (/weekend/.test(line)) return [0, 6]
  if (/weekday/.test(line)) return [1, 2, 3, 4, 5]
  const found = [...line.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?s?\b/g)]
  const days = found.map((v) => dayNames.indexOf(v[1]))
  if (
    days.length === 2 &&
    /^\s*(?:-|through|to)\s*$/.test(line.slice(found[0].index + found[0][0].length, found[1].index))
  ) {
    return Array.from({ length: ((7 + days[1] - days[0]) % 7) + 1 }, (_, i) => (days[0] + i) % 7)
  }
  return days
}
const diets = [
  'dairy-free',
  'vegetarian',
  'vegan',
  'no sesame',
  'no seafood',
  'gluten-free',
  'kosher',
  'halal',
  'pescatarian',
]
export function extractTerms(text, url = '') {
  const facts = []
  let section,
    period,
    threshold,
    skip = false
  for (const raw of text.slice(0, 180000).split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9$])/)) {
    if (raw.length > 600) continue
    const line = clean(raw).toLowerCase().replace(/[–—]/g, '-')
    if (!line) continue
    if (/^(private (?:events?|dining|rooms?)|weddings?|catering)$/.test(line)) {
      skip = true
      continue
    }
    if (
      /^(faqs?|hours|reservations?|policies|large parties|(?:our )?menus?|cancellation policy)$/.test(line)
    ) {
      section = period = threshold = undefined
      skip = false
      continue
    }
    const label = line.match(/^(dinner|lunch|brunch|breakfast)(?: menu| prix[- ]fixe| service)?[: ]*$/)
    if (label) {
      section = label[1]
      period = threshold = undefined
      skip = false
      continue
    }
    if (
      skip ||
      /no longer|not required|not mandatory|previously|used to|waived|optional|recommended|starting at|private (?:events?|rooms?|dining)|except |holidays? only|new year|thanksgiving|christmas|valentine|mother['’]s day|father['’]s day/.test(
        line,
      )
    )
      continue
    // Dates in a policy apply only within their stated calendar bounds.
    const dateBound = line.match(
      /\b(effective|from|starting|through|until|as of)\s+((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? \d{4}|\d{4}-\d\d-\d\d)\b/,
    )
    const at = dateBound && Date.parse(dateBound[2])
    if (
      !Number.isFinite(at) &&
      /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|may \d+|20\d\d)\b/.test(
        line,
      )
    )
      continue
    const bounds = Number.isFinite(at)
      ? {
          [/through|until/.test(dateBound[1]) ? 'ends' : 'starts']: new Date(at).toISOString().slice(0, 10),
        }
      : {}
    const service = line.match(/\b(breakfast|brunch|lunch|dinner)\b/)?.[1] || section
    const scoped = weekdays(line)
    if (period && section && service !== section) period = undefined
    const days = scoped.length ? scoped : period?.days || []
    const range = line.match(
      /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:-|to)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/,
    )
    const window = range
      ? [
          minute(range[1], range[2], range[3] || (+range[1] > +range[4] ? 'am' : range[6])),
          minute(range[4], range[5], range[6]),
        ]
      : period?.window
    if (range && service && !/\$|required|walk[ -]?ins?|clos|maximum/.test(line)) {
      period = { window, days: scoped }
      section = service
    }
    const size = Number(
      line
        .match(
          /(?:parties|groups|tables|reservations) (?:of |for )?(\d+)(?:\+| or (?:more|larger|greater)| and (?:up|above|over))|(\d+)(?:\+| or more) (?:guests|diners|people)/,
        )
        ?.slice(1)
        .find(Boolean),
    )
    if (size && line.length < 32 && /^(?:parties|groups|tables|\d+)/.test(line) && !/[$%]/.test(line))
      threshold = size
    const from = size || threshold || 1
    const add = (type, value) =>
      facts.push({
        type,
        value,
        from,
        service,
        days,
        window,
        ...bounds,
        url,
        excerpt: raw.trim().slice(0, 460),
      })
    const max = line.match(
      /(?:no reservations|do not (?:accept|take) reservations|cannot accommodate|don['’]t take reservations).*?(?:larger than|more than|over|above) (\d+)|(?:maximum (?:party size|of)|parties of up to|reservations for up to)(?: is| of|:)? (\d+)/,
    )
    if (max) add('max', Number(max[1] || max[2]))
    else if (size && /cannot accommodate|do not (?:take|accept) reservations|no reservations/.test(line))
      add('max', size - 1)
    else if (size && /please (?:call|email|contact)|must (?:call|email|contact)/.test(line))
      add('contact', true)
    if (
      /(walk[ -]?ins? only|no reservations (?:for|during)|do not accept reservations (?:on|during))/.test(
        line,
      ) &&
      !max
    )
      add('walk', true)
    if (
      /^(?:(?:kitchen|restaurant) (?:is )?|we are )?closed(?: on)?\b/.test(line) &&
      (days.length || window)
    )
      add('closed', true)
    if ((line.match(/\$[\d,.]+/g) || []).length > 1 && /minimum spend|required|mandatory/.test(line)) {
      add('ambiguous', true)
      continue
    }
    const price = line.match(/\$([\d,]+(?:\.\d\d)?)\s*(?:\/\s*|per |a )(?:person|guest|diner|head|pp)\b/)
    const minimum = line.match(
      /minimum (?:food and beverage |f&b )?spend(?: of| is|:|.*? to)?\s*\$([\d,]+(?:\.\d\d)?)|\$([\d,]+(?:\.\d\d)?) (?:food and beverage )?minimum spend/,
    )
    if (
      price &&
      /required|mandatory|must (?:participate|order)|minimum spend|only offer|only (?:offer|serve)|prix[- ]fixe only|set menu only/.test(
        line,
      ) &&
      !/if |deposit|cancell|no.show|supplement|optional/.test(line)
    )
      add('each', money(price[1]))
    if (minimum && !price && !/per (?:person|guest)|deposit|private room/.test(line))
      add('minimum', money(minimum[1] || minimum[2]))
    const serviceFee = line.match(
      /(?:automatic|mandatory) (?:gratuity|service charge)(?: of)? (\d{1,2})%|(\d{1,2})% (?:automatic|mandatory) (?:gratuity|service charge)/,
    )
    if (serviceFee) add('fee', Number(serviceFee[1] || serviceFee[2]))
    const cancel = line.match(/\b(\d{1,3})[ -]?(hours?|days?|hrs?)\b/)
    if (cancel && /cancel/.test(line)) add('cancel', +cancel[1] * (/^day/.test(cancel[2]) ? 24 : 1))
    if (price && /late cancel|cancellation fee|no[ -]show|cancel.*(?:charged|fee)/.test(line))
      add('penalty', money(price[1]))
    if (price && /deposit/.test(line)) add('deposit', money(price[1]))
    if (/(?:cannot|can['’]t|unable to|do not) accommodate/.test(line)) {
      const excluded = diets.filter((d) => line.replaceAll('-', ' ').includes(d.replaceAll('-', ' ')))
      if (excluded.length) add('excluded', excluded)
    }
    if (facts.length >= 40) break
  }
  return facts
}

// Published branch-specific baselines. Service windows use restaurant wall time.
export const pages = {
  gran: 'https://www.granmorsi.com/about',
  white: 'https://onewhitestreetnyc.com/faqs',
  pep: 'https://www.pepolino.com/',
  odeon: 'https://www.theodeonrestaurant.com/contact/',
  bubby: 'https://www.bubbys.com/reservations-plus-waitlist/',
  'nyc-50179899': 'https://husony.com/tasting-menu/',
}
const saved = {
  gran: [
    { type: 'fee', value: 20, from: 12 },
    { type: 'contact', from: 21, value: true },
  ],
  white: [{ type: 'cancel', value: 24 }],
  odeon: [{ type: 'max', value: 6 }],
  bubby: [
    { type: 'walk', value: true, days: [0, 6], window: [480, 940] },
    { type: 'closed', value: true, window: [945, 989] },
    { type: 'max', value: 12, window: [0, 944] },
  ],
  'nyc-50179899': [
    { type: 'each', value: 285, service: 'dinner' },
    {
      type: 'excluded',
      service: 'dinner',
      value: ['dairy-free', 'vegetarian', 'vegan', 'no sesame', 'no seafood'],
    },
  ],
}
const serviceHours = { breakfast: [0, 659], brunch: [480, 941], lunch: [660, 959], dinner: [960, 1439] }
export function evaluate(place, date, time, count, now = Date.now()) {
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay()
  const values = {},
    facts = place.termsData
  const current = facts?.checkedAt > now - 12 * 3600000
  let uncertain = !!facts && !current
  let source = pages[place.id],
    checkedAt
  for (const r of [...(saved[place.id] || []), ...(current ? facts.rules : [])]) {
    if ((r.starts && r.starts > date) || (r.ends && r.ends < date)) continue
    if (r.from > count || (r.days?.length && !r.days.includes(weekday))) continue
    const window = r.window || serviceHours[r.service]
    if (
      window &&
      (window[0] <= window[1] ? time < window[0] || time > window[1] : time < window[0] && time > window[1])
    )
      continue
    if (r.url) {
      source = r.url
      checkedAt = facts.checkedAt
    }
    if (r.type === 'ambiguous') {
      uncertain = true
      continue
    }
    if (r.type === 'excluded') values.excluded = [...new Set([...(values.excluded || []), ...r.value])]
    else if (values[r.type] != null && values[r.type] !== r.value) uncertain = true
    else values[r.type] = r.value
  }
  if (
    place.id === 'nyc-50179899' &&
    time >= 960 &&
    ([1, 2].includes(weekday) || time < 1020 || time > 1230)
  )
    values.closed = true
  if (
    current &&
    ((values.each && place.price && values.each !== place.price) ||
      (values.minimum && place.minimum && values.minimum !== place.minimum))
  )
    uncertain = true
  const { max, walk, closed, contact, each, minimum, fee, cancel, excluded, penalty, deposit } = values
  const problem = closed
    ? 'Closed at this time'
    : walk
      ? 'Walk-ins only at this time'
      : max < count
        ? 'Reservations up to ' + max
        : contact
          ? 'Contact the restaurant directly'
          : ''
  const details = [
    problem,
    each && '$' + each + ' per person required',
    minimum && '$' + minimum.toLocaleString('en-US') + ' group minimum',
    fee && fee + '% automatic gratuity',
    cancel && 'Cancel at least ' + cancel + ' hours ahead',
    penalty && '$' + penalty + ' per person late cancellation or no-show fee',
    deposit && '$' + deposit + ' deposit per person',
    excluded?.length && 'Cannot accommodate ' + excluded.join(', '),
    place.id === 'pep' &&
      (time >= 960
        ? 'Dinner prix fixe is $70 per person.'
        : date.slice(5, 7) === '12'
          ? 'Lunch prix fixe is unavailable in December.'
          : 'Lunch prix fixe is $35 per person.'),
  ]
  const detail = details.filter(Boolean).join(' · ')
  if (uncertain)
    return {
      uncertain: true,
      source,
      problem,
      excluded,
      detail: 'Check current requirements with the restaurant.',
    }
  return { ...values, problem, detail, source, checkedAt }
}
export function incompatible(terms, group) {
  return terms.excluded?.some((label) =>
    group.some((u) => {
      const needs = (u.diet || '')
        .toLowerCase()
        .replaceAll('-', ' ')
        .split(/[,;\n]/)
        .map((v) => v.trim().replace(/ allergy$/, ''))
      return (
        needs.includes(label.replaceAll('-', ' ')) ||
        (label.startsWith('no ') && needs.includes(label.slice(3)))
      )
    }),
  )
}
