const gateway = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions'
const staging = 'https://staging.biltrewards.com'
let token,
  expires = 0
async function auth() {
  if (expires > Date.now()) return token
  if (!process.env.BILT_CLIENT_SECRET || !process.env.BILT_CLIENT_ID)
    throw Error('Staging credentials unavailable')
  const r = await fetch(staging + '/realms/enterprise-partner/protocol/openid-connect/token', {
    method: 'POST',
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
export async function checkout(count, orderId, back = 'http://localhost:45454/result') {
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
          integratorSkuId: 'family-style',
          title: 'Family style · Demo menu',
          lineItemType: 'PRODUCT',
          quantity: count,
          unitPriceCents: 9500,
          amountCents: 9500 * count,
          currency: 'USD',
        },
      ],
      redirectOverrides: {
        paymentSuccess: back,
        sessionCancel: back,
        sessionExpired: back,
      },
    }),
  })
  const j = await r.json()
  if (!r.ok || !j.data?.sessionId)
    throw Error('Checkout staging ' + r.status + ' ' + String(j.code || j.error?.code || ''))
  const { sessionId, launchCode } = j.data
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(sessionId)) throw Error('Invalid staging session')
  return {
    sessionId,
    // After a launch has been consumed, an idempotent replay may only return metadata.
    url: launchCode ? staging + '/checkout/' + sessionId + '#launchCode=' + encodeURIComponent(launchCode) : undefined,
  }
}
export async function sessionInfo(sid) {
  const r = await send(gateway + '/' + encodeURIComponent(sid))
  if (!r.ok) throw Error('Status unavailable')
  const { data } = await r.json()
  if (data?.sessionId !== sid) throw Error('Unexpected checkout session')
  return data
}
export async function status(sid) {
  return (await sessionInfo(sid)).status
}
export function verifySession(data, cart) {
  if (
    data.sessionId !== cart.sessionId ||
    (data.orderId != null && data.orderId !== cart.order) ||
    (data.mode != null && data.mode !== 'hosted') ||
    data.amounts?.currency !== 'USD' ||
    data.amounts?.subtotalCents !== cart.count * 9500
  )
    throw Error('Unexpected cart')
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
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(sessionId)) return 'unknown'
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
