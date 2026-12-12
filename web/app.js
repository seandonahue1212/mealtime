import { tied, rank } from './rank.js'
import icons from './icons.js'

const $ = (q) => document.querySelector(q),
  app = $('#app'),
  storage = localStorage
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('')
const get = (k, d) => JSON.parse(storage.getItem(k) || 'null') ?? d,
  set = (k, v) => storage.setItem(k, JSON.stringify(v))
let lastReview
const homeKey = get('identity', uid())
set('identity', homeKey)
let key = homeKey,
  mid = '',
  code = '',
  m,
  screen = 'home',
  catalog = [],
  draft,
  selected,
  focused,
  link,
  guestKey,
  websocket,
  rule,
  returnTo,
  loading = false,
  retry,
  snack,
  day = '',
  viewVote = 0,
  proposal = '',
  pickedTime,
  decline = false
const e = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const ic = (i, d = 21, c = 'currentColor') =>
  (icons[i] || icons.Info).replaceAll('"21"', `"${d}"`).replace('currentColor', c)
const word = '<span class=word>mealtime</span>',
  sp = '<div class=sp></div>'
const ava = (g, d = 34) =>
  g.pic != null
    ? `<img class=ava src="p${g.pic}.jpg" alt="" ${d ? `style="width:${d}px;height:${d}px"` : ''}>`
    : `<div class="ava fallback" ${d ? `style="width:${d}px;height:${d}px"` : ''}>${e(g.name.slice(0, 1))}</div>`
const faces = (g = m.guests, d = 33) =>
  `<div class=faces>${g
    .slice(0, 6)
    .map((a) => ava(a, d))
    .join('')}${g.length > 6 ? ' +' + (g.length - 6) : ''}</div>`
const when = (v, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Date(v + 'T12:00').toLocaleDateString('en-US', opts)
const iso = (d) =>
  [d.getFullYear(), ('0' + (d.getMonth() + 1)).slice(-2), ('0' + d.getDate()).slice(-2)].join('-')
const today = () => iso(new Date()),
  nextDay = (n = 1, base = today()) => {
    let d = new Date(base + 'T12:00')
    d.setDate(d.getDate() + n)
    return iso(d)
  }
const fmt = (t) =>
  `${Math.floor(t / 60) % 12 || 12}:${('0' + (t % 60)).slice(-2)} ${t >= 720 ? 'PM' : 'AM'}`
const hm = (t) => [Math.floor(t / 60), t % 60].map((v) => ('0' + v).slice(-2)).join(':')
const mins = (s) => +s.split(':')[0] * 60 + +s.split(':')[1]

const b = (a, s, c = 'btn', attrs = '') =>
  `<button type="button" class="${c}" data-a="${e(a)}" ${attrs}>${s}</button>`
const names = {
  home: 'My meals',
  settings: 'Host settings',
  table: 'Back to table',
  options: 'Meal details',
  share: 'Share invitation',
  add: 'Add a place',
  preview: 'Preview invitation',
  invitation: 'Invitation',
  chat: 'Group chat',
  undo: 'Undo last vote',
  review: 'Review table',
  receipt: 'Menu estimate',
  create: 'New meal',
  vote: 'Back to votes',
  map: 'Back to map',
  ask: 'Time request',
  check: 'Check tables',
}
const ball = (a, i, l) =>
  b(a, ic(i), 'ball', `aria-label="${e(l || names[a] || (i === 'X' ? 'Close' : 'Back'))}"`)
const bar = (back = 'table', title = word, action = 'share', icon = 'Share', left = 'ChevronLeft') =>
  `<div class=top>${ball(back, left, left === 'X' ? 'Close' : undefined)}<div class=bar-title>${title}</div>${action ? ball(action, icon) : '<div></div>'}</div>`
const foot = (s) => `<div class=foot>${s}</div>`
const place = (p, a, sub = p.kind, last = ic('ChevronRight', 18, '#999')) =>
  b(
    a,
    `<img src=p${p.img || 13}.jpg alt=""><div class=short><div class=name>${e(p.name)}</div><div class=sm>${e(sub)}</div></div>${last}`,
    'place',
  )
const toggle = (n, t, v) =>
  `<label class="between toggle">${t}<input type=checkbox name="${n}" ${v ? 'checked' : ''}></label>`
const input = (n, t, val = '', type = 'text', rest = '') =>
  `<label>${t}<input name="${n}" type="${type}" value="${e(val)}" ${rest}></label>`
const field = (i, t, v) =>
  `<div class="between line"><span class=row>${ic(i, 18)}${t}</span><b>${e(v)}</b></div>`
const linkout = (href, label) =>
  `<a class=link target=_blank rel="noopener noreferrer" href="${e(href)}">${label} ${ic('ArrowUpRight', 16)}</a>`
function toast(s) {
  $('#toast').textContent = s
  clearTimeout(snack)
  snack = setTimeout(() => ($('#toast').textContent = ''), 3800)
}
const modalPages = [
  'rsvp',
  'edit',
  'settings',
  'add',
  'login',
  'slots',
  'review',
  'receipt',
  'share',
  'confirm',
  'create',
]

function draw(html, css = '') {
  const demo = !!m?.demo && !['home', 'create'].includes(screen)
  const pageName = m?.booked && screen === 'table' ? 'done' : screen
  const previous = app.firstElementChild?.dataset.screen
  const roleSwitch = m?.host ? 'Guest view' : key === guestKey ? 'Host view' : ''
  app.innerHTML = `<section data-screen="${pageName}" style="${css}">${demo ? `<div class=ribbon><span>Demo · Sample tables</span>${roleSwitch ? b('swap', roleSwitch + ic('RefreshCw', 13), 'swap') : ''}</div>` : ''}${html}</section>`
  if (previous !== pageName) {
    const target = app.querySelector('h1') || app.querySelector('.bar-title') || app.firstElementChild
    target.tabIndex = -1
    target.focus({ preventScroll: true })
    const title =
      app.querySelector('h1')?.textContent?.trim() ||
      app.querySelector('.bar-title')?.textContent?.trim()
    document.title = title && title.toLowerCase() !== 'mealtime' ? title + ' · Mealtime' : 'Mealtime'
  }
}
function feedback(type = 'selection') {
  window.webkit?.messageHandlers?.feedback?.postMessage(type)
}
function saveMeal() {
  if (!m.me || key !== homeKey) return
  let list = get('meals', []).filter((v) => v.id !== mid)
  list.push({
    id: mid,
    title: m.title,
    area: m.area,
    date: m.date,
    time: m.booked?.time ?? m.open?.[0]?.time ?? m.time,
    done: !!m.booked,
    guests: m.guests,
    demo: m.demo,
    host: m.host,
    address: m.booked && m.places.find((p) => p.id === m.booked.pid)?.name,
    waiting: m.waiting,
    ask: m.ask?.time,
    declined: m.me.declined,
  })
  set('meals', list.slice(-60))
}
async function api(action, params = {}) {
  const r = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...params, action, key, mid, code }),
    signal: AbortSignal.timeout(24000),
  })
  const v = await r.json()
  if (v.error) throw Error(v.error)
  return v
}
async function change(a, x = {}) {
  const next = await api(a, x)
  if (a === 'create') mid = next.id
  m = next
  if (a === 'vote' || a === 'reply' || a === 'slots') selected = null
  saveMeal()
  if (a === 'confirm' || (a === 'join' && !x.declined && !next.pending) || (a === 'respond' && x.yes))
    feedback('success')
  else if (a === 'vote' || a === 'respond') feedback()
  return next
}
function disconnect() {
  clearTimeout(retry)
  if (websocket) {
    websocket.onclose = null
    websocket.close()
    websocket = null
  }
}
function connect() {
  disconnect()
  if (!mid) return
  const s = new WebSocket(location.origin.replace(/^http/, 'ws') + '/live')
  websocket = s
  s.onopen = () => s.send(JSON.stringify({ mid, key, code }))
  s.onmessage = (event) => {
    if (JSON.parse(event.data).revision > m.rev) refresh()
  }
  s.onclose = () => {
    retry = setTimeout(connect, 4000)
  }
}
async function refresh() {
  if (!mid || !m || loading || document.hidden) return
  const last = m,
    token = key
  try {
    const v = await api('read')
    if (last !== m || token !== key || !v.rev || v.rev <= m.rev) return
    m = v
    saveMeal()
    if (v.closed) return go('closed')
    if (screen === 'pending' && v.me) {
      history.replaceState(null, '', '#meal/' + mid)
      return go(v.ask ? 'ask' : 'table')
    }
    if (v.booked && !last.booked && v.me) return go('table')
    if (screen === 'review' && v.rev !== last.rev) {
      toast('The meal changed. Review the table again.')
      return go('table')
    }
    if (screen === 'slots' && (v.guests.length !== last.guests.length || v.date !== last.date)) {
      toast('The meal changed. Recheck the table.')
      return go('table')
    }
    if (screen === 'detail' && !v.places?.some((p) => p.id === focused)) return go('table')
    if (m.host && v.open.length && last.open?.[0]?.pid !== v.open[0].pid) selected = null
    if (!last.ask && m.ask && screen === 'table') return go('ask')
    if (screen === 'ask' && !m.ask) return go('table')
    if (!modalPages.includes(screen) && !document.activeElement?.matches('input,textarea')) {
      let y = scrollY
      render()
      scrollTo(0, y)
    }
  } catch {}
}
setInterval(refresh, 14000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refresh()
    if (websocket?.readyState > 1) connect()
  }
})
function go(s) {
  screen = s
  render()
  window.scrollTo(0, 0)
}
function nav() {
  location.hash = mid ? 'meal/' + mid : ''
}
function home() {
  disconnect()
  key = homeKey
  mid = code = ''
  m = null
  history.replaceState(null, '', location.pathname)
  go('home')
}
async function openMeal(i, c = '', k = homeKey) {
  disconnect()
  mid = i
  code = c
  key = k
  rule = null
  selected = null
  link = ''
  m = await api('read')
  saveMeal()
  connect()
  if (m.me && key === homeKey) history.replaceState(null, '', '#meal/' + mid)
  go(m.closed ? 'closed' : m.invited ? 'invitation' : m.pending ? 'pending' : m.ask ? 'ask' : 'table')
}

function homePage() {
  const list = get('meals', []).sort((a, b) => a.date.localeCompare(b.date) || a.time - b.time)
  day = day || list.find((t) => t.date >= today())?.date || today()
  const start = nextDay(-((new Date(day + 'T12:00').getDay() + 6) % 7), day)
  const dateName = (d) => when(d, { weekday: 'long', month: 'short', day: 'numeric' })
  const rows = (arr) =>
    arr
      .map((x) => {
        const [h, ampm] = fmt(x.time).split(' ')
        const status = x.declined
          ? 'Declined'
          : x.done
            ? 'Confirmed'
            : x.ask
              ? 'Reply about ' + fmt(x.ask)
              : x.waiting
                ? 'Checking times'
                : x.guests.length + ' going'
        return b(
          'open:' + x.id,
          `<time><b>${h}</b><span>${ampm}</span></time>
      <div class=short><div class=name>${e(x.title)}</div><div class=sm>${e(x.address || x.area)}${x.demo ? ' · Demo' : ''}</div>
      <div class=row>${faces(x.guests, 26)}<span class="${x.ask || x.done ? 'red' : ''}">${x.done ? ic('CircleCheck', 14) : ''}${status}</span></div></div>${ic('ChevronRight', 18)}`,
          'meal-row',
        )
      })
      .join('')
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = nextDay(i, start),
      count = list.filter((x) => x.date === d).length
    return b(
      'day:' + d,
      `<span>${when(d, { weekday: 'short' }).slice(0, 2)}</span><b>${Number(d.slice(-2))}</b><i></i>`,
      'day ' + (d === day ? 'on ' : '') + (count ? 'has ' : '') + (d === today() ? 'today' : ''),
      `aria-label="${dateName(d)}, ${count} meals" aria-pressed="${day === d}"`,
    )
  }).join('')
  const dates = [...new Set(list.map((x) => x.date))]
  const agenda = [day, ...dates.filter((d) => d > day), ...dates.filter((d) => d < day)]
    .map(
      (d) =>
        `<h2>${dateName(d)}</h2>${rows(list.filter((x) => x.date === d)) || '<p class=copy>No meals planned for this day.</p>'}`,
    )
    .join('')
  draw(`<div class="pad datebook">
    <div class="between masthead">${word}<div class=row>${ball('joinLink', 'UserRoundPlus', 'Join with an invitation link')}${ball('profile', 'UserRound', 'Profile')}</div></div>
    <div class="between agenda-heading"><h1>My meals</h1>${day !== today() ? b('day:' + today(), 'Today', 'link') : ''}</div>
    <div class="between calendar-head">
    <label class=month>${when(day, { month: 'long', year: 'numeric' })}${ic('ChevronDown', 17)}<input name="jump" aria-label="Jump to date" type="date" value="${day}"></label>
    <div class=row>${ball('day:' + nextDay(-7, day), 'ChevronLeft', 'Previous week')}${ball('day:' + nextDay(7, day), 'ChevronRight', 'Next week')}</div></div>
    <div class=week>${week}</div></div>
    ${
      list.length
        ? `<div class="pad agenda">${agenda}</div>`
        : `<div class="mid pad empty"><img src="house.svg" alt="Mealtime trattoria"><h2>Who’s coming to dinner?</h2><p class=copy>Pick a time and a few places.<br>Let your friends fill the table.</p></div>`
    }
    ${foot(b('new', ic('Plus') + 'Plan a meal', 'btn pill'))}`)
}

function createPage(edit = false) {
  const d = draft
  const textLine = (i, label, name, value, placeholder, n) =>
    `<label class="form-line">${ic(i, 18)}<span>${label}</span><input name="${name}" required maxlength="${n}" value="${e(value)}" placeholder="${placeholder}" autocomplete="${name === 'name' ? 'given-name' : 'off'}"></label>`
  const quick = catalog.filter((v) => !v.sample).slice(0, 3)
  draw(`${bar(edit ? 'settings' : 'home', `<strong>${edit ? 'Edit meal' : 'New meal'}</strong>`, null, null, 'X')}
  <form id=plan class=pad>
  <div class=plan-hero><img src=house.svg alt=""><label class=title-field><input name=title aria-label="Meal title" required maxlength=40 value="${e(d.title)}" style="--length:${Math.max(1, d.title.length)}">${ic('PencilLine', 17)}</label></div>
  <div class=plan-fields>
  <div class="form-line when-line">${ic('CalendarDays', 18)}<span>When</span>
  <label>${when(d.date, { month: 'short', day: 'numeric' })}<input aria-label="Date" name=date type=date value="${d.date}" min="${today()}" required></label>
  <label>${fmt(d.time)}<input aria-label="Start time" name=time type=time value="${hm(d.time)}" required></label></div>
  ${textLine('MapPin', 'Where', 'area', d.area, 'Neighborhood or city', 60)}
  ${
    edit
      ? '<p class=copy>Changing the plan clears previous table checks.</p>'
      : `<div class="form-line restaurant-line">${ic('Utensils', 18)}<span>Restaurants</span>${b('newplace', ic('Plus', 17) + 'Add place', 'link')}</div>
  <div class=quick-list>${
    d.places
      .map((p, i) =>
        b(
          'remove:' + i,
          `<img src="p${p.img || 13}.jpg" alt="">${e(p.name)}${ic('X', 15)}`,
          'picked-place',
          `aria-label="Remove ${e(p.name)}"`,
        ),
      )
      .join('') ||
    quick
      .map((v) =>
        b(
          'quick:' + v.id,
          `<img src="p${v.img}.jpg" alt="">${e(v.name)}`,
          'quick-place',
          `aria-label="Add ${e(v.name)}"`,
        ),
      )
      .join('')
  }</div>
  ${textLine('UserRound', 'Your name', 'name', d.name, 'First name', 22)}`
  }
  </div>
  ${edit ? '' : `<h2>Guests can</h2>${toggle('invite', 'Invite more friends', d.invite)}${toggle('suggest', 'Suggest restaurants', d.suggest)}`}
  </form>${foot(b('saveplan', edit ? 'Update plan' : 'Create invitation'))}`)
}
function addPage() {
  draw(`${bar(returnTo, '<strong>Add a place</strong>', null)}<div class=pad><h1>Where to eat?</h1><p class=copy>${e(draft?.area || m?.area || 'New York')}</p>
 ${catalog
   .filter((v) => !v.sample)
   .map((p) => place(p, 'addid:' + p.id, p.address, ic('Plus', 20, red)))
   .join('')}
 <h2>Somewhere else</h2><form id=custom class=stack>${input('name', 'Restaurant name', '', 'text', 'required maxlength=60')}${input('address', 'Address or area', '', 'text', 'maxlength=100')}${input('kind', 'Cuisine', '', 'text', 'placeholder="Optional"')}${input('book', 'Menu or booking link', '', 'url', 'placeholder="https://"')}</form></div>${foot(b('custom', 'Add restaurant'))}`)
}
const red = '#c5263c'
function invitation() {
  const d = when(m.date, { month: 'long', day: 'numeric' }) + ' at ' + fmt(m.time)
  const img = m.places[0]?.img || 12
  draw(`${bar('home', word, null, '', 'X')}${m.style === 'card' ? `<div class=gingham><div class=paper><i style="font-size:21px">${e(m.organizer)} invites you to</i><h1>${e(m.title)}</h1><img width="80%" src=cheers.svg alt=""><div class=sp></div><b>${d}</b><div style="margin-top:7px">${e(m.area)}</div></div></div>` : `<div class=mid><h1>${e(m.title)}</h1><div class=sm>${e(m.organizer)} invited you</div><div style="position:relative;width:90%;margin:auto;aspect-ratio:1.08"><div class=pol><img src=p${img}.jpg alt="">Dinner</div><div class=pol><img src=p14.jpg alt="">${when(m.date, { weekday: 'long' })}!</div><span style="position:absolute;top:62%;left:42%;color:var(--r);font-size:64px;transform:rotate(-12deg)">♥</span></div><b style="font-size:19px">${d}</b><p>${e(m.area)}</p></div>`}
 <div class="pad mid"><div class=ctr style="margin:22px 0 14px">${faces()}<span>${m.guests.length} going</span></div><p class="invite-places${m.places.length === 1 ? ' single' : ''}">${m.places.map((v) => e(v.name)).join(' · ')}</p></div>
 ${foot(b('in', 'Count me in', 'btn pill') + `<div class=between style="padding:12px 12px 0">${b('flex', 'Suggest a time', 'link')}${b('decline', 'Can’t make it', 'link')}</div>`)}`)
}
function rsvp() {
  const u = m.me || {},
    t = m.time
  draw(`${bar(m.me ? 'table' : 'invitation', '<strong>Your reply</strong>', null)}<div class=pad>
 <h1>${decline ? 'Can’t make it?' : 'What works for you?'}</h1><p class=copy>${when(m.date)} · ${fmt(t)} · ${e(m.area)}</p>${sp}
 <form class=stack id=reply>${input('name', 'First name', u.name || (m.demo ? 'Sam' : get('name', '')), 'text', 'required maxlength=22')}${
   !decline
     ? `
 <div class=duo>${input('start', 'Earliest start', hm(u.start ?? Math.max(0, t - 45)), 'time', 'required')}${input('end', 'Latest start', hm(u.end ?? Math.min(1439, t + (m.demo ? 0 : 30))), 'time', 'required')}</div>
 ${toggle('flex', 'Ask me about a small shift', u.flex ?? (proposal === 'flex' || m.demo))}
 <div class=soft>${ic('LockKeyhole', 17)}<span>Only you see these limits. ${m.demo ? 'In this example, 7:45 opens a table for six.' : 'We’ll ask before changing a flexible time.'}</span></div><details><summary>Dining preferences ${ic('ChevronDown', 18)}</summary><div class=stack>
 ${input('budget', 'Maximum per person before tax and tip ($)', u.budget || '', 'number', 'min=1 max=100000 placeholder="Optional"')}
 ${input('cuisine', 'Favorite cuisine', u.cuisine, 'text', 'placeholder="Optional"')}${input('diet', 'Dietary needs', u.diet, 'text', 'placeholder="Optional"')}
 <p class=sm>Menus can change. Confirm any dietary needs directly with the restaurant.</p></div></details>`
     : ''
 }</form></div>
 ${foot(b('reply', decline ? 'Send decline' : m.me ? 'Save changes' : m.invite ? 'Join dinner' : 'Request to join') + (m.me && !m.host && !decline ? b('decline', 'Decline instead', 'link') : ''))}`)
}

const find = (pid) => m.places.find((v) => v.id === pid)
const fit = (p) => m.open.find((v) => v.pid === p.id)
const status = (p) => {
  if (m.statuses[p.id] === 'review' && p.id !== 'white') return 'Check group pricing'
  if (p.id === 'white' && m.guests.length >= 6) return '$2,500 group minimum for 6+'
  if (fit(p)) return 'Fits all ' + m.guests.length + ' · ' + fmt(fit(p).time)
  return (
    {
      sold: 'No table for ' + m.guests.length,
      unknown: 'Check availability',
      conflict: 'No shared time yet',
    }[m.statuses[p.id]] || p.kind
  )
}
function tableArt() {
  const guests = m.guests.slice(0, 10),
    count = m.guests.length,
    booked = m.booked
  const seats = guests.map((guest, i) => {
    const a = (i / guests.length) * 2 * Math.PI + (guests.length === 1 ? Math.PI / 2 : 0)
    return { guest, dx: Math.cos(a), dy: Math.sin(a), rotation: 90 + (a * 180) / Math.PI }
  })
  const settings = seats
    .map(
      ({
        dx,
        dy,
        rotation,
      }) => `<g transform="translate(${170 + 96 * dx} ${120 + 56 * dy}) rotate(${rotation}) scale(${guests.length > 7 ? 0.8 : 1})">
 <circle r="15" fill="white" stroke="#d5bdb3"/><circle r="12" fill="none" stroke="#f0d8ce"/>
 <path d="M-7 -8H7V8H-7Z" fill="#c52a3f" transform="rotate(-14)"/><path d="M-5 4H6M-5 6H6" stroke-width=".65" stroke="white" transform="rotate(-14)"/>
 <path d="M-19 -8v16 M-21 -8v6h4v-6 M18 -8q-2 2 -2 8h2v8z" stroke="#aa9086" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-width=".9"/>
 </g>`,
    )
    .join('')
  return `<div class="mealart ${count > 7 ? 'crowded' : ''}"><svg viewBox="0 0 340 240" aria-hidden="true"><ellipse cx="170" cy="120" rx="122" ry="80" fill="#fff5ef" stroke="#ddc4b9"/><ellipse cx="170" cy="120" rx="117" ry="75" stroke="#eedbd2" fill="none"/>${settings}</svg>
 <div class=num><div class=red>${booked ? fmt(booked.time).split(' ')[0] : m.open.length ? count + ' of ' + count : count}</div>${booked ? 'confirmed' : m.open.length ? 'can make it' : 'going'}</div>
 ${count === 1 && !booked && (m.host || m.invite) ? b('share', `<span>${ic('Plus', 19)}</span>Invite`, 'invite-seat') : ''}
 ${seats.map(({ guest: g, dx, dy }) => `<div class=seat style="left:${50 + 42 * dx}%;top:${48 + (count === 1 ? 44 : 40) * dy}%">${ava(g, 0)}<span>${g.id === m.me?.id ? 'You' : e(g.name)}</span></div>`).join('')}</div>`
}
const tool = (a, i, t) => b(a, ic(i) + t, '')
function currentTime() {
  return m.booked?.time ?? m.open.find((x) => x.pid === selected)?.time ?? m.open[0]?.time ?? m.time
}
function table() {
  if (m.booked) return done()
  if (m.me.declined)
    return draw(
      `${bar('home', word, null)}<div class="mid pad"><img src=house.svg width="80%" alt=""><h1>Maybe next time</h1><p class=copy>You declined ${e(m.title)}.</p></div>${foot(b('in', 'Change my reply'))}`,
    )
  const count = m.guests.length
  const sorted = [...m.places].sort(
    (a, b) => (fit(a) ? m.open.indexOf(fit(a)) : 50) - (fit(b) ? m.open.indexOf(fit(b)) : 50),
  )
  if (!fit(find(selected) || {})) {
    selected = m.open[0]?.pid
    pickedTime = null
  }
  const t = currentTime()
  const canShare = m.host || m.invite
  draw(`${bar('home', word, canShare ? 'share' : 'options', canShare ? 'Share' : 'Ellipsis')}<div class="pad">
 <div class=mid><h1>${e(m.title)}</h1><div class=sm style="font-size:15px">${when(m.date)} &nbsp;·&nbsp; ${fmt(t)} &nbsp;·&nbsp; ${count} going</div></div>
 ${tableArt()}
 <div class=tools>${tool('in', 'PencilLine', 'My reply')}${tool('chat', 'MessageCircle', 'Chat')}${tool('map', 'Map', 'Map')}${tool('vote', 'Heart', 'Vote')}${tool('options', 'Ellipsis', 'More')}</div>
 ${m.ask ? b('ask', ic('LockKeyhole', 16) + 'A private time request', 'btn pill') : m.waiting ? '<div class="soft mid">No table fits yet. Checking a small change.</div>' : ''}
 ${m.requests.length ? b('settings', m.requests.length + ' waiting for approval', 'link') : ''}
 <div class=between><span class=sec>${m.open.length ? 'Places that fit' : 'Our shortlist'}</span>${m.host || m.suggest ? b('add', ic('Plus', 17) + 'Add place', 'link') : ''}</div>
 ${sorted
   .map(
     (
       p,
       i,
     ) => `${i === 0 && m.open.length ? '' : i > 0 && fit(sorted[i - 1]) && !fit(p) ? '<h2>Other options</h2>' : ''}
 <div class="between choice">${place(p, 'detail:' + p.id, status(p), fit(p) ? '' : ic('ChevronRight', 18))}${fit(p) ? b('select:' + p.id, ic(selected === p.id ? 'CircleCheck' : 'Circle', 24, selected === p.id ? red : '#948d8e'), 'ball', `aria-pressed="${selected === p.id}" aria-label="Choose ${e(p.name)}"`) : ''}</div>`,
   )
   .join('')}
 ${m.host && m.open.length ? '<div class="sm mid">Tap a restaurant for times and menu rules.</div>' : ''}</div>
 ${m.host ? foot(m.open.length ? b('review', 'Review table for ' + count) : b('check', 'Check tables')) : ''}`)
}
function ask() {
  let a = m.ask
  if (!a) return table()
  const p = find(a.pid),
    d = a.time - a.from
  draw(`${bar('table', `<div class="row sm">${ic('LockKeyhole', 15)}Only you can see this</div>`, 'table', 'X')}<div class=pad ><h1>Can you do<br>${Math.abs(d)} minutes ${d > 0 ? 'later' : 'earlier'}?</h1>
 <p class=copy>That opens a table for all ${m.guests.length} of you.</p></div>
 <div class="red ctr proposed-time">${fmt(a.time).split(' ')[0]}<span style="font-size:20px;letter-spacing:0">${fmt(a.time).split(' ')[1]}</span></div>
 <div style="margin:0 14px;position:relative;height:81px;background:repeating-linear-gradient(90deg,#aaa 0 1px,transparent 1px calc(100% / 36)) 0 0 /100% 14px no-repeat,repeating-linear-gradient(90deg,#aaa 0 1px,transparent 1px calc(100% / 12)) 0 0 /100% 29px no-repeat"><div style="width:3px;height:44px;margin:auto;background:var(--r)"></div><div class="between sm">${[-30, -15, 0, 15, 30].map((n) => (n ? '<span>' + fmt((a.time + n + 1440) % 1440).split(' ')[0] + '</span>' : `<span class=red>${d > 0 ? '+' : ''}${d} min</span>`)).join('')}</div></div>
 <div class=pad><hr>${place(p, 'detail:' + p.id, when(m.date) + ' · ' + m.area)}<hr>${sp}<div class=between>${faces(m.guests.filter((g) => g.id !== m.me.id))}<span class=sm>${m.guests.length - 1} can do ${fmt(a.time)}</span></div></div>
 ${foot(`<div class=stack>${b('yes', 'Yes, ' + fmt(a.time).split(' ')[0] + ' works', 'btn pill')}${b('no', 'Keep ' + fmt(a.from).split(' ')[0], 'btn pill ghost')}</div>`)}`)
}

function share() {
  const can = m.host || m.invite
  draw(`${bar('table', '<strong>Invite friends</strong>', null)}
 <div class="pad mid">
 <h1>${e(m.title)}</h1><p class=copy>${when(m.date)} · ${fmt(m.time)} · ${e(m.area)}</p>
 ${
   can && link
     ? `<div class="gingham qr"><div class=paper><img src="/qr?url=${encodeURIComponent(link)}" alt="Invitation QR code"></div></div>
 <p class=sm>${m.invite ? 'Anyone with the link can join and invite others.' : 'You choose who joins when guests reply.'}</p>
 <div class=ctr>${b('preview', ic('Eye', 17) + 'Preview invitation', 'link')}</div>
 </div>${foot(`<div class=stack>${b('send', ic('Share', 18) + 'Share invitation', 'btn pill')}${b('copy', ic('Copy', 17) + 'Copy link', 'btn pill ghost')}</div>${b('table', 'Go to the table', 'link')}`)}`
     : '<p>Only the host can invite more guests.</p></div>'
 }`)
}
function settings() {
  draw(`${bar('table', '<strong>Host settings</strong>', null)}
 <div class=pad>${m.requests.map((v) => `<div class="between pop"><b>${e(v.name)}</b>${b('permit:' + v.id, 'Admit', 'link')}${b('deny:' + v.id, 'Decline', 'link')}</div>`).join('')}
 ${place(m.places[0], 'editplan', when(m.date) + ' · ' + fmt(m.time), ic('PencilLine', 18))}
 <h2>Guests can</h2><form id=options>${toggle('invite', 'Invite more friends', m.invite)}${toggle('suggest', 'Suggest restaurants', m.suggest)}
 <p class=sm>When invitations are restricted, you approve new diners. Existing guests stay.</p></form><h2>Guest list</h2>
 ${m.guests.map((v) => `<div class="row line">${ava(v)}${e(v.name)}</div>`).join('')}</div>${foot(b('settingsSave', 'Save settings'))}`)
}
function options() {
  draw(`${bar('table', '<b>Meal details</b>', null)}<div class=pad><h1>${e(m.title)}</h1><p class=copy>${e(m.area)} · ${when(m.date)} · ${fmt(currentTime())}</p>
 ${[
   ...(m.host && !m.booked
     ? [
         ['settings', 'Settings2', 'Host settings'],
         ['check', 'Clock', 'Check tables'],
         ['bilt', 'TicketPercent', 'Bilt dining'],
       ]
     : []),
   ...(!m.booked && (m.host || m.invite) ? [['share', 'Share', 'Invite friends']] : []),
   ['chat', 'MessageCircle', 'Group chat'],
   ['home', 'House', 'My meals'],
 ]
   .map(([a, i, t]) =>
     b(a, `<span class=row>${ic(i)}${t}</span>` + ic('ChevronRight', 17), 'between line'),
   )
   .join(
     '',
   )}<h2>Going</h2>${m.guests.map((g) => `<div class="row line">${ava(g)}${e(g.name)}</div>`).join('')}</div>`)
}
function detail() {
  const p = find(focused),
    v = fit(p)
  draw(`${bar('table', '<b>Restaurant</b>', null)}<div class=pad><img src=p${p.img}.jpg alt="" class=hero-photo><h1>${e(p.name)}</h1><p class=copy>${e(p.kind)} · ${e(p.address || m.area)}</p>
 <h2>For ${m.guests.length} diners</h2><div class=soft>${e(status(p))}</div>
 <p style="font-size:16px;line-height:1.5;margin-top:14px">${e(p.rule || 'Check pricing and dietary needs with the restaurant.')}</p>
 ${p.url ? `<div id=rule class=pop>${rule ? `<p class=sm>${rule.live ? 'Checked with ' + e(rule.engine) + ' · ' + new Date(rule.at).toLocaleTimeString() : 'Live check unavailable. Saved policy shown.'}</p>` : '<p class=sm>Saved restaurant policy</p>'}${b('verify', ic('RefreshCw', 16) + 'Check with String', 'link')}${linkout(p.url, 'Restaurant source')}</div>` : ''}
 ${p.id === 'gran' && m.guests.length >= 6 ? b('menu', 'See family-style menu · $95 each', 'link') : ''}
 ${rule?.live ? '<div class=soft>' + e(rule.evidence.join(' · ')) + '</div>' : ''}${p.checked ? `<p class=sm>${e(p.source)} checked for ${p.count} at ${new Date(p.checked).toLocaleTimeString()}.</p>` : ''}
 ${p.times?.length ? `<h2>Table times</h2><div class=row style="flex-wrap:wrap">${p.times.map((t) => (m.open.some((s) => s.time === t && s.pid === p.id) ? b('time:' + t, fmt(t), 'tag') : `<span class=sm>${fmt(t)} · Conflict</span>`)).join('')}</div>` : ''}
 ${m.host && !m.demo ? b('slots', 'Enter checked times', 'link') : ''}${m.host && !m.demo && m.places.length > 1 ? b('drop', 'Remove from shortlist', 'link') : ''}${linkout(dest(p), 'Restaurant booking page')}${linkout('https://maps.apple.com/?q=' + encodeURIComponent(p.name + ' ' + (p.address || m.area)), 'Directions')}</div>${foot(v ? b('select:' + p.id, 'Choose ' + e(p.name)) : b('table', 'Back to the table', 'btn ghost'))}`)
}
function dest(p) {
  return (
    p.book ||
    'https://www.google.com/search?q=' +
      encodeURIComponent(p.name + ' ' + (p.address || m.area) + ' reservations')
  )
}
function slots() {
  const p = find(focused)
  draw(`${bar('detail:' + p.id, '<b>Availability</b>', null)}<div class=pad><h1>${e(p.name)}</h1><p class=copy>${when(m.date)} · ${m.guests.length} guests</p>
 <div class=pop>Check the restaurant for your exact group. Enter only available seating times. We’ll match them against private replies for 15 minutes.${linkout(dest(p), 'Check restaurant')}</div>
 <form id=slots class=stack>${[0, 1, 2, 3].map((i) => input('time', 'Time ' + (i + 1), p.times?.[i] != null ? hm(p.times[i]) : '', 'time')).join('')}</form></div>
 ${foot(b('times', 'Save available times') + b('none', 'No tables available', 'link'))}`)
}
function review() {
  const p = find(selected),
    t = pickedTime ?? (p && fit(p)?.time)
  if (!p || !m.open.some((a) => a.pid === p.id && a.time === t)) return go('table')
  lastReview = { pid: p.id, count: m.guests.length, time: t, rev: m.rev }
  draw(`${bar('table', '<b>Review table</b>', null)}
 <div class=pad><img class=hero-photo src=p${p.img || 13}.jpg alt=""><h1>${e(p.name)}</h1><p class=copy>${e(p.address || m.area)}</p>${sp}
 ${field('CalendarDays', 'Date', when(m.date))}${field('Clock', 'Local time', fmt(t))}${field('UsersRound', 'Party size', m.guests.length)}
 ${sp}<div class=soft>${m.demo ? 'Rehearsal only. No reservation will be sent.' : 'Recheck the table and terms, then reserve directly. Mark it booked only after receiving confirmation.'}</div>${sp}
 <p class=copy>${e(p.rule || 'Check menu prices and terms with the restaurant.')}</p>
 ${!m.demo ? linkout(dest(p), 'Book at restaurant') : ''}
 ${p.id === 'gran' && m.guests.length >= 6 ? b('receipt', ic('ReceiptText', 17) + 'Review group menu', 'link') : ''}
 ${b('bilt', 'Bilt dining options', 'link')}</div>
 ${foot(b('confirm', m.demo ? 'Confirm demo reservation' : 'I have a confirmed booking'))}`)
}
function receipt() {
  const count = m.guests.length
  draw(
    `${bar(m.booked ? 'table' : 'review', '<strong>Meal details</strong>', null)}
 <div style="filter:drop-shadow(0 4px 10px #321b0d12)"><div class=ticket>
 <div class=mid style="font:900 40px var(--t);letter-spacing:-1px">GRAN MORSI</div><div class=mid>22 Warren St, Tribeca</div>${sp}
 ${[
   ['Date', when(m.date)],
   ['Seating', fmt(m.booked?.time ?? pickedTime ?? fit(find('gran'))?.time ?? m.time)],
   ['Guests', count + ' people'],
   [count + ' × Family style', '$' + 95 * count + '.00'],
   ['Subtotal', '$' + 95 * count + '.00'],
 ]
   .map(
     ([t, v]) =>
       `<div class=between style="border-top:1px dashed #bbb;padding:14px 0">${t}<b>${v}</b></div>`,
   )
   .join('')}
 <div class=sm>Before tax and tip · $95 per guest</div>${sp}
 <div class=between>${faces()}<b class=red style="transform:rotate(-8deg);border:4px double;padding:5px;font:800 17px var(--t)">${count} GOING</b></div>
 <div style="width:200px;margin:24px auto 6px;height:35px;background:repeating-linear-gradient(90deg,#222 0 2px,white 2px 4px,black 4px 5px,white 5px 7px,black 7px 11px,white 11px 14px,black 14px 15px,white 15px 17px)"></div><div class=mid style="letter-spacing:3px;font-size:12px">MEALTIME</div></div></div>
 <div class="pad mid"><p class=sm>${m.menuAgree} of ${count} opted in. Everyone must agree before ordering. No real payment or order.</p>${b('agree', m.me.menu ? 'Withdraw menu choice' : 'I’m in for family style', 'link')}</div>
 ${foot(m.host ? b('checkout', 'Test Bilt Checkout') : b('table', 'Back to table'))}`,
    'background:#f6f5f3',
  )
}
function done() {
  const p = find(m.booked.pid)
  draw(`${bar('home', word, 'options', 'Ellipsis')}<div class="mid pad">${sp}<div class="ctr red">${ic('CircleCheck', 18)}${m.demo ? 'Demo confirmation' : 'Confirmed by host'}</div><h1>${e(p.name)}</h1>${tableArt()}
 <div style="font-size:17px;line-height:1.7">${when(m.date)} · ${fmt(m.booked.time)}<br>${e(p.address || m.area)}</div>
 ${linkout('https://maps.apple.com/?q=' + encodeURIComponent(p.name + ' ' + (p.address || m.area)), 'Directions')}
 ${p.id === 'gran' && m.guests.length >= 6 ? b('receipt', 'Group menu estimate', 'link') : ''}
 </div>${foot(b('shareDone', ic('Share', 19) + 'Share dinner plans', 'btn pill') + b('calendar', ic('CalendarPlus', 17) + 'Add to calendar', 'link').replace('class="link"', 'class="link" style="margin:auto"'))}`)
}

function chat() {
  draw(`${bar('table', `<div class=mid><b>${e(m.title)}</b><div class=sm>${e(m.area)} · ${m.guests.length} going</div></div>`, 'options', 'UsersRound')}
 <div class=pad>${b('table', ic('CalendarDays', 17) + when(m.date) + ' · ' + fmt(currentTime()) + '<span class=row>Plan ' + ic('ChevronRight', 16) + '</span>', 'btn ghost')}
 ${m.messages.length ? '' : `<div class="mid chat-start"><div class=ctr>${faces()}</div><h2>What sounds good?</h2><p class=sm>Message the group here. Keep your availability in My reply.</p></div>`}
 ${m.messages.map((a) => `<div class="row chat-line ${a.uid === m.me.id ? 'mine' : ''}">${ava({ name: a.from, pic: a.pic }, 37)}<div class=short><b>${e(a.from)}</b> <span class=sm>${new Date(a.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span><div class=bubble>${e(a.text)}</div></div></div>`).join('')}
 ${m.ask ? `<div class=pop><span class="row red">${ic('LockKeyhole', 15)}Private · Only you</span><h2>Does ${fmt(m.ask.time)} work?</h2>${b('ask', 'Review time', 'link')}</div>` : ''}
 </div>${foot('<form id=message class=row><input aria-label="Message everyone" name=text maxlength=420 placeholder="Message everyone" required><button class="ball red" aria-label="Send">' + ic('Send', 20) + '</button></form>')}`)
  window.scrollTo(0, document.body.scrollHeight)
}

function map() {
  const pins = [
    [24, 66],
    [64, 32],
    [80, 63],
    [15, 30],
    [42, 46],
  ]
  const illustrated = m.places.every((p) => p.lat)
  draw(`<div class="town ${illustrated ? 'located' : ''}">${bar('table', `<b class=tag>${ic('UsersRound', 17)}Dinner for ${m.guests.length}</b>`, m.suggest || m.host ? 'add' : null, 'Plus')}
  ${m.places
    .slice(0, pins.length)
    .map((p, i) =>
      b(
        'detail:' + p.id,
        `<img src="p${p.img || 13}.jpg" alt=""><b>${i + 1}</b>`,
        'pin ' + (selected === p.id ? 'chosen' : ''),
        `aria-label="${e(p.name)}" style="left:${pins[i][0]}%;top:${pins[i][1]}%"`,
      ),
    )
    .join('')}</div>
  <div class="pad shortlist"><div class=between><h2>Our shortlist</h2>${faces(m.guests.slice(0, 4), 28)}</div>
  <div class=sm>Illustration · Open a place for directions</div>
  ${m.places.map((p, i) => b('detail:' + p.id, `<span class=ball>${i + 1}</span><div class=short><b>${e(p.name)}</b><div class=sm>${e(status(p))}</div></div>${selected === p.id ? ic('CircleCheck', 20, red) : ic('ChevronRight', 16)}`, 'between line ' + (selected === p.id ? 'chosen' : ''))).join('')}
  ${linkout('https://maps.apple.com/?q=' + encodeURIComponent(m.area + ' restaurants'), 'Open area in Maps')}</div>
  ${foot(b('table', 'Back to table'))}`)
}

function vote() {
  const p = m.places[viewVote]
  if (!p) return go('table')
  const author = m.guests.find((g) => g.name === (p.by || m.organizer))
  draw(`${bar('table', '<b>Pick a place</b>', null)}<div class=pad>
 <div class="between line">${when(m.date)} · ${fmt(fit(p)?.time ?? currentTime())}<span class=sm>${viewVote + 1} of ${m.places.length}</span></div>
 <div class=taste-card>
 <img src=p${p.img || 13}.jpg draggable=false alt=""><div class=tag>${author ? ava(author, 24) : ''}${e(p.by || m.organizer)}’s pick</div>
 <div class=taste-details>
 ${b('detail:' + p.id, e(p.name) + ic('ArrowUpRight'), 's')}
 <p class=sm>${e(p.kind)} · ${e(m.area)}</p><hr>
 <div class=row>${ic(fit(p) ? 'Check' : 'Clock3', 18, red)}${e(status(p))}</div>
 <div class=row>${ic('Utensils', 18, red)}${e(p.id === 'gran' ? 'Optional family style · $95 each' : p.address || 'Check the menu')}</div></div></div>
 <div class="ctr reactions">${b('cast:-1', ic('X', 27), 'ball', 'aria-label="Pass"')}${b('cast:1', ic('Heart', 34), 'ball', 'aria-label="Like"')}${b('undo', ic('Undo2'), 'ball', viewVote ? 'aria-label="Undo last vote"' : 'aria-label="Undo last vote" disabled')}</div>
 <div class="ctr sm">${ic('LockKeyhole', 14)}Your votes stay private</div></div>`)
  enableSwipe(app.querySelector('.taste-card'))
}
function enableSwipe(card) {
  let origin,
    delta = 0
  const reset = () => {
    origin = null
    card.style.transform = ''
    card.classList.remove('drag', 'like', 'pass')
  }
  card.addEventListener('pointerdown', (event) => {
    if (loading || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return
    origin = event.clientX
    delta = 0
    card.setPointerCapture(event.pointerId)
  })
  card.addEventListener('pointermove', (event) => {
    if (origin === null || origin === undefined || !card.hasPointerCapture(event.pointerId)) return
    delta = event.clientX - origin
    if (Math.abs(delta) <= 6) return
    card.classList.add('drag')
    card.classList.toggle('like', delta > 68)
    card.classList.toggle('pass', delta < -68)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      card.style.transform = 'translateX(' + delta * 0.5 + 'px) rotate(' + delta * 0.026 + 'deg)'
  })
  card.addEventListener('pointercancel', reset)
  card.addEventListener('pointerup', (event) => {
    if (!card.hasPointerCapture(event.pointerId)) return
    reset()
    if (Math.abs(delta) > 68) run(() => action(delta > 0 ? 'cast:1' : 'cast:-1'))
  })
}
function render() {
  switch (screen) {
    case 'home':
      return homePage()
    case 'joinLink':
      return draw(
        bar('home', '<b>Join a meal</b>', null) +
          '<div class=pad><h1>You’re invited</h1><p class=copy>Paste the invitation link from your host.</p>' +
          sp +
          input('inviteURL', 'Invitation link', '', 'url', 'autocomplete="off" autocapitalize="none"') +
          '</div>' +
          foot(b('openLink', 'Open invitation')),
      )
    case 'profile':
      return draw(
        `${bar('home', '<b>My profile</b>', null)}<div class=pad><h1>About you</h1>${input('display', 'First name', get('name', ''))}${sp}<p class=sm>Meals are saved on this device. Keep your personal access private. Invite others with the Share button.</p>${sp}${b('profileSave', 'Save name')}</div>`,
      )
    case 'create':
      return createPage()
    case 'edit':
      return createPage(true)
    case 'add':
      return addPage()
    case 'invitation':
      return invitation()
    case 'rsvp':
      return rsvp()
    case 'closed':
      disconnect()
      return draw(
        bar('home', word, null) +
          '<div class="pad mid"><h1>Invitation closed</h1><p class=copy>The host closed this request. Check with them about the next meal.</p></div>' +
          foot(b('home', 'My meals')),
      )
    case 'pending':
      return draw(
        `${bar('home', word, null)}<div class="pad mid"><img width=170 src=cheers.svg alt=""><h1>Waiting for the host</h1><p class=copy>We’ll open the table when they approve your request.</p></div>${foot(b('retry', 'Check again'))}`,
      )
    case 'table':
      return table()
    case 'ask':
      return ask()
    case 'share':
      return share()
    case 'preview':
      return invitation()
    case 'settings':
      return settings()
    case 'options':
      return options()
    case 'detail':
      return detail()
    case 'slots':
      return slots()
    case 'review':
      return review()
    case 'receipt':
      return receipt()
    case 'chat':
      return chat()
    case 'map':
      return map()
    case 'vote':
      return vote()
    case 'check':
      return draw(
        `${bar('table', '<b>Check tables</b>', null)}<div class=pad><h1>Table for ${m.guests.length}</h1><p class=copy>${when(m.date)} · ${e(m.area)}</p>${sp}${m.places.map((p) => place(p, 'detail:' + p.id, status(p))).join('')}<div class=soft>${m.demo ? 'Demo inventory. Change your reply to try a different time.' : 'Choose a restaurant to enter seating times, or use the host’s Bilt connection.'}</div>${b('bilt', 'Bilt dining options', 'link')}${b('editplan', 'Change time or area', 'link')}</div>`,
      )
    case 'bilt':
      return bilt()
  }
}
function form(sel) {
  const f = $(sel)
  if (!f.reportValidity()) throw Error('Fill in the required fields.')
  return Object.fromEntries(new FormData(f))
}
function keep() {
  const v = Object.fromEntries(new FormData($('#plan')))
  Object.assign(draft, {
    ...v,
    time: v.time ? mins(v.time) : 1170,
    invite: !!v.invite,
    suggest: !!v.suggest,
  })
}
async function shareText(text, url) {
  if (window.webkit?.messageHandlers?.share)
    return window.webkit.messageHandlers.share.postMessage(text + (url ? '\n' + url : ''))
  if (navigator.share) return navigator.share({ text, ...(url ? { url } : {}) })
  await navigator.clipboard.writeText(text + (url ? '\n' + url : ''))
  toast('Copied')
}
function calendar() {
  const dt = new Date(m.date + 'T' + hm(m.booked.time) + ':00Z'),
    str = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15)
  const p = find(m.booked.pid),
    safe = (s) => s.replace(/[\\;,]/g, '\\$&')
  const data = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mealtime//EN',
    'BEGIN:VEVENT',
    'UID:' + m.id + '@mealtime',
    'DTSTAMP:' + str(new Date()) + 'Z',
    'DTSTART:' + str(dt),
    'DTEND:' + str(new Date(+dt + 5400000)),
    'SUMMARY:' + safe(m.title + ' at ' + p.name),
    'LOCATION:' + safe(p.address || m.area),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
  if (window.webkit?.messageHandlers?.calendar)
    return window.webkit.messageHandlers.calendar.postMessage(data)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/calendar' }))
  a.download = 'Mealtime.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
async function invite() {
  const v = await change('link')
  link = location.origin + '/#join/' + mid + '/' + v.code
  return v.code
}
async function action(cmd) {
  const [a, i] = cmd.split(':')
  if (screen === 'preview') return go('share')
  switch (a) {
    case 'home':
      return home()
    case 'openLink': {
      const v = $('[name=inviteURL]').value.trim()
      if (
        !v.startsWith(location.origin + '/#join/') ||
        !/^#join\/[a-f0-9]{40}\/[a-f0-9]{40}$/.test(new URL(v).hash)
      )
        throw Error('Paste a complete Mealtime invitation.')
      const [, meal, ticket] = new URL(v).hash.split('/')
      return openMeal(meal, ticket)
    }
    case 'open':
      return openMeal(i)
    case 'day':
      feedback()
      day = i
      return render()
    case 'profileSave':
      set('name', $('[name=display]').value.trim().slice(0, 22))
      return go('home')
    case 'new':
      draft = {
        title: 'Saturday supper',
        area: '',
        name: get('name', ''),
        date: day >= today() ? day : today(),
        time: 1170,
        places: [],
      }
      draft.title = when(draft.date, { weekday: 'long' }) + ' supper'
      return go('create')
    case 'demo': {
      const date = nextDay((6 - new Date().getDay() + 7) % 7 || 7)
      day = date
      key = homeKey
      selected = null
      guestKey = null
      pickedTime = null
      await change('create', {
        title: 'Dinner in Tribeca',
        name: 'Mia',
        area: 'Tribeca, NYC',
        time: 1170,
        date,
        invite: true,
        suggest: true,
        places: [{ id: 'gran' }, { id: 'pep' }, { id: 'white' }],
        start: 1110,
        end: 1200,
        demo: true,
      })
      connect()
      history.replaceState(null, '', '#meal/' + mid)
      return go('table')
    }
    case 'swap':
      if (key === guestKey) return openMeal(mid)
      guestKey = get('guest-' + mid, uid())
      set('guest-' + mid, guestKey)
      return openMeal(mid, await invite(), guestKey)
    case 'newplace':
      keep()
      returnTo = 'create'
      return go('add')
    case 'add':
      returnTo = 'table'
      return go('add')
    case 'quick':
      keep()
      draft.places.push(catalog.find((p) => p.id === i))
      return render()
    case 'remove':
      keep()
      draft.places.splice(+i, 1)
      return render()
    case 'custom':
    case 'addid': {
      let p = a === 'custom' ? { ...form('#custom'), img: 13 } : catalog.find((v) => v.id === i)
      if (returnTo === 'create') {
        if (!draft.places.some((v) => v.name === p.name)) draft.places.push(p)
        return go('create')
      }
      await change('add', { place: p })
      return go('table')
    }
    case 'editplan':
      draft = { ...m }
      return go('edit')
    case 'saveplan': {
      form('#plan')
      keep()
      if (!draft.places.length) throw Error('Add a restaurant first.')
      if (screen === 'edit') {
        const { date, time, area, title } = draft
        await change('edit', { date, time, area, title })
        draft = null
        return go('table')
      }
      key = homeKey
      day = draft.date
      set('name', draft.name)
      await change('create', {
        ...draft,
        start: Math.max(0, draft.time - 60),
        end: Math.min(1439, draft.time + 60),
      })
      draft = null
      selected = null
      guestKey = null
      pickedTime = null
      connect()
      history.replaceState(null, '', '#meal/' + mid)
      return action('share')
    }
    case 'settingsSave': {
      let o = form('#options')
      await change('settings', { ...o, invite: !!o.invite, suggest: !!o.suggest })
      return go('table')
    }
    case 'permit':
    case 'deny':
      await change('permit', { uid: i, ok: a === 'permit' })
      return go('settings')
    case 'share':
      await invite()
      return go('share')
    case 'copy':
      await navigator.clipboard.writeText(link)
      return toast('Invitation copied')
    case 'send':
      return shareText(m.title + ' · ' + when(m.date), link)
    case 'shareDone':
      return shareText(
        `${m.demo ? 'Demo · ' : ''}${m.title}\n${find(m.booked.pid).name} · ${find(m.booked.pid).address || m.area}\n${when(m.date)} · ${fmt(m.booked.time)} · ${m.guests.length} guests`,
      )
    case 'calendar':
      return calendar()
    case 'retry':
      return openMeal(mid, code, key)
    case 'in':
    case 'decline':
    case 'flex':
      decline = a === 'decline'
      proposal = a
      return go('rsvp')
    case 'reply': {
      const o = form('#reply')
      if (key === homeKey) set('name', o.name)
      await change(m.me ? 'reply' : 'join', {
        ...o,
        budget: +o.budget || 0,
        start: o.start ? mins(o.start) : m.time,
        end: o.end ? mins(o.end) : m.time,
        flex: !!o.flex,
        declined: decline,
      })
      if (m.me && key === homeKey) history.replaceState(null, '', '#meal/' + mid)
      return go(m.pending ? 'pending' : m.ask ? 'ask' : 'table')
    }
    case 'yes':
    case 'no':
      await change('respond', { keyReply: m.ask.key, yes: a === 'yes' })
      return go(m.ask ? 'ask' : 'table')
    case 'detail':
      focused = i
      rule = null
      return go('detail')
    case 'verify': {
      $('#rule').textContent = 'Checking the restaurant page…'
      rule = await api('rule', { pid: focused })
      if (screen === 'detail') render()
      return
    }
    case 'drop':
      return draw(
        bar('detail:' + focused, '<b>Remove restaurant</b>', null) +
          '<div class=pad><h1>Remove ' +
          e(find(focused).name) +
          '?</h1><p class=copy>This will remove the restaurant and its votes for everyone.</p></div>' +
          foot(b('removePlace', 'Remove restaurant') + b('detail:' + focused, 'Keep it', 'link')),
      )
    case 'removePlace':
      await change('remove', { pid: focused })
      selected = null
      return go('table')
    case 'times':
    case 'none': {
      const times =
        a === 'none' ? [] : new FormData($('#slots')).getAll('time').filter(Boolean).map(mins)
      if (!times.length && a !== 'none') throw Error('Enter at least one time.')
      await change('slots', { pid: focused, count: m.guests.length, date: m.date, times })
      return go('table')
    }
    case 'select':
      feedback()
      selected = i
      pickedTime = null
      return go('table')
    case 'time':
      feedback()
      selected = focused
      pickedTime = +i
      return go(m.host ? 'review' : 'table')
    case 'confirm':
      try {
        await change('confirm', { ...lastReview, confirmed: true })
      } catch (err) {
        await openMeal(mid, code, key)
        throw err
      }
      return go('table')
    case 'vote':
      viewVote = 0
      return go('vote')
    case 'cast':
      await change('vote', { pid: m.places[viewVote].id, vote: +i })
      viewVote++
      if (viewVote === m.places.length) toast('Votes saved privately')
      return go('vote')
    case 'undo':
      if (viewVote > 0) {
        viewVote--
        await change('vote', { pid: m.places[viewVote].id, vote: 0 })
        return render()
      }
      return go('table')
    case 'menu':
      selected = 'gran'
      return go('receipt')
    case 'agree':
      await change('menu', { ok: !m.me.menu })
      return render()
    case 'message': {
      const { text } = form('#message')
      await change('message', { text })
      go('chat')
      window.scrollTo(0, document.body.scrollHeight)
      return
    }
    case 'checkout':
    case 'connectBilt':
    case 'syncBilt':
    case 'bookBilt':
      return biltAct(a)
    default:
      return go(a)
  }
}

async function run(f) {
  if (loading) return
  loading = true
  const busy = setTimeout(() => app.setAttribute('aria-busy', 'true'), 300)
  try {
    await f()
  } catch (err) {
    if (err.name !== 'AbortError') toast(err.message)
    if (!app.textContent.trim()) home()
  } finally {
    clearTimeout(busy)
    app.removeAttribute('aria-busy')
    loading = false
  }
}
app.addEventListener('change', (event) => {
  const input = event.target
  if (input.name === 'jump' && input.value) {
    day = input.value
    feedback()
    return render()
  }
  if (!input.matches('#plan [name=date], #plan [name=time]') || !input.value) return
  if (input.name === 'date') {
    const title = $('#plan [name=title]')
    if (screen === 'create' && title.value === when(draft.date, { weekday: 'long' }) + ' supper') {
      title.value = when(input.value, { weekday: 'long' }) + ' supper'
    }
    draft.date = input.value
  }
  input.parentElement.firstChild.textContent =
    input.name === 'date'
      ? when(input.value, { month: 'short', day: 'numeric' })
      : fmt(mins(input.value))
})
app.addEventListener('input', (event) => {
  if (event.target.name === 'title')
    event.target.style.setProperty('--length', Math.max(event.target.value.length, 1))
})
app.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-a]')
  if (btn) {
    event.preventDefault()
    run(() => action(btn.dataset.a))
  }
})
app.addEventListener('submit', (event) => {
  event.preventDefault()
  const a = {
    message: 'message',
    reply: 'reply',
    plan: 'saveplan',
    custom: 'custom',
    slots: 'times',
    options: 'settingsSave',
  }[event.target.id]
  if (a) run(() => action(a))
})
async function boot() {
  let [kind, i, c] = location.hash.slice(1).split('/')
  if (!catalog.length) catalog = await fetch('/places').then((r) => r.json())
  if (kind === 'meal' || kind === 'join') return openMeal(i, c)
  if (kind === 'demo') return action('demo')
  home()
}
window.addEventListener('hashchange', () => run(boot))
run(boot)

function bilt(checkout = false) {
  const candidates = tied(m.open, m.places, m.time)
  const desktop =
    !window.webkit?.messageHandlers?.share && !/iPhone|iPad|Android/.test(navigator.userAgent)
  const list = candidates.length ? candidates : m.places
  const plan = encodeURIComponent(
    JSON.stringify({
      count: m.guests.length,
      places: list.map(({ id, name, address }) => ({ id, name, address })),
      date: m.date,
      checkout,
    }),
  )
  const history = list
    .slice(0, 2)
    .flatMap((p, i) => [1, 2].map((j) => ({ merchantName: p.name, id: i * 3 + j, amount: 40 })))
  const offers = list[0] ? [{ merchantName: list[0].name }] : []
  const order = rank(list, history, offers, [list[0]?.id])
  const sample = m.demo && candidates.length > 1 && !checkout
  draw(
    bar(checkout ? 'receipt' : m.open.length ? 'review' : 'table', '<b>Bilt dining</b>', null) +
      '<div class=pad><h1>' +
      (checkout ? 'Test checkout' : 'Your dining picks') +
      '</h1><p class=copy>' +
      (checkout
        ? 'Staging only · ' +
          m.guests.length +
          ' × $95 = $' +
          m.guests.length * 95 +
          ' before tax and tip. No restaurant order.'
        : 'Group fit comes first. Use past dining to rank equal matches, then check eligible offers to break a tie.') +
      '</p>' +
      sp +
      (sample
        ? '<div class=soft>Example only · Sample spending and offer</div>' +
          order
            .map((p) =>
              place(
                find(p.id),
                'detail:' + p.id,
                p.visits + ' past charges' + (p.eligible ? ' · Example offer' : ''),
              ),
            )
            .join('') +
          '<p class=copy>Both places work for six. With equal history, the example offer puts ' +
          e(order[0].name) +
          ' first.</p>'
        : '') +
      '<h2>Private host companion</h2><p class=copy>Open Mealtime on the host laptop with the companion running. Only the host connects. Guests never need Bilt.</p>' +
      sp +
      (desktop
        ? '<a class="btn pill" href="http://localhost:45454/#plan=' +
          plan +
          '" target="_blank" rel="noopener noreferrer">Open host companion</a>'
        : '<div class=soft>The Bilt connection runs on the host laptop. You can finish planning here.</div>') +
      b('table', 'Back to the table', 'link') +
      '</div>',
  )
}
function biltAct(a) {
  return bilt(a === 'checkout')
}
