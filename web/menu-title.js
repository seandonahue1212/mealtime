const acronyms = new Set(['BBQ', 'BLT', 'BYOB', 'GF', 'IPA', 'NYC', 'USA'])
const minorWords = new Set(['a', 'an', 'and', 'at', 'by', 'e', 'for', 'in', 'la', 'of', 'on', 'or', 'the', 'to', 'with'])

// Keep the source link even when the only section is a provider placeholder.
export function visibleMenu(menu) {
  if (!menu?.sections?.length) return menu
  const sections = menu.sections.filter(({ title }) => !/^uncategori[sz]ed$/i.test(title.trim()))
  return sections.length === menu.sections.length ? menu : { ...menu, sections }
}

export function menuSectionTitle(title) {
  // Fetched headings can join adjacent text nodes, e.g. "coldDrinks".
  const text = title.trim().replace(/\s+/g, ' ').replace(/(\p{Ll})(\p{Lu}\p{Ll})/gu, '$1 $2')
  return text.replace(/\p{L}+(?:['’]\p{L}+)*/gu, (word, index) => {
    const upper = word.toUpperCase()
    if (acronyms.has(upper)) return upper
    if (upper === 'IPAS') return 'IPAs'
    const lower = word.toLowerCase()
    if (index && minorWords.has(lower) && index + word.length < text.length) return lower
    return lower[0].toUpperCase() + lower.slice(1)
  })
}
