import { policyEvidence, sources } from './menus.mjs'
import { policyExpiry } from '../../web/party-terms.js'

// Only the latest public check can be shown as current. A failed check can
// hide old evidence, but only a successful one can retire a price dispute.
export function policyCache() {
  const entries = new Map()
  let store, reading, nextRead = 0

  function current(id) {
    const entry = entries.get(id)
    if (!entry) return {}
    const { result, at, changed, verified } = entry
    const now = Date.now()
    return {
      ...(at <= now && policyExpiry(result, at) > now && { policy:result }),
      ...(changed && changed >= verified && { policyReview:true }),
    }
  }

  function merge(id, entry) {
    const previous = entries.get(id)
    entries.set(id, {
      ...(!previous || entry.at > previous.at ||
        (entry.at === previous.at && entry.result.status === 'changed') ? entry : previous),
      changed: Math.max(previous?.changed || 0, entry.changed),
      verified: Math.max(previous?.verified || 0, entry.verified),
    })
  }

  // Different Netlify instances may read the same venue concurrently. Keep
  // one small public snapshot and merge independent outcomes on ETag retries.
  async function read() {
    const snapshot = await store.getWithMetadata('terms', {type:'json'})
    for (const [id, entry] of Object.entries(snapshot?.data || {})) {
      const source = sources.get(id)?.policy
      const result = entry?.result
      if (!source || result?.url !== source.url || !Array.isArray(result.evidence) ||
          entry.at > Date.now() || ![entry.at, entry.verified, entry.changed].every(
            n => Number.isSafeInteger(n) && n >= 0 && n <= entry.at)) continue
      if (result.status === 'unavailable') {
        if (result.mode || result.checkedAt || result.evidence.length) continue
      } else {
        if (!['verified','changed'].includes(result.status) || entry[result.status] !== entry.at ||
            result.checkedAt !== entry.at || !['browser','web-access','restaurant'].includes(result.mode)) continue
        const expected = result.status === 'verified' ?
          policyEvidence(source, result.evidence.join(' ')).evidence : []
        if ((result.status === 'verified' && !expected.length) ||
            JSON.stringify(expected) !== JSON.stringify(result.evidence)) continue
      }
      merge(id, entry)
    }
    return snapshot?.etag
  }

  async function sync(sharedStore, force = false) {
    store = sharedStore
    if (reading) return reading
    if (!force && nextRead > Date.now()) return
    nextRead = Date.now() + 5000
    reading = read().catch(() => {}).finally(() => { reading = null })
    return reading
  }

  async function record(id, result) {
    const at = result.checkedAt ?? Date.now()
    merge(id, {
      result, at,
      verified: result.status === 'verified' ? at : 0,
      changed: result.status === 'changed' ? at : 0,
    })
    if (store) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const etag = await read()
        const saved = await store.setJSON('terms', Object.fromEntries(entries),
          etag ? {onlyIfMatch:etag} : {onlyIfNew:true})
        if (saved.modified) break
      }
    }
  }
  // Reverification can clear a dispute, but cannot restore old approvals.
  return { current, sync, record, lastChange: id => entries.get(id)?.changed || 0 }
}
