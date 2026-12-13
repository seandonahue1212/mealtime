import push from 'web-push'
import { check, hash, match, people } from './meal.mjs'

const allowed =
  /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|(?:[\w-]+\.)?notify\.windows\.com)$/
export function subscription(value) {
  check(
    typeof value?.endpoint === 'string' && URL.canParse(value.endpoint),
    'Invalid notification service.',
  )
  const url = new URL(value.endpoint)
  check(
    url.protocol === 'https:' &&
      allowed.test(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      url.href.length < 1800,
    'Unsupported notification service.',
  )
  const { auth, p256dh } = value.keys || {}
  check(/^[\w-]{22}$/.test(auth) && /^[\w-]{87}$/.test(p256dh), 'Invalid notification keys.')
  return { endpoint: url.href, keys: { auth, p256dh } }
}
export function notices(m) {
  const events = new Map()
  if (m.reserving) return events
  const { requests, open } = match(m)
  const pending = Object.values(m.pending).find((u) => !u.declined)
  for (const [key, u] of Object.entries(m.members)) {
    if (u.declined) continue
    const ask = requests.find((r) => r.id === u.id)
    if (u.needsReply) events.set(key, 'date-' + m.plan)
    else if (m.booked) events.set(key, 'booked-' + m.booked.at)
    else if (ask) events.set(key, 'ask-' + m.plan + '-' + ask.time + '-' + ask.from)
    else if (open[0]?.pid === 'gran' && people(m).length >= 12 && !u.menu)
      events.set(key, 'menu-' + m.plan + '-' + (m.menuVersion || 0))
    else if (key === m.host && pending) events.set(key, 'admission-' + pending.id)
    else if (key === m.host && open.length && people(m).length > 1)
      events.set(key, 'review-' + m.plan + '-' + m.roster + '-' + open[0].pid + '-' + open[0].time)
  }
  return events
}
export function alerts({ read, save, queued, send = push.sendNotification }) {
  let pair
  async function keys() {
    if (pair) return pair
    return queued('push-v1', async () => {
      const existing = (await read('push-v1'))?.data
      if (existing) return (pair = existing)
      const generated = { ...push.generateVAPIDKeys(), rev: 0 }
      try {
        await save('push-v1', generated)
        return (pair = generated)
      } catch {
        return (pair = (await read('push-v1'))?.data)
      }
    })
  }
  async function subscribe(key, auth, value) {
    const k = 'alerts-' + key
    await queued(k, async () => {
      const snap = await read(k)
      const data = snap?.data || { rev: 0, devices: [] }
      const sub = value && subscription(value)
      data.devices = data.devices.filter(
        (d) => d.session !== auth.token && d.sub.endpoint !== sub?.endpoint,
      )
      if (sub) data.devices.push({ sub, store: auth.store, session: auth.token })
      data.devices = data.devices.slice(-5)
      await save(k, data, snap?.etag)
    })
  }
  async function deliver(key, mid, event) {
    const k = 'alerts-' + key
    const devices = await queued(k, async () => {
      const snap = await read(k)
      if (!snap?.data.devices?.length) return []
      const data = snap.data
      const stamp = hash(mid + ':' + event)
      if (data.sent?.includes(stamp)) return []
      data.sent = [...(data.sent || []).slice(-79), stamp]
      await save(k, data, snap.etag)
      return data.devices
    })
    for (const d of devices) {
      const account = (await read(d.store))?.data
      if (!account?.sessions.some((s) => s.token === d.session && s.until > Date.now())) continue
      if (event.startsWith('ask-')) {
        const meal = (await read(mid))?.data
        if (!meal || notices(meal).get(key) !== event) return
      }
      const { publicKey, privateKey } = await keys()
      try {
        await send(d.sub, JSON.stringify({ mid, question: event.startsWith('ask-') }), {
          TTL: event.startsWith('ask-') ? 240 : 3600,
          urgency: 'high',
          timeout: 7000,
          vapidDetails: { subject: 'https://mealtime-supper.netlify.app/', publicKey, privateKey },
        })
      } catch (e) {
        if ([404, 410].includes(e.statusCode)) await subscribe(key, { token: d.session }, null)
        else if (!e.statusCode || e.statusCode >= 500 || e.statusCode === 429) {
          await queued(k, async () => {
            const snap = await read(k)
            if (!snap) return
            snap.data.sent = snap.data.sent.filter((s) => s !== hash(mid + ':' + event))
            await save(k, snap.data, snap.etag)
          })
        }
      }
    }
  }
  return { subscribe, deliver, publicKey: async () => (await keys()).publicKey }
}
