import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { check, id, hash, awaitingReplies, bookingRevision, pauseChecks } from './meal.mjs'
import { dinerKey } from './accounts.mjs'
import { purpose, resumeMember, snapshot } from './member.mjs'
import { beginCheck, checkpoint, finishCheck, gather, retryWrite, settleLostCheck } from './recovery.mjs'

export const grantPrefix = 'availability-v1-'
const validRef = ref => typeof ref === 'string' && /^[a-f0-9]{40}$/.test(ref)
const allowed = new Set(['get_restaurant_by_name', 'search_restaurants',
  'get_reservation_availability', 'get_restaurant_availability'])
export const tableTools = tools => tools.filter(t => allowed.has(t.name) && purpose(t.name) === t.purpose)
const issuedBy = (account, token) => account?.sessions.find(s => hash(s.token) === token)
const active = (meal, ref) => meal?.autoCheck && meal.autoGrant === ref && !meal.demo
const pending = m => !m.booked && !m.reserving && !awaitingReplies(m) && m.places.length &&
  (m.rechecking ? m.rechecking.auto && m.rechecking.until <= Date.now() : m.recoverNeeded)

export function grantBox(key, prefix) {
  const secret = /^[a-f0-9]{64}$/i.test(key || '') ? Buffer.from(key, 'hex') : null
  const seal = (ref, grant) => {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', secret, iv)
    cipher.setAAD(Buffer.from(prefix + ref))
    const bytes = Buffer.concat([cipher.update(JSON.stringify(grant)), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64')
  }
  function open(ref, box) {
    const bytes = Buffer.from(box, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0,12))
    cipher.setAAD(Buffer.from(prefix + ref))
    cipher.setAuthTag(bytes.subarray(12,28))
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]))
  }
  return { secret, seal, open }
}

// Bilt issues a general bearer token. Keep it in a separate, short-lived box,
// never in a meal or job payload. A new opt-in always gets a new random key.
// No cookie secret, vault key, history, booking tool, preview or refresh token.
export function availabilityWorker({ read, save, remove, queued, notify, list, key = process.env.MEAL_RECOVERY_KEY,
  enabled = () => true, policy, find }) {
  const {secret, seal, open} = grantBox(key,grantPrefix)
  const revoke = async ref => { if (validRef(ref)) await remove(grantPrefix + ref) }
  function authorized(m, account, grant) {
    const s = issuedBy(account, grant.token)
    return enabled() && s?.bilt && s.until > Date.now() && s.biltTablesUntil === grant.member.until &&
      s.biltConnection === grant.connection && grant.until > Date.now() &&
      m.id === grant.mid && hash(dinerKey(account,m)) === m.host && s
  }
  async function issue(m, auth, account, customer) {
    check(secret && m.autoCheck && !m.booked && !m.reserving && customer.connection,
      'Automatic checks unavailable. Check tables directly.')
    const { access_token, session, until, seq, version, lastCalls, retryAt, tools } = snapshot(customer)
    const member = { access_token, session, until, seq, version, lastCalls, retryAt, tools:tableTools(tools) }
    const issued = Date.now(), token = hash(auth.token)
    const grant = { mid:m.id, store:auth.store, token, connection:customer.connection, issued,
      until:Math.min(until, issuedBy(account, token)?.until || 0, issued + 900000), member }
    check(authorized(m,account,grant) && ['search','availability'].every(p => member.tools.some(t=>t.purpose===p)),
      'Reconnect Bilt to enable automatic checks.')
    const ref = id()
    await save(grantPrefix + ref, { rev:0, expires:grant.until, box:seal(ref,grant) })
    m.autoGrant = ref
    m.autoUntil = grant.until
  }

  function update(mid, mutate) {
    return queued(mid, () => retryWrite(async () => {
      const snap = await read(mid)
      if (!snap) return
      return mutate(snap.data,snap.etag)
    }))
  }
  async function retire(ref, grant) {
    await update(grant.mid,async(m,etag)=>{
      if (!active(m,ref)) return
      pauseChecks(m)
      await save(m.id,m,etag,'checkpoint')
      await notify(m,false)
    })
    await revoke(ref)
  }
  // Revoke only the issuing session's boxes. Account revocation is saved
  // first, so a failed cleanup cannot restore the worker's permission.
  async function disconnect(auth, refs = []) {
    await Promise.allSettled(refs.filter(validRef).map(async ref => {
      const record = await read(grantPrefix + ref)
      if (!record) return
      const grant = open(ref,record.data.box)
      if (grant.store === auth.store && grant.token === hash(auth.token)) await retire(ref,grant)
    }))
  }
  async function run(ref, deadline = Date.now()+27000) {
    if (!secret || !validRef(ref)) return
    const record = await read(grantPrefix + ref)
    if (!record) return
    let grant
    try { grant = open(ref,record.data.box) }
    catch (error) {
      // A key rotation must not leave an unreadable credential indefinitely.
      if (record.data.expires <= Date.now()) return revoke(ref)
      throw error
    }
    const { mid, store } = grant
    const [meal, account] = await Promise.all([read(mid),read(store)])
    const m = meal?.data
    if (!active(m,ref)) {
      // The encrypted record is written first. Allow the meal CAS to finish.
      if (Date.now()-grant.issued > 60000) await revoke(ref)
      return
    }
    const row = authorized(m,account?.data,grant)
    if (!row) return retire(ref,grant)
    if (!pending(m)) {
      // A worker can disappear after the meal CAS and before a push. The
      // per-device delivery leases decide which endpoints still need it.
      const age = Date.now() - m.checkResult?.at
      if (!m.rechecking && !m.booked && !m.reserving && age > 25000 && age < 300000)
        await notify(m,true)
      return
    }
    if (Math.min(deadline,grant.until)-Date.now()<3000 ||
        Math.max(row.biltRetryAt || 0, grant.member.retryAt || 0)>Date.now()) return
    const claimed = await update(mid,async(current,etag)=>{
      if (!active(current,ref) || !pending(current)) return
      if (current.rechecking?.id !== m.rechecking?.id) return
      if (current.rechecking && settleLostCheck(current,current.rechecking.id)) {
        await save(mid,current,etag)
        await notify(current,true)
        return
      }
      const deferred = current.checkResult?.retryQueued || current.rechecking?.deferred
      const job = beginCheck(current,bookingRevision(current),null,true,{resume:current.rechecking?.id})
      if (deferred) current.rechecking.deferred = job.deferred = true
      await save(mid,current,etag)
      return { job, plan:current }
    })
    if (!claimed) return
    const { job, plan } = claimed
    const session = await resumeMember(grant.member)
    const tools = tableTools(session.tools)
    let revoked = false
    const client = {
      tools, get retryAt(){return session.retryAt},
      async read(name,args) {
        check(tools.some(t=>t.name===name),'Availability only.')
        const [latest, owner] = await Promise.all([read(mid),read(store)])
        const meal = latest?.data
        const row = meal && authorized(meal,owner?.data,grant)
        check(!revoked && active(meal,ref) && meal.rechecking?.id===job.id && !meal.booked && !meal.reserving &&
          Date.now()<Math.min(deadline,job.until) && row && !(row.biltRetryAt>Date.now()), 'Automatic check ended.')
        try { return await session.read(name,args) }
        catch (e) { if (e.message === 'Connect Bilt again.') revoked = true; throw e }
      },
    }
    const results = await gather({...job,until:Math.min(deadline,job.until,grant.until)},plan,client,find,policy,
      part=>update(mid,async(current,etag)=>{
        if(active(current,ref) && checkpoint(current,job,part)) await save(mid,current,etag,'checkpoint')
      }))
    const latest = (await read(store))?.data
    if (revoked || !authorized(plan,latest,grant)) return retire(ref,grant)
    const { seq, session: handle, retryAt, lastCalls } = snapshot(session)
    Object.assign(grant.member,{seq,session:handle,retryAt,lastCalls})
    // Only update an existing generation. Never recreate a revoked grant.
    await save(grantPrefix+ref,{rev:record.data.rev,expires:grant.until,box:seal(ref,grant)},record.etag)
    if (retryAt>Date.now()) await update(store,async(account,etag)=>{
      const current = authorized(plan,account,grant)
      if (!current || current.biltRetryAt >= retryAt) return
      current.biltRetryAt = retryAt
      await save(store,account,etag)
    })
    const completed = await update(mid,async(current,etag)=>{
      if (!active(current,ref) || !authorized(current,(await read(store))?.data,grant) ||
          !finishCheck(current,job,results,retryAt)) return
      if (!job.deferred && retryAt > Date.now() &&
          current.checkResult.failed && current.checkResult.failed === job.ids.length) {
        current.recoverNeeded = true
        if (retryAt < grant.until) current.checkResult.retryQueued = true
      }
      await save(mid,current,etag)
      return current
    })
    if (completed) await notify(completed,true)
  }
  async function tick() {
    if (!secret) return
    const deadline = Date.now()+19000
    const refs = (await list(grantPrefix)).map(k=>k.slice(grantPrefix.length)).filter(validRef)
    // Jobs are independently leased. No failure may log a provider response
    // or prevent other opted-in meals from running.
    async function drain() {
      while (refs.length && deadline>Date.now()+3000) {
        const ref = refs.shift()
        try { await run(ref,deadline) } catch { console.warn('Availability recovery interrupted.') }
      }
    }
    await Promise.all(Array.from({length:4},drain))
  }
  return { issue, revoke, disconnect, run, tick }
}
