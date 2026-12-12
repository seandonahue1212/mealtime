// Use only single-item, single-price listings. A menu never establishes allergen safety.
export function pricedItems(menu) {
  if (menu?.shared || !menu?.sections) return []
  return menu.sections
    .filter(section => !/drink|wine|beer|cocktail|beverage|spirits|coffee|tea\b|juice|soda/i.test(section.title))
    .flatMap(section => section.items)
    .filter(item => /^\s*\$?\s*\d{1,4}(?:\.\d{1,2})?\s*$/.test(item.price))
    .map(item => ({...item, amount: Number(String(item.price).replace('$','').trim())}))
    .filter(item => item.amount > 0)
}
export function menuGuide(menu, diner) {
  const output = []
  const items = pricedItems(menu)
  if (diner?.budget) {
    const within = items.filter(item => item.amount <= diner.budget)
    output.push(!items.length ? 'No individual branch prices to compare.' : within.length ?
      'Listed at or below your $' + diner.budget + ' limit per item: ' +
        within.slice(0, 3).map(item => item.name + ' ($' + item.amount + ')').join(', ') + '. Excludes tax and tip.' :
      'No priced items found within your $' + diner.budget + ' limit.')
  }
  if (diner?.diet) {
    const labels = diner.diet.toLowerCase().split(/,\s*/).filter(v =>
      ['vegetarian','vegan','gluten-free','dairy-free','halal','kosher','pescatarian'].includes(v))
    const tagged = menu.sections.flatMap(section => section.items.filter(item => {
      const text = [section.title, item.name, item.description].join(' ').toLowerCase().replace(/-/g, ' ')
      return labels.length && labels.every(label => new RegExp('\\b' + label.replace('-', ' ') + '\\b').test(text)) &&
        !/\b(not|non|no)\s/.test(text)
    }))
    if (tagged.length) output.push('Menu mentions your preferences for ' + tagged.slice(0,3).map(v=>v.name).join(', ') + '.')
    output.push('Ingredients and cross-contact are unverified. Ask the restaurant about your needs.')
  }
  return output.join(' ')
}
