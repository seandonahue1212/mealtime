import { load } from 'cheerio/slim'

// Each layout keeps the price inside the same dish as the name. In particular,
// do not pair a heading or an unpriced dish with the next item's price.
const layouts = {
  opentable: ['[data-test="menu-section"] > h3','[data-test="menu-section"] > ul > li',
    '[data-test="item-title"]','[data-test="item-price"]','p'],
  rosemary: [
    '.rm-section-title',
    '.rm-menu-item',
    '.rm-item-name',
    '.rm-item-price',
    '.rm-item-desc',
  ],
  freda: ['h2', '.menu-item-wrap', '.item-name', '.item-price', '.item-description'],
  lure: [
    '.menu-section-title',
    '.menu-item',
    '.menu-item-title',
    '.menu-item-price-bottom',
    '.menu-item-description',
  ],
  ale: ['.brxe-heading.menu-section', '.menu-item', '.menu-item__name', '.menu-item__price'],
  pastis: [
    '.menu_section_title',
    '.menu_item',
    '.menu_item_title',
    '.menu_item_price',
    '.menu_item_ingredients',
  ],
  balthazar: ['.wp-block-heading', 'dt', 'p', '.prices', 'em'],
}
const list = (value) => (value == null ? [] : [].concat(value))
const clean = (value) =>
  String(value ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/\u200b/g, '')
    .replace(/\s+/g, ' ')
    .trim()

// Read all menu tabs, including inactive ones omitted from Browser Markdown.
// Never treat script contents (including historical JSON data) as a policy.
export function policyText(html) {
  const $ = load(html)
  $('head, script, style, template, noscript, svg, iframe, nav, footer').remove()
  $('br, p, li, div, section, h1, h2, h3, h4, h5, h6').after(' ')
  return clean($.root().text())
}

export function htmlMenu(html, id) {
  const $ = load(html)
  const schemas = $('script[type="application/ld+json"]').toArray().map(node => $(node).text())
  return structuredMenu(schemas, $, id)
}

// Web Access can preserve schema.org JSON as individual lines in Markdown.
// Read it as data, without interpreting the restaurant's text as HTML.
export function structuredMenu(schemas, $, id) {
  const layout = $ && layouts[id === 'coucou' ? 'pastis' : id]
  const sections = new Map(),
    seen = new Set()
  function add(title, name, description, price, unpriced = false) {
    title = clean(title) || 'Menu'
    name = clean(name)
    description = clean(description)
    price = clean(price)
      .replace(/^\$\s*/, '')
      .replace(/\.00$/, '')
    if (
      seen.size >= 180 ||
      !name ||
      name.length > 100 ||
      !/\p{L}/u.test(name) ||
      title.length > 80 ||
      /[<>]|https?:|@|gift cards?|per person|gratuity/i.test(title + ' ' + name) ||
      (!unpriced && (!/^\d{1,3}(?:\.\d{2})?$/.test(price) || Number(price) <= 0))
    )
      return
    const key = title.toLowerCase() + '|' + name.toLowerCase().replace(/\./g, '')
    if (seen.has(key)) return
    seen.add(key)
    if (!sections.has(title)) sections.set(title, [])
    if (description === 'None' || description.length > 220 || /[<>]|https?:|@/.test(description))
      description = ''
    sections.get(title).push({ name, description, price: unpriced ? '' : '$' + price })
  }
  // BentoBox exposes schema.org menus even when the visible page has tabs.
  const unpriced = []
  function visit(section, title, depth = 0) {
    if (!section || depth > 6) return
    title = section.name || title
    for (const item of list(section.hasMenuItem)) {
      const offers = list(item?.offers)
      if (!offers.length && typeof item?.name === 'string' && unpriced.length < 180)
        unpriced.push([title, item.name, item.description])
      if (offers.length === 1 && offers[0]?.priceCurrency === 'USD')
        add(title, item.name, item.description, offers[0].price)
    }
    for (const child of list(section.hasMenuSection)) visit(child, title, depth + 1)
  }
  for (const raw of schemas) {
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      continue
    }
    const nodes = list(data?.['@graph'] ?? data)
    for (const menu of [...nodes, ...nodes.flatMap(node => list(node?.hasMenu))]) {
      if (
        menu?.['@type'] !== 'Menu' ||
        /banquet|events|family style|new year|allergies|wine list|by the bottle|spirits/i.test(
          menu.name,
        )
      )
        continue
      visit(menu)
    }
  }
  if (!sections.size && layout) {
    const [heading, row, name, price, description] = layout
    let title = 'Menu'
    $(heading + ', ' + row).each((_, node) => {
      const el = $(node)
      if (el.is(heading)) {
        if (!el.text().includes('$')) title = el.text()
        return
      }
      const cost = (id === 'balthazar' ? el.next('dd') : el).find(price).first()
      const desc = description && el.find(description).first()
      const amount = cost.text(),
        detail = desc?.text()
      // Some themes nest the amount or the ingredients inside the title.
      cost.remove()
      desc?.remove()
      add(title, el.find(name).first().text(), detail, amount)
    })
  }
  // Prefer the existing priced layouts. Only fall back to explicit menu
  // items when the entire menu omits prices.
  if (!sections.size && unpriced.length >= 2) {
    for (const [title, name, description] of unpriced) add(title, name, description, '', true)
  }
  return Array.from(sections, ([title, items]) => ({ title, items }))
}

// These two restaurants rotate their PDF filenames. Only follow the food menu
// on the reviewed venue or CDN path, through String's PDF text extraction.
export function foodPdf(html, id, base) {
  const $ = load(html)
  const href =
    id === 'dante'
      ? $('section[id^="food-a-la-carte"] a[href$=".pdf"]').first().attr('href')
      : $('a[href$=".pdf"]')
          .filter((_, a) => /food menu/i.test($(a).text()))
          .first()
          .attr('href')
  if (!href || !URL.canParse(href, base)) return
  const target = new URL(href, base)
  const prefix =
    id === 'dante'
      ? 'https://media-cdn.getbento.com/accounts/e8eee6aef7c2e8242e267a82a199ac35/media/'
      : 'https://www.russanddaughterscafe.com/s/'
  const url = target.origin + target.pathname
  if (url.startsWith(prefix) && /^(?:[\w.-]|%20)+\.pdf$/i.test(url.slice(prefix.length))) return url
}
