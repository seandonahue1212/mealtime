// Only consider options that already work equally well for the group.
export function tied(open, places, start) {
  const first = open[0]
  if (!first) return []
  return places
    .filter((p) =>
      open.some(
        (o) =>
          o.pid === p.id &&
          o.pref === first.pref &&
          Math.abs(o.time - start) === Math.abs(first.time - start),
      ),
    )
    .map(({ id, name, address }) => ({ id, name, address }))
}
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
export function evidence(payload, place, offers = false) {
  const results = new Set()
  function walk(o) {
    if (!o || typeof o !== 'object') return
    const name =
      o.merchantName ||
      o.merchant?.name ||
      o.restaurantName ||
      o.restaurant?.name ||
      o.merchant_name ||
      o.merchant ||
      o.description ||
      o.title ||
      o.name
    const match = name && norm(name) === norm(place.name)
    if (
      match &&
      (offers ||
        (!/credit|refund|revers|declin|pending/i.test([o.type, o.transactionType, o.status].join(' ')) &&
          (o.amount != null || o.amountCents != null || o.transactionAmount != null)))
    )
      results.add(JSON.stringify(o))
    for (const v of Object.values(o)) walk(v)
  }
  walk(payload)
  return [...results]
}
export function rank(places, history, offers, verified = []) {
  return places
    .map((p) => ({
      ...p,
      visits: evidence(history, p).length,
      eligible: verified.includes(p.id) && !!evidence(offers, p, true).length,
    }))
    .sort((a, b) => b.visits - a.visits || Number(b.eligible) - Number(a.eligible))
}
