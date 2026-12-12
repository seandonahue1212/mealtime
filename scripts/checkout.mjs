const gateway = 'https://staging.partnerapi.biltrewards.com/partner/checkout/v1/checkout-sessions'
const staging = 'https://staging.biltrewards.com'
let token,
  expires = 0
async function auth() {
  if (expires > Date.now()) return token
  const r = await fetch(staging + '/realms/enterprise-partner/protocol/openid-connect/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.BILT_CLIENT_ID,
      client_secret: process.env.BILT_CLIENT_SECRET,
    }),
  })
  if (!r.ok) throw Error('Checkout staging login ' + r.status)
  const j = await r.json()
  expires = Date.now() + (j.expires_in - 30) * 1000
  token = j.access_token
  return token
}
export async function checkout(count, orderId) {
  if (!(count >= 1 && count <= 32 && Number.isInteger(count))) throw Error('Choose a party of 1 to 32.')
  const r = await fetch(gateway, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': orderId,
      Authorization: 'Bearer ' + (await auth()),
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
        paymentSuccess: 'http://localhost:45454/result',
        sessionCancel: 'http://localhost:45454/result',
        sessionExpired: 'http://localhost:45454/result',
      },
    }),
  })
  const j = await r.json()
  if (!r.ok || !j.data?.launchCode)
    throw Error('Checkout staging ' + r.status + ' ' + String(j.code || j.error?.code || ''))
  const { sessionId, launchCode } = j.data
  return {
    sessionId,
    url: staging + '/checkout/' + sessionId + '#launchCode=' + encodeURIComponent(launchCode),
  }
}
export async function status(sid) {
  const r = await fetch(gateway + '/' + encodeURIComponent(sid), {
    headers: { Authorization: 'Bearer ' + (await auth()) },
  })
  if (!r.ok) throw Error('Status unavailable')
  return (await r.json()).data.status
}
