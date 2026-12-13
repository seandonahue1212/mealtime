import { grantBox, tableTools } from './availability-worker.mjs'
import { agreeOnTable, allConfirmed, check, hash } from './meal.mjs'
import { dinerKey } from './accounts.mjs'
import { resumeMember, snapshot } from './member.mjs'
import { reserveAgreed, takeOffer } from './bilt.mjs'
import { recordTermsCheck, recoveryPolicy } from './recovery.mjs'

const prefix = 'booking-v1-'
const stopped = 'Automatic booking stopped. Check the table and restaurant terms again.'
const expired = 'Bilt access ended. Reconnect and check the table again.'

// A separate, single-meal grant. Read-only availability workers can neither
// decrypt these records with their prefix nor turn a recheck into a booking.
export function automaticBooking({ read, save, remove, notify, list, enabled,
  key = process.env.MEAL_RECOVERY_KEY, policy = recoveryPolicy, verify }) {
  const { secret, seal, open } = grantBox(key,prefix)
  const revoke = mid => remove(prefix+mid)
  async function issue(m, auth, member, place, request) {
    check(secret && enabled() && member.connection, 'Automatic booking is unavailable.')
    const offer = takeOffer(member,auth.token,m,place,request)
    agreeOnTable(m,request,place,member.until)
    m.agreement.terms = [offer.seat, offer.policy, ...offer.details.terms].filter(Boolean)
    const { access_token, session, seq, version, tools, booking, lastCalls, retryAt, until } = snapshot(member)
    const grant = { mid:m.id, id:m.agreement.id, store:auth.store, token:hash(auth.token), offer,
      member:{ access_token, session, seq, version, tools:tableTools(tools), booking, lastCalls, retryAt, until } }
    await save(prefix+m.id,{ rev:0, issued:Date.now(), expires:until, box:seal(m.id,grant) })
  }

  async function run(mid) {
    const snap = await read(mid)
    const m = snap?.data, a = m?.agreement
    if (!m || m.demo || a?.mode !== 'reserve' || m.booked || m.reserving) {
      // Creation writes the grant before publishing its invitation.
      if (m || (await read(prefix+mid))?.data.issued < Date.now()-60000) await revoke(mid)
      return
    }
    let tag = snap.etag, locked = false, grant
    const authorized = async () => {
      const account = (await read(grant.store))?.data
      const row = account?.sessions.find(s => hash(s.token) === grant.token)
      return enabled() && grant.mid === mid && grant.id === a.id &&
        row?.bilt && row.until > Date.now() && row.biltConnection === grant.offer.connection &&
        row.biltTablesUntil === grant.member.until && a.until === grant.member.until &&
        a.until > Date.now() && hash(dinerKey(account,m)) === m.host && row
    }
    let reason = expired
    try {
      const record = (await read(prefix+mid))?.data
      check(record && record.expires > Date.now())
      grant = open(mid,record.box)
      const row = await authorized()
      check(row)
      if (!allConfirmed(m)) return
      reason = stopped
      check(!(row.biltRetryAt > Date.now()))
      const member = await resumeMember(grant.member)
      const place = m.places.find(p => p.id === a.pid)
      recordTermsCheck(place,await policy(place),m)
      check(await authorized())
      await reserveAgreed(member,m,grant.offer,async () => {
        // The conditional write must win against every competing RSVP,
        // host revocation, scheduled run or edit before the only submission.
        if (!locked) {
          const current = await authorized()
          check(current && !(current.biltRetryAt > Date.now()))
        }
        tag = await save(mid,m,tag)
        locked = true
        if (!m.reserving) await notify(m,true)
      },verify)
    } catch (err) {
      if (err.code === 'MEAL_CONFLICT') return
      if (!locked) {
        delete m.reserving
        delete m.agreement
        m.planIssue = reason
        await save(mid,m,tag)
        await notify(m,true)
      }
    }
    await revoke(mid)
  }
  async function tick() {
    for (const key of await list(prefix)) {
      try { await run(key.slice(prefix.length)) }
      catch { console.warn('Automatic reservation check interrupted.') }
    }
  }
  return { issue, run, tick, revoke }
}
