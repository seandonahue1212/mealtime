const clean = (s, n = 80) =>
  typeof s === 'string'
    ? s
        .replace(/[\x00-\x1f]/g, ' ')
        .trim()
        .slice(0, n)
    : ''
const key = (s) =>
  clean(s, 140)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
const kindKey = (s) =>
  ({
    asianasianfusion: 'asianfusion',
    jewishkosher: 'jewish',
    tuscan: 'italian',
    pasta: 'italian',
    sushi: 'japanese',
    pizza: 'italian',
    tacos: 'mexican',
    bistro: 'french',
  })[key(s)] || key(s)
export function cuisineMatches(kind, favorite) {
  if (!favorite || !kind) return false
  if (key(favorite) === 'pizza') return key(kind) === 'pizza'
  return kindKey(kind) === kindKey(favorite)
}

// Daily variety and cuisine diversity for the public directory.
export function arrange(places, day, score, limit = Infinity, skip) {
  const rows = places.map(p => {
    let seed = 2166136261
    for (const c of day + key(p.name)) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619)
    return { p, kind: kindKey(p.kind), score: score(p) + (seed >>> 0) / 2 ** 32 }
  })
  const result = [], used = new Set()
  const value = row => row.score - (used.has(row.kind) ? 5 : 0)
  while (rows.length && result.length < limit) {
    let index = -1, fallback = 0
    for (let i = 0; i < rows.length; i++) {
      if (value(rows[i]) > value(rows[fallback])) fallback = i
      if (skip?.(rows[i].p, result)) continue
      if (index < 0 || value(rows[i]) > value(rows[index])) index = i
    }
    const [row] = rows.splice(index < 0 ? fallback : index, 1)
    result.push(row.p)
    used.add(row.kind)
  }
  return result
}

export function defaultOrder(places, day, cuisine, context = () => 0, limit) {
  return arrange(places, day, p => context(p) + (cuisineMatches(p.kind, cuisine) ? 4 : 0), limit)
}
export { clean, key, kindKey }
