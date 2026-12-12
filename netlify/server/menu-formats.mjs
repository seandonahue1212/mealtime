import { parseMenu } from './menus.mjs'

// Web Access returns Markdown for restaurant pages and readable PDFs. Only
// accept unpriced rows in an explicit food list, never from arbitrary prose.
const fixed = /\b(?:tasting menu|prix[ -]fixe|omakase|chef['’]s (?:menu|tasting|counter)|d[eé]gustation|set menu|(?:\d+|three|four|five|six|seven|eight|nine|ten)[ -]course menu)\b/i
const food = /^(?:[àa] la carte|starters|appetizers|small plates|mains|entr[eé]es|desserts|pasta|sushi|sides|(?:breakfast|brunch|lunch|dinner|seasonal|food|sample) menu)$/i
const course = /^(?:(?:first|second|third|fourth|fifth|sixth|seventh|eighth|\d+(?:st|nd|rd|th)?) course|course (?:\d+|one|two|three|four|five|six)|to start|desserts?)$/i
const unrelated = /\b(?:wine|cocktails?|beverages?|supplements?|pairings?|events?|private|gift|drinks?|extras?|add[ -]?ons?)\b/i
const perPerson = /\$\s*(\d{1,4}(?:\.\d{2})?)\s*(?:per (?:person|guest|diner)|\/\s*(?:person|guest)|pp)\b/i
const navigation = /\b(?:terms|cookies?|newsletter|news|press|log in|sign (?:up|in)|facebook|instagram|twitter|tiktok|linkedin|jobs|careers|team|locations?|directions|site map|accessibility|learn more|policies|policy|delivery|takeout|catering|gallery)\b/i
const exclude = /[<>@|$€£¥\[\]{}©]|https?:|\d[:.]\d|\b(?:menu|hours|website|contact|home|about|directions|subscribe|privacy|follow|order|reservations?|book|opens?|closed|courses?|guests?|chef|choose|select|service|gratuity|tax|allerg\w*|dietary|restrictions?|substitutions?|available|per person|market price|minimum|request)\b|[.!?]$/i

export function restaurantMenu(markdown, id) {
  const ordinary = [], lists = []
  let section, count = 0, nextCourse = false
  for (const raw of markdown.slice(0, 300000).split(/\r?\n/)) {
    const line = raw.trim().replace(/[*_`\\]/g, '')
    const heading = line.match(/^#{1,6}\s+(.{1,100})$/)?.[1] ||
      (line.length <= 80 && (food.test(line) || course.test(line) ||
        (fixed.test(line) && !/[\[\]<>.!?]|^[-+•]/.test(line))) ? line : '')
    if (heading) {
      // A bare package amount never establishes a per-person or item price.
      const title = heading.replace(perPerson, '').replace(/\$\s*\d{1,4}(?:\.\d{2})?$/, '').replace(/[\s:–—-]+$/, '')
      const isFixed = fixed.test(title) && !unrelated.test(title) &&
        title.length <= 80 && !/[<>@\[\]$]|https?:|\b(?:reserve|book|view|our team)\b/i.test(title)
      nextCourse = section?.fixed && course.test(title)
      if (nextCourse) continue
      if (isFixed || food.test(heading)) {
        // A seasonal subheading can follow the price on a separate line.
        const parent = section?.fixed && !section.items.length && isFixed &&
          title.toLowerCase().endsWith(section.title.toLowerCase()) ? section : null
        section = { title, items: [], fixed: isFixed, perPerson: parent?.perPerson }
        lists.push(section)
      } else section = undefined
    }
    // Preserve independently priced items even on a mixed menu.
    if (!section?.fixed || (!heading && /\p{L}.*\$\s*\d/u.test(line) && !perPerson.test(line)))
      ordinary.push(raw)
    if (!section || !line) continue
    const price = line.match(perPerson)
    if (section.fixed && price && !unrelated.test(line) && !section.items.length &&
        (heading || line === price[0]) && Number(price[1]) > 0) {
      section.perPerson = '$' + price[1]
    }
    if (heading || count >= 180) continue
    const row = raw.trim().match(/^(?:[-+*•]|\d+[.)])\s+(.+)$/)
    const name = row ? row[1].replace(/[*_`\\]/g, '').trim() : nextCourse ? line : ''
    nextCourse = false
    if (!name || name.length > 100 || !/\p{L}/u.test(name) || exclude.test(name) ||
        unrelated.test(name) || navigation.test(name) || /\s\d+$/.test(name) ||
        section.items.some(item => item.name.toLowerCase() === name.toLowerCase())) continue
    section.items.push({ name, description: '', price: '' })
    count++
  }
  const priced = parseMenu(ordinary.join('\n'), id)
  const sections = []
  let remaining = 180 - priced.reduce((total, s) => total + s.items.length, 0)
  for (const list of lists) {
    if (remaining < 2 || sections.length + priced.length >= 24) break
    if (list.items.length < 2 || (!list.fixed && priced.length)) continue
    const { title, items, perPerson } = list
    sections.push({ title, items: items.slice(0, remaining), ...(perPerson && { perPerson }) })
    remaining -= items.length
  }
  return [...sections, ...priced]
}
