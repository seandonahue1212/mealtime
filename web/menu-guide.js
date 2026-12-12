// Use only single-item, single-price listings. A menu never establishes allergen safety.
export function pricedItems(menu) {
  if (menu?.shared || !menu?.sections) return []
  return menu.sections
    .filter(section => !section.perPerson && !/drink|wine|beer|cocktail|beverage|spirits|coffee|tea\b|juice|soda|supplement|pairing/i.test(section.title))
    .flatMap(section => section.items)
    .filter(item => /^\s*\$?\s*\d{1,4}(?:\.\d{1,2})?\s*$/.test(item.price))
    .map(item => ({...item, amount: Number(String(item.price).replace('$','').trim())}))
    .filter(item => item.amount > 0)
}
// Branch-specific samples for saved menus that omit individual main-course prices.
// Keep these estimates separate from the prices used for budgeting and booking.
const mainPrices = new Map([
  // https://onewhitestreetnyc.com/a-la-carte
  ['white', [34, 42, 53, 90, 31, 32]],
  // https://pepolino.com/documents/ALL_DAY_MENU_2025_Summer_.pdf
  ['pep', [34.5, 32, 44, 60, 39.5, 43]],
  // https://toast.app/r/tamarind-tribeca-99-hudson-st/order
  ['tamarind', [40, 38, 42, 49, 38, 35, 35, 35, 35]],
  // https://www.americancutsteakhouse.com/location/american-cut-tribeca/
  ['nyc-50000641', [109, 68, 76, 77, 87, 68, 88]],
  // https://www.macaonyc.com/menu/dinner/
  ['nyc-40908961', [38, 40, 39, 38, 49, 28, 49, 28, 27]],
  // https://wolfgangssteakhouse.net/menu/15
  ['nyc-41180080', [45.95, 27.95, 34.95, 49.95, 45.95, 39.95, 29.95, 29.95, 29.95, 24.95, 39.95, 49.95, 49.95, 65.95]],
  // https://www.filenyc.com/menus/
  ['nyc-50118800', [32, 30, 27]],
  // https://fondarestaurant.com/menus/
  ['nyc-50119865', [26.95, 27.95, 24.50, 27.95, 39.95, 29.95, 27.95]],
  // https://beefbar.com/menus/new-york/menu.pdf — individual steak cuts
  ['nyc-50147506', [140, 275, 225, 75, 105, 125]],
])
const mains = /\b(entr[eéè]es?|mains?|main courses?|large plates|grandi morsi|secondi|plats|steaks?|seafood & meats|grandes|meat dishes)\b/i
const otherMains = /\b(pasta|primi|pizze|pizza|sandwiches|burgers|noodles|wok|ramen|pho|breakfast plates|burritos|enchiladas)\b/i
const mainDish = /\b(cheeseburger|burger|sandwich|omelette|breakfast wrap|steak frites|lamb chops|branzino|fettuccine|moules frites|pollo dorado|fried chicken|croque madame|croque monsieur)\b/i
const exclude = /\b(starters?|appetizers?|sides?|extras?|salads?|desserts?|supplements?|add[- ]?ons?|share[ds]?|family style|pour deux|for (?:two|three|four|[2-9])|serves? \d|per (?:oz|lb)|kids?)\b/i

export function entreeTier(menu, key) {
  const prices = (pattern, dish) => {
    const sections = menu?.sections?.filter(({title}) => pattern.test(title) && !exclude.test(title))
    return pricedItems({sections, shared: menu?.shared})
      .filter(item => !exclude.test(item.name) && item.amount >= 1 && (!dish || dish.test(item.name)))
      .map(item => item.amount)
  }
  let amounts = prices(mains)
  if (!amounts.length) amounts = prices(otherMains)
  if (!amounts.length) amounts = prices(/./, mainDish)
  if (!amounts.length) amounts = mainPrices.get(key)?.slice()
  if (!amounts?.length) return ''
  amounts.sort((a, b) => a - b)
  const mid = Math.floor(amounts.length / 2)
  const median = amounts.length % 2 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2
  return median < 35 ? '$' : median <= 100 ? '$$' : '$$$'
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
