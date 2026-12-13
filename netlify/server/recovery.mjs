import { check, hash, id, partyKey, match, menuAgreement, people, decisionTerms, bookingRevision, awaitingReplies, possibleDuringWindow } from './meal.mjs'
import { localWindow } from './tables.mjs'
import { lookup, applyLookup } from './bilt.mjs'
import { discoverTerms, checkPolicy } from './string.mjs'
import { currentTerms, termsVersion } from './terms.mjs'

// No session material goes in the meal. A replacement worker needs either a
// host session or an active background grant for these read-only checks.
const signature = (m) =>
  hash(JSON.stringify([partyKey(m), m.plan, m.roster, m.date, m.time, m.places.map((p) => p.id)]))
const current = (m, job) => m.rechecking?.id === job.id && m.rechecking.owner === job.owner &&
  job.signature === signature(m) &&
  !m.booked && !m.reserving && !awaitingReplies(m)

export function beginCheck(m, rev, pid, auto = false, { remaining = false, resume, owner = id(), publicTables = false } = {}) {
  check(
    bookingRevision(m) === rev &&
      !awaitingReplies(m) && !m.agreement &&
      !m.booked &&
      !m.reserving &&
      m.places.some((p) => !pid || p.id === pid),
    'Review the latest meal before checking.',
  )
  const old = m.rechecking
  check(!(old?.until > Date.now()), 'Already checking tables.')
  if (resume) check(!old?.publicTables && old?.id === resume && current(m, old) && old.retries === 0 &&
    (!old.auto || m.autoCheck), 'This check can no longer be resumed.')
  const { statuses } = match(m)
  const list = m.places.filter((p) => {
    if (resume) return old.ids.includes(p.id)
    if (pid) return p.id === pid
    if (remaining) return (statuses[p.id] === 'unknown' || m.checkResult?.remaining?.includes(p.id)) && !p.checkFailed
    if (!auto || !['review', 'terms'].includes(statuses[p.id])) return true
    const window = localWindow(m, p)
    return window && possibleDuringWindow(m, p, window)
  })
  const first = m.proposal?.pid || m.previousLead
  if (auto && !resume) {
    const votes = Object.values(m.votes)
    const score = (p) => votes.reduce((sum, row) => sum + (row[p.id] || 0), p.id === first ? 100 : 0)
    list.sort((a, b) => score(b) - score(a))
  }
  const limit = publicTables ? 4 : auto ? 5 : 20
  const places = list.slice(0, limit)
  const ticket = {
    id: id(), owner, until: Date.now() + 27000, signature: signature(m),
    ...(publicTables && {publicTables}),
    auto, retries: resume ? 1 : 0, ids: places.map(p => p.id),
    rows: resume ? old.rows : [],
    remaining: resume ? old.remaining : list.slice(limit).map(p => p.id),
  }
  m.rechecking = ticket
  delete m.checkError
  delete m.checkResult
  delete m.recoverNeeded
  delete m.previousLead
  return { ...ticket, places }
}

// Discovery sometimes finishes without extracting any new rules. A branch
// with a dedicated verifier may still have a fresh, positive policy check.
// Never drop old rules, replace a dispute or bypass a still-running check.
export async function recoveryPolicy(p, discover = discoverTerms, verify = checkPolicy) {
  const facts = await discover(p)
  if (facts || !p.rule || p.termsData?.rules?.length || !process.env.STRING_API_KEY?.trim()) return facts
  const result = await verify(p)
  if (result.status === 'verified')
    return { version:termsVersion, rules:[], checkedAt:result.checkedAt, mode:result.mode, dedicated:true }
}

const incomplete = rule => rule.type === 'unresolved' || rule.type === 'ambiguous'
export function termsRefreshDue(data, now = Date.now()) {
  // Retry partial reads when the shorter discovery cache expires.
  return !currentTerms(data, now) || (now - data.checkedAt >= 600000 && data.rules.some(incomplete))
}

// Resumed jobs and background refreshes can finish out of order. A current
// extraction supersedes an older parser, even if both read the page at once.
export function applyTerms(place, facts) {
  if (!currentTerms(facts)) return false
  const previous = place.termsData
  if (facts.dedicated && previous?.rules?.length) return false
  if (currentTerms(previous) && (facts.checkedAt <= previous.checkedAt ||
      (previous.rules.some(r => r.type !== 'unresolved') && !facts.rules.length))) return false
  place.termsData = facts
  delete place.termsPending
  return true
}

// A request finishing is not evidence. Reuse a current check if one won
// the race, otherwise keep the table visible with a direct-check warning.
export function recordTermsCheck(place, facts, meal) {
  if (applyTerms(place, facts)) {
    // A revised amount can later revert. Never resurrect an approval
    // invalidated by an intervening change, or reuse its checkout.
    if (meal && place.id === 'gran' && people(meal).some(u => u.menu)) {
      const { quote, participants } = menuAgreement(meal)
      const invalid = people(meal).filter(u => u.menu && !participants.includes(u))
      if (quote && invalid.length) {
        for (const diner of invalid) delete diner.menu
        meal.menuRound = (meal.menuRound || 0) + 1
      }
    }
    return true
  }
  if (currentTerms(place.termsData) || place.termsPending) return false
  place.termsPending = true
  return true
}

// Persist each response independently. Checkpoints do not publish a partial
// proposal or trigger a private question before a better seat arrives.
export function checkpoint(m, job, result) {
  if (!current(m, job) || m.rechecking.until <= Date.now()) return false
  const rows = m.rechecking.rows
  const prior = rows.find(row => row.pid === result.pid)
  if (prior) Object.assign(prior, result)
  else rows.push(result)
  return true
}
export async function gather(job, m, member, find = lookup, policy = recoveryPolicy, saveResult = async () => {}) {
  const results = job.places.map(p => ({ pid: p.id, ...job.rows?.find(r => r.pid === p.id) }))
  // A host may reconnect minutes after the original lease expired.
  // Leave enough time for application of the result before its freshness limit.
  for (const row of results) {
    if (row.data && job.until - row.data.checked >= 120000) delete row.data
    if (!currentTerms(row.terms, job.until)) {
      delete row.terms
      delete row.policyDone
    }
  }
  const deadline = job.until - 1000
  let timer, closed = false
  async function pool(field, fetch) {
    let index = 0
    async function worker() {
      while (!closed && index < results.length && Date.now() < deadline) {
        const i = index++, row = results[i]
        if (row[field]) continue
        if (field === 'data' && member?.retryAt > Date.now()) return
        let value
        try { value = await fetch(job.places[i]) } catch { continue }
        if (closed || Date.now() >= deadline) return
        const part = { pid: row.pid, [field]: value }
        Object.assign(row, part)
        try { await saveResult(part) } catch { /* The final write also carries all completed rows. */ }
      }
    }
    await Promise.all([worker(), worker()])
  }
  try {
    await Promise.race([
      Promise.all([pool('data', p => find(member, m, p.id)), pool('terms', policy)]),
      new Promise(resolve => { timer = setTimeout(resolve, Math.max(1, deadline - Date.now())) }),
    ])
    return results
  } finally {
    closed = true
    clearTimeout(timer)
  }
}
export function finishCheck(m, job, results, retryAt) {
  if (!current(m, job) || m.rechecking.until <= Date.now()) return false
  delete m.rechecking
  let failed = 0
  for (const { id } of job.places) {
    const p = m.places.find((p) => p.id === id)
    const row = results.find((r) => r.pid === id)
    recordTermsCheck(p, row?.terms, m)
    if (row?.data?.pid === id) {
      try {
        applyLookup(m, row.data)
        delete p.checkFailed
        continue
      } catch {}
    }
    if (p.source === 'Bilt' || p.source === 'String') delete p.checked
    p.checkFailed = true
    failed++
  }
  if (!job.places.length)
    m.checkError = 'No shortlisted place fits these requirements. Add another restaurant.'
  if (failed)
    m.checkError = failed + ' ' + (failed === 1 ? 'place needs' : 'places need') + ' a direct check.'
  if (failed && retryAt > Date.now()) m.checkError = 'Bilt paused checks. Try again in ' +
    Math.ceil((retryAt - Date.now()) / 1000) + ' seconds or check directly.'
  const selection = match(m)
  const pending = m.places.filter(p => job.ids.includes(p.id) && !p.checkFailed && decisionTerms(m,p,selection).uncertain).length
  m.checkResult = { at: Date.now(), retries: job.retries, failed, pending, remaining: job.remaining,
    status: !job.places.length || failed === job.places.length ? 'failed' : failed || pending ? 'partial' : 'complete' }
  if (m.proposal && !selection.open.some((s) => s.pid === m.proposal.pid && s.time === m.proposal.time))
    delete m.proposal
  return true
}

export function settleLostCheck(m, expected) {
  const job = m.rechecking
  if (!job || job.id !== expected || job.until > Date.now() || (!job.publicTables && job.retries === 0) || m.booked || m.reserving) return false
  delete m.rechecking
  m.checkResult = { at: Date.now(), retries: job.retries || 0, status: 'interrupted' }
  m.checkError = 'Check interrupted. Check tables again or enter times directly.'
  return true
}

// Retry only local, idempotent intent against a fresh snapshot. Every claim,
// checkpoint and completion revalidates its own preconditions on each attempt.
export async function retryWrite(write) {
  for (let n = 0; ; n++) {
    try { return await write() }
    catch (error) {
      if (n >= 2 || error.code !== 'MEAL_CONFLICT') throw error
    }
  }
}
