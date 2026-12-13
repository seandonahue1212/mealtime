import seed from './menu-seed.json' with { type: 'json' }
import { reviewedBranches } from '../../web/booking-links.js'
import { featured } from '../../web/neighborhoods.js'

// Reviewed public selections are shipped with the server for cold starts.
// Display prices never change the budget matching rules.
export const seedTime = Date.parse('2026-12-12T16:00:00Z')
export const sources = new Map(Object.entries(seed).filter(([id]) => reviewedBranches.has(id)))
for (const { photo } of featured) sources.get(photo).featured = true
// Only return short, matched excerpts. Keep amounts and group sizes attached
// to their actual policy so unrelated prices cannot verify a changed rule.
sources.get('gran').policy = {
  url: sources.get('gran').url,
  topic: /family[- ]style/i,
  terms: [
    /\$95 per person family[- ]style menu\b/i,
    /\brecommended for parties of 6 or more\b/i,
    /\brequired for parties of 12 or more\b/i,
  ],
}
sources.get('pep').policy = {
  url: sources.get('pep').url,
  topic: /prix[- ]fixe/i,
  terms: [
    /\bif one guest selects the prix[- ]fixe menu, the entire table is required to do the same\b/i,
  ],
}
sources.get('white').policy = {
  url: 'https://onewhitestreetnyc.com/faqs',
  topic: /large group|food and beverage minimum|minimum spend/i,
  terms: [
    /\bparties of 6 or more are considered a large group reservation which has a food and beverage minimum spend of \$2,?500(?!\d|[.,]\d)/i,
  ],
}
sources.get('tamarind').drinks = 'https://www.tamarindtribeca.com/cocktails/'

export function policyEvidence(policy, page) {
  const text = page
    .replace(/[*_#\\\u200b-\u200d]/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/[\u2010-\u2014]/g, '-')
    .replace(/\s+/g, ' ')
  if (!policy.topic.test(text)) return { status: 'unavailable', evidence: [] }
  // An old sentence can coexist with a newer, conflicting price on the same page.
  if (policy === sources.get('white').policy &&
    [...text.matchAll(/minimum spend[^.$]{0,75}\$([\d,]+)/gi)].some(m=>m[1].replaceAll(',','')!=='2500'))
    return {status:'changed', evidence:[]}
  if (policy === sources.get('gran').policy &&
    [...text.matchAll(/\$([\d,]+) per person family[- ]style/gi)].some(m=>m[1]!=='95'))
    return {status:'changed', evidence:[]}
  const evidence = []
  for (const term of policy.terms) {
    const match = text.match(term)
    if (!match || /\b(?:not|no longer|never) $/i.test(text.slice(0, match.index)))
      return { status: 'changed', evidence: [] }
    evidence.push(match[0])
  }
  return { status: 'verified', evidence }
}

export function savedMenu(id) {
  const sections = (sources.get(id)?.highlights || []).map(([title, rows]) => ({
    title,
    items: rows.map(([name, price, description = '']) => ({ name, price, description })),
  }))
  const source = sources.get(id)?.url
  return { sections, ...(source && { source }), updatedAt: null, policyCheckedAt: null }
}

// Gran Morsi also lists packages, glass/bottle pairs and unpriced bottles.
// Keep those sections when a refresh returns only individually priced dishes.
export function completeMenu(id, menu) {
  // Older cache entries and refreshed featured menus can omit the catalog URL.
  if (!menu?.source && sources.has(id)) menu = { ...menu, source: sources.get(id).url }
  if (id !== 'gran' || !menu?.sections?.length) return menu
  const sectionKey = (title) => title.toLowerCase().split(' (')[0].trim()
  const sections = new Map(savedMenu(id).sections.map((s) => [sectionKey(s.title), s]))
  for (const section of menu.sections) sections.set(sectionKey(section.title), section)
  return { ...menu, sections: [...sections.values()] }
}

const categories =
  /^(?:(?:all day|lunch|dinner|brunch|breakfast|dessert|kids|drinks?|bar|cocktail|wine|food)(?: menu)?|à la carte|appetizers|small plates|starters|snacks|mains|entrées|sides|desserts|beverages|cocktails|beer|mocktails|coffee|salads|soups|pizza|pasta|sushi|cold dishes|hot dishes|antipasti|verdura|(?:piccoli |grandi )?morsi|contorni|spritz)(?: \(.{1,32}\))?$/i
const skip =
  /https?:|www\.|@|【|^\d+ for\b|[<>\[\]]|\b(?:reservations?|gift cards?|copyright|contact|sign up|order online|privacy|slide|navigation|product price|hours|download|gratuity|parties of|per person|substitutions?|bottle only|supplement|add|choose|served with your choice|usestring|String Browser|String Web Access)\b|^\+|\d{3}[-. ]\d{3}|\d:\d\d/i
const ending = /(?:^|\s+|\|)([$€£¥]?\s*\d{1,3}(?:[.,]\d{2})?)$/
const priceOnly = /^[$€£¥]?\s*\d{1,3}(?:[.,]\d{2})?$/
const label = (s) => !/^(?:next|previous|back|page|slide|more|close)$/i.test(s) && s.length <= 80 && /\p{L}/u.test(s) && !skip.test(s) && !/[.!?]$/.test(s)

// Markdown may put the price on the name, the ingredient line, a separate
// line, or in a table. Never join text across a section or another list item.
export function parseMenu(markdown, id) {
  // Limit prix fixe lists to avoid assigning a package price to a dish.
  if (id === 'pep') markdown = markdown.split(/^##+ (?:Lunch|Dinner) Prix/im)[0]
  if (id === 'nobu') {
    const dinner = markdown.search(/^## Dinner\s*$/im)
    if (dinner !== -1) markdown = markdown.slice(dinner)
  }
  const sections = new Map()
  let title = 'Menu',
    count = 0,
    pending = []
  const seen = new Set()
  function add(name, description, price) {
    if (!label(name) || description.length > 220 || skip.test(description)) return
    if (/^(?:cart|items?|subtotal|quantity|total)$/i.test(name) ||
        (price && !Number(price.replace(/^[$€£¥]/, '').replace(',', '.')))) return
    const key = title.toLowerCase() + '|' + name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    if (!sections.has(title)) {
      if (sections.size >= 24) return
      sections.set(title, [])
    }
    sections.get(title).push({ name, description, price })
    count++
  }
  const lines = markdown.slice(0, 300000).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  const money = line => line?.replace(/[*_`\\]/g, '').trim().match(/^[$€£¥]\s*\d{1,3}(?:[.,]\d{2})?$/)?.[0]
  // On menus with repeated heading/price pairs, unpriced siblings at the
  // same level are dishes too. They must not replace their parent section.
  const pricedLevels = new Map()
  for (let i = 0; i < lines.length; i++) {
    const level = lines[i].match(/^(#{3,6})\s/)?.[1]
    if (level && money(lines[i + 1])) pricedLevels.set(level, (pricedLevels.get(level) || 0) + 1)
  }
  for (let i = 0; i < lines.length && count < 180; i++) {
    const line = lines[i]
    const bullet = /^[-*+]\s/.test(line)
    const heading = /^#{1,5}\s/.test(line)
    const text = line
      .replace(/^(?:#{1,6}|[-*+])\s+/, '')
      .replace(/[*_`\\]/g, '')
      .replace(/&amp;/gi, '&')
      .replace(/&nbsp;/gi, ' ')
      .replace(/^\||\|$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    // The remaining drinks use shared prices or glass/bottle pairs.
    if (id === 'gran' && /^(?:Vinos|Wines by the Glass \/ Bottle|Birra \d+)$/i.test(text)) break
    if (!text || text.length > 260 || skip.test(text)) {
      pending = []
      continue
    }
    // A nested heading followed directly by a currency amount is a dish.
    // Consume the amount here so it cannot attach to a preceding description.
    const level = line.match(/^(#{2,6})\s/)?.[1]
    const next = level && money(lines[i + 1])
    if (next && !categories.test(text) && !/\b(?:menus?|prix fixe|tasting|packages?)\b/i.test(text)) {
      pending = []
      i++
      const detail = lines[i + 1] || ''
      const description = detail.length <= 220 && !skip.test(detail) &&
        !money(lines[i + 2]) && !/^[#!*|+-]|[$€£¥]/.test(detail) && !categories.test(detail) ? detail : ''
      add(text, description, next.replace(/\s/g, ''))
      if (description) i++
      continue
    }
    if (pricedLevels.get(level) >= 2 && !ending.test(text)) {
      pending = []
      continue
    }
    // Dot leaders separate the dish and price on many text-only menus.
    const priced = text.replace(/(?:\.{2,}|…[.…]*)\s*(?=\d{1,3}(?:\.\d\d)?$)/, ' $')
    const match = priced.match(ending)
    if (
      categories.test(text) ||
      (id === 'nobu' && /^[A-Z &]{3,40}$/.test(text)) ||
      (heading && !match && label(text) && !/menu$/i.test(text))
    ) {
      title = text
      pending = []
      continue
    }
    // Pepolino publishes name/ingredient pairs without individual prices.
    if (
      id === 'pep' &&
      /^(?:Minestre e Insalate|Antipasti|Pasta|Secondi)$/i.test(title) &&
      !match &&
      !bullet
    ) {
      if (pending.length) {
        add(pending[0], text, '')
        pending = []
      } else if (label(text)) pending.push(text)
      continue
    }
    if (bullet) pending = []
    if (!match) {
      if (pending.length === 2) pending = []
      pending.push(text)
      continue
    }
    const amount = match[1].replace(/\s/g, '')
    const marked = /^[$€£¥]/.test(amount)
    const prefix = priced
      .slice(0, match.index)
      .replace(/\s*[-–—.|]+$/, '')
      .trim()
    const table = prefix.split(/\s*\|\s*|\s+[-–—]\s+/)
    if (
      !marked &&
      !sources.has(id) &&
      prefix &&
      !/[-–—|]\s*\d/.test(text) &&
      !bullet &&
      title === 'Menu'
    ) {
      pending = []
      continue
    }
    if (priceOnly.test(text)) {
      // Some layouts repeat a price above and below the same dish.
      if (!pending.length || (!marked && /^0\d/.test(amount))) {
        pending = []
        continue
      }
    } else if (
      text.includes('|') ||
      table.length > 1 ||
      bullet ||
      heading ||
      !pending.length ||
      (marked && !/^[a-z].*,/.test(prefix)) ||
      (!marked && id !== 'gran')
    ) {
      pending = table
    } else pending = [pending.at(-1), prefix]
    if (pending.length && pending.length <= 2) {
      const [name, description = ''] = pending
      add(name, description, !marked && sources.has(id) ? '$' + amount : amount)
    }
    pending = []
  }
  return Array.from(sections, ([title, items]) => ({ title, items }))
}
