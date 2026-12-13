import { createPublicKey, verify } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { getStore } from '@netlify/blobs'
import { cartFor } from './bilt.mjs'

const prefix = 'checkout-meal-'
const orderPattern = /^meal-[a-f0-9]{40}$/
const minute = 60000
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
  const { type, data } = JSON.parse(raw.toString())
  if (!data || !orderPattern.test(data.orderId) || typeof data.sessionId !== 'string') return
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
  return { id, order:data.orderId, sessionId:data.sessionId, status, payment, refund }
}

export function acceptCheckout(cart, event) {
  if (!cart || cart.order !== event.order || cart.events?.includes(event.id)) return false
  if ((cart.sessionId && cart.sessionId !== event.sessionId) ||
      (cart.payment && cart.payment !== event.payment) ||
      (cart.notice?.payment && cart.notice.payment !== event.payment)) throw Error('Conflicting checkout.')
  ;(cart.events ??= []).push(event.id)
  if (cart.notice?.status === 'REVERSED' || (cart.notice?.refund && !event.refund)) return true
  cart.notice = event
  cart.webhookVerified = false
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
      if (acceptCheckout(m.staging,event)) await save(m.id,m,snap.etag,'checkpoint')
      else if (m.staging.webhookVerified) return
      // A refund may arrive well after the normal polling window.
      const fresh = await read(key)
      fresh.data.nextDue = now()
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
    index.done = !delay || now()-index.at > 7 * 86400000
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
