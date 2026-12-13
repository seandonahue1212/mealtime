import push from 'web-push'
import { retryWrite } from './recovery.mjs'
import { check, hash, id, mealTiming, match, menuAgreement, people } from './meal.mjs'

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
  const seat = m.booked ?? open[0]
  const menu = seat?.pid === 'gran' ? menuAgreement(m, seat) : { pending:false }
  const round = menu.quote?.required ?
    [m.booked?.at || 0, menu.quote.version, m.menuRound || 0].join('-') : m.booked?.at
  const pending = Object.values(m.pending).find((u) => !u.declined)
  for (const [key, u] of Object.entries(m.members)) {
    if (u.declined) continue
    const ask = requests.find((r) => r.id === u.id)
    if (u.needsReply) events.set(key, 'date-' + m.plan)
    else if (menu.pending && !menu.participants.includes(u)) events.set(key, 'menu-' + round)
    else if (m.booked) events.set(key, (menu.pending ? 'reserved-pending-' : 'booked-') + round)
    else if (ask) events.set(key, 'ask-' + ask.key + '-' + ask.from)
    else if (m.reopened && m.cancelledFor?.includes(u.id) && (key !== m.host || !open.length))
      events.set(key, 'reopened-' + m.reopened.at)
    else if (key === m.host && pending) events.set(key, 'admission-' + pending.id)
    else if (key === m.host && open.length && people(m).length > 1)
      events.set(key, 'review-' + m.plan + '-' + m.roster + '-' + open[0].pid + '-' + open[0].time)
  }
  return events
}
function lifetime(meal, key, event) {
  if (!meal || meal.rechecking?.until > Date.now()) return 0
  if (event === 'invited') return meal.reinvited?.[key] && !meal.members[key] && !meal.booked && !meal.declines?.[key] ? 3600 : 0
  if (notices(meal).get(key) !== event) return 0
  if (!meal.booked && /^(ask|review|menu)-/.test(event)) {
    const { expiresAt } = mealTiming(meal, match(meal))
    return Math.min(event.startsWith('ask-') ? 240 : 3600, Math.floor((expiresAt - Date.now()) / 1000))
  }
  return 3600
}
const retryPrefix = 'push-retry-v1-'
const retryKey = (key,mid,event) => retryPrefix + hash([key,mid,event].join(':'))
export function alerts({ read, save, queued, list, remove, durable = !!list, send = push.sendNotification, schedule = setTimeout }) {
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
  // A lease prevents simultaneous sends across instances. A successful
  // endpoint stays acknowledged even when another device needs a retry.
  async function deliver(key, mid, event, retryOnly = false) {
    const k = 'alerts-' + key
    let pending = false
    const devices = (await read(k))?.data?.devices || []
    const mutate = (fn) => queued(k, () => retryWrite(async () => {
      const snap = await read(k)
      if (!snap?.data) return
      const result = fn(snap.data)
      if (result) await save(k, snap.data, snap.etag)
      return result
    }))
    for (const device of devices) {
      const account = (await read(device.store))?.data
      if (!account?.sessions.some(s => s.token === device.session && s.until > Date.now())) continue
      const stamp = hash([mid, event, device.sub.endpoint].join(':'))
      const owner = id()
      const active = d => d.session === device.session && d.sub.endpoint === device.sub.endpoint
      const claimed = await mutate(data => {
        if (!data.devices.some(active) || data.sent?.includes(stamp) || data.sent?.includes(hash(mid + ':' + event))) return
        const queue = data.delivery ??= {}
        for (const [k, row] of Object.entries(queue)) if (row.expires <= Date.now()) delete queue[k]
        const prev = queue[stamp]
        if ((retryOnly && !prev) || prev?.attempts >= 4) return
        if (prev?.until > Date.now()) {
          if (prev.until < prev.expires) pending = true
          return
        }
        return queue[stamp] = { owner, until: Date.now() + 20000, attempts: (prev?.attempts || 0) + 1,
          expires: prev?.expires || Date.now() + 3600000 }
      })
      if (!claimed) continue
      let outcome = 'expired', retry = 0
      try {
        const { publicKey, privateKey } = await keys()
        const TTL = lifetime((await read(mid))?.data, key, event)
        if (TTL > 0) {
          await send(device.sub, JSON.stringify({ mid, question: event.startsWith('ask-') }), {
            TTL, urgency: 'high', timeout: 7000, topic: stamp.slice(0,32),
            vapidDetails: { subject: 'https://mealtime-supper.netlify.app/', publicKey, privateKey },
          })
          outcome = 'sent'
        }
      } catch (e) {
        if ([404, 410].includes(e.statusCode)) outcome = 'gone'
        else if (!e.statusCode || e.statusCode >= 500 || e.statusCode === 429) {
          outcome = 'retry'
          retry = [0, 2000, 10000, 30000][claimed.attempts] || 0
        } else outcome = 'failed'
      }
      if (retry && durable) {
        // Never queue the question, guest, subscription or session. A cold
        // worker reconstructs the exact event from the current meal.
        try { await save(retryKey(key,mid,event), {rev:0,mid,expires:claimed.expires}) }
        catch (error) { if (error.code !== 'MEAL_CONFLICT') console.warn('Dinner notification retry unavailable.') }
      }
      const saved = await mutate(data => {
        if (data.delivery?.[stamp]?.owner !== owner) return
        if (outcome === 'sent') data.sent = [...(data.sent || []).slice(-399), stamp]
        if (outcome === 'gone') data.devices = data.devices.filter(d => !active(d))
        if (outcome === 'retry' || outcome === 'failed') data.delivery[stamp].until = retry ? Date.now() + retry : claimed.expires
        else delete data.delivery[stamp]
        return true
      })
      if (saved && retry) {
        pending = true
        schedule(() => deliver(key, mid, event, true).catch(() => {}), retry)?.unref?.()
      }
    }
    return pending
  }
  async function retry(deadline = Date.now()+19000) {
    const keys = await list(retryPrefix)
    async function resume(k) {
      const marker = (await read(k))?.data
      if (!marker) return
      const {mid,expires} = marker
      const meal = expires > Date.now() && (await read(mid))?.data
      if (meal) {
        if (meal.rechecking?.until > Date.now()) return
        const events = notices(meal)
        for (const key of Object.keys(meal.reinvited || {}))
          if (!meal.members[key] && !meal.declines?.[key] && !meal.booked) events.set(key,'invited')
        for (const [key,event] of events) {
          if (retryKey(key,mid,event) !== k) continue
          if (await deliver(key,mid,event,true)) return
          break
        }
      }
      await remove(k)
    }
    async function drain() {
      while (keys.length && Date.now()+7000 < deadline) {
        try { await resume(keys.shift()) } catch { console.warn('Dinner notification retry interrupted.') }
      }
    }
    await Promise.all(Array.from({length:4},drain))
  }
  return { subscribe, deliver, retry, publicKey: async () => (await keys()).publicKey }
}
