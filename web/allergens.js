// The picker reserves custom entries for allergens. Keep lifestyle choices private.
const preferences = new Set(['dairy-free','gluten-free','halal','kosher','pescatarian','vegan','vegetarian'])
export function allergens(diet = '') {
  const unique = new Map()
  for (const item of diet.split(',')) {
    const text = item.trim().replace(/\s+/g, ' ')
    if (!text || preferences.has(text.toLowerCase())) continue
    const name = text.replace(/ allergy$/i, '')
    unique.set(name.toLowerCase(), name)
  }
  return [...unique.values()]
}
