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
export const termsVersion = 2
export function currentTerms(data, now = Date.now()) {
  return (
    data?.version === termsVersion &&
    Array.isArray(data.rules) &&
    data.checkedAt <= now &&
    data.checkedAt > now - 12 * 3600000
  )
}

const normalized = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[–—]/g, '-')
    .replace(/\b(\d+) \(\1\)/g, '$1')
const occasion = /\b(?:private (?:events?|rooms?|dining|parties)|weddings?|catering|buyouts?)\b/
function partyRange(line) {
  const range = line.match(
    /\b(?:parties|party|groups|tables|reservations) (?:of |for )?(\d+)\s*(?:-|to|through)\s*(\d+)\b/,
  )
  if (range && +range[2] >= +range[1]) return { from: +range[1], to: +range[2] }
  const over = line.match(
    /\b(?:parties|party|groups|tables|reservations) (?:of |for )?(?:more than|larger than|over) (\d+)\b/,
  )
  if (over) return { from: +over[1] + 1 }
  const from = partyThreshold(line)
  if (from) return { from }
  const under = line.match(
    /\b(?:parties|party|groups|tables|reservations) (?:of |for )?(\d+) or (?:fewer|less|smaller)/,
  )
  if (under) return { from: 1, to: +under[1] }
}
const serviceName = /\b(breakfast|brunch|lunch|dinner)\b/
function partyThreshold(line) {
  const match = line.match(
    /\b(?:parties|party|groups|tables|reservations) (?:of |for )?(\d+)(?:\+|(?: guests?| diners?| people)? (?:or (?:more|larger|greater|above)|and (?:more|up|above|over)))|(\d+)(?:\+| or more) (?:guests|diners|people)\b/,
  )
  const guests = line.match(/\b(\d+) (?:guests|people|diners) (?:and (?:up|over)|or (?:more|larger))\b/)
  return match ? Number(match[1] || match[2]) : guests && +guests[1]
}

function calendar(line) {
  const dates = [
    ...line.matchAll(
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?(?:,? (20\d\d))?\b|\b(20\d\d-\d\d-\d\d)\b/g,
    ),
  ]
  if (dates.length) {
    const [a, b] = dates.map(([, month, day, year, iso]) => {
      if (iso) return iso
      const m = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(month) + 1
      return [year || '????', String(m).padStart(2, '0'), day.padStart(2, '0')].join('-')
    })
    if (
      dates.length > 2 ||
      (b &&
        !/^\s*(?:-|through|to|until)\s*$/.test(
          line.slice(dates[0].index + dates[0][0].length, dates[1].index),
        ))
    )
      return null
    // An undated holiday notice is a reason to verify that date, never an annual closure.
    if (a.startsWith('?') || b?.startsWith('?')) return { unconfirmed: [a.slice(5), (b || a).slice(5)] }
    if (b) return { starts: a, ends: b }
    const prefix = line.slice(0, dates[0].index)
    if (/\b(?:through|until) $/.test(prefix)) return { ends: a }
    if (/\b(?:effective|from|starting|as of) $/.test(prefix)) return { starts: a }
    return { starts: a, ends: a }
  }
  const christmas = line.match(/christmas( eve| day)?(?:,? (20\d\d))?/)
  if (christmas) {
    const day = christmas[1] === ' eve' ? '12-24' : '12-25'
    if (!christmas[2]) return { unconfirmed: [day, day] }
    const date = christmas[2] + '-' + day
    return { starts: date, ends: date }
  }
  if (
    /\b(?:20\d\d|january|february|march|april|may only|june|july|august|september|october|november|december|holidays?|new year|thanksgiving|valentine|mother['’]s day|father['’]s day)\b/.test(
      line,
    )
  )
    return null
  return {}
}

function hours(line) {
  const r = line.match(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:-|to)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/)
  if (!r || +r[1] > 12 || +r[4] > 12 || +r[2] > 59 || +r[5] > 59) return
  return [minute(r[1], r[2], r[3] || (+r[1] > +r[4] ? 'am' : r[6])), minute(r[4], r[5], r[6])]
}

// HTML readers supply heading levels and complete paragraphs. Plain text callers
// use one paragraph per line. A new section ends the previous service or party scope.
export function extractTerms(text, url = '') {
  const blocks =
    typeof text === 'string'
      ? text
          .slice(0, 180000)
          .split(/\n+/)
          .map((text) => ({ text }))
      : text
  const facts = [],
    headings = []
  let period = {},
    tasting
  for (const block of blocks) {
    if (facts.length >= 40) break
    const raw = block.text.trim()
    if (!raw || raw.length > 3500) continue
    const paragraph = normalized(raw)
    const label = /^(?:dinner|lunch|brunch|breakfast)(?: menu| prix[- ]fixe| service)?[: ]*$/.test(paragraph)
    const asHeading =
      label ||
      /^(?:private (?:events?|dining|rooms?)|weddings?|catering|faqs?|hours|reservations?|policies|large parties|prix[- ]fixe dining|(?:our )?menus?|cancellation policy|corkage)[: ]*$/.test(
        paragraph,
      ) ||
      /^(?:for )?(?:(?:parties|groups|tables) (?:of )?)?\d+(?:\+| or more| and up| ?(?:-|to) ?\d+)(?: guests| diners| people)?[: ]*$/.test(
        paragraph,
      )
    if (block.level || asHeading || raw.endsWith('?')) {
      const level = block.level || (raw.endsWith('?') ? 6 : label ? 5 : partyRange(paragraph) ? 4 : 2)
      headings.length = level
      headings[level - 1] = raw.slice(0, 200)
      period = {}
      // A question is not an answer. A hidden booking requirement for
      // this party size still needs checking before an in-app commitment.
      if (block.collapsed && /\b(?:book|reserve|reservations?)\b/.test(paragraph)) {
        const scope = partyRange(paragraph)
        if (scope)
          facts.push({
            type: 'unresolved',
            url,
            heading: raw,
            excerpt: raw,
            ...scope,
            service: paragraph.match(serviceName)?.[1],
          })
      }
      // Some sites use a full policy sentence as a heading.
      if (asHeading || raw.endsWith('?') || !/\$|\d+%|maximum|closed|walk[ -]?in/.test(paragraph)) continue
    }
    const heading = headings.filter(Boolean).join(' / ')
    // A shared title may join ordinary and private dining. In that case
    // use the narrower subsection, preserving the entire heading as evidence.
    const context = headings
      .filter(Boolean)
      .map(normalized)
      .filter(
        (title, i, all) =>
          i === all.length - 1 ||
          !(
            occasion.test(title) &&
            /\bgroup (?:reservations|dining)\b/.test(title) &&
            /\b(?:large parties|group reservations|non-private)\b/.test(all[i + 1])
          ),
      )
      .join(' / ')
    const section = [...context.matchAll(/\b(breakfast|brunch|lunch|dinner)\b/g)].at(-1)?.[1]
    const isTasting = /\btasting menu\b/.test(context)
    const evidence = { url, heading, excerpt: raw.replaceAll('\u2028', ' ') }
    // A deposit disposition is conditional on the booking path. Keep both
    // alternatives together and never translate this to a universal deadline.
    const deposit = paragraph.match(
      /reservations made through (resy) for (\d+) guests or more,? or for private\/party bookings,? a deposit is required/,
    )
    if (deposit) {
      const notice = paragraph.match(/gift card.*?at least (\d+) hours.*?non-refundable/)
      facts.push({
        ...evidence,
        type: 'conditionalDeposit',
        from: +deposit[2],
        channel: deposit[1],
        privateBooking: true,
        value: notice ? +notice[1] : true,
      })
      continue
    }
    if (/\bcorkage|\bbottles?\b/.test(paragraph + ' ' + context)) {
      // Keep the standard-bottle cap separate from magnums and dining capacity.
      const scopedCaps = [
        ...paragraph.matchAll(/maximum of \(?(\d+)\)? bottles for (\d+)(?:-(\d+))? guests/g),
      ]
      if (scopedCaps.length) {
        for (const [, cap, start, end] of scopedCaps)
          facts.push({ ...evidence, type: 'bottleCap', value: +cap, from: +start, to: +(end || start) })
        continue
      }
      const cap = paragraph
        .split(/\bmagnums?\b/)[0]
        .match(
          /\b(?:limit(?:ed)?(?: of| to| is)?|maximum of|up to|we allow) (\d+) (?:750\s?ml )?bottles?\b|\b(\d+)-bottle (?:limit|maximum)\b/,
        )
      if (cap) facts.push({ ...evidence, type: 'bottleCap', value: +(cap[1] || cap[2]) })
    }
    if (/\bcorkage\b/.test(context)) continue
    if (
      (occasion.test(context) && !/large (?:parties|groups)/.test(context)) ||
      /\b(?:wine list|drinks menu|catering)\b/.test(context)
    )
      continue
    if (isTasting && weekdays(paragraph).length && raw.length < 45) period.days = weekdays(paragraph)
    const interval = hours(paragraph)
    if ((section || isTasting) && interval && !/\$|required|walk[ -]?ins?|clos|maximum/.test(paragraph)) {
      period = { window: interval, days: weekdays(paragraph).length ? weekdays(paragraph) : period.days }
      if (isTasting) tasting = period
      if (raw.length < 60) continue
    }
    const tableMenu = paragraph.match(
      /\$([\d,.]+) per (?:person|guest).*?if 1 guest selects the prix[- ]fixe menu,? the entire table is required to do the same/,
    )
    if (section && tableMenu) {
      facts.push({ ...evidence, type: 'wholeTable', service: section, from: 1, value: money(tableMenu[1]) })
      continue
    }
    for (const sentence of raw.split(
      /\u2028|(?<=[.!?])\s+(?=[A-Z0-9$(])|;\s+(?=for (?:groups|parties) of )/,
    )) {
      if (facts.length >= 40) return facts
      const line = normalized(sentence)
      if (
        !line ||
        line.length > 600 ||
        /no longer|not required|not mandatory|previously|used to|waived|optional|recommended|starting at|corkage|per bottle/.test(
          line,
        )
      )
        continue
      const bounds = calendar(line + ' ' + context)
      if (!bounds) continue
      const menu = /(?:special|tasting) menu/.test(line) && tasting
      const service =
        line.match(serviceName)?.[1] || section || (menu?.window?.[0] >= 960 ? 'dinner' : undefined)
      const scoped = weekdays(line)
      if (!scoped.length) scoped.push(...weekdays(context))
      const days = scoped.length ? scoped : menu?.days || period.days || []
      const window = hours(line) || menu?.window || period.window
      const party = partyRange(line) || partyRange(context)
      const before = facts.length
      const size = party?.from
      const from = size || 1
      const add = (type, value, scope = {}) =>
        facts.push({
          ...evidence,
          type,
          value,
          from,
          ...(party?.to && { to: party.to }),
          service,
          days,
          window,
          ...bounds,
          ...scope,
        })

      // Some capacity notices set a smaller limit on specific days. Only
      // apply the exception when both the weekday list and units are clear.
      if (/\bexcept\b/.test(line)) {
        const exception = line.match(
          /maximum party size is (\d+)\s*(?:ppl|people|guests),? except on ([a-z &]+) the max(?:imum)? is (\d+)\s*(?:ppl|people|guests)/,
        )
        if (exception && !/\b(?:patio|outdoor|bar|tavern)\b/.test(line)) {
          const limited = weekdays(exception[2])
          if (limited.length && limited.length < 7) {
            add('max', +exception[1], { days: dayNames.map((_, i) => i).filter((i) => !limited.includes(i)) })
            add('max', +exception[3], { days: limited })
          }
        }
        continue
      }
      if (
        size &&
        /\b(?:require|requires|must book|unable to accommodate parties larger than \d+ without) (?:a )?(?:full[ -])?(?:restaurant |private event )?buy[ -]?out\b|\bbuy[ -]?out (?:is )?(?:required|mandatory)\b/.test(
          line,
        )
      ) {
        add('privateFrom', size)
        continue
      }
      if (occasion.test(line) || (/cancel|no[ -]show/.test(line) && /must (?:call|email|contact)/.test(line)))
        continue
      if (
        size &&
        (/(?:please|must) (?:call|email|contact|send us an email)/.test(line) ||
          (party.to && /accommodate.*(?:parties|groups)/.test(line) && /email us|call us/.test(paragraph)))
      ) {
        add('contactFrom', size)
        continue
      }

      // A bare “maximum of N” can be bottles, menu selections or minutes.
      const max = line.match(
        /\b(?:no reservations|(?:do|does) not (?:accept|take) reservations|cannot accommodate|unable to accommodate|don['’]t take reservations) (?:for )?(?:parties |groups |tables )?(?:larger than|more than|over|above) (\d+)\b(?= (?:guests?|diners?|people|persons?)\b|[.,!]|$)|\b(?:max(?:imum)? party size(?: we can accommodate| for standard reservations)?|(?:parties|groups) (?:of )?up to|reservations for up to)(?: is| of|:)? (\d+)\b(?= (?:guests?|diners?|people|persons?)\b|[.,!]|$)|\bmaximum of (\d+) (?:guests|diners|people|persons)\b|\bparty size: (\d+) or (?:less|fewer) guests\b|\blargest (?:size party|party size) .{0,70}?is (?:a party of )?(\d+) (?:people|guests|diners)\b/,
      )
      if (
        max &&
        !/\b(?:online|resy|opentable|patio|outdoor|bar seating|tavern|walk[ -]?in)\b/.test(line) &&
        !/\b(?:patio|outdoor|bar seating|tavern|walk[ -]?in)\b/.test(context)
      ) {
        const exception = paragraph.match(
          /before (\d{1,2})(?::(\d\d))?\s*(am|pm) or after (\d{1,2})(?::(\d\d))?\s*(am|pm) .*?larger parties/,
        )
        const restriction = exception
          ? { window: [minute(...exception.slice(1, 4)), minute(...exception.slice(4, 7))] }
          : {}
        add('max', Number(max[1] || max[2] || max[3] || max[4] || max[5]), { from: 1, ...restriction })
      } else if (
        !max &&
        size &&
        /(?:cannot accommodate|do not (?:take|accept) reservations|no reservations) (?:for )?(?:parties|groups) of/.test(
          line,
        )
      )
        add('max', size - 1)
      const dayMax = line.match(/largest party size .*?for breakfast and lunch is (\d+)/)
      if (dayMax) for (const service of ['breakfast', 'lunch']) add('max', +dayMax[1], { service })
      if (
        /walk[ -]?ins? only|no reservations (?:for|during)|do not accept reservations (?:on|during)/.test(
          line,
        ) &&
        !max &&
        !size &&
        !/\b(?:bar|patio|happy hour|counter|terrace|lounge|outdoor|wine room|cafe)\b/.test(
          line + ' ' + context,
        )
      )
        add('walk', true)
      if (
        /\b(?:closed|kitchen closes daily)\b/.test(line) &&
        (days.length || window || bounds.unconfirmed || bounds.starts)
      ) {
        const until = window && /kitchen closes daily/.test(line) ? [window[0], window[1] - 1] : window
        add('closed', true, { window: until })
      } else if (bounds.unconfirmed || bounds.starts) {
        const earlyClose = line.match(/\bclose at (\d{1,2})(?::(\d\d))?\s*(am|pm)\b/)
        if (earlyClose)
          add('closed', true, { service: undefined, window: [minute(...earlyClose.slice(1)), 1439] })
      }
      const priceBand = line.match(/\brequire\b.*?menu.*?\$([\d,]+)-\$?([\d,]+) per (?:person|guest) minimum/)
      if (priceBand && size && money(priceBand[2]) >= money(priceBand[1])) {
        add('each', money(priceBand[1]))
        continue
      }
      const options = line.match(
        /choice of (?:either )?(?:an? )?\$([\d,]+) or \$([\d,]+) per person prix[- ]fixe menu/,
      )
      if (options && size && service) {
        add('each', Math.min(money(options[1]), money(options[2])))
        continue
      }
      if ((line.match(/\$[\d,.]+/g) || []).length > 1 && /minimum spend|required|mandatory/.test(line)) {
        add('ambiguous', true)
        continue
      }
      const price = line.match(/\$([\d,]+(?:\.\d\d)?)\s*(?:\/\s*|per[ -]|a )(?:person|guest|diner|head|pp)\b/)
      const minimum = line.match(
        /minimum (?:food and beverage |f&b )?spend(?:ing)?(?: requirement)?(?: of| is|:)?\s*\$([\d,]+(?:\.\d\d)?)|\$([\d,]+(?:\.\d\d)?) (?:food and beverage )?minimum spend/,
      )
      if (
        price &&
        /required|mandatory|must (?:participate|order)|minimum spend|per[ -](?:person|guest) minimum|(?:food and beverage|f&b) minimum|only (?:offer|serve)|prix[- ]fixe only|set menu only/.test(
          line,
        ) &&
        !/if |deposit|cancell|no.show|supplement|optional/.test(line)
      )
        add(
          'each',
          money(price[1]),
          !service &&
            days.length &&
            facts.at(-1)?.service === 'dinner' &&
            facts.at(-1).heading === heading &&
            facts.some(
              (r) =>
                r.type === 'each' &&
                r.heading === heading &&
                r.service === 'lunch' &&
                r.days.some((day) => days.includes(day)),
            )
            ? { service: 'dinner' }
            : {},
        )
      if (
        minimum &&
        !price &&
        (from > 1 || /\b(?:group|party|table|reservation)\b/.test(line)) &&
        !/per (?:person|guest)|deposit|private room/.test(line)
      )
        add('minimum', money(minimum[1] || minimum[2]))
      const fee = line.match(
        /(?:automatic|mandatory) (?:gratuity|service charge)(?: of)? (\d{1,2})%|(\d{1,2})% (?:automatic|mandatory) (?:gratuity|service charge)|\b(\d{1,2})% gratuity (?:will be|is) (?:automatically )?added/,
      )
      if (fee) add('fee', Number(fee[1] || fee[2] || fee[3]))
      const cancel = line.match(/\b(\d{1,3})[ -]?(hours?|days?|hrs?)\b/)
      if (cancel && /cancel/.test(line) && !/deposit|gift card|refund/.test(paragraph))
        add('cancel', +cancel[1] * (/^day/.test(cancel[2]) ? 24 : 1))
      if (price && /late cancel|cancellation fee|no[ -]show|cancel.*(?:charged|fee)/.test(line))
        add('penalty', money(price[1]))
      if (price && /deposit/.test(line)) {
        add('deposit', money(price[1]))
        if (
          /deposit[^.]*\. this is considered to be a minimum spend/.test(paragraph) &&
          /remainder cannot be refunded/.test(paragraph)
        )
          add('each', money(price[1]))
      }
      if (
        size > 1 &&
        facts.length === before &&
        /\b(?:require[ds]?|must|mandatory|minimum spend|only available)\b/.test(line) &&
        /\b(?:menu|buy[ -]?out|deposit|package|prix[ -]fixe|minimum spend|private booking)\b/.test(line) &&
        !/\b(?:cancel|cancellation|no[ -]show|optional)\b/.test(line)
      )
        add('unresolved', true)
      if (/(?:cannot|can['’]t|unable to|do not) accommodate/.test(line)) {
        const excluded = diets.filter((d) => line.replaceAll('-', ' ').includes(d.replaceAll('-', ' ')))
        if (excluded.length) add('excluded', excluded)
      }
    }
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
    { type: 'contactFrom', from: 21, value: 21 },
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
export function evaluate(place, date, time, count, now = Date.now(), policyReview = false) {
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay()
  const values = {},
    disputed = new Set()
  const facts = place.termsData
  const current = currentTerms(facts, now)
  let uncertain = !!facts && !current
  let source = pages[place.id],
    checkedAt,
    depositFrom
  const priced = place.threshold && count >= place.threshold
  const rules = [...(saved[place.id] || []), ...(current ? facts.rules : [])]
  if (priced && place.price) rules.push({ type: 'each', value: place.price })
  if (priced && place.minimum) rules.push({ type: 'minimum', value: place.minimum })
  const disputePrice = () => {
    disputed.add('each')
    disputed.add('minimum')
    disputed.add('wholeTable')
  }
  if (policyReview && (priced || !place.threshold)) disputePrice()
  // A changed price or party threshold affects either side of the old cutoff.
  for (const r of rules) {
    if ((r.starts && r.starts > date) || (r.ends && r.ends < date)) continue
    if (r.days?.length && !r.days.includes(weekday)) continue
    const window = r.window || serviceHours[r.service]
    if (
      window &&
      (window[0] <= window[1] ? time < window[0] || time > window[1] : time < window[0] && time > window[1])
    )
      continue
    if (
      r.from &&
      place.threshold &&
      ((r.type === 'each' && place.price) || (r.type === 'minimum' && place.minimum)) &&
      (r.from !== place.threshold || policyReview) &&
      count >= Math.min(r.from, place.threshold)
    )
      disputePrice()
    if (r.from > count || r.to < count) continue
    if (r.unconfirmed) {
      const [start, end] = r.unconfirmed,
        day = date.slice(5)
      if (start <= end ? day >= start && day <= end : day >= start || day <= end) uncertain = true
      continue
    }
    if (r.url) {
      source = r.url
      checkedAt = facts.checkedAt
    }
    if (r.type === 'conditionalDeposit') depositFrom = r.from
    if (r.type === 'wholeTable' && place.id === 'pep' && r.service === 'dinner' && r.value !== 70)
      disputed.add('wholeTable')
    if (r.type === 'unresolved') uncertain = true
    else if (r.type === 'ambiguous') disputePrice()
    else if (r.type === 'contactFrom') values.contactFrom = Math.min(values.contactFrom ?? Infinity, r.value)
    else if (r.type === 'bottleCap') {
      if (values.bottleCap != null && values.bottleCap !== r.value) delete values.bottleCap
      else values.bottleCap = r.value
    } else if (r.type === 'excluded') values.excluded = [...new Set([...(values.excluded || []), ...r.value])]
    else if (values[r.type] != null && values[r.type] !== r.value) disputed.add(r.type)
    else values[r.type] = r.value
  }
  if (place.id === 'nyc-50179899' && time >= 960 && ([1, 2].includes(weekday) || time < 1020 || time > 1230))
    values.closed = true
  // Keep independent, undisputed facts. Conflicts are never first-writer wins.
  for (const type of disputed) delete values[type]
  if (disputed.size) uncertain = true
  if (values.contactFrom && !values.privateFrom) {
    values.contact = true
    uncertain = true
    if (values.max < count) delete values.max
  }
  const {
    max,
    walk,
    closed,
    contact,
    privateFrom,
    each,
    minimum,
    fee,
    cancel,
    excluded,
    penalty,
    deposit,
    wholeTable,
    conditionalDeposit,
  } = values
  const problem = closed
    ? 'Closed at this time'
    : walk
      ? 'Walk-ins only at this time'
      : max < count
        ? 'Reservations up to ' + max
        : privateFrom
          ? 'Private buyout required'
          : ''
  const details = [
    problem,
    contact && 'Contact the restaurant directly',
    each && '$' + each + ' per person required',
    minimum &&
      '$' +
        minimum.toLocaleString('en-US') +
        ' group minimum' +
        (count > 1
          ? ' ($' + (Math.ceil((100 * minimum) / count) / 100).toFixed(2) + ' each if split evenly)'
          : ''),
    fee && fee + '% automatic gratuity',
    cancel && 'Cancel at least ' + cancel + ' hours ahead',
    penalty && '$' + penalty + ' per person late cancellation or no-show fee',
    deposit && '$' + deposit + ' deposit per person',
    excluded?.length && 'Cannot accommodate ' + excluded.join(', '),
    conditionalDeposit &&
      'Deposit required for Resy parties of ' +
        depositFrom +
        '+ or private bookings.' +
        (typeof conditionalDeposit === 'number'
          ? ' With ' +
            conditionalDeposit +
            ' hours’ notice it may become dining credit. Otherwise nonrefundable.'
          : ''),
    wholeTable && 'If anyone chooses the $' + wholeTable + ' prix fixe, the entire table must participate.',
    place.id === 'pep' &&
      !wholeTable &&
      !disputed.has('wholeTable') &&
      (time >= 960
        ? 'Dinner prix fixe is $70 per person.'
        : date.slice(5, 7) === '12'
          ? 'Lunch prix fixe is unavailable in December.'
          : 'Lunch prix fixe is $35 per person.'),
    uncertain && !contact && 'Check current requirements with the restaurant.',
  ]
  return {
    ...values,
    ...(uncertain && { uncertain }),
    problem,
    detail: details.filter(Boolean).join(' · '),
    source,
    checkedAt,
  }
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
