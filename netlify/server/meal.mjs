import { randomBytes, createHash } from 'node:crypto'
export const id = () => randomBytes(20).toString('hex')
export const hash = (s) => createHash('sha256').update(String(s)).digest('hex')
export function check(ok, msg = 'Not available') {
  if (!ok) throw Error(msg)
}
const clean = (s, n = 60) =>
  String(s ?? '')
    .replace(/[\x00-\x1f]/g, ' ')
    .trim()
    .slice(0, n)
const num = (n, min = 0, max = 1439) => {
  check(Number.isInteger(n) && n >= min && n <= max, 'Check the time or number.')
  return n
}
const safeURL = (s) => {
  try {
    let u = new URL(s)
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href.slice(0, 450)
  } catch {}
  return ''
}
export const venues = [
  {
    id: 'gran',
    name: 'Gran Morsi',
    img: 10,
    address: '22 Warren St, New York',
    kind: 'Italian',
    url: 'https://www.granmorsi.com/menu',
    book: 'https://www.opentable.com/r/gran-morsi-new-york',
    lat: 40.71424,
    lon: -74.00764,
    price: 95,
    threshold: 12,
    rec: 6,
    rule: 'Family style costs $95 per person before tax and tip. Recommended at 6, required at 12.',
  },
  {
    id: 'pep',
    name: 'Pepolino',
    img: 12,
    address: '281 W Broadway, New York',
    kind: 'Tuscan',
    url: 'https://www.pepolino.com/',
    book: 'https://www.pepolino.com/',
    lat: 40.7209,
    lon: -74.005,
    rule: 'If one diner picks the prix fixe menu, the whole table must participate.',
  },
  {
    id: 'white',
    name: 'One White Street',
    img: 9,
    address: '1 White St, New York',
    kind: 'Contemporary',
    url: 'https://onewhitestreetnyc.com/faqs',
    book: 'https://onewhitestreetnyc.com',
    lat: 40.719,
    lon: -74.0067,
    threshold: 6,
    minimum: 2500,
    rule: 'For 6 or more, the food and beverage minimum is $2,500 per group.',
  },
  { id: 'pizza', name: 'Tribeca Pizza', kind: 'Pizza', img: 7, address: 'Tribeca, NYC', sample: true },
  {
    id: 'bubby',
    name: 'Bubby’s',
    kind: 'American',
    address: '120 Hudson St, New York',
    img: 11,
    lat: 40.71955,
    lon: -74.0085,
    url: 'https://www.bubbys.com/',
    book: 'https://www.bubbys.com/',
  },
]
export function venue(x, demo = false) {
  const v = venues.find((y) => x.id === y.id || clean(x.name).toLowerCase() === y.name.toLowerCase())
  if (v && (!v.sample || demo)) return { ...v }
  const name = clean(x.name)
  check(name, 'Enter a restaurant name.')
  return {
    name,
    id: id().slice(0, 14),
    img: 13,
    address: clean(x.address, 100),
    kind: clean(x.kind, 35) || 'Restaurant',
    book: safeURL(x.book),
  }
}
function reply(x) {
  const start = num(x.start),
    end = num(x.end)
  check(start <= end, 'Choose an end time after the start.')
  return {
    name: clean(x.name, 22) || 'Guest',
    start,
    end,
    flex: !!x.flex,
    budget: num(x.budget || 0, 0, 100000),
    cuisine: clean(x.cuisine, 45),
    diet: clean(x.diet, 100),
    declined: !!x.declined,
  }
}
export function create(x, key) {
  const demo = !!x.demo,
    host = hash(key)
  const m = {
    id: id(),
    host,
    demo,
    rev: 1,
    plan: 1,
    time: num(x.time),
    area: clean(x.area),
    title: clean(x.title, 40) || 'Dinner',
    date: clean(x.date, 10),
    invite: !!x.invite,
    suggest: !!x.suggest,
    style: x.style === 'photo' ? 'photo' : 'card',
    members: {},
    places: [],
    messages: [],
    invites: {},
    denied: [],
    accept: [],
    votes: {},
    pending: {},
    seen: Date.now(),
  }
  check(
    m.area && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && !isNaN(Date.parse(m.date)),
    'Add a valid date and neighborhood.',
  )
  m.members[host] = { ...reply(x), id: id(), declined: false }
  for (const p of x.places.slice(0, 20)) {
    let v = venue(p, demo)
    if (!m.places.some((a) => a.id === v.id)) m.places.push(v)
  }
  check(m.places.length, 'Pick at least one restaurant.')
  if (demo) {
    Object.assign(m.members[host], { name: 'Mia', pic: 0, start: 1050, end: 1230 })
    for (let i = 1; i < 5; i++)
      m.members[id()] = {
        id: id(),
        name: ['Mia', 'Theo', 'June', 'Alex', 'Zoe'][i],
        pic: i,
        start: 1080,
        end: 1200,
      }
  }
  return m
}
export const people = (m) => Object.values(m.members).filter((a) => !a.declined)
const slotKey = (m, p, t) => [m.plan, p.id, t].join(':')
function slots(m, p) {
  const n = people(m).length
  if (p.checked && p.count === n && Date.now() - p.checked < 15 * 60000) return p.times
  if (m.demo)
    return p.id === 'pizza' ? [] : p.id === 'white' && n >= 6 ? [] : [m.time + (n > 5 ? 15 : 0)]
  return null
}
export function match(m) {
  const group = people(m),
    open = [],
    asks = [],
    statuses = {}
  for (const p of m.places) {
    const times = slots(m, p)
    const conflict = group.some(
      (u) => u.budget && p.threshold <= group.length && (p.price || p.minimum / group.length) > u.budget,
    )
    statuses[p.id] = conflict
      ? 'review'
      : times === null
        ? 'unknown'
        : times.length
          ? 'conflict'
          : 'sold'
    if (conflict || !times) continue
    for (const t of times) {
      const k = slotKey(m, p, t),
        out = group.filter((u) => t < u.start || t > u.end)
      const denied = m.denied.some((a) => a.time === t && out.some((u) => u.id === a.id))
      if (denied) continue
      const missing = out.filter(
        (u) => !m.accept.some((a) => a.time === t && a.id === u.id && a.plan === m.plan),
      )
      const pref = group.reduce(
        (s, u) =>
          s +
          (m.votes[u.id]?.[p.id] || 0) +
          (u.cuisine && p.kind.toLowerCase().includes(u.cuisine.toLowerCase()) ? 1 : 0),
        0,
      )
      if (!missing.length) {
        open.push({ pid: p.id, time: t, pref })
        statuses[p.id] = 'fit'
      } else if (missing.length === 1 && missing[0].flex) {
        const u = missing[0],
          from = t < u.start ? u.start : u.end
        if (Math.abs(t - from) <= 30)
          asks.push({ id: u.id, time: t, pid: p.id, from, delta: Math.abs(t - from), key: k })
      }
    }
  }
  const rank = (a, b) => Math.abs(a.time - m.time) - Math.abs(b.time - m.time) || b.pref - a.pref
  open.sort(rank)
  asks.sort((a, b) => a.delta - b.delta)
  return { open, ask: !open.length ? (asks[0] ?? null) : null, statuses }
}
export const member = (m, key) => m.members[hash(key)]
export function getView(m, key, code) {
  const u = member(m, key),
    host = hash(key) === m.host
  const ticket = m.invites[hash(code)]
  const { id: mid, title, area, date, time, invite, suggest, style, demo, rev, booked } = m
  const guests = people(m).map(({ name, pic, id }) => ({ name, pic, id }))
  const meta = {
    id: mid,
    title,
    area,
    date,
    time,
    invite,
    suggest,
    style,
    demo,
    rev,
    booked,
    guests,
    organizer: m.members[m.host].name,
  }
  if (!u) {
    if (m.rejected?.[hash(key)] || (booked && m.pending[hash(key)]))
      return { id: mid, closed: true, rev }
    if (m.pending[hash(key)]) return { id: mid, pending: true, rev, title }
    check(
      ticket && (!ticket.byGuest || invite) && !booked,
      'This invitation is closed. Ask the host for a fresh link.',
    )
    return { ...meta, invited: true, places: m.places.map(({ name, id, img }) => ({ name, id, img })) }
  }
  const { open, ask, statuses } = match(m)
  return {
    ...meta,
    host,
    me: u,
    places: m.places.map(({ times, ...v }) => ({ ...v, times: slots(m, v) })),
    messages: m.messages,
    open: open.map(({ pid, time, pref }) => ({
      pid,
      time,
      ...(host ? { pref: pref === open[0].pref ? 1 : 0 } : {}),
    })),
    statuses,
    ask: ask?.id === u.id ? ask : null,
    waiting: !!ask,
    requests: host ? Object.values(m.pending).map(({ name, id }) => ({ name, id })) : [],
    votes: m.votes[u.id] || {},
    menuAgree: people(m).filter((g) => g.menu).length,
  }
}
export function mutate(m, key, x) {
  const me = hash(key),
    host = m.host === me,
    u = m.members[me],
    a = x.action
  if (a === 'join' && !u) {
    const t = m.invites[hash(x.code)]
    check(!m.rejected?.[me] && t && !m.booked && (!t.byGuest || m.invite), 'Invitation closed.')
    check(Object.keys(m.members).length + Object.keys(m.pending).length < 32, 'This group is full.')
    const guest = { ...reply(x), id: id(), pic: m.demo ? 5 : undefined }
    if (!m.invite) m.pending[me] = guest
    else m.members[me] = guest
  } else {
    check(u, 'Please join this meal first.')
    if (m.booked)
      check(['message', 'menu', 'checkout'].includes(a), 'This meal has already been confirmed.')
    if (['settings', 'permit', 'remove', 'slots', 'confirm', 'checkout', 'edit'].includes(a))
      check(host, 'Host only.')
    const p = m.places.find((z) => z.id === x.pid)
    switch (a) {
      case 'link': {
        check(host || m.invite, 'Only the host can invite.')
        check(Object.keys(m.invites).length < 250, 'Too many active links.')
        const code = id()
        m.invites[hash(code)] = { byGuest: !host }
        return { code }
      }
      case 'permit': {
        const entry = Object.entries(m.pending).find(([, v]) => v.id === x.uid)
        check(entry)
        if (x.ok) m.members[entry[0]] = entry[1]
        else (m.rejected ??= {})[entry[0]] = true
        delete m.pending[entry[0]]
        break
      }
      case 'settings':
        m.invite = !!x.invite
        m.suggest = !!x.suggest
        m.style = x.style === 'photo' ? 'photo' : 'card'
        if (!m.invite) for (const [k, v] of Object.entries(m.invites)) if (v.byGuest) delete m.invites[k]
        return
      case 'edit':
        check(
          clean(x.area) &&
            clean(x.title) &&
            /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
            !isNaN(Date.parse(x.date)),
        )
        if (m.time !== x.time) {
          u.start = Math.max(0, x.time - 60)
          u.end = Math.min(1439, x.time + 60)
        }
        Object.assign(m, {
          time: num(x.time),
          date: x.date,
          title: clean(x.title, 40),
          area: clean(x.area),
        })
        m.places.forEach((v) => delete v.checked)
        m.denied = []
        break
      case 'reply':
        Object.assign(u, reply(x))
        if (host) u.declined = false
        m.denied = m.denied.filter((v) => v.id !== u.id)
        break
      case 'add': {
        check(host || m.suggest, 'Suggestions are closed.')
        check(m.places.length < 20)
        const v = venue(x.place, m.demo)
        check(
          !m.places.some((z) => z.name.toLowerCase() === v.name.toLowerCase()),
          'Already on the shortlist.',
        )
        m.places.push({ ...v, by: u.name })
        break
      }
      case 'remove':
        check(p && m.places.length > 1 && !m.demo, 'Keep at least one restaurant.')
        m.places = m.places.filter((v) => v.id !== p.id)
        for (const votes of Object.values(m.votes)) delete votes[p.id]
        break
      case 'slots':
        check(
          p && x.count === people(m).length && x.date === m.date,
          'Guest count or date changed. Check again.',
        )
        Object.assign(p, {
          times: [...new Set(x.times.slice(0, 35).map((n) => num(n)))],
          checked: Date.now(),
          count: x.count,
          source: 'Host',
        })
        break
      case 'respond': {
        const { ask } = match(m)
        check(
          ask && ask.key === x.keyReply && ask.id === u.id,
          'That proposal has changed. Review the latest options.',
        )
        m[x.yes ? 'accept' : 'denied'].push({ time: ask.time, id: u.id, plan: m.plan })
        return
      }
      case 'vote':
        check(p)
        ;(m.votes[u.id] ??= {})[p.id] = num(x.vote, -1, 1)
        return
      case 'message':
        check(clean(x.text, 420))
        m.messages.push({
          from: u.name,
          pic: u.pic,
          uid: u.id,
          text: clean(x.text, 420),
          at: Date.now(),
        })
        m.messages = m.messages.slice(-100)
        return
      case 'menu':
        u.menu = !!x.ok
        return
      case 'confirm': {
        check(
          p &&
            m.rev === x.rev &&
            x.count === people(m).length &&
            match(m).open.some((y) => y.pid === x.pid && y.time === x.time),
          'The group or table changed. Please recheck it.',
        )
        check(x.confirmed === true, 'Confirm the booking first.')
        m.booked = { pid: p.id, time: x.time, count: x.count, at: Date.now() }
        return
      }
      default:
        throw Error('Unknown action.')
    }
  }
  m.plan++
  m.accept = []
}
