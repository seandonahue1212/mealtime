import { check, id, partyKey, match, bookingRevision, awaitingReplies } from './meal.mjs'
import { lookup, applyLookup } from './bilt.mjs'
import { discoverTerms } from './string.mjs'

// Keep network calls outside both write queues. The ticket supersedes older
// jobs, including results for a different party with the same headcount.
const signature = (m) =>
  JSON.stringify([partyKey(m), m.plan, m.roster, m.date, m.time, m.places.map((p) => p.id)])
export function beginCheck(m, rev, pid, auto = false) {
  check(
    bookingRevision(m) === rev &&
      !awaitingReplies(m) &&
      !m.booked &&
      !m.reserving &&
      m.places.some((p) => !pid || p.id === pid),
    'Review the latest meal before checking.',
  )
  check(!(m.rechecking?.until > Date.now()), 'Already checking tables.')
  const { statuses } = match(m)
  const list = m.places.filter((p) =>
    pid ? p.id === pid : !auto || !['review', 'terms'].includes(statuses[p.id]),
  )
  const first = m.proposal?.pid || m.previousLead
  if (auto) {
    const votes = Object.values(m.votes)
    const score = (p) => votes.reduce((sum, row) => sum + (row[p.id] || 0), p.id === first ? 100 : 0)
    list.sort((a, b) => score(b) - score(a))
  }
  const ticket = { id: id(), until: Date.now() + 27000 }
  m.rechecking = ticket
  delete m.checkError
  delete m.recoverNeeded
  delete m.previousLead
  return { ...ticket, signature: signature(m), places: list.slice(0, auto ? 5 : 20) }
}
export async function gather(job, m, member, find = lookup, policy = discoverTerms) {
  const results = []
  let index = 0,
    timer
  async function worker() {
    while (index < job.places.length && Date.now() < job.until - 1200) {
      const place = job.places[index++]
      const [data, terms] = await Promise.allSettled([find(member, m, place.id), policy(place)])
      results.push({ pid: place.id, data: data.value, terms: terms.value })
    }
  }
  try {
    await Promise.race([
      Promise.all([worker(), worker()]),
      new Promise((resolve) => {
        timer = setTimeout(resolve, Math.max(1, job.until - Date.now() - 1000))
      }),
    ])
    return results.slice()
  } finally {
    clearTimeout(timer)
  }
}
export function finishCheck(m, job, results) {
  if (m.rechecking?.id !== job.id) return false
  delete m.rechecking
  if (
    job.until <= Date.now() ||
    job.signature !== signature(m) ||
    m.booked ||
    m.reserving ||
    awaitingReplies(m)
  )
    return false
  let failed = 0
  for (const { id } of job.places) {
    const p = m.places.find((p) => p.id === id)
    const row = results.find((r) => r.pid === id)
    if (row?.terms && (!p.termsData || p.termsData.checkedAt < row.terms.checkedAt)) p.termsData = row.terms
    if (row?.data) {
      try {
        applyLookup(m, row.data)
        continue
      } catch {}
    }
    if (p.source === 'Bilt') delete p.checked
    failed++
  }
  if (!job.places.length)
    m.checkError = 'No shortlisted place fits these requirements. Add another restaurant.'
  if (failed)
    m.checkError = failed + ' ' + (failed === 1 ? 'place needs' : 'places need') + ' a direct check.'
  if (m.proposal && !match(m).open.some((s) => s.pid === m.proposal.pid && s.time === m.proposal.time))
    delete m.proposal
  return true
}
