import { createHash, createPublicKey, verify } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { getStore } from '@netlify/blobs'
import { cartFor } from './bilt.mjs'
import { checkoutMetadata, familyPackage } from './checkout.mjs'

const prefix = 'checkout-meal-'
const orderPattern = /^meal-[a-f0-9]{40}$/
const minute = 60000
const metadataDigest = value => createHash('sha256').update(JSON.stringify(
  ['package','service','quoteVersion','quantity','subtotalCents','currency'].map(key => value?.[key]),
)).digest('hex')

// Allocation is a funding split, not a subtotal. Never equate the card
// component alone with the order or assign an exchange rate to Bilt points.
function allocationTotal(allocation) {
  if (allocation == null) return
  const credits = allocation.credits ?? []
  if (!Array.isArray(credits)) return null
  const amounts = [allocation.amountCents ?? 0, allocation.merchantSettledCents ?? 0,
    allocation.biltCashCents ?? 0, ...credits.map(c => c?.amountCents)]
  if (!amounts.every(n => Number.isSafeInteger(n) && n >= 0)) return null
  if (allocation.pointsAmount != null && allocation.pointsAmount !== 0) return
  return amounts.reduce((sum,n) => sum+n,0)
}
function conflict() {
  throw Object.assign(Error('Conflicting checkout.'),{code:'CHECKOUT_CONFLICT'})
}
// Standard Webhooks v1a signs the original bytes. The delivery timestamp is
// distinct from the event time, which may be much older during retries.
export function signedCheckout(headers, raw, publicKey, now = Date.now()) {
  const id = headers['webhook-id'], time = headers['webhook-timestamp']
  if (!/^msg_[a-f0-9]{64}$/i.test(id) || !/^\d+$/.test(time) ||
      Math.abs(now - Number(time) * 1000) > 5 * minute || !publicKey?.startsWith('whpk_')) return
  const bytes = Buffer.from(publicKey.slice(5),'base64')
  if (bytes.length !== 32) return
  const key = createPublicKey({ format:'jwk', key:{kty:'OKP',crv:'Ed25519',x:bytes.toString('base64url')} })
  const signed = Buffer.concat([Buffer.from(id + '.' + time + '.'),raw])
  if (!(headers['webhook-signature'] || '').split(/\s+/).some(signature =>
    signature.startsWith('v1a,') && verify(null,signed,key,Buffer.from(signature.slice(4),'base64')))) return
  const { type, data, timestamp } = JSON.parse(raw.toString())
  if (typeof data?.orderId !== 'string' || !orderPattern.test(data.orderId) ||
      typeof data.sessionId !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(data.sessionId) ||
      (timestamp != null && !Number.isFinite(Date.parse(timestamp)))) return
  const refund = type === 'checkout.session.refunded' && data.refund?.status === 'SUCCEEDED' &&
    ['PARTIAL','FULL'].includes(data.refund.scope) ? data.refund.scope : undefined
  const status = refund ? (refund === 'FULL' ? 'REVERSED' : 'COMPLETED') : {
    'checkout.session.completed':'COMPLETED',
    'checkout.session.cancelled':'CANCELLED',
    'checkout.session.expired':'EXPIRED',
  }[type]
  if (!status || status !== data.status) return
  const payment = data.checkoutPaymentId
  if (['COMPLETED','REVERSED'].includes(status) && !(typeof payment === 'string' && payment.trim())) return
  if (data.integratorCustomerId != null && data.integratorCustomerId !== 'mealtime_guest') return
  const allocated = allocationTotal(data.allocation)
  if (allocated === null || (data.amounts?.currency != null && data.amounts.currency !== familyPackage.currency)) return
  return { id, order:data.orderId, sessionId:data.sessionId, status, payment, refund,
    at:timestamp ? Date.parse(timestamp) : undefined, metadata:metadataDigest(data.metadata),
    allocated, subtotal:data.amounts?.subtotalCents }

}

export function acceptCheckout(cart, event) {
  if (!cart || cart.order !== event.order || cart.events?.includes(event.id)) return false
  const expected = cart.count * familyPackage.unitPriceCents
  const prior = cart.notice
  if ((cart.sessionId && cart.sessionId !== event.sessionId) ||
      (prior && prior.sessionId !== event.sessionId) ||
      (cart.payment && cart.payment !== event.payment) ||
      (prior?.payment && prior.payment !== event.payment) ||
      (event.allocated != null && event.allocated !== expected) ||
      (event.subtotal != null && event.subtotal !== expected) ||
      (cart.item?.quantity != null && metadataDigest(checkoutMetadata(cart.item)) !== event.metadata))
    conflict()
  // Previous completion or refund evidence cannot be undone by a retry with
  // a different delivery ID, a late partial refund or an older completion.
  if ((cart.status === 'REVERSED' && event.status !== 'REVERSED') ||
      prior?.status === 'REVERSED' || (prior?.refund && !event.refund) ||
      (prior && prior.status === event.status && prior.refund === event.refund)) return false
  if (prior && !event.refund && prior.status !== event.status) conflict()
  if (event.refund && prior && !['COMPLETED','REVERSED'].includes(prior.status)) conflict()
  ;(cart.events ??= []).push(event.id)
  cart.notice = event
  cart.webhookVerified = false
  cart.pendingProof = 'session'
  cart.status = 'PROCESSING'
  return true
}

// The order index is durable before the first POST. Only server reads run in
// the background. An uncertain order must never trigger another checkout.
export function checkoutRecovery({cloud, read, save, notify, queued, provider, now = Date.now}) {
  const due = new Map()
  async function track(m) {
    const key = prefix + m.staging.order
    if (due.has(key)) return
    const snap = await read(key)
    if (!snap) await save(key,{mid:m.id,order:m.staging.order,at:now(),nextDue:now()+minute,rev:0})
    due.set(key,snap?.data.done ? Infinity : snap?.data.nextDue ?? now() + minute)
  }
  async function discover() {
    const keys = cloud ? (await getStore({name:'meals',consistency:'strong'}).list({prefix})).blobs.map(b=>b.key)
      : await readdir('.data').catch(() => [])
    const pending = keys.filter(key => key.startsWith(prefix) && orderPattern.test(key.slice(prefix.length)))
    // Load deadlines before limiting the batch. Closed orders must never crowd
    // out newer ones on a cold scheduled invocation.
    for (let i = 0; i < pending.length; i += 10) {
      await Promise.all(pending.slice(i,i+10).map(async key => {
        const index = (await read(key))?.data
        if (index) due.set(key,index.done ? Infinity : Math.max(index.nextDue || 0,index.leaseUntil || 0))
      }))
    }
  }
  async function receive(event) {
    const key = prefix + event.order
    const index = await read(key)
    if (!index) return
    await queued(index.data.mid, async () => {
      const snap = await read(index.data.mid), m = snap?.data
      if (!m || m.staging?.order !== event.order) return
      if (acceptCheckout(m.staging,event)) {
        await save(m.id,m,snap.etag,'checkpoint')
        notify(m,false)
      } else if (m.staging.notice?.id !== event.id || m.staging.webhookVerified) return
      // A refund may arrive well after the normal polling window.
      const fresh = await read(key)
      if (fresh.data.lastEvent === event.id) return
      fresh.data.lastEvent = event.id
      fresh.data.nextDue = now()
      fresh.data.eventAt = now()
      fresh.data.done = false
      await save(key,fresh.data,fresh.etag)
      due.set(key,now())
    })
  }
  async function reconcile(index) {
    return queued(index.mid, async () => {
      const snap = await read(index.mid), m = snap?.data
      if (!m || m.staging?.order !== index.order) return
      const {status} = await cartFor(m,{action:'biltStatus'},async () => {
        snap.etag = await save(m.id,m,snap.etag,'checkpoint')
        notify(m,false)
      },provider)
      if (status === 'COMPLETED') return now() - index.at < 7 * 86400000 ? 30 * minute : undefined
      if (['EXPIRED','REVERSED','CANCELLED','FAILED'].includes(status)) return
      if (status === 'STARTING' && now() - index.at > 60 * minute) return
      return now() - index.at > 60 * minute ? 15 * minute : minute
    })
  }
  async function claim(key) {
    const snap = await read(key), index = snap?.data
    if (!index || index.done) return Infinity
    const next = Math.max(index.nextDue || 0,index.leaseUntil || 0)
    if (next > now()) return next
    index.leaseUntil = now() + 2 * minute
    const tag = await save(key,index,snap.etag)
    const delay = await reconcile(index).catch(() => 2 * minute)
    index.leaseUntil = 0
    index.done = !delay || now() - (index.eventAt ?? index.at) > 7 * 86400000
    index.nextDue = index.done ? null : now() + delay
    // A competing event supersedes this lease's deadline via the index ETag.
    await save(key,index,tag)
    return index.nextDue ?? Infinity
  }
  let running = false
  async function tick() {
    if (running) return
    running = true
    try {
      const keys = [...due].filter(([,at]) => at <= now()).sort((a,b)=>a[1]-b[1]).slice(0,3)
      await Promise.all(keys.map(([key]) => queued(key,async () => {
        due.set(key,await claim(key).catch(() => now() + minute))
      })))
    } finally { running = false }
  }
  function start() {
    const resume = () => discover().then(tick).catch(() => {})
    resume()
    setInterval(resume, 5 * minute).unref()
    setInterval(tick, 10000).unref()
  }
  return { start, track, receive, tick, discover }
}
