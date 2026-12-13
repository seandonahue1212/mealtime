import assert from 'node:assert/strict'
import test from 'node:test'
import { menuSectionTitle, visibleMenu } from '../web/menu-title.js'

test('Le Parisien opens with Soups and omits both spellings of the placeholder section', () => {
  const sections = ['Uncategorised', 'Soups', '  UNCATEGORIZED ', 'Salad'].map(title => ({ title, items: [] }))
  const menu = { source: 'https://example.com/menu', sections }
  assert.deepEqual(visibleMenu(menu).sections, [sections[1], sections[3]])
  assert.deepEqual(visibleMenu({ ...menu, sections: sections.slice(0, 1) }), { source: menu.source, sections: [] })
})

test('submenu headings use title case across saved and fetched menus', () => {
  for (const [source, expected] of [
    ['ice coldDrinks', 'Ice Cold Drinks'],
    ['BreAKFAST FOR DINNER', 'Breakfast for Dinner'],
    ['  FROM  THE BAKERY ', 'From the Bakery'],
    ['À LA CARTE', 'À la Carte'],
    ['entrées & sides', 'Entrées & Sides'],
    ['TODAY’S BBQ SPECIALS', 'Today’s BBQ Specials'],
    ['bbq and ipas', 'BBQ and IPAs'],
    ['Non-Alcoholic Cocktails', 'Non-Alcoholic Cocktails'],
  ]) {
    assert.equal(menuSectionTitle(source), expected)
  }
})
