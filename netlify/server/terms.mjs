import { partyCaps } from '../../web/party-terms.js'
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
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
}
const clean = (s) =>
  s
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/gi,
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
export const termsVersion = 3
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
    .replace(/(\d) +%/g, '$1%')
    .replace(/\b((?:parties|groups) (?:of )?)\((\d+\+)\)/g, '$1$2')
    .replace(/do not accept parties larger than/, 'cannot accommodate parties larger than')
    .replace(/\b(?:greater|bigger) than (\d+)/g, 'larger than $1')
    .replace(/\b(\d+) \(\1\)/g, '$1')
const occasion = /\b(?:private (?:events?|rooms?|dining|parties)|weddings?|catering|buyouts?)\b/
function partyRange(line) {
  const fewer = line.match(/\b(?:parties|groups) of (?:fewer|less) than (\d+)/)
  if (fewer) return { from: 1, to: +fewer[1] - 1 }
  const range = line.match(
    /\b(?:parties|party|groups?|tables|reservations) (?:of |for )?(\d+)\s*(?:-|to|through)\s*(\d+)\b/,
  )
  const guests = line.match(/\b(\d+)\s*(?:-|to|through)\s*(\d+) (?:guests|people|diners)\b/)
  if (guests && +guests[2] >= +guests[1]) return { from: +guests[1], to: +guests[2] }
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

// A group menu may explicitly replace regular service, with the rate
// schedule below its description. Require both the replacement and an
// independently stated commitment in the same bounded dining section.
function groupCommitments(blocks, url) {
  const rules = []
  for (let i = 0; i < blocks.length && rules.length < 12; i++) {
    const title = blocks[i]
    if (!title.level) continue
    const band = normalized(title.text).match(/group dining.*?for (\d+) (?:to|through|-) (\d+) guests/)
    if (!band || +band[1] > +band[2] || occasion.test(normalized(title.text))) continue
    const section = []
    for (const b of blocks.slice(i + 1, i + 18)) {
      if (b.level && b.level <= title.level) break
      section.push(b)
    }
    const lines = section.map((b) => normalized(b.text))
    const replacement = lines.findIndex((line) =>
      /is served in place of (?:our|the) [àa] la carte menu/.test(line),
    )
    if (replacement < 0 || partyRange(lines[replacement])?.from !== +band[1]) continue
    const name = lines[replacement].match(/, ([^,.;]{3,60}) is served in place of/)?.[1]
    const service = lines.find((line) => line.startsWith(name + ' is '))?.match(serviceName)?.[1]
    if (!name || !service) continue
    const minimum = lines.findIndex((line) =>
      line.includes('minimum table commitment is based on ' + band[1] + ' guests'),
    )
    if (minimum < 0) continue
    const prices = lines.filter((line) => /^.{0,40}: *\$[\d,.]+ per (?:guest|person)$/.test(line))
    const rates = dailyRates(prices.join(' '))
    if (!rates || rates.some((rate) => !lines[minimum].includes('$' + rate.value * +band[1]))) continue
    const excerpt = [section[replacement].text, ...prices, section[minimum].text].join(' ')
    const scope = { url, heading: title.text, excerpt, from: +band[1], to: +band[2], package: name, service }
    const fee = lines[minimum].match(/(?:and |plus )(?:a )?(\d{1,2})% service charge/)
    for (const { value, days } of rates) {
      rules.push({ ...scope, type: 'each', value, days })
      if (fee) rules.push({ ...scope, type: 'fee', value: +fee[1], days })
    }
  }
  return rules
}

// Only join prices across FAQ answers for the *same named package*.
// An offer, a minimum guest count or a booking platform's online cap
// establishes neither a minimum bill nor a ban on larger tables.
function namedPackages(blocks, url) {
  const rules = []
  for (let i = 1; i < blocks.length && rules.length < 12; i++) {
    const heading = blocks[i - 1].text.trim()
    if (!/\b(?:book|reserve|reservations?)\b/i.test(heading) || !heading.endsWith('?')) continue
    const route = normalized(blocks[i].text)
    const match = route.match(
      /(?:groups|parties) of (\d+) (?:to|through|-) (\d+),? (?:we (?:offer|require)|must (?:book|select)) ([^,.;]{3,60}), [^.]{0,60}?(?:dinner|menu)\b/,
    )
    if (!match) continue
    const [, start, end, name] = match
    if (+start > +end || partyRange(normalized(heading))?.from !== +start) continue
    const terms = blocks.find((b) => normalized(b.text).startsWith(name + ' is served in place of'))
    const mandatory =
      /we require|must (?:book|select)/.test(route.split(', ').slice(0, 2).join(', ')) ||
      blocks.some((b) =>
        normalized(b.text).includes(name + ' is required for groups of ' + start + ' to ' + end),
      )
    const scope = { from: +start, to: +end, service: route.match(serviceName)?.[1] }
    const differentCancellation = blocks.find((b) =>
      normalized(b.text)
        .split(/[.!?]/)
        .some(
          (sentence) =>
            sentence.includes(name) &&
            /(?:separate|different) cancellation (?:policy|policies|terms)/.test(sentence),
        ),
    )
    let found = false
    for (let j = 1; j < blocks.length; j++) {
      const title = normalized(blocks[j - 1].text)
      if (!title.includes(name) || !/cost|pric/.test(title)) continue
      const rates = dailyRates(normalized(blocks[j].text).split(/\. /)[0])
      if (!rates) continue
      found = true
      const deposit = normalized(blocks[j].text).match(
        /\$([\d,]+) deposit(?: and signed agreement)? (?:is|are) required/,
      )
      const days = rates.flatMap((rate) => rate.days)
      const restrictions = { ...scope, url, heading: blocks[j - 1].text, package: name, days }
      if (deposit)
        rules.push({
          ...restrictions,
          type: 'groupDeposit',
          value: money(deposit[1]),
          excerpt: blocks[j].text,
        })
      if (differentCancellation)
        rules.push({
          ...restrictions,
          type: 'separateCancellation',
          value: true,
          excerpt: differentCancellation.text,
        })
      const excerpt = [blocks[i], blocks[j], terms]
        .filter(Boolean)
        .map((b) => b.text)
        .join(' ')
        .slice(0, 1600)
      for (const { value, days } of rates) {
        rules.push({
          type: mandatory ? 'each' : 'unresolved',
          value,
          days,
          ...scope,
          url,
          heading: heading + ' / ' + blocks[j - 1].text,
          excerpt,
          package: name,
        })
      }
    }
    if (!found) rules.push({ type: 'unresolved', ...scope, heading, url, excerpt: blocks[i].text })
  }
  return rules
}

// Price schedules must have unambiguous per-guest units and distinct days.
// Reject unsupported mixtures of deposits, supplements or time-based tiers.
function dailyRates(line) {
  const prices = [...line.matchAll(/\$([\d,]+(?:\.\d\d)?)\s*(?:per[ -]|\/ *)(?:guest|person|diner)\b/g)]
  if (
    prices.length < 2 ||
    prices.length !== line.split('$').length - 1 ||
    /deposit|supplement|optional|lunch.*dinner|dinner.*lunch|\bexcept|\b(?:am|pm)\b/.test(line)
  )
    return
  const before = weekdays(line.slice(0, prices[0].index)).length > 0
  const rates = [],
    seen = new Set()
  for (const [i, price] of prices.entries()) {
    const days = weekdays(
      before
        ? line.slice(i ? prices[i - 1].index : 0, price.index)
        : line.slice(price.index, prices[i + 1]?.index),
    )
    if (!days.length || days.some((day) => seen.has(day))) return
    for (const day of days) seen.add(day)
    rates.push({ value: money(price[1]), days })
  }
  return rates
}

// A reservation-only fixed service may publish its course price separately
// from the ordering obligation. Require corroboration tying it to that meal.
// Never infer a price from a pairing, cancellation or optional tasting alone.
function fixedDinners(blocks, url) {
  const lines = blocks.map((b) => normalized(b.text))
  const rules = []
  const evidence = (pattern) => lines.findIndex((line) => pattern.test(line))
  const tastingOnly = evidence(
    /only offering a tasting menu|exclusively offer a tasting menu|we are a tasting menu only|require (?:everyone|that all guests).*?(?:order|participate).*?tasting menu/,
  )
  const omakaseOnly = evidence(
    /omakase-only restaurant|serve only an omakase|omakase experience by reservation only/,
  )
  const service = evidence(
    /(?:dinner service|dinner seatings|seatings each night|evenings?).{0,50}(?:reservation only|tasting menu)|(?:tasting menu|omakase).{0,90}(?:evening|dinner seatings)/,
  )
  const alternatives = evidence(
    /(?:also offer|offer an?|may order|can order|choose from|available) (?:an? )?[àa] la carte|[àa] la carte (?:menu )?is (?:also )?available/,
  )
  const partyMenus = evidence(/entire table is required to select 1 menu/)
  const offer = (amount, indices, scope = {}) => {
    const excerpts = [...new Set(indices.filter((i) => i >= 0))].map((i) => blocks[i]?.text || '')
    if (
      !amount ||
      amount > 5000 ||
      excerpts.some((line) =>
        /private (?:event|party)|optional (?:set|tasting) menu|previously|no longer|not required/i.test(line),
      )
    )
      return
    rules.push({
      url,
      heading: excerpts.at(-1).slice(0, 150),
      excerpt: excerpts.join(' ').slice(0, 2400),
      type: 'each',
      value: amount,
      from: 1,
      service: 'dinner',
      ...scope,
    })
  }
  if (partyMenus > 0) {
    const range = partyRange(lines[partyMenus - 1])
    const options = []
    for (let i = partyMenus + 1; i < Math.min(lines.length, partyMenus + 8); i++) {
      const price = lines[i].match(/menu \| \$(\d+) per person/)
      if (price) options.push({ value: +price[1], index: i })
    }
    if (range?.to && /2 set menus/.test(lines[partyMenus - 1]) && options.length === 2)
      offer(
        Math.min(...options.map((x) => x.value)),
        [partyMenus - 1, partyMenus, ...options.map((x) => x.index)],
        range,
      )
  }
  const courses = []
  for (let i = 0; i < lines.length && rules.length < 12; i++) {
    const line = lines[i],
      previous = lines[i - 1] || ''
    if (!line || line.length > 1800 || !/\d/.test(line)) continue
    if (
      /\b(?:private dining|private room|buyout|catering|weddings?|suggested|recommended|last year|previously|previous price)\b/.test(
        line,
      )
    )
      continue
    const group = line.match(
      /require all parties of (\d+) or more to commit to [^.]*?tasting menu\..*?the price is \$(\d+) per person/,
    )
    if (group) {
      offer(+group[2], [i], { from: +group[1] })
      continue
    }
    if (
      partyRange(line) ||
      /optional (?:chef.s |special |seasonal )?(?:tasting|omakase|dinner|menu)|not required|no longer/.test(
        line,
      )
    )
      continue
    if (
      alternatives >= 0 ||
      /\b(?:weekends?|weekdays?|dinners?) only\b.*?except/.test(line) ||
      /\blunch|brunch|holiday|new year|christmas|supplement|upcharge|starting from/.test(line)
    )
      continue
    // Scope the obligation and its price to the same sentence. A separate
    // pairing, deposit or missed-reservation charge cannot set the floor.
    const sole = line.match(
      /^(?:our (?:only|sole) dining option is (?:a )?|we (?:offer only|only offer) (?:a )?)(?:multi-course |chef(?:'s)? )?(?:set menu|omakase(?: course)?|tasting menu) (?:at |for |priced at )?\$(\d+)(?:\.00)?[＋+]? per (?:guest|person)(?:[.!]|$)/,
    )
    if (sole && !weekdays(line).length && !/\b(?:except|only on|special event|festival|limited time)\b/.test(line)) {
      offer(+sole[1], [i])
      continue
    }
    const named = line.match(/^(?:[a-z ]+ )?omakase(?: plus)? \$(\d+) per person$/)
    if (named) courses.push({ i, value: +named[1] })
    if (omakaseOnly >= 0 && /table seating omakase$/.test(previous) && /^\d+ per person$/.test(line))
      offer(parseInt(line), [omakaseOnly, i - 1, i])
    if (/^\$\d+$/.test(line)) {
      if (omakaseOnly >= 0 && lines[i + 1] === 'omakase') offer(+line.slice(1), [i, i + 1, omakaseOnly])
      if (
        /^\d+ courses$/.test(previous) &&
        /omakase$/.test(lines[i - 2]) &&
        lines.filter((entry) => /^\$\d+$/.test(entry)).length === 1
      )
        offer(+line.slice(1), [i - 2, i - 1, i])
      continue
    }
    const price = line.match(/\$(\d+(?:\.\d\d)?)\s*(?:per |\/)(?:person|guest)\b/)
    if (!price) continue
    const amount = +price[1]
    if (/cancell|no.show/.test(line)) {
      if (
        tastingOnly >= 0 &&
        /per person cancellation fee, equivalent to the cost of the tasting menu/.test(line)
      )
        offer(amount, [i, tastingOnly])
      continue
    }
    if (/deposit|opt[ -]?in|available upon request/.test(line)) continue
    const menuPrice = /(?:tasting menu|omakase) (?:is (?:currently |priced at )?|starts at |for )\$/.test(
      line,
    )
    if (
      tastingOnly >= 0 &&
      (menuPrice || (/^this is priced at/.test(line) && /offer 1 tasting menu/.test(previous)))
    )
      offer(amount, [i, tastingOnly])
    else if (omakaseOnly >= 0 && /our omakase is priced at/.test(line)) offer(amount, [i, omakaseOnly])
    else if (/^the menu price is/.test(line) && /reservations?/.test(line)) offer(amount, [i])
    else if (
      menuPrice &&
      /(?:open .*serving .*tasting menu.*seating times|seatings each night|seatings starting at .* nightly)/.test(
        line,
      )
    )
      offer(amount, [i], { days: weekdays(line) })
    else if (/set tasting menu.*evenings by reservation only/.test(line))
      offer(amount, [i], { days: weekdays(line) })
    else if (
      menuPrice &&
      service >= 0 &&
      (/^tasting menu is/.test(line) ||
        /omakase tasting menu for|multi-course tasting menu starts at/.test(line))
    )
      offer(amount, [i, service], { days: weekdays(lines[service]) })
    else if (
      /prix fixe menu .*per person, while our tasting menu/.test(line) &&
      /choose between .*prix fixe menu .*tasting menu/.test(previous)
    ) {
      const second = line.match(/tasting menu .*?\$(\d+) (?:per )?person/)
      if (second) offer(Math.min(amount, +second[1]), [i - 1, i])
    }
  }
  const exclusive = evidence(/exclusive omakase dining experience/)
  if (courses.length >= 2 && exclusive >= 0 && evidence(/reservation-only restaurant/) >= 0)
    offer(Math.min(...courses.map((c) => c.value)), [exclusive, ...courses.map((c) => c.i)])
  return rules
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
  const facts = [
      ...namedPackages(blocks, url),
      ...groupCommitments(blocks, url),
      ...fixedDinners(blocks, url),
    ],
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
    // Some sites style entire policy paragraphs as headings. Do not
    // carry their restrictions forward into subsequent unrelated sections.
    const policySentence =
      !asHeading &&
      !raw.endsWith('?') &&
      /(?:parties|groups|guests|maximum|accommodate|no reservations|walk[ -]?in|gratuity)/.test(paragraph) &&
      /(?:please|must|cannot|unable|no reservations|will be|\d+%|is required)/.test(paragraph)
    if (/^reservations? (?:faqs?|polic(?:y|ies))$/.test(paragraph)) headings.length = 0
    if ((!policySentence && block.level) || asHeading || raw.endsWith('?')) {
      const level = block.level || (raw.endsWith('?') ? 6 : label ? 5 : partyRange(paragraph) ? 4 : 2)
      headings.length = level
      headings[level - 1] = raw.slice(0, 200)
      period = {}
      // A question is not an answer. A hidden booking requirement for
      // this party size still needs checking before an in-app commitment.
      if (
        block.collapsed &&
        /\b(?:book|reserve|reservations?|large parties|group dining|minimum spend|fixed menu)\b/.test(
          paragraph,
        )
      ) {
        const scope = partyRange(paragraph)
        if (scope || /large parties|group dining|minimum spend|fixed menu/.test(paragraph))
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
    const evidence = {
      url,
      heading,
      excerpt: raw.replaceAll('\u2028', ' '),
      ...(block.interactive && { interactive: true }),
    }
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
          /\b(?:limit(?:ed)?(?: of| to| is)?|maximum(?: of)?|up to|we allow) (\d+) (?:750\s?ml )?bottles?\b|\b(\d+)[ -]bottle (?:limit|maximum)\b|\b(?:limit|maximum of) (\d+) per (?:table|party)\b/,
        )
      if (cap) facts.push({ ...evidence, type: 'bottleCap', value: +(cap[1] || cap[2] || cap[3]) })
    }
    if (/\bcorkage\b/.test(context)) continue
    if (
      (occasion.test(context) &&
        !/large (?:parties|groups)/.test(context) &&
        !/in (?:our|the) main dining room/.test(paragraph)) ||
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
    // An invitation to contact the restaurant is an exception to the
    // online limit. Resolve "larger" only against the adjacent party band.
    const larger = paragraph.match(
      /\b(?:reservations?|parties) [^.!?]{0,100}?(?:up to |\d+\s*-\s*)(\d+) (?:guests|people)[.!] +for larger (?:parties|groups),? please (?:call|email|contact)/,
    )
    if (larger)
      facts.push({
        ...evidence,
        type: 'contactFrom',
        from: +larger[1] + 1,
        value: +larger[1] + 1,
        service: section,
      })
    const ceiling = paragraph.match(
      /\b(\d+)(?: guests| people)? is the maximum party size|largest party we are able to accommodate in our dining room is (\d+) guests/,
    )
    if (ceiling && !/online|patio|outdoor|counter/.test(paragraph)) {
      const value = +(ceiling[1] || ceiling[2])
      facts.push({ ...evidence, type: 'max', value, from: 1, service: section })
      if (
        /larger (?:parties|groups?)\b[^.]*?(?:considered a|option available is a) (?:full restaurant |private )?buyout/.test(
          paragraph,
        )
      )
        facts.push({ ...evidence, type: 'privateFrom', from: value + 1, value: value + 1, service: section })
    }
    const buyout = paragraph.match(
      /large party reservations for groups of (\d+)-(\d+) guests and private buyouts? [^.]*?for groups of (\d+)-(\d+) guests/,
    )
    if (buyout && +buyout[2] + 1 === +buyout[3])
      facts.push({ ...evidence, type: 'privateFrom', from: +buyout[3], to: +buyout[4], value: +buyout[3] })
    const split = paragraph.match(/maximum party size at a table is (\d+).*?split up.*?call/)
    if (split)
      facts.push(
        { ...evidence, type: 'max', value: +split[1] },
        { ...evidence, type: 'contactFrom', from: +split[1] + 1, value: +split[1] + 1 },
      )
    const eventTeam = paragraph.match(
      /groups of (\d+) or more .*?group dining reservations.*?events team will be in touch/,
    )
    if (eventTeam) facts.push({ ...evidence, type: 'contactFrom', value: +eventTeam[1], from: +eventTeam[1] })
    const card = paragraph.match(/^a credit card is required to secure reservations for parties of (\d+) or more\b/)
    if (card) facts.push({...evidence, type:'cardRequired', value:true, from:+card[1]})
    const diningRange = paragraph.match(
      /we (?:gladly )?(?:welcome|accept reservations for) parties of (?:1 to (\d+) (?:guests|people) in our dining room|(\d+) or (?:less|fewer))/,
    )
    if (diningRange) facts.push({ ...evidence, type: 'max', value: +(diningRange[1] || diningRange[2]) })
    for (const sentence of raw.split(
      /\u2028|(?<=[.!?])\s+(?=[A-Z0-9$(]|please |we |much larger )|;\s+(?=for (?:groups|parties) of )/,
    )) {
      if (facts.length >= 40) return facts
      const line = normalized(sentence)
        .replace(/,? but please email [^.]*private event.*/, '')
        .replace(/^large-party bookings and buyouts: */, '')
        .replace(/reservations are recommended and are limited to/, 'reservations are limited to')
        .replace(/\$(\d+)-per-head/, '$$$1 per head')
      if (
        !line ||
        line.length > 600 ||
        /no longer|not required|not mandatory|(?:not|n['’]t) require|no (?:minimum|mandatory)|previously|used to|waived|optional|recommended|starting at|corkage|per bottle/.test(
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
      const party =
        partyRange(line) || partyRange(context) || (/larger parties/.test(line) && partyRange(paragraph))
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

      // A lower recommendation and a later obligation can share one sentence.
      const family = line.match(
        /^for (?:groups|parties) of \d+ or more,? we recommend our family[ -]style package,? and for (?:groups|parties) of (\d+) (?:and|or) more,? we require our family[ -]style package\.?$/,
      )
      if (family) {
        add('familyStyle', true, { from: +family[1] })
        continue
      }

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
        /\b(?:require|requires|must book|unable to accommodate parties larger than \d+ without) (?:a )?(?:partial |half or full |full[ -])?(?:restaurant |private event )?buy[ -]?out\b|must book (?:our|the) event room|required to contact us for buy[ -]?out|\bbuy[ -]?out (?:is )?(?:required|mandatory)\b/.test(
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
        (/(?:please|must) (?:call|email|contact|give us a call|send us an email)|without (?:prior )?(?:\d+ hour )?approval|can be made by calling/.test(
          line,
        ) ||
          (/reservations .*?parties of/.test(line) && /\. please call/.test(paragraph)) ||
          (/group dining reservations/.test(line) && /events team will be in touch/.test(paragraph)) ||
          (party.to && /accommodate.*(?:parties|groups)/.test(line) && /email us|call us/.test(paragraph)))
      ) {
        add('contactFrom', size)
        continue
      }

      const explicit = line.match(
        /(?:cannot|unable to) (?:accommodate|seat) (?:reservations for )?(?:parties|groups|a party) (?:of )?(?:larger than|more than|over) (\d+)\b|maximum party size will be (\d+)\b/,
      )
      if (
        explicit &&
        !/without|unless|if |(?:patio|outdoor|bar seating|counter|tavern|online)\b/.test(line + ' ' + context)
      ) {
        const cap = +(explicit[1] || explicit[2])
        if (days.length) {
          const general = facts.find(
            (f) => f.type === 'max' && f.excerpt === evidence.excerpt && !f.days?.length && f.value > cap,
          )
          if (general) general.days = dayNames.map((_, i) => i).filter((i) => !days.includes(i))
        }
        add('max', cap, { from: 1 })
        continue
      }
      const main = line.match(/accommodate larger groups \(up to (\d+)\) in our main dining room/)
      if (main) add('max', +main[1], { from: 1 })
      // A bare “maximum of N” can be bottles, menu selections or minutes.
      const max = line.match(
        /\b(?:no reservations|(?:do|does) not (?:accept|take) reservations|cannot accommodate|unable to accommodate|don['’]t take reservations) (?:for )?(?:parties |groups |tables )?(?:larger than|more than|over|above) (\d+)\b(?= (?:guests?|diners?|people|persons?)\b|[.,!]|$)|\b(?:max(?:imum)? party size(?: we can accommodate| for standard reservations)?|(?:parties|groups) (?:of )?up to|reservations for up to)(?: is| of|:)? (\d+)\b(?= (?:guests?|diners?|people|persons?)\b|[.,!]|$)|\bmaximum of (\d+) (?:guests|diners|people|persons)\b|\bparty size: (\d+) or (?:less|fewer) guests\b|\blargest (?:size party|party size) .{0,70}?is (?:a party of )?(\d+) (?:people|guests|diners)\b/,
      )
      if (
        max &&
        !/\b(?:online|resy|opentable|patio|outdoor|bar seating|tavern|walk[ -]?in|hours?|minutes?|allot|per table|at (?:1|a) table)\b/.test(
          line,
        ) &&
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
      if (
        (line.match(/\$[\d,.]+/g) || []).length > 1 &&
        /minimum spend|require[ds]?|mandatory|must (?:order|select|participate)/.test(line)
      ) {
        const rates = dailyRates(line)
        if (rates) for (const { value, days } of rates) add('each', value, { days })
        else add('ambiguous', true)
        continue
      }
      const price = line.match(/\$([\d,]+(?:\.\d\d)?)\s*(?:\/\s*|per[ -]|a )(?:person|guest|diner|head|pp)\b/)
      const individual = line.match(
        /\$([\d,]+(?:\.\d\d)?) (?:food and beverage )?minimum spend per (?:person|guest|head)/,
      )
      if (individual) add('each', money(individual[1]))
      const minimum =
        !individual &&
        line.match(
          /minimum (?:food and beverage |f&b )?spend(?:ing)?(?: requirement)?(?: of| is|:)?\s*\$([\d,]+(?:\.\d\d)?)|\$([\d,]+(?:\.\d\d)?) (?:food and beverage )?minimum spend/,
        )
      if (
        price &&
        /require[ds]?|mandatory|must (?:participate|order|select)|minimum spend|per[ -](?:person|guest) minimum|(?:food and beverage|f&b) minimum|only (?:offer|serve)|prix[- ]fixe only|set menu only/.test(
          line,
        ) &&
        !/if |deposit|cancell|no.show|supplement|optional|credit card|wine pairing|beverage pairing/.test(
          line,
        )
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
        /(?:automatic|mandatory) (?:gratuity|service charge)(?: of)? (\d{1,2})%|(\d{1,2})% (?:automatic|mandatory) (?:gratuity|service charge)|\b(\d{1,2})% gratuity (?:(?:will be|is) (?:automatically )?added|included for)|applies a (\d{1,2})% gratuity on/,
      )
      if (fee) add('fee', Number(fee[1] || fee[2] || fee[3] || fee[4]))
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
  return facts.filter(
    (r) =>
      !(
        r.type === 'unresolved' &&
        /(?:set menus?|tasting menu)/i.test(r.excerpt) &&
        facts.some(
          (priced) =>
            priced.type === 'each' &&
            priced.from === r.from &&
            priced.to === r.to &&
            priced.service === r.service &&
            JSON.stringify(priced.days || []) === JSON.stringify(r.days || []) &&
            priced.excerpt.includes(r.excerpt),
        )
      ),
  )
}

// Published branch-specific baselines. Service windows use restaurant wall time.
export const pages = {
  nobu: 'https://noburestaurants.com/downtown/reservations',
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
  odeon: [partyCaps.odeon],
  bubby: [
    { type: 'walk', value: true, days: [0, 6], window: [480, 940] },
    { type: 'closed', value: true, window: [945, 989] },
    partyCaps.bubby,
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
  let serviceCharge = false
  const values = {},
    disputed = new Set()
  const facts = place.termsData
  const current = currentTerms(facts, now)
  let uncertain = !!place.termsPending || (!!facts && !current)
  let source = pages[place.id] || (current && facts.sources?.[0]?.url) || undefined,
    checkedAt = current ? facts.checkedAt : undefined,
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
    if (r.type === 'familyStyle') {
      if (place.id === 'gran' && place.price && place.threshold) {
        if (r.from !== place.threshold && count >= Math.min(r.from, place.threshold)) disputePrice()
      } else if (count >= r.from) uncertain = true
      continue
    }
    if (r.from > count || r.to < count) continue
    if (r.unconfirmed) {
      const [start, end] = r.unconfirmed,
        day = date.slice(5)
      if (start <= end ? day >= start && day <= end : day >= start || day <= end) uncertain = true
      continue
    }
    if (r.url && ((!values.each && !values.minimum) || ['each', 'minimum', 'unresolved'].includes(r.type))) {
      source = r.url
      checkedAt = facts.checkedAt
    }
    if (r.type === 'fee' && /service charge/i.test(r.excerpt)) serviceCharge = true
    if (r.type === 'conditionalDeposit') depositFrom = r.from
    if (r.type === 'wholeTable' && place.id === 'pep' && r.service === 'dinner' && r.value !== 70)
      disputed.add('wholeTable')
    if (r.type === 'unresolved') {
      uncertain = true
      if (r.package && typeof r.value === 'number') values.packagePrice = r.value
    } else if (r.type === 'ambiguous') disputePrice()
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
  if (values.separateCancellation) {
    delete values.cancel
    delete values.penalty
  }
  if (disputed.size) uncertain = true
  if (values.contactFrom && !values.privateFrom) {
    values.contact = true
    uncertain = true
    if (values.max < count && values.contactFrom > values.max) delete values.max
  }
  if (values.cardRequired) uncertain = true
  const state = disputed.size
    ? 'conflict'
    : facts && !current
      ? 'expired'
      : uncertain
        ? 'unresolved'
        : Object.keys(values).length
          ? 'confirmed'
          : current
            ? 'none'
            : 'unchecked'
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
    values.cardRequired && 'A credit card is required to secure this reservation.',
    contact && 'Contact the restaurant directly',
    each && '$' + each + ' per person required',
    minimum &&
      '$' +
        minimum.toLocaleString('en-US') +
        ' group minimum' +
        (count > 1
          ? ' ($' + (Math.ceil((100 * minimum) / count) / 100).toFixed(2) + ' each if split evenly)'
          : ''),
    fee && fee + (serviceCharge ? '% service charge' : '% automatic gratuity'),
    cancel && 'Cancel at least ' + cancel + ' hours ahead',
    penalty && '$' + penalty + ' per person late cancellation or no-show fee',
    deposit && '$' + deposit + ' deposit per person',
    values.groupDeposit && '$' + values.groupDeposit + ' deposit for the group menu',
    values.separateCancellation && 'Separate group cancellation terms apply.',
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
    values.packagePrice && 'Group menu is $' + values.packagePrice + ' per person. Requirement unknown.',
    uncertain &&
      !contact &&
      !values.packagePrice &&
      (state === 'conflict'
        ? 'Published requirements disagree.'
        : state === 'expired'
          ? 'The policy check has expired.'
          : place.termsPending
            ? 'Restaurant policies are unverified.'
            : 'Group terms are unverified.'),
  ]
  return {
    ...values,
    state,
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
