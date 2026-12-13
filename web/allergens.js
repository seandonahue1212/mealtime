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

// A booking note may contain only selected allergens still in the diner's
// dietary needs. Previously private entries stay out when other needs change.
export function bookingDiet(diet, selected) {
  if (typeof selected !== 'string' || selected.length > 500) return ''
  const allowed = new Set(allergens(selected).map(name => name.toLowerCase()))
  return allergens(diet).filter(name => allowed.has(name.toLowerCase())).join(', ')
}
