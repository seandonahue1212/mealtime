const gateway = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions'
const staging = 'https://staging.biltrewards.com'
const sessionIdPattern = /^[a-zA-Z0-9_-]{8,128}$/
let token,
  expires = 0
async function auth() {
  if (expires > Date.now()) return token
  if (!process.env.BILT_CLIENT_SECRET || !process.env.BILT_CLIENT_ID)
    throw Error('Staging credentials unavailable')
  const r = await fetch(staging + '/realms/enterprise-partner/protocol/openid-connect/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.BILT_CLIENT_ID,
      client_secret: process.env.BILT_CLIENT_SECRET,
    }),
  })
  if (!r.ok) throw Error('Checkout staging login ' + r.status)
  const j = await r.json()
  if (!j.access_token) throw Error('No checkout token')
  expires = Date.now() + (j.expires_in - 30) * 1000
  token = j.access_token
  return token
}
// Retry only idempotent staging requests, never a reservation.
async function send(url, init = {}) {
  for (let i = 0; i < 2; i++) {
    const bearer = await auth()
    const response = await fetch(url, {
      ...init, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { ...init.headers, Authorization: 'Bearer ' + bearer },
    })
    if (i || response.status !== 401) return response
    await response.body?.cancel()
    if (token === bearer) expires = 0
  }
}
export const familyPackage = Object.freeze({
  integratorSkuId: 'gran-morsi-family-style-v1', title:'Gran Morsi · Family style · Test menu',
  unitPriceCents:9500, currency:'USD', lineItemType:'PRODUCT',
})
// Bilt echoes partner metadata on signed deliveries, but not on session
// reads. Keep legacy replays byte-compatible with the original order.
export function checkoutMetadata(item) {
  return {
    package:item.sku, service:item.service, quoteVersion:item.quoteVersion,
    ...(item.quantity != null && { quantity:String(item.quantity),
      subtotalCents:String(item.quantity * item.unitPriceCents), currency:item.currency }),
  }
}
export async function checkout(count, orderId, back = 'http://localhost:45454/result', item) {
  if (!(count >= 1 && count <= 32 && Number.isInteger(count))) throw Error('Choose a party of 1 to 32.')
  const r = await send(gateway, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': orderId,
    },
    body: JSON.stringify({
      integratorCustomerId: 'mealtime_guest',
      orderId,
      lineItems: [
        {
          ...(item ? familyPackage : { ...familyPackage, integratorSkuId:'family-style', title:'Family style · Demo menu' }),
          quantity: count,
          amountCents: familyPackage.unitPriceCents * count,
        },
      ],
      ...(item && {metadata:checkoutMetadata(item)}),
      redirectOverrides: {
        paymentSuccess: back,
        sessionCancel: back,
        sessionExpired: back,
      },
    }),
  })
  if (!r.ok) throw Error('Checkout staging ' + r.status)
  const j = await r.json()
  validateHosted(j.data)
  const { sessionId, launchCode } = j.data
  verifySession(j.data, { sessionId, count, order: orderId })
  return {
    sessionId,
    // After a launch has been consumed, an idempotent replay may only return metadata.
    url: launchCode ? staging + '/checkout/' + sessionId + '#launchCode=' + encodeURIComponent(launchCode) : undefined,
  }
}
// Bilt's hosted projection always echoes the partner order. Browser redirect
// parameters can refer to a different (internal) order and are never used.
function validateHosted(data) {
  if (typeof data?.sessionId !== 'string' || !sessionIdPattern.test(data.sessionId) ||
      data.mode !== 'hosted' || typeof data.orderId !== 'string' || !data.orderId ||
      !Number.isFinite(Date.parse(data.expiresAt))) throw Error('Invalid staging session')
}
export async function sessionInfo(sid) {
  const r = await send(gateway + '/' + encodeURIComponent(sid))
  if (!r.ok) throw Error('Status unavailable')
  const { data } = await r.json()
  validateHosted(data)
  if (data.sessionId !== sid) throw Error('Unexpected checkout session')
  return data
}
// A timeout may lose the session ID after Bilt creates the cart. A read-only
// refresh can still find it without minting another one-time launch code.
export async function sessionForOrder(cart) {
  const r = await send(gateway + '?' + new URLSearchParams({ orderId: cart.order }))
  if (!r.ok) throw Error('Order status unavailable')
  const { data } = await r.json()
  if (data?.orderId !== cart.order || !Array.isArray(data.sessions) || data.sessions.length > 1)
    throw Error('Unexpected checkout sessions')
  if (!data.sessions.length) return
  const row = data.sessions[0]
  validateHosted(row)
  verifySession(row, { ...cart, sessionId: row.sessionId })
  return row.sessionId
}
export async function status(sid) {
  return (await sessionInfo(sid)).status
}
export function verifySession(data, cart) {
  if (
    data.sessionId !== cart.sessionId ||
    (data.orderId != null && data.orderId !== cart.order) ||
    (data.mode != null && data.mode !== 'hosted') ||
    data.amounts?.currency !== familyPackage.currency ||
    data.amounts?.subtotalCents !== cart.count * familyPackage.unitPriceCents ||
    (cart.item?.quantity != null && (cart.item.quantity !== cart.count ||
      cart.item.currency !== data.amounts.currency || cart.item.unitPriceCents !== familyPackage.unitPriceCents ||
      cart.item.sku !== familyPackage.integratorSkuId))
  )
    throw Error('Unexpected cart')
  if (data.status === 'REVERSED' && cart.payment && data.checkoutPaymentId && cart.payment !== data.checkoutPaymentId)
    throw Error('Unexpected reversal')
  if (cart.status === 'REVERSED' && data.status !== 'REVERSED') throw Error('Verify reversal with Bilt.')
  if (['COMPLETED', 'CAPTURED'].includes(data.status) && data.paymentStatus != null &&
      !['PAID','CAPTURED'].includes(data.paymentStatus))
    return data.paymentStatus === 'AUTHORIZED' ? 'AUTHORIZED' : 'PROCESSING'
  if (['COMPLETED', 'CAPTURED'].includes(data.status))
    return typeof data.checkoutPaymentId === 'string' && data.checkoutPaymentId.trim()
      ? 'COMPLETED'
      : 'PROCESSING'
  if (!['OPEN', 'PROCESSING', 'REVERSED', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(data.status))
    throw Error('Unknown status')
  return data.status
}

// Check only the hosted HTML shell. Never send a launch code or partner token.
export async function hostedAccess(sessionId, request = fetch) {
  if (typeof sessionId !== 'string' || !sessionIdPattern.test(sessionId)) return 'unknown'
  try {
    const r = await request(staging + '/checkout/' + sessionId, {
      redirect: 'manual', signal: AbortSignal.timeout(4500), headers: { Accept: 'text/html' },
    })
    if (r.status === 401 || r.status === 403) {
      await r.body?.cancel()
      return 'protected'
    }
    if (!r.ok || !r.headers.get('content-type')?.includes('text/html')) {
      await r.body?.cancel()
      return 'unknown'
    }
    const html = await r.text()
    if (/protected page/i.test(html)) return 'protected'
    return /<html[\s>]/i.test(html) ? 'available' : 'unknown'
  } catch {
    return 'unknown'
  }
}
