import { loadCities, newYork } from './cities.js'
import { currentPosition } from './opening-location.js'
import { cityFeed } from './city-feed.js'
import { searchScope, restaurantLookup, combineBranches } from './restaurant-search.js'
import { sautePan } from './saute-pan.js'
import { reservation, bookable } from './reservations.js'
import { neighborhood } from './districts.js'
import { pricedItems, entreeTier } from './menu-guide.js'
import { seatingInstant, futureSeating, futureMessage, nyClock, mealSummary } from './meal-time.js'
import { bookingSummary } from './meal-location.js'
import { agendaWatch } from './agenda.js'
import { findMenuUrl } from './menu-link.js'
import { menuSectionTitle, visibleMenu } from './menu-title.js'
import { partyPricing, policyChanged, policyExpiry, termsAdvice } from './party-terms.js'
import { nycMenu } from './nyc-menus.js'
import { directory, searchCity, sameVenue } from './nyc.js'
import { mountCityMap } from './city-map.js'
import { featuredKey, period } from './neighborhoods.js'
import {createExplorer,exploreHero,publicPlace,photo,hasPhoto} from './explore.js'
import { mountArea, areaLabel, distance, nearby, defaultRadius } from './area.js'
import { defaultOrder } from './dining.js'
import {openPreference} from './preferences.js'
import { installPageSwipes } from './page-swipe.js'
import { installMealSwipes, collapseMeal } from './meal-swipe.js'
import icons from './icons.js'
import { feedback, installFeedback, pending, settlePlate, settleSelection, openRestaurant, nextVote } from './feedback.js'

import {canAlert,prepareAlerts,setAlerts} from './alerts.js'
const canUpgrade=()=>account?.username?.includes('~')
const guestUser=()=>account?.username?.startsWith('guest~')
const legacySession=()=>canUpgrade() && !guestUser()
const alertsOn=()=>get('alerts')===account?.username && globalThis.Notification?.permission==='granted'
const app = document.getElementById('app'),
  $ = (q) => app.querySelector(q),
  storage = localStorage
const get = (k, d) => JSON.parse(storage.getItem(k) || 'null') ?? d,
  set = (k, v) => storage.setItem(k, JSON.stringify(v))
let activeMap, pickerBack
let lastReview, biltState = {}, bookingPreview, cartTimer
let checks = new Map()
// Discard only the retired sample entries. Real meal links and identities stay intact.
const saved = get('meals', [])
if (saved.some((meal) => meal.demo)) {
  for (const meal of saved.filter((meal) => meal.demo)) storage.removeItem('guest-' + meal.id)
  set(
    'meals',
    saved.filter((meal) => !meal.demo),
  )
}
let account,
  afterLogin,
  loginBack,
  meals = [],
  mid = '',
  code = '',
  m,
  screen = 'home',
  catalog = [],
  draft,
  selected,
  focused,
  link,
  websocket,
  returnTo,
  loading = false,
  retry,
  snack,
  day = '',
  viewVote = 0,
  pickedTime,
  decline = false
const e = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const ic = (i, d = 21, c = 'currentColor') =>
  (icons[i] || icons.Info).replaceAll('"21"', `"${d}"`).replace('currentColor', c)
const sp = '<div class=sp></div>'
const ava = (g, d = 34) =>
  `<div class="ava fallback" ${d ? `style="width:${d}px;height:${d}px"` : ''}>${e(g.name.slice(0, 1))}</div>`
const faces = (g = m.guests, d = 33) =>
  `<div class=faces>${g
    .slice(0, 6)
    .map((a) => ava(a, d))
    .join('')}${g.length > 6 ? ' +' + (g.length - 6) : ''}</div>`
const when = (v, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Date(v + 'T12:00').toLocaleDateString('en-US', opts)
const iso = (d) =>
  [d.getFullYear(), ('0' + (d.getMonth() + 1)).slice(-2), ('0' + d.getDate()).slice(-2)].join('-')
const today = () => nyClock().date,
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
  `<button type="button" class="${c}" data-a="${e(a)}" ${attrs}>${c.startsWith('btn') ? '<span class="btn-label">' + s + '</span>' : s}</button>`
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
const backButton = (action, text, css = 'btn') => b(action, text, css, 'data-nav=back')
const ball = (a, i, label, back = false) => {
  const nav = i === 'X' ? ' data-nav=close' : back ? ' data-nav=back' : ''
  const name = label || (i === 'X' ? 'Close' : names[a] || 'Back')
  return b(a, ic(i), 'ball', `aria-label="${e(name)}"${nav}`)
}
const plate = `<svg class="plate" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
  <g fill="none" stroke="currentColor">
    <circle cx="22" cy="22" r="12.5" stroke-width="1.65"/>
    <circle cx="22" cy="22" r="9" stroke-opacity=".42" stroke-width="1.2"/>
  </g>
  <g class="knife" fill="var(--r)">
    <path d="M23.4 9.5c0-1-1-1.4-1.7-.6-2.6 3-2.9 8.1-2.9 13.1l2.1 1.2-.4 10.6a1.5 1.5 0 0 0 3 0Z"/>
  </g>
  <g class="fork" fill="none" stroke="var(--r)" stroke-linecap="round">
    <path d="M22 17v10" stroke="var(--paper)" stroke-width="4.8"/>
    <path d="M19.3 9v6a2.7 2.7 0 0 0 5.4 0V9M22 9v8" stroke-width="1.65"/>
    <path d="M22 18v16" stroke-width="2.7"/>
  </g>
</svg>`
function accountButton() {
  if (account) return b('profile', plate, 'plate-button', 'aria-label="My profile"')
  return b('profile', plate + '<span>Sign in<span class="signup-label"> / Sign up</span></span>',
    'plate-button account-entry', 'aria-label="Sign in / Sign up"')
}
const bar = (
  back = 'table',
  title = '',
  action = 'share',
  icon = 'Share',
  left = 'ChevronLeft',
) =>
  `<div class=top>${ball(back, left, null, true)}<div class=bar-title>${title}</div>${action ? ball(action, icon) : '<div></div>'}</div>`
const foot = (s) => `<div class=foot>${s}</div>`
const place = (p, a, sub = p.kind, last = '') =>
  b(
    a,
    `<img src=${photo(p)} alt=""><div class=short><div class=name>${e(p.name)}</div><div class=sm>${e(sub)}</div></div>${last}`,
    'place',
  )
const toggle = (n, t, v) =>
  `<label class="between toggle">${t}<input type=checkbox name="${n}" ${v ? 'checked' : ''}></label>`
const input = (n, t, val = '', type = 'text', rest = '') =>
  `<label>${t}<input name="${n}" type="${type}" value="${e(val)}" ${rest}></label>`
const field = (i, t, v) =>
  `<div class="between line"><span class=row>${ic(i, 18)}${t}</span><b>${e(v)}</b></div>`
const linkout = (href, label, primary = false) => {
  const content = label + ' ' + ic('ArrowUpRight', 16)
  return `<a class="${primary ? 'btn' : 'link'}" target=_blank rel="noopener noreferrer" href="${e(href)}">${primary ? '<span class=btn-label>' + content + '</span>' : content}</a>`
}
function decision(message, label) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = 'pref-menu'
    dialog.setAttribute('aria-label',label)
    dialog.innerHTML = `<form method=dialog class=stack style="flex-direction:column"><p class=copy>${e(message)}</p>
      <button class=link value=cancel autofocus>Cancel</button>
      <button class=btn value=yes>${e(label)}</button></form>`
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'yes')
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}
function toast(s) {
  document.getElementById('toast').textContent = s
  clearTimeout(snack)
  snack = setTimeout(() => (document.getElementById('toast').textContent = ''), 3800)
}
const modalPages = [
  'areaPicker',
  'cityMap',
  'pick',
  'rsvp',
  'edit',
  'settings',
  'add',
  'login',
  'signup',
  'linkEmail',
  'slots',
  'review',
  'share',
  'confirm',
  'create',
]

const explore=createExplorer({b,ic,e,draw,accountButton,app,go,toast,watchVenues,warmMenu,currentPosition,
  preferences: () => ({ cuisine: account?.cuisine, favorites: account?.favorites, feed: connected() && biltState.dining ? feed : null }),
})
const onAgenda = () => !!account && !mid && ['explore','home'].includes(screen)
const watchAgenda = agendaWatch(onAgenda, async () => {
  const before = meals, owner = account
  const { date, time } = nyClock()
  const stale = feed?.date !== date || feed.slot !== period(time / 60)[0]
  const data = await api('session', stale ? { feed: true } : {}).catch(error => { syncStatus(true); throw error })
  syncStatus(false)
  if (!onAgenda() || owner !== account || meals !== before) return
  if (data.account?.username !== account.username) return location.reload()
  if ('feed' in data) feed = data.feed
  if (!data.bilt?.dining) feed = null
  if (JSON.stringify(data.meals) === JSON.stringify(before)) return
  meals = data.meals
  if (screen === 'home' && !$('.meal-item.revealed') && !$('.plate-button.opening')) homePage()
  else updateAlert()
})
const planKey = v => 'seen:' + account.username + ':' + v.id
function unseenPlan(v) {
  if (!account || v.pending || v.host) return false
  const last = storage.getItem(planKey(v))
  return last ? last !== v.version : !!(v.done || v.reopened)
}
function updateAlert() {
  const target = $('.agenda-alert')
  if (!target) return
  const next = meals.filter(v => !v.declined && v.date >= today() &&
    (v.invited || v.needsReply || v.ask != null || v.menuReply || v.approvals > 0 || unseenPlan(v))).sort((a,b) => a.date.localeCompare(b.date) || a.time-b.time)[0]
  if (!next) { target.replaceChildren(); return }
  const question = next.ask != null
  const label = next.invited ? 'Dinner invitation' : next.needsReply ? 'New date · Please reply' : question ? 'Can you do ' + fmt(next.ask) + '?' :
    next.menuReply ? 'Review required menu' :
    !next.approvals ? next.done ? agendaBookingLabel(next) : next.reopened ? 'Planning reopened' : 'Plan updated' :
    next.approvals + (next.approvals === 1 ? ' guest needs approval' : ' guests need approval')
  target.innerHTML = b('open:' + next.id, ic(question ? 'LockKeyhole' : 'UsersRound',19) +
    '<span><strong>' + e(label) + '</strong><small>' + e(next.title) + ' · ' + when(next.date) +
    '</small></span>' + ic('ChevronRight',17), 'agenda-action')
}
function syncAgenda() {
  watchAgenda()
  updateAlert()
}
let pageBack='home', pageState
const pages = installPageSwipes(app, () => loading, page => {
  clearTimeout(cartTimer)
  explore.leave()
  if (screen === 'home' && page.screen === 'explore') {
    page.y = 0
    queueMicrotask(explore.resetOpening)
  }
  activeMap?.destroy()
  activeMap = page.map
  screen = page.screen
  queueMicrotask(syncAgenda)
  queueMicrotask(() => pageState.previews?.pump())
  if (screen === 'explore') queueMicrotask(explore.resume)
  if (screen === 'home' || screen === 'joinLink') leaveMeal()
  pageState = page.state
  ;({ previewPlace, previewBack, pageBack, selected, pickedTime, focused, lastReview } = pageState)
})
function draw(html, css = '') {
  pages.resetSwipe()
  explore.leave()
  activeMap?.destroy()
  activeMap = null
  // Commands can change the selection before pushing the next page.
  pageState = { previewPlace, previewBack, pageBack, selected, pickedTime, focused, lastReview }
  const pageName = m?.booked && screen === 'table' ? 'done' : screen
  const previous = app.firstElementChild?.dataset.screen ?? pages.previous()
  const focus = app.querySelector('button:focus-visible')?.dataset.a
  app.innerHTML = `<section data-screen="${pageName}" style="${css}">${html}</section>`
  syncAgenda()
  if (previous === pageName && focus) {
    app.querySelector('button[data-a="' + CSS.escape(focus) + '"]')?.focus({ preventScroll: true })
  }
  if (previous !== pageName) {
    const fromMasthead = ['home', 'explore'].includes(previous) &&
      ['home', 'explore', 'profile', 'login'].includes(pageName)
    if (previous && !fromMasthead && !['pick', 'around', 'detail', 'browse'].includes(pageName) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      app.firstElementChild.animate([{ opacity: 0.76 }, { opacity: 1 }], {
        duration: 115,
        easing: 'ease-out',
      })
    }
    const target =
      app.querySelector('h1') || app.querySelector('.bar-title') || app.firstElementChild
    target.tabIndex = -1
    target.focus({ preventScroll: true })
    const title =
      app.querySelector('h1')?.textContent?.trim() ||
      app.querySelector('.bar-title')?.textContent?.trim()
    document.title = title || 'Meal planner'
  }
}
installFeedback(app, () => loading)
installMealSwipes(app, () => loading)
function saveMeal(added = false) {
  if (account && m.me && m.version) storage.setItem(planKey(m),m.version)
  if (!account || (!added && !meals.some(v => v.id === mid))) return
  const list = meals.filter((v) => v.id !== mid)
  if (m.closed) meals = list
  if (!m.me && !m.pending) return
  if (m.pending) {
    meals = [...list, { ...m, ...mealSummary(m), guests: [] }]
    return
  }
  list.push({
    id: mid,
    title: m.title,
    area: m.area,
    date: m.date,
    ...mealSummary(m),
    version: m.version,
    guests: m.guests,
    host: m.host,
    ...bookingSummary(m),
    approvals: m.host && !m.booked ? m.requests.length : 0,
    reopened: !!m.reopened,
    declined: m.me.declined,
    excluded: !!m.me.excluded,
    needsReply: !!m.me.needsReply,
  })
  meals = list.slice(-60)
}
async function api(action, params = {}) {
  const preview = action === 'venueMenu' && params.preview === true
  const r = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(preview
      ? { action, pid: params.pid, preview }
      : ['signin','signup','linkEmail'].includes(action) ? { action, ...params }
      : { username: account?.username, mid, code, ...params, action }),
    ...(preview && { priority: 'low' }),
    signal: AbortSignal.timeout(action === 'checkTables' || action.startsWith('bilt') || m?.agreement && ['guestJoin','join','reply','permit'].includes(action) ? 65000 : 24000),
  })
  const v = await r.json()
  if (r.status === 401) location.reload()
  if (!r.ok || v.error) throw Error(v.error || 'Could not complete that request.')
  return v
}
async function change(a, x = {}) {
  const next = await api(a, x)
  if(next.guestAccount){
    account=next.guestAccount
    delete next.guestAccount
    storage.setItem('accountChange',String(Date.now()))
    a='join'
  }
  if (a === 'create') { mid = next.id; checks.clear() }
  // A guest's own menu choice doesn't change the restaurant or table behind
  // the receipt. Keep swipe-back unless another edit arrived in the meantime.
  const guestMenu = a === 'menu' && !m.host && !m.booked && !m.menuRequired && next.rev === m.rev + 1
  if (a !== 'link' && a !== 'message' && !guestMenu) pages.clear()
  m = next
  if (a === 'vote' || a === 'reply' || a === 'slots' || m.proposal?.pid!==selected ||
      (pickedTime!=null && pickedTime!==m.proposal?.time)) selected = pickedTime = null
  saveMeal(a === 'create' || a === 'join')
  if (
    a === 'confirm' ||
    a === 'create' ||
    (a === 'join' && !x.declined && !next.pending) ||
    (a === 'respond' && x.yes)
  )
    feedback('success')
  else if (['vote', 'respond', 'add', 'menu'].includes(a)) feedback()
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
  if (!mid || document.hidden || !navigator.onLine) return
  const s = new WebSocket(location.origin.replace(/^http/, 'ws') + '/live')
  websocket = s
  s.onopen = () => {
    s.send(JSON.stringify({ mid, code }))
    void refresh()
  }
  s.onmessage = (event) => {
    if (s !== websocket || !m || JSON.parse(event.data).revision <= m.rev) return
    if (loading) missedUpdate = true
    else refresh()
  }
  s.onclose = () => {
    retry = setTimeout(connect, 4000)
  }
}
let missedUpdate = false, readingMeal = false, syncFailed = false
function syncStatus(failed) {
  if (syncFailed === failed) return
  syncFailed = failed
  toast(failed ? 'Connection lost. Showing the last update. Retrying…' : 'Back online. Plan refreshed.')
}
async function refresh(updatedMeal) {
  if (!mid || !m || loading || document.hidden) return
  if (readingMeal) { missedUpdate = true; return }
  readingMeal = true
  const last = m,
    token = account
  try {
    const v = updatedMeal ?? await api('read')
    if (last !== m || token !== account || !v.rev || v.rev < m.rev) return
    syncStatus(false)
    const previousPlace = p => last.places?.find(place => place.id === p.id)
    const expired = v.places?.some(p => {
      const previous = previousPlace(p)?.times
      return previous && (!p.times || previous.some(time => !p.times.includes(time)))
    }) || (last.recoverable?.length || 0) > (v.recoverable?.length || 0)
    const changed = v.places?.filter(p => policyChanged(previousPlace(p), p)) || []
    const timingChanged = JSON.stringify(v.timing) !== JSON.stringify(last.timing)
    const menuChanged = v.menuQuote?.version !== last.menuQuote?.version
    const autoChanged = v.autoUntil !== last.autoUntil || v.autoPaused !== last.autoPaused
    if (v.rev === m.rev && !menuChanged && !timingChanged && !expired && !changed.length && !autoChanged && v.checking===last.checking) return
    if (expired && !v.booked && !v.checking && last.guests?.length===v.guests?.length) toast('Availability changed. Recheck before booking.')
    const sameReview = !menuChanged && !timingChanged && !expired && v.bookingRev != null && v.bookingRev === last.bookingRev
    const disputeChanged = changed.some(p => !!p.policyReview !== !!previousPlace(p)?.policyReview ||
      p.termsState !== previousPlace(p)?.termsState ||
      !!p.termsUnclear !== !!previousPlace(p)?.termsUnclear)
    if (!sameReview || disputeChanged) pages.clear()
    m = v
    saveMeal()
    // Evidence alone should not close a menu or interrupt an active form.
    if (sameReview && !autoChanged && v.checking===last.checking && v.rev === last.rev && !disputeChanged && screen !== 'reserve') {
      const panel = $('.reservation-terms')
      for (const p of changed) {
        if (panel?.dataset.pid === p.id) void fillTerms(p)
        if (screen === 'table' && p.rule && !policyResult(p)) void loadPolicy(p.id)
      }
      return
    }
    if (sameReview && ['review','reserve','manageBooking'].includes(screen)) {
      const place = changed.find(p => p.id === lastReview?.pid)
      if (place) {
        if (screen === 'review') review()
        if (screen === 'reserve' && (needsTermsCheck(place, lastReview.time) || policyResult(place)?.status !== 'verified')) return go('review')
      }
      return
    }
    if (v.closed) return go('closed')
    if (last.proposal?.pid !== v.proposal?.pid || last.proposal?.time !== v.proposal?.time) selected = pickedTime = null
    if (v.pending && !last.pending) return go('pending')
    if (screen === 'rsvp' && v.agreement?.id !== last.agreement?.id && !v.booked) {
      toast('The plan changed. Review it again.')
      return go(v.invited ? 'invitation' : 'table')
    }
    if (v.dateVersion !== last.dateVersion && ['rsvp','receipt','checkout','edit'].includes(screen)) {
      toast('The date changed. Review the new date before continuing.')
      return go(v.invited ? 'invitation' : 'table')
    }
    if (screen === 'rsvp' && timingChanged && !v.booked && !v.reserving && !v.closedForMe) {
      updateReplyTime(last)
    }
    if (v.invited || v.pending) {
      if (screen === 'rsvp' && v.timing?.state === 'reserving') return go('invitation')
      if (screen === 'invitation' || screen === 'pending') render()
      return
    }
    if (screen === 'pending' && v.me) {
      history.replaceState(null, '', '#meal/' + mid)
      return go(v.ask ? 'ask' : 'table')
    }
    if (v.me && v.version !== last.version && !v.booked && !last.pending) toast('The plan changed. Check the latest details.')
    if (v.me?.declined && !last.me?.declined) return go('table')
    if (last.booked && !v.booked && v.me) return go('table')
    if (v.booked && !last.booked && v.me) return go('table')
    if (v.reserving && v.me) return go('table')
    if (screen === 'share') return share()
    if (!v.host && !v.suggest && (screen === 'add' || (screen === 'cityMap' && cityBack === 'add') ||
      (screen === 'pick' && (previewBack === 'add' || (previewBack === 'cityMap' && cityBack === 'add'))))) return go('table')
    if (['review','reserve','manageBooking'].includes(screen)) {
      if (screen === 'review' && resumeConfirmation(lastReview)) return
      toast('The meal changed. Review the table again.')
      return go('table')
    }
    if (screen === 'slots' && (v.guests.length !== last.guests.length || v.date !== last.date)) {
      toast('The meal changed. Recheck the table.')
      return go('table')
    }
    if ((screen === 'detail' || screen === 'drop') && !v.places?.some((p) => p.id === focused)) return go('table')
    if (screen === 'ask' && !m.ask) return go('table')
    if (screen === 'ask' && m.ask?.key !== last.ask?.key) return go('ask')
    if (screen === 'chat') return chat(last)
    if (!modalPages.includes(screen) && !document.activeElement?.matches('input,textarea')) {
      let y = scrollY
      render()
      scrollTo(0, y)
    }
  } catch (error) {
    if (m === last && last.invited && /invitation is closed/i.test(error.message)) {
      pages.clear()
      return go('closed')
    }
    if (m === last) syncStatus(true)
  } finally {
    readingMeal = false
    if (!loading && missedUpdate) { missedUpdate = false; void refresh() }
  }
}
setInterval(refresh, 5500)
window.addEventListener('offline', () => { disconnect(); syncStatus(true) })
window.addEventListener('online', () => {
  if (!sessionReady) return run(boot)
  connect()
  if (mid) void refresh()
  else { syncStatus(false); watchAgenda() }
})
window.addEventListener('pageshow', () => { if (mid) void refresh() })
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    refresh()
    pageState?.previews?.pump()
    if (!websocket || websocket.readyState > 1) connect()
  } else disconnect()
})
// Only forward navigation keeps a page. Saves, redirects and live updates
// replace the affected screens instead of making them reachable by swiping.
function push(s) {
  if (!app.firstElementChild || screen === s || ['login', 'signup', 'linkEmail'].includes(screen)) return go(s)
  pages.push(screen, activeMap, pageState)
  activeMap = null
  showPage(s)
}
function go(s) {
  if (screen !== s) pages.unwind(s)
  showPage(s)
}
function returnWithPlace(destination) {
  go(destination)
  // The server appends the saved venue, but the table sorts rows by availability.
  const addedPlace = destination === 'create' ? $('.picked-place:last-child') :
    $('.choice [data-a="detail:' + CSS.escape(m.places.at(-1).id) + '"]')?.closest('.choice')
  // Position the list before the outgoing screen fades, even with reduced motion.
  addedPlace?.scrollIntoView({block:'nearest', behavior:'instant'})
  return { addedPlace }
}
function showPage(s) {
  clearTimeout(cartTimer)
  const fromCalendar = screen === 'home' && s === 'explore'
  screen = s
  render()
  window.scrollTo(0, s === 'chat' ? document.body.scrollHeight : 0)
  if (fromCalendar) explore.resetOpening()
}
function leaveMeal() {
  disconnect()
  mid = code = ''
  m = null
  history.replaceState(null, '', location.pathname)
}
function home() {
  leaveMeal()
  go('home')
}
function saveMealRoute() {
  // Keep the validated invite reloadable until the reply is saved.
  if (m.invited && code) history.replaceState(null, '', '#join/' + mid + '/' + code)
  else if (m.invited || m.me || m.pending) {
    code = ''
    history.replaceState(null, '', '#meal/' + mid)
  }
}
async function openMeal(i, c = '', navigate = go) {
  disconnect()
  checks.clear()
  mid = i
  code = c==='question'?'':c
  selected = pickedTime = null
  link = ''
  try {
    m = await api('read')
  } catch (err) {
    home()
    throw err
  }
  saveMeal()
  saveMealRoute()
  connect()
  if(m.host && m.checkout && biltState.staging && !m.reserving && (sessionStorage.biltMid===mid || (m.checkout.handedOff && ['OPEN','PROCESSING'].includes(m.checkout.status) && get('returnCart:'+mid)))){
    storage.removeItem('returnCart:'+mid)
    navigate('checkout')
    return checkCart(false)
  }
  if(c==='question' && !m.ask) toast('That time question has closed. Here’s the latest plan.')
  navigate(
    m.closed
      ? 'closed'
      : m.invited
        ? 'invitation'
        : m.pending
          ? 'pending'
          : m.ask
            ? 'ask'
            : 'table',
  )
}


let feed
let displayedPicks=[]
function suggestions(){
  const date = day >= today() ? day : today()
  const ranked = defaultOrder(explore.city()?.places || catalog, date, account?.cuisine)
  displayedPicks = bookable(ranked).filter(hasPhoto)
  return displayedPicks
}
let previewPlace, previewBack
function pickShelf(){
  const items=suggestions().slice(0,3)
  if(!items.length)return ''
  return `<div class=pick-shelf><div class="between pad"><h2>Places to try</h2>${b('allPicks','See all','link')}</div>
  <div class=pick-strip>${items.map((p,index)=>b('peek:'+index,`<img src=${photo(p)} alt=""><strong>${e(p.name)}</strong><span class=sm>${e(p.kind)} · ${e(p.address.split(',')[0])}</span>`,'pick-card')).join('')}</div></div>`
}
function allPicks(){
  draw(`${bar('home','<strong>Places to try</strong>',null)}<div class=pad>
   ${suggestions().map((p,i)=>place(p,'peek:'+i,`${p.kind} · ${p.address}`)).join('')}
   ${b('profile','Dining preferences','link mid-link')}</div>`)
}
// Menu responses only update the panel that requested them. Navigating away,
// voting or confirming a booking never waits on the menu.
const menus = new Map()
let seedRefresh = 0
const refreshAt = new Map()
const pendingMenus = new Map()
const previewMisses = new Set()
const menuPanel = '<div class="venue-menu trim" role="region" aria-label="Menu"></div>'
function menuSections(menu, opened = []) {
  if (!menu?.sections?.length) return ''
  const note = menu.shared ? '<p class=sm>Brand menu · Branch details can vary</p>' : ''
  return note + menu.sections.map(({ title, items, perPerson }, index) =>
    `<details class=menu-section ${(opened[index] ?? index === 0) ? 'open' : ''}>
      <summary>${e(menuSectionTitle(title))}${ic('ChevronDown', 16)}</summary>
      ${perPerson ? `<p class=copy><strong>${e(perPerson)} per person</strong></p>` : ''}
      <ul>${items.map(item => `<li><div><strong>${e(item.name)}</strong>
        ${item.description ? `<p class=sm>${e(item.description)}</p>` : ''}</div>
        <span>${e(item.price)}</span></li>`).join('')}</ul>
    </details>`).join('')
}
function menuContent(p, menu, opened) {
  return menuSections(menu, opened) +
    '<div class=menu-access><span class=sm role=status></span>' +
    linkout(findMenuUrl(p, menu), 'View menu') + '</div>'
}
function menuRequest(p) {
  const pid = featuredKey(p) || p.id
  const key = p.mapRef ? 'map:' + p.coordinates + ':' + p.name : pid
  // Local selections render on the same frame as the restaurant, even offline.
  if (key?.startsWith('nyc-') && !menus.has(key)) {
    const selection = visibleMenu(nycMenu(p))
    if (selection) {
      menus.set(key, selection)
      refreshAt.set(key, seedRefresh)
    }
  }
  // Imported, device-only suggestions do not trigger searches.
  if (key) return { key, params: p.mapRef ? { mapRef: p.mapRef } : { pid } }
}
function warmMenu(place, menu) {
  if (menu?.sections?.length) {
    if (menus.get(place.id)?.updatedAt > menu.updatedAt) return
    menus.set(place.id, visibleMenu(menu))
    previewMisses.delete(place.id)
    refreshAt.set(place.id, menu.updatedAt + 12*3600000)
    const price = document.querySelector('.venue-copy [data-tier="' + CSS.escape(place.id) + '"]')
    if (price) price.textContent = priceLabel(place.id)
  } else if (!document.hidden && !navigator.connection?.saveData) {
    const request = menuRequest(place)
    if (request && !(refreshAt.get(request.key)>Date.now())) return loadMenu(request, true)
  }
}
function loadMenu({key, params}, preview = false) {
  if (pendingMenus.has(key)) return pendingMenus.get(key)
  const previous = menus.get(key)
  const read = api('venueMenu', {...params, preview}).then(visibleMenu).then(menu => {
    const latest = menus.get(key)
    if (latest !== previous && latest?.sections?.length &&
      (!menu?.sections?.length || latest.updatedAt >= menu.updatedAt)) return latest
    if (!Array.isArray(menu?.sections)) return null
    if (menu.sections.length || (!previous?.sections.length && (!previous?.source || menu.source))) {
      menus.set(key, menu)
      const price = document.querySelector('.venue-copy [data-tier="' + CSS.escape(key) + '"]')
      if (price) price.textContent = priceLabel(key)
    }
    if (preview && !menu.sections.length && !previous?.sections.length) previewMisses.add(key)
    else previewMisses.delete(key)
    const ttl = !menus.get(key)?.sections.length ? 60000 : menu.updatedAt ? 12 * 3600000 : 1800000
    refreshAt.set(key, Date.now() + ttl)
    return menu
  }).catch(() => null).finally(() => pendingMenus.delete(key))
  pendingMenus.set(key, read)
  return read
}
// Each page owns its queue. A covered page resumes on back navigation, and
// taps share pending reads but never wait behind the background queue.
function menuPreviews(target, page = pageState) {
  const queue = new Map()
  let running = 0
  function pump() {
    if (document.hidden || !app.contains(target) || navigator.connection?.saveData) return
    while (running < 4 && queue.size) {
      const [key, request] = queue.entries().next().value
      queue.delete(key)
      if (refreshAt.get(key) > Date.now() || pendingMenus.has(key)) continue
      running++
      loadMenu(request, true).finally(() => {
        running--
        pump()
      })
    }
  }
  function add(places) {
    // Seed every local selection before starting any network work.
    for (const place of places) {
      const request = menuRequest(place)
      if (request) queue.set(request.key, request)
    }
    pump()
  }
  page.previews = { add, pump, clear: () => queue.clear() }
  return page.previews
}
function priceLabel(key) {
  const tier = entreeTier(menus.get(key), key)
  return tier ? ' · ' + tier : ''
}
function watchVenues(places, list) {
  const previews = menuPreviews(list)
  const nearby = new Map()
  const observer = new IntersectionObserver(entries => {
    let changed = false
    for (const { target: row, isIntersecting } of entries) {
      const index = Number(row.dataset.a.split(':')[1])
      if (!isIntersecting || !app.contains(row)) {
        if (nearby.delete(index)) changed = true
        continue
      }
      const p = places[index]
      if (p.rule && !recentPolicy(p.id)) void loadPolicy(p.id)
      nearby.set(index, p)
      changed = true
    }
    if (!changed) return
    // A fling replaces the pending window. Leave in-flight requests alone
    // so a tap or a return to the same card can still share the response.
    previews.clear()
    previews.add([...nearby].sort(([a], [b]) => a - b).map(([, p]) => p))
  }, { rootMargin: '0px 0px 760px' })
  return {
    observe(row) {
      const place = places[Number(row.dataset.a.split(':')[1])]
      const key = menuRequest(place)?.key
      const price = row.querySelector('.price-tier')
      if (price && key) {
        price.dataset.tier = key
        price.textContent = priceLabel(key)
      }
      observer.observe(row)
    },
    disconnect() {
      observer.disconnect()
      previews.clear()
    },
  }
}
async function fillMenu(p) {
  const panel = $('.venue-menu')
  const request = menuRequest(p)
  if (!request) return panel.remove()
  const { key } = request
  const previous = menus.get(key)
  const saved = !!previous?.sections.length
  const fresh = !previewMisses.has(key) && refreshAt.get(key) > Date.now()
  const emptyMessage = url => {
    if (url.startsWith('https://www.google.com/search?')) return 'Search for this restaurant’s menu below.'
    if (/\.pdf$/i.test(url)) return 'Open the PDF to see the menu.'
    return 'See the restaurant’s website for current dishes.'
  }
  panel.innerHTML = menuContent(p, previous)
  const status = panel.querySelector('[role=status]')
  if (fresh) {
    if (!saved) status.textContent = emptyMessage(panel.querySelector('a').href)
    return
  }
  const hint = !saved && setTimeout(() => {
    if (panel.isConnected) status.textContent = 'Prepping supper...'
  }, 400)
  const menu = await loadMenu(request)
  clearTimeout(hint)
  if (!panel.isConnected) return
  if (!saved) {
    const link = panel.querySelector('a')
    if (menu?.source) link.href = findMenuUrl(p, menu)
    status.textContent = menu?.sections?.length ? '' : emptyMessage(link.href)
    // Keep the link focused when dishes arrive above it.
    if (menu?.sections?.length) panel.insertAdjacentHTML('afterbegin', menuSections(menu))
    return
  }
  if (!menu?.sections?.length || (menu.updatedAt || 0) <= (previous.updatedAt || 0)) return
  // An open accordion or a focused menu is already being read. Keep it stable.
  if (panel.contains(document.activeElement) || panel.getBoundingClientRect().top < 0) return
  const opened = [...panel.querySelectorAll('.menu-section')].map(section => section.open)
  panel.innerHTML = menuContent(p, menu, opened)
}
const policies = new Map(), policyReads = new Map()
function recentPolicy(pid) {
  const entry = policies.get(pid)
  return entry?.until > Date.now() ? entry.result : undefined
}
function policyResult(p) {
  if (p.policy?.status === 'unavailable') return p.policy
  const cached = recentPolicy(p.id)
  const current = p.policy && policyExpiry(p.policy) > Date.now() ? p.policy : undefined
  return (current?.checkedAt || 0) >= (cached?.checkedAt || 0) ? current || cached : cached
}
function policyDisputed(p) {
  const result = policyResult(p) || policies.get(p.id)?.result
  return !!(p.policyReview || result?.policyReview || result?.status === 'changed')
}
function needsTermsCheck(p, time) {
  return policyDisputed(p) || p.termsPending ||
    (time != null && p.slotTerms?.[time] != null ? p.slotUnclear?.includes(time) : p.termsUnclear)
}
const termsPanel = '<div class=reservation-terms></div>'
function reservationTerms(p, additional = []) {
  const time = ['review','reserve'].includes(screen) && lastReview?.pid === p.id ? lastReview.time : undefined
  const disputed = needsTermsCheck(p, time)
  const count = m?.places?.some(place => place.id === p.id) && m.guests?.length
  // A newer public check can arrive just before the updated meal. Never
  // display a superseded price while waiting for that meal revision.
  const scoped = policyDisputed(p) && !p.policyReview ? '' : p.slotTerms?.[time] ?? p.terms
  const hasMinimum = p.minimum && count >= p.threshold && scoped
  const rule = disputed ? (scoped ? '' : 'Check current requirements with the restaurant.') :
    hasMinimum ? '' : p.rule
  const advice = disputed ? '' : termsAdvice(p.slotStates?.[time] ?? p.termsState)
  const terms = [...new Set([rule, scoped, advice, ...additional].map(t => t?.trim()).filter(Boolean))]
  if (!terms.length) return ''
  // Checkout already shows the subtotal for diners who chose family style.
  const cost = screen !== 'checkout' && !disputed && !hasMinimum && partyPricing(p, count, m?.menuQuote).detail
  const result = policyResult(p)
  const saved = p.rule && !disputed && result?.status !== 'verified'
  return `<h2>Reservation terms</h2>
    ${saved ? '<p class="sm saved-terms">Confirm current terms with the restaurant before booking.</p>' : ''}
    ${terms.map(t => '<p class=copy>' + e(t) + '</p>').join('')}
    ${cost ? '<p class=party-share>' + e(cost) + '</p>' : ''}`
}
function loadPolicy(pid) {
  if (!policyReads.has(pid)) {
    policyReads.set(pid, api('checkPolicy', {pid})
      .catch(() => ({status:'unavailable'}))
      .then(result => {
        const previous = policies.get(pid)?.result
        if (result.status === 'unavailable' && (previous?.policyReview || previous?.status === 'changed'))
          result.policyReview = true
        policies.set(pid,{result,until:policyExpiry(result)})
        // Matching runs on the server. Reconcile after the public check,
        // without keeping a diner waiting to reply or see the shortlist.
        const place = m?.places?.find(p => p.id === pid)
        if (place?.rule) void refresh()
      })
      .finally(() => policyReads.delete(pid)))
  }
  return policyReads.get(pid)
}
async function fillTerms(p) {
  if (!p?.rule && !p?.terms && !p?.slotTerms && !p?.termsState) return
  const panel = $('.reservation-terms')
  if (!panel) return
  panel.dataset.pid = p.id
  panel.innerHTML = reservationTerms(p)
  if (!p.rule || policyResult(p)) return
  await loadPolicy(p.id)
  if (panel.isConnected) panel.innerHTML = reservationTerms(p)
}
function showPick(){
  const p=previewPlace
  const adding = previewBack === 'add' || (previewBack === 'cityMap' && cityBack === 'add')
  const action = adding ? b('addBranch',returnTo === 'create' ? 'Add to meal' : 'Add to shortlist') : b('planPick','Plan a meal here')
  draw(`${bar(previewBack,'<strong>Restaurant</strong>',null)}<div class=pad>
  ${p.id?.startsWith('nyc-') && !hasPhoto(p) ? '' : exploreHero(p)}<h1>${e(p.name)}</h1>
  <div class=pick-details><p class=copy>${e(p.kind)} · ${e(p.address)}</p>
  ${previewBack !== 'cityMap' && ['add','explore','browse'].includes(previewBack) && Number.isFinite(p.lat) && (p.photo || p.id) ? b('branchMap',ic('Map',17) + 'Show on map','link') : ''}
  ${termsPanel}${menuPanel}
  ${linkout('https://maps.apple.com/?q='+encodeURIComponent(p.coordinates||p.name+' '+p.address),'Directions')}
  </div></div>${foot(action)}`)
  fillMenu(p)
  fillTerms(p)
}
const isHostComputer = () => !window.webkit?.messageHandlers?.share && !/iPhone|iPad|Android/.test(navigator.userAgent)
const connected = () => biltState.connected && biltState.until > Date.now()
function pairedStatus() {
  if (!biltState.member || connected() || !m?.host) return ''
  const until = biltState.pairedUntil
  if (!(until > Date.now())) return ''
  const time = at => e(new Date(at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}))
  const status = biltState.pairedRetryAt > Date.now() ?
    'Bilt checks paused on your other device until ' + time(biltState.pairedRetryAt) :
    'Bilt connected on another device until ' + time(until)
  return '<p class=sm role=status>' + status +
    '. Check tables and approve bookings on that device.</p>'
}
let pollingConnection = false
async function syncConnection() {
  if (document.hidden || loading || !account || !biltState.member || pollingConnection ||
      !['bilt','check','connection','table'].includes(screen) || (screen !== 'connection' && (!m?.host || m.booked))) return
  const before = biltState, previous = account, page = screen
  pollingConnection = true
  try {
    const next = await api('biltState')
    if (before !== biltState || previous !== account || page !== screen || loading) return
    const changed = ['member','connected','tables','until','pairedUntil','pairedRetryAt','retryAt','dining','diningMeal'].some(k => before[k] !== next[k])
    biltState = next
    if (changed && !document.querySelector('dialog[open]')) {
      const top = scrollY
      render()
      scrollTo(0, top)
    }
  } catch { /* The meal connection has its own retry and offline indicator. */ }
  finally { pollingConnection = false }
}
setInterval(syncConnection, 20000)
document.addEventListener('visibilitychange', syncConnection)
function memberControls() {
  if (!biltState.member) return ''
  if (pairedStatus() && !isHostComputer()) return pairedStatus() + b('handoff','Share my laptop link','link')
  if (!connected() && !isHostComputer()) return '<p class=copy>Connect Bilt on your laptop with the same account. You can keep planning on this phone.</p>' +
    (m?.host ? b('handoff','Share my laptop link','link') : '')
  if (!connected()) return pairedStatus() + `<h2>Connect Bilt</h2><p class=copy>Run the laptop companion before signing in. Bilt requests account management access. Checking availability never books a table.</p>
    <details class=setup><summary>How to connect ${ic('ChevronDown',16)}</summary><p class=copy>On this computer, run <code>npm run host</code> from Mealtime. Leave it running for the return from Bilt. Sign in here and approve Bilt access for up to 15 minutes.</p>
    ${linkout('http://localhost:45454/', 'Check laptop companion')}</details>${sp}
    ${b('connectBilt','Connect Bilt')}`
  return `<div class=dining-note><strong>${ic('CircleCheck',18)}Bilt connected</strong>
  <p>Until ${e(new Date(biltState.until).toLocaleTimeString())} · ${biltState.tables ? 'Live table checks enabled' : 'Table checks unavailable'}</p>
  ${biltState.retryAt > Date.now() ? '<p>Checks paused until ' + e(new Date(biltState.retryAt).toLocaleTimeString()) + '.</p>' : ''}
  <details><summary>Private dining preferences ${ic('ChevronDown',16)}</summary>
  <p>Use 90 days of Bilt Card dining and matching offers to sort Explore${m && !m.booked ? ' and break ties for this meal' : ''} until this connection ends. Your group sees only the table order.</p>
  ${!biltState.dining || (m && !m.booked && biltState.diningMeal !== m.id) ? b('privateDining:on', biltState.dining ? 'Use for this meal instead' : 'Use my dining preferences','link') : ''}
  ${biltState.dining ? b('privateDining:off','Stop using my preferences','link') : ''}
  <p>Check the last 90 days of Bilt Card activity and current offers once. Only you see the result. This won’t change your preferences.</p>
  ${b('checkDining','Check once without saving','link')}
  <div id=diningCheck role=status></div>
  </details>
  ${b('disconnectBilt','Disconnect Bilt','link')}</div>`
}
function routeLabel(route) {
  if (route?.payment) return 'Card or deposit · ' + (route.method === 'redirect' && connected() ? 'Bilt link' : 'Restaurant')
  if (route?.method === 'redirect' && connected()) return route.platform + ' via Bilt'
  if (route?.method === 'api' && connected() && biltState.booking) return 'Reserve with Bilt' + (route.platform ? ' via ' + route.platform : '')
  return 'Contact restaurant'
}
function availabilityPage(result = lastAvailability) {
  if (result?.checked && Date.now()-result.checked>=300000) result=lastAvailability=null
  const {pid,date,time,count} = tableQuery
  draw(`${bar('connection','<b>Live availability</b>',null)}<div class=pad>
    <h1>Find a table</h1>${sp}
    <form id=tableQuery class=stack><label>Restaurant<select name=pid>${catalog.map(p =>
      '<option value="' + e(p.id) + '"' + (pid === p.id ? ' selected' : '') + '>' + e(p.name) + '</option>').join('')}</select></label>
    ${input('date','Date',date,'date','min="'+today()+'" required')}
    <div class=duo>${input('time','Local time',hm(time),'time','required')}${input('count','Guests',count,'number','required min=1 max=32')}</div></form>
    ${sp}<div role=status>${result ? result.error ? '<p class=copy>'+e(result.error)+'</p>' :
      '<h2>'+e(catalog.find(p=>p.id===pid).name)+'</h2><p class=sm>' + when(date) + ' · Party of '+count+'</p>' +
      (result.times.length ? '<p class=copy>Choose a time to start a plan.</p>' +
      Object.entries(Object.groupBy([...result.times].sort((a,b)=>a-b), t=>routeLabel(result.routes?.[t])))
        .map(([label,times])=>'<h2>'+e(label)+'</h2><div class=row style="flex-wrap:wrap">'+
          times.map(t=>b('planTime:'+t,fmt(t),'tag')).join('')+'</div>').join('') : '<p class=copy>No availability returned for this search.</p>') : ''}</div>
    </div>${foot(b('queryBilt','Check with Bilt'))}`)
  const form = $('#tableQuery')
  form.oninput = () => {
    lastAvailability = null
    app.querySelector('[role=status]').textContent = ''
  }
}
let tableQuery, lastAvailability
function connectionPage() {
  draw(`${bar(m ? 'table' : pageBack,'<strong>Bilt connection</strong>',null)}<div class=pad>
    ${memberControls()}
    ${connected() && biltState.tables ? b('availability','Find a table with Bilt','btn pill') : ''}
  </div>`)
}

function agendaBookingLabel(x) {
  return x.walkIn ? 'Confirmed · Walk-in' : x.menuPending ? 'Reserved · menu pending' : x.menuRequired ? 'Reserved · menu agreed' : 'Confirmed'
}
function homePage() {
  const list = meals.slice().sort((a, b) => a.date.localeCompare(b.date) || a.time - b.time)
  day = day || list.find((t) => t.date >= today())?.date || today()
  const start = nextDay(-((new Date(day + 'T12:00').getDay() + 6) % 7), day)
  const dateName = (d) => when(d, { weekday: 'long', month: 'short', day: 'numeric' })
  const rows = (arr) =>
    arr
      .map((x) => {
        const [h, ampm] = fmt(x.time).split(' ')
        const status = x.invited ? 'Invited · Reply' : x.needsReply ? 'New date · Reply again' : x.pending ? 'Awaiting approval' : x.declined
          ? x.excluded ? 'Not included' : 'Declined'
          : x.done
            ? agendaBookingLabel(x)
            : x.ask != null
              ? 'Reply about ' + fmt(x.ask)
              : x.waiting
                ? 'Waiting for private replies'
                : x.timing?.state === 'reserving' ? 'Awaiting confirmation'
                : x.menuReply ? 'Review required menu'
                : x.timing?.state === 'proposed' ? 'Proposed · ' + x.guests.length + ' going'
                : x.reopened ? 'Planning again' : x.guests.length + ' going'
        const row = b(
          'open:' + x.id,
          `<time><b>${h}</b><span>${ampm}</span></time>
      <div class=short><div class=name>${e(x.title)}</div><div class=sm>${e(x.address || x.area)}${!x.done && x.timing && x.time !== x.timing.original ? ' · originally ' + fmt(x.timing.original) : ''}</div>
      <div class=row>${faces(x.guests, 26)}<span class="${x.ask || x.done ? 'red' : ''}">${x.done ? ic('CircleCheck', 14) : ''}${status}</span></div></div>`,
          'meal-row',
          'aria-keyshortcuts="Delete"',
        )
        return `<div class=meal-item><div class=meal-track>${row}
          <button type=button class=meal-actions aria-expanded=false aria-label="Actions for ${e(x.title)}">${ic('Ellipsis', 20)}</button>
          ${b('removeMeal:' + x.id, ic('Trash2', 21) + '<span class=btn-label>Hide</span><small>from my list</small>',
            'delete-meal', `disabled aria-label="Hide ${e(x.title)} from my list"`)}
        </div></div>`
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
        `<div class="agenda-day${d === day ? ' selected-day' : ''}"><h2>${dateName(d)}</h2>${rows(list.filter((x) => x.date === d)) || '<p class=copy>No meals planned for this day.</p>'}</div>`,
    )
  draw(`<div class="pad datebook">
    <div class="between masthead"><span class=word>mealtime</span>
      <div class=row>
        ${b('explore', ic('Map', 23), 'ball', 'aria-label="Explore" title="Explore"')}
        ${accountButton()}
      </div>
    </div>
    <div class="between agenda-heading"><h1>My meals</h1></div>
    ${legacySession() ? b('upgrade','Keep my meals after this session expires','link') : ''}
    <div class="agenda-alert" aria-live="polite"></div>
    <div class="between calendar-head">
    <label class=month>${when(day, { month: 'long', year: 'numeric' })}${ic('ChevronDown', 17)}<input name="jump" aria-label="Jump to date" type="date" value="${day}"></label>
    <div class=row>${ball('day:' + nextDay(-7, day), 'ChevronLeft', 'Previous week')}${ball('day:' + nextDay(7, day), 'ChevronRight', 'Next week')}</div></div>
    <div class=week>${week}</div><div class=trim aria-hidden=true></div></div>
    ${list.length?`<div class="pad agenda">${agenda[0]}</div>`:''}
    ${pickShelf()}
    ${agenda.length>1?`<div class="pad agenda">${agenda.slice(1).join('')}</div>`:''}
    ${b('joinLink', 'Join with an invitation link', 'link mid-link')}
    ${foot(b('new', ic('Plus') + 'Plan a meal', 'btn pill'))}`)
}

// The built-in list is in Tribeca. Elsewhere, start with a blank list for local picks.
const showCatalog = (area) => !/,\s*(?!ny$)[a-z]{2}$/i.test(area) && /\b(tribeca|new york|nyc|manhattan)\b/i.test(area)
// Meal invitations still support a custom neighborhood or private meeting point.
function setupCityField(plan) {
  const field = $('#where')
  const list = document.createElement('datalist')
  list.id = 'plan-cities'
  field.setAttribute('list',list.id)
  field.after(list)
  const date = $('#plan [name=date]')
  const refresh = async () => {
    const query = field.value.trim()
    const cities = await loadCities().catch(()=>null)
    if (!cities || !field.isConnected || query !== field.value.trim()) return
    const matches = cities.search(query)
    list.replaceChildren(...matches.map(v=>new Option(v.label,v.label)))
    plan.city = matches.find(v=>v.label.toLowerCase()===query.toLowerCase())
    plan.timeZone = plan.city?.timeZone
    date.min = nyClock(Date.now(),plan.timeZone).date
    if (plan.city && plan.city.cityId !== newYork && !navigator.connection?.saveData) {
      cityFeed(plan.city,warmMenu)
    }
  }
  field.addEventListener('change', async () => {
    const query = field.value.trim().toLowerCase()
    if (!query || plan.zone) return
    const index = await loadCities().catch(()=>null)
    const exact = index?.search(query).filter(v=>[v.name,v.label,v.name+' '+v.state].some(s=>s.toLowerCase()===query))
    if (exact?.length !== 1 || !app.contains(field) || query !== field.value.trim().toLowerCase()) return
    field.value = exact[0].label
    void refresh()
  })
  field.addEventListener('input',refresh)
  field.addEventListener('focus',refresh,{once:true})
  if (field.value && !plan.city) void refresh()
}
const setupVenue = p => p.id ? {pid:p.id} : {candidate:{name:p.name,address:p.address}}
const clockLabel = at => new Date(at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})
let setupTimer, setupVersion = 0
function checkSetup() {
  const panel = $('#setupTables')
  if (!panel) return
  const version = ++setupVersion
  clearTimeout(setupTimer)
  const d = draft, count = Number($('#plan [name=diners]').value)
  const current = () => version === setupVersion && panel === $('#setupTables') && d === draft
  if (!account || !d.places.length) return
  const { date, time, choice } = d
  const area = $('#where').value.trim()
  if (!Number.isInteger(count) || count < 2 || count > 32 || !futureSeating(date,time,Date.now(),d.timeZone)) {
    panel.textContent = 'Choose a future time and a party of 2–32.'
    return
  }
  if (choice && choice.count === count && choice.time === time && choice.date === date &&
      choice.name === d.places[choice.index]?.name) {
    const walk = choice.mode === 'walk'
    panel.innerHTML = '<div class=soft><strong>' + e(choice.name) + ' · ' + fmt(time) +
      '</strong><p>' + (walk ? 'Confirm dinner for ' + count + ' when everyone agrees. No reservation will be made.' :
        'Review automatic booking for ' + count + ' before inviting. No table is held.') +
      '</p>' + b('resetTable','Change table','link') + '</div>'
    return
  }
  delete d.choice
  const live = connected() && biltState.tables && biltState.member
  panel.innerHTML = (!live ? '<p class=sm>' + (!biltState.member ? 'Live checks are unavailable.' :
    connected() ? 'Live tables are unavailable on this Bilt account.' : isHostComputer() ?
      'Connect Bilt to see live tables. Run the laptop companion first. ' + b('setupConnect','Connect Bilt','link') :
      'Connect Bilt on your laptop to check live times and set up booking there.') + '</p>' : '') +
    d.places.map(p => '<div class=setup-place><strong>' + e(p.name) + '</strong><div role=status>Checking…</div></div>').join('')
  const rows = panel.querySelectorAll('.setup-place')
  setupTimer = setTimeout(async () => {
    for (const [index,p] of d.places.entries()) {
      if (!current()) return
      const searchable = p.id || p.address
      const q = {...setupVenue(p),date,time,count,area}
      const row = rows[index].querySelector('[role=status]')
      let result, policy
      const paint = () => {
        if (!current()) return
        const times = result?.times
        if (policy?.closed) { row.textContent = 'Closed at this time.'; return }
        if (times?.length) {
          const groups = Object.groupBy(times, t => {
            const route = result.routes[t]
            return route?.method === 'api' && biltState.booking ? 'Book automatically with Bilt' : routeLabel(route)
          })
          row.innerHTML = (policy?.walk ? b('setupWalk:'+index,'Plan a walk-in at '+fmt(time),'link') : '') + Object.entries(groups).map(([label,slots]) =>
            '<p class=sm>'+e(label)+'</p><div class=setup-times>'+slots.map(t =>
              b('setupTime:'+index+':'+t,fmt(t),'tag','data-auto="'+(result.routes[t]?.method==='api' && !!biltState.booking)+'"')).join('')+
              '</div>').join('') + '<p class=sm>Checked ' + clockLabel(result.checked) + ' · No table held</p>'
          return
        }
        const text = policy?.walk ? 'Walk-ins only at this time.' : times ? 'No tables returned for this search.' :
          result?.error || (!searchable ? 'Check this venue directly.' : live ? 'Checking Bilt…' : '')
        row.innerHTML = (text ? '<p class=sm>'+e(text)+'</p>' : '') +
          (live && searchable && !result ? '' : b('setupWalk:'+index,policy?.walk ? 'Plan a walk-in' : 'I verified it’s walk-in only','link'))
      }
      if (live && searchable) {
        result = await api('biltAvailability',q).catch(err=>({error:err.message}))
        if (!current()) return
        if (result.checked) setTimeout(() => {
          if (current()) row.innerHTML = b('resetTable','Times expired · Check again','link')
        },Math.max(0,result.checked+300000-Date.now()))
      }
      paint()
      if (p.id && !result?.times?.includes(time)) {
        policy = await api('planPolicy',q).catch(()=>null)
        paint()
      }
    }
  },450)
}

async function reviewSetup(d) {
  const c = d.choice
  const venue = d.places[c.index]
  if (c.count !== Number(d.diners) || c.date !== d.date || c.time !== d.time || venue?.name !== c.name)
    throw Error('The plan changed. Choose the table again.')
  const describe = p => p.name + ' · ' + (p.address || d.area) + ' · ' + when(c.date,{month:'short',day:'numeric',year:'numeric'}) + ' · ' + fmt(c.time) + ' · ' + c.count + ' diners'
  if (c.mode === 'walk') {
    if (!await decision(describe(venue) + '. I’ve verified this venue is walk-in only. Confirm the event when everyone agrees. No reservation will be made.', 'Create walk-in invitation')) return
    return {...c,confirmed:true}
  }
  const offer = await api('biltPlan',{...setupVenue(venue),date:c.date,time:c.time,count:c.count,area:d.area})
  const dialog = document.createElement('dialog')
  dialog.className = 'pref-menu booking-consent'
  dialog.setAttribute('aria-label','Review automatic booking')
  dialog.innerHTML = '<form method=dialog class=stack><h2>Book when everyone confirms?</h2><strong>'+e(describe(offer))+'</strong>' +
    [offer.platform,offer.policy,...offer.terms].filter(Boolean).map(t => '<p class=copy>'+e(t)+'</p>').join('') +
    (offer.seats.length ? '<label>Seating<select name=seat>'+offer.seats.map(s=>'<option>'+e(s)+'</option>').join('')+'</select></label>' : '') +
    '<p class=copy>Authorize one real reservation on your Bilt account if everyone confirms by '+clockLabel(offer.deadline)+
    '. We’ll recheck the table and include shared allergies. No table is held. Changes to the seating or terms stop booking.</p>' +
    '<p class=sm>'+ (d.invite ? 'Anyone with the link can fill a seat.' : 'You approve new guests before they count.') + '</p>' +
    '<button class=link value=cancel autofocus>Cancel</button><button class=btn value=yes>Authorize and invite</button></form>'
  document.body.append(dialog)
  dialog.showModal()
  await new Promise(resolve => dialog.onclose = resolve)
  dialog.remove()
  if (dialog.returnValue !== 'yes') return
  if (offer.until <= Date.now()) throw Error('Review expired. Check this table again.')
  return {...c,ticket:offer.ticket,seat:dialog.querySelector('select')?.value,confirmed:true}
}

function createPage(edit = false) {
  const d = draft
  const suggestion = autoTitle(d)
  const title = d.title.trim() || suggestion
  const quick = nearby(bookable(catalog), d.zone).slice(0, 3)
  const localDate = nyClock(Date.now(), d.timeZone).date
  draw(`${bar(edit ? 'settings' : pageBack, edit ? '<strong>Edit meal</strong>' : '', null, null, 'X')}
  <form id=plan class=pad>
  <div class=plan-hero><img src=house.svg alt=""><div class=title-field>
    <input name=title aria-label="Meal title" maxlength=40 enterkeyhint=done autocomplete=off
      placeholder="${e(suggestion)}" value="${e(title)}" style="--length:${title.length}">
    <button type=button aria-label="Edit meal title">${ic('PencilLine', 17)}</button>
  </div></div>
  <div class=plan-fields>
  <div class="form-line when-line">${ic('CalendarDays', 18)}<span>When</span>
  <label>${when(d.date, { month: 'short', day: 'numeric' })}<input aria-label="Date" name=date type=date value="${d.date}" min="${localDate}" required></label>
  <label>${fmt(d.time)}<input aria-label="Start time" name=time type=time value="${hm(d.time)}" required></label></div>
  ${edit && m.guests.length > 1 ? '<p class=sm>Changing the date asks everyone to reply again.</p>' : ''}
  <div class="form-line area-line">${ic('MapPin', 18)}<label for="where">Where</label>
  <input name=area id=where ${d.zone ? '' : 'required'} maxlength=60 autocomplete=off value="${e(d.area)}" placeholder="${d.zone ? 'Pinned area' : 'City or area'}">
  ${b('pickarea', ic('Map', 17) + (d.zone ? d.zone.radius.toFixed(2) + ' mi' : 'Map'), 'link map-link', 'aria-label="Choose area on map"')}</div>
  ${d.zone ? `<div class="between pin-summary"><span class=sm>Edit the pin name above</span>${b('unpin', 'Remove pin', 'link')}</div>` : ''}
  ${
    edit
      ? ''
      : `<div class="form-line diners-line">${ic('UsersRound',18)}<label for=diners>Diners including you</label>
      <input id=diners name=diners type=number min=2 max=32 required inputmode=numeric value="${e(d.diners ?? (d.groupSize ? d.groupSize+1 : 2))}"></div>
      <div class="form-line restaurant-line">${ic('Utensils', 18)}<span>Restaurants <small>Optional</small></span>${b('newplace', ic('Plus', 17) + 'Add place', 'link')}</div>
  <div class=quick-list ${!d.zone && !d.places.length && !showCatalog(d.area) ? 'hidden' : ''}>${
    d.places
      .map((p, i) =>
        b(
          'remove:' + i,
          (p.id?.startsWith('us-') && !hasPhoto(p) ? ic('MapPin', 16) : `<img src="${photo(p)}" alt="">`) + e(p.name) + ic('X', 15),
          'picked-place',
          `aria-label="Remove ${e(p.name)}"`,
        ),
      )
      .join('') ||
    quick
      .map((v) =>
        b(
          'quick:' + v.id,
          `<img src="${photo(v)}" alt="">${e(v.name)}`,
          'quick-place',
          `aria-label="Add ${e(v.name)}"`,
        ),
      )
      .join('')
  }</div><div id=setupTables></div>`
  }
  </div>
  ${edit ? '' : `${account ? dietField(d.diet == null ? account : d) : '<p class=sm>Sign in to review dietary needs before sending invitations.</p>'}
    <div class=guest-permissions>${d.groupSize?toggle('invitePrevious','Invite the previous group ('+d.groupSize+')',d.invitePrevious):''}${toggle('invite', 'Guests can invite friends', d.invite)}${toggle('suggest', 'Guests can suggest places', d.suggest)}</div>`}
  </form>${foot(b('saveplan', edit ? 'Update plan' : !account ? 'Sign in to continue' : d.choice ? 'Review and invite' : 'Create invitation'))}`)
  setupCityField(d)
  checkSetup()
  const field = $('#plan [name=title]')
  field.onfocus = () => {
    if (field.value === field.placeholder) setMealTitle(field, '')
  }
  $('.title-field button').onclick = () => {
    setMealTitle(field, '')
    field.focus({ preventScroll: true })
  }
  field.onblur = () => finishMealTitle(field)
  field.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    field.blur()
  }
}
const mapCanvas =
  '<div class=area-canvas><div class=area-map role=region aria-label="Meal area"></div><div class=map-note role=status></div></div>'
function areaPicker() {
  draw(`${bar(pickerBack, '<strong>Choose an area</strong>', null, null, 'X')}
  <form id=area-search class=pad><div class=row>${ic('Search', 19)}
    <input type=search aria-label="Search locations" name=q value="${e(draft.zone ? '' : draft.area)}" placeholder="Search for a location" required maxlength=140 enterkeyhint=search autocomplete=off>
    <button type=submit class=link>Find</button></div><div class=area-results aria-live=polite></div></form>
  ${mapCanvas}
  <div class="pad radius"><div class="row sm">${ic('MapPin', 16, red)}<span class=pin-title></span></div>
  <div class=between><label for=range>Radius</label><output for=range></output></div>
  <input type=range id=range min=0.05 max=1.50 step=any value="${draft.zone?.radius ?? defaultRadius}">
  <div class="between sm"><span>0.05 mi</span><span>1.50 mi</span></div></div>
  ${foot(b('usearea', 'Use this area', 'btn', 'disabled'))}`)
  activeMap = mountArea(app, draft, planCity(draft))
}
function planCity(plan) {
  const p = plan?.city || explore.center()
  if (p?.cityId && p.cityId !== newYork && p.label.toLowerCase() === plan?.area?.trim().toLowerCase()) return p
}
function listingsFor(city) {
  if (!city) return directory(catalog)
  const source = cityFeed(city, warmMenu)
  return source.ready.then(() => source.listings)
}
let cityBack = 'explore', cityView, restaurantQuery = ''
const cityResults = new WeakMap()
function cityRows(target, places, selected = false, onBatch, origin) {
  function subtitle(p) {
    let text = p.kind + ' · ' + p.address
    if (origin && p.id?.startsWith('us-')) {
      if (p.area && !p.address.includes(p.area)) text += ' · ' + p.area
      const miles = distance(origin, p)
      text += ' · ' + (miles == null ? 'Distance unknown' : (miles < 0.1 ? '<0.1' : miles.toFixed(1)) + ' mi')
    }
    return e(text)
  }
  cityResults.set(target, places)
  let shown = 0
  target.innerHTML = ''
  target.scrollTop = 0
  function more() {
    const batch = places.slice(shown, shown + 25)
    target.insertAdjacentHTML('beforeend', batch.map((p, i) =>
      b('branch:' + (shown+i), (hasPhoto(p) ? '<img loading=lazy src="' + photo(p) + '" alt="">' :
        '<span class=branch-pin>' + ic('MapPin',19) + '</span>') +
        '<span class=short><strong>' + e(p.name) + '</strong><span class=sm>' +
        subtitle(p) + '</span></span>' + ic('ChevronRight',16), 'branch')).join(''))
    onBatch?.(batch, shown === 0)
    shown += batch.length
    if (shown < places.length) {
      const button = document.createElement('button')
      button.className = 'link mid-link'
      button.textContent = 'Show more'
      button.onclick = () => { button.remove(); more() }
      target.append(button)
    }
  }
  more()
  if (!places.length) target.innerHTML = '<p class="city-status sm">' +
    (target.matches('.city-list') ? 'Move the map to see more places.' : 'No matches. Try a shorter name or add the restaurant manually.') + '</p>'
  if (selected) target.querySelector('button')?.focus({preventScroll:true})
}
function cityMapPage() {
  draw(bar(cityBack,'<strong>'+e(cityView.city?.label || 'NYC')+' restaurants</strong>',null) + mapCanvas +
    '<div class="city-panel pad"><div class=between><h2>In this area</h2>' +
    '<button type=button class=link hidden>Show area</button></div><div class=city-list></div></div>')
  const title = $('.city-panel h2'), reset = $('.city-panel button'), list = $('.city-list')
  let visible = []
  function update(places, selected = false) {
    if (!selected) visible = places
    title.textContent = selected ? 'At this pin' : places.length.toLocaleString() + (places.length === 1 ? ' place' : ' places') + ' in view'
    reset.hidden = !selected
    cityRows(list, places, selected, null, cityView.zone || cityView.city)
  }
  reset.onclick = () => update(visible)
  const {city, zone} = cityView
  activeMap = mountCityMap(app, listingsFor(city).then(places => nearby(places, zone)), cityView, update)
}
const districts = new WeakMap()
function browsePage() {
  const districtHint = "Hell's Kitchen, Tampa, Raleigh..."
  draw(`<h1 class=visually-hidden>Restaurant search</h1>
    <div class="top search-top">${ball('explore','ChevronLeft',null,true)}
      <div class="row restaurant-search">${ic('Search',19)}<input id=restaurant-query type=search
        aria-label="Restaurant, address or US city" maxlength=100 placeholder=" " autocomplete=off enterkeyhint=search>
        <span class=search-hint aria-hidden=true><span>Search</span><span> restaurants or US cities</span></span></div>
    </div><div class=pad>
    <div class="stack filters">
      <div class=cuisine-row><span>Cuisine</span><details>
        <summary><span>Any cuisine</span>${ic('ChevronDown',16)}</summary>
        <div class=pref-list role=group aria-label="Cuisines"></div>
      </details></div>
      <label><span>City/Neighborhood</span><span class=filter-field>
        <span aria-hidden=true class=filter-size>${districtHint}</span>
        <input name=district placeholder="${districtHint}"></span></label>
      <label><span>Price per item</span><span class=filter-field>
        <input name=limit type=number min=1 max=100000 placeholder="Max ($)"></span></label>
    </div>
    <datalist id=search-cities></datalist>
    <p class="sm price-hint" hidden>Only restaurants with a listed menu item at or below this price.</p>
    <div class="between results-head"><p class=sm role=status></p>
      <button type=button class=link hidden>Clear all</button></div>
    ${b('manual', 'Add a restaurant manually', 'link manual-link')}
    <div id=restaurant-results aria-live=polite></div></div>`)
  restaurantSearch({ places: [], zone: explore.center() }, explore.city() && explore.center())
}
// Include clicks in the desktop margins outside the phone frame.
function dismissCuisine(event) {
  const picker = $('.cuisine-row details[open]')
  if (picker && !picker.contains(event.target)) picker.open = false
}
document.addEventListener('click', dismissCuisine, true)
document.addEventListener('focusin', dismissCuisine)
function cuisinePicker(row, change) {
  const picker = row.querySelector('details')
  const summary = picker.querySelector('summary')
  const list = picker.querySelector('.pref-list')
  const selected = new Set()
  function update() {
    const text = [...selected].join(', ') || 'Any cuisine'
    summary.firstElementChild.textContent = text
    summary.setAttribute('aria-label', 'Cuisine, ' + text)
    for (const option of list.children)
      option.setAttribute('aria-pressed', selected.has(option.textContent))
  }
  update()
  list.onclick = event => {
    const option = event.target.closest('button')
    if (!option) return
    option.focus({preventScroll:true})
    const kind = option.textContent
    if (!selected.delete(kind)) selected.add(kind)
    update()
    change()
  }
  picker.onkeydown = event => {
    if (picker.open && event.key === 'Escape') {
      picker.open = false
      summary.focus()
    }
  }
  // City listings arrive in batches. Keep existing buttons and scroll position
  // intact while inserting newly available cuisines in alphabetical order.
  const known = new Set()
  return {
    selected,
    clear() {
      selected.clear()
      update()
    },
    populate(places) {
      for (const {kind} of places) {
        if (!kind || known.has(kind) || /^(other|restaurant)$/i.test(kind)) continue
        known.add(kind)
        const option = document.createElement('button')
        option.type = 'button'
        option.textContent = kind
        option.setAttribute('aria-label', kind)
        option.setAttribute('aria-pressed', 'false')
        const next = [...list.children].find(el => kind.localeCompare(el.textContent, 'en') < 0)
        list.insertBefore(option, next || null)
      }
    },
  }
}
function restaurantSearch(plan, city) {
  const input = $('#restaurant-query'), target = $('#restaurant-results')
  const page = pageState
  const filters = screen === 'browse' ? [...app.querySelectorAll('.stack input')] : []
  const cuisine = filters.length && cuisinePicker($('.cuisine-row'), () => input.oninput())
  const reset = $('.results-head button'), count = $('.results-head p'), hint = $('.price-hint')
  if (reset) reset.onclick = () => {
    cuisine.clear()
    for (const field of [input, ...filters]) field.value = ''
    input.oninput()
    input.focus()
  }
  const manualPlan = $('[data-a=manual]')
  const manual = $('[data-manual]')
  if (manual) manual.onclick = () => {
    const field = $('#custom [name=name]')
    if (!field.value) field.value = input.value.trim().slice(0, field.maxLength)
    input.value = ''
    input.oninput()
    field.focus({preventScroll:true})
    field.scrollIntoView({block:'center', behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
  }
  let timer, preview, generation = 0
  const suggestions = $('#search-cities')
  const lookup = filters.length && restaurantLookup(() => {
    if (input.isConnected && !target.inert) search()
  }, warmMenu)
  if (suggestions) {
    filters[0].setAttribute('list', suggestions.id)
    filters[0].autocomplete = 'off'
    filters[0].maxLength = 100
  }
  // Search the verified cards as they arrive. A slow final image shouldn't
  // hold back every match, or replace results for a newer query.
  const source = city && cityFeed(city, warmMenu)
  if (source?.loading) {
    const unsubscribe = source.subscribe(() => {
      if (!input.isConnected || !source.loading) unsubscribe()
      if (input.isConnected && !target.inert) search()
    })
  }
  async function search() {
    const query = input.value, id = generation
    const [district, max] = filters.map(el => el.value.trim().toLowerCase())
    if (!city && !query.trim() && !filters.length) {
      input.value = ''
      target.replaceChildren()
      return
    }
    if (source?.loading && target.inert) target.replaceChildren()
    if (!target.childElementCount) target.innerHTML = '<div class="city-status">' + sautePan + '</div>'
    try {
      const index = lookup && (query.trim() || district) ? await loadCities().catch(() => null) : null
      if (!input.isConnected || generation !== id) return
      const scope = searchScope(index, query, district || '')
      const {city: destination, name, area} = scope
      if (suggestions && filters[0] === document.activeElement) {
        suggestions.innerHTML = (index?.search(district) || []).map(v => '<option value="' + e(v.label) + '"></option>').join('')
      }
      const remote = lookup ? lookup.lookup(scope) : undefined
      const local = !destination || destination.cityId === (city?.cityId || newYork)
      const origin = destination || (remote ? undefined : plan.zone)
      let listings = local && source ? source.listings : []
      if (destination?.cityId === newYork || (local && !source)) {
        try { listings = await directory(catalog) }
        catch (error) { if (!remote) throw error }
      }
      const all = bookable(listings)
      if (!input.isConnected || generation !== id) return
      const places = origin?.radius ? nearby(all, origin) : all
      const found = remote?.places || []
      if (cuisine) cuisine.populate([...places, ...found])
      const candidates = combineBranches(name ? searchCity(places, name, origin) : places, found)
      const matches = !filters.length ? candidates : candidates.filter(p => {
        if (cuisine.selected.size && !cuisine.selected.has(p.kind)) return false
        if (area && ![p.area,p.address].join(' ').toLowerCase().includes(area)) {
          if (!districts.has(p)) districts.set(p, neighborhood(p) || '')
          if (!districts.get(p).toLowerCase().includes(area)) return false
        }
        if (!max) return true
        const menu = menus.get(featuredKey(p) || p.id) || (p.id?.startsWith('nyc-') && visibleMenu(nycMenu(p)))
        return pricedItems(menu).some(item => item.amount <= Number(max))
      })
      const results = matches.filter(p => !plan.places.some(v => sameVenue(v, p)))
      const loading = remote?.loading || (!remote && source && source.localCount == null)
      if (manualPlan) manualPlan.hidden = results.length > 0 || !!loading
      if (loading && !results.length) {
        if (count) count.textContent = remote ? 'Searching ' + (destination?.label || 'the US') + '…' : ''
        target.innerHTML = '<div class="city-status">' + sautePan + '</div>'
        return
      }
      clearTimeout(preview)
      const previews = menuPreviews(target, page)
      cityRows(target, results, false, (batch, first) => {
        // Delay menu previews until typing settles.
        if (first) preview = setTimeout(() => previews.add(batch), 280)
        else previews.add(batch)
      }, origin)
      if (count) {
        const total = results.length.toLocaleString() + (results.length === 1 ? ' restaurant' : ' restaurants')
        count.textContent = total + (destination ? ' · ' + destination.label : '') +
          (remote?.loading ? ' · Searching…' : remote?.error && results.length ? ' · ' + remote.error : '')
      }
      if (!results.length && filters.length) target.textContent = remote?.error ||
        (cuisine.selected.size || area || max ? 'No matches. Try removing a filter.' : 'No matches. Try a shorter name or another city.')
      if (!results.length && matches.length) target.textContent = 'Already on the shortlist.'
    } catch {
      if (input.isConnected && generation === id) {
        if (count) count.textContent = ''
        if (manualPlan) manualPlan.hidden = false
        target.textContent = count ? 'Couldn’t load restaurants. Try searching again.' : 'Directory unavailable. Add a restaurant manually.'
      }
    } finally {
      if (generation === id) target.inert = false
    }
  }
  input.oninput = (event) => {
    if (lookup && [input, filters[0]].includes(event?.target)) lookup.cancel()
    clearTimeout(timer)
    clearTimeout(preview)
    generation++
    page.previews?.clear()
    if (!filters.length) restaurantQuery = input.value.trim() ? input.value : ''
    if (reset) {
      reset.hidden = !cuisine.selected.size && ![input, ...filters].some(field => field.value)
      hint.hidden = !filters[1].value
    }
    // Keep the list in place during typing, but never accept a stale selection.
    if (!filters.length && !input.value.trim()) {
      target.inert = false
      return search()
    }
    target.inert = true
    timer = setTimeout(() => { if (input.isConnected) search() }, 100)
  }
  input.addEventListener('focus', () => {
    if (lookup) void loadCities().catch(() => {})
    else void listingsFor(city).catch(() => {})
  }, {once:true})
  for (const filter of filters) filter.oninput = input.oninput
  if (!filters.length) {
    input.value = restaurantQuery
    if (restaurantQuery || city) search()
  } else search()
}
function customForm() {
  return `<form id=custom class=stack>${input('name', 'Restaurant name', '', 'text', 'required maxlength=60')}${input('address', 'Address or area', '', 'text', 'maxlength=100')}${input('kind', 'Cuisine', '', 'text', 'placeholder="Optional"')}${input('book', 'Restaurant website or menu', '', 'url', 'placeholder="https://"')}${b('custom', 'Add restaurant')}</form>`
}
function addPage() {
  const plan = returnTo === 'create' ? draft : m
  if (returnTo !== 'create' && !plan.host && !plan.suggest) return go('table')
  const city = planCity(plan)
  const market = city ? city.label : 'NYC'
  const favorites=(account?.favorites||[]).filter(p=>!plan.places.some(v=>sameVenue(v,p)))
  const choices = (!city && (plan.zone || showCatalog(plan.area)) ? nearby(bookable(catalog), plan.zone) : []).filter(
    (p) => !plan.places.some((v) => v.id === p.id),
  )
  draw(`${bar(returnTo, '<strong>Add a place</strong>', null)}<div class=pad><h1>Where to eat?</h1><p class=copy>${e(areaLabel(plan))}</p>
 ${favorites.length?'<details><summary>Favorites '+ic('ChevronDown',16)+'</summary>'+favorites.map(p=>place(p,'addFavorite:'+p.id,p.address,ic('Plus',20))).join('')+'</details>':''}
 <div class="row restaurant-search">${ic('Search',19)}
 <input id=restaurant-query aria-label="Search ${e(market)} restaurants" placeholder="Search ${e(market)} restaurants" type=search maxlength=100 autocomplete=off>
 ${b('cityMap',ic('Map',17)+'Map','link city-link','aria-label="'+e(market)+' restaurant map"')}</div>
 <button type=button class="link manual-link" data-manual>Add manually</button>
 <div id=restaurant-results aria-live=polite></div><div class=manual-places>
 ${choices.map((p) => place(p, 'addid:' + p.id, plan.zone ? distance(plan.zone, p).toFixed(2) + ' mi · ' + p.address : p.address, ic('Plus', 20, red))).join('')}
 <h2>${choices.length ? 'Somewhere else' : 'Add a restaurant'}</h2>${customForm()}</div></div>`)
  restaurantSearch(plan,city)
}
const red = '#c5263c'
function currentTime() {
  return m.timing?.current ?? m.booked?.time ?? m.time
}
function timeLabel() {
  const time = currentTime()
  if (m.booked || m.agreement) return fmt(time)
  if (m.timing?.state === 'reserving') return fmt(time) + ' · awaiting confirmation'
  const label = m.timing?.state === 'planning' ? 'Preferred ' : 'Proposed '
  return label + fmt(time) + (time !== m.time ? ' · originally ' + fmt(m.time) : '')
}
function agreementText() {
  const a = m.agreement
  if (!a) return ''
  const description = a.name + ' · ' + fmt(a.time) + ' · ' + a.count + ' diners. '
  if (a.mode === 'walk') return description + 'Walk-in dinner. When everyone confirms, the plan is final. No reservation.'
  return description + (a.until <= Date.now() ? 'Bilt access expired. No reservation.' :
    'Bilt will try to book when everyone confirms by ' + clockLabel(a.until) + '. No table held.')
}
function inviteStatus() {
  if (m.agreement) return agreementText()
  if (m.timing?.state === 'reserving') return 'Replies are paused while the host confirms.'
  const waiting = m.timing?.state === 'waiting' ? 'Waiting for private replies. ' : ''
  return waiting + (m.timing?.checkedAt ? 'No seat held. We’ll recheck for your seat.' : 'No seat held. We’ll check for your group.')
}
function invitation() {
  const d = when(m.date, { month: 'long', day: 'numeric' }) + '<br>' + timeLabel()
  const img = m.places[0]?.img || 12
  const preview = screen === 'preview' ? '<span class="preview-label">(preview)</span>' : ''
  draw(`${bar('home', !account && screen==='invitation'?b('inviteLogin','Sign in','link'):preview, null, '', 'X')}${m.style === 'card' ? `<div class=gingham><div class=paper><i style="font-size:21px">${e(m.organizer)} invites you to</i><h1>${e(m.title)}</h1><img width="80%" src=cheers.svg alt=""><div class=sp></div><b>${d}</b><div style="margin-top:7px">${e(areaLabel(m))}</div></div></div>` : `<div class=mid><h1>${e(m.title)}</h1><div class=sm>${e(m.organizer)} invited you</div><div style="position:relative;width:90%;margin:auto;aspect-ratio:1.08"><div class=pol><img src=p${img}.jpg alt="">Dinner</div><div class=pol><img src=p14.jpg alt="">${when(m.date, { weekday: 'long' })}!</div><span style="position:absolute;top:62%;left:42%;color:var(--r);font-size:64px;transform:rotate(-12deg)">♥</span></div><b style="font-size:19px">${d}</b><p>${e(m.area)}</p></div>`}
 <div class="pad mid"><div class=ctr style="margin:22px 0 14px">${faces()}<span>${m.guests.length} going</span></div><p class="invite-places${m.places.length === 1 ? ' single' : ''}">${m.agreement ? e(m.agreement.name) : m.places.map((v) => e(v.name)).join(' · ') || (m.suggest ? 'Suggest a place after you join.' : 'Restaurant undecided.')}</p>${m.zone && screen === 'invitation' ? b('inviteMap', ic('Map', 17) + 'View area', 'link mid-link') : ''}</div>
 ${foot('<p class="sm mid">' + e(inviteStatus()) + '</p>' + (m.timing?.state === 'reserving' ? '' : b('in', 'Count me in', 'btn pill') + `<div class=between style="padding:12px 12px 0">${m.agreement ? '' : b('flex', 'Suggest a time', 'link')}${b('decline', 'Can’t make it', 'link')}</div>`))}`)
}
function preference(name, title, value, empty) {
  const dialog = name === 'cuisine' && screen !== 'rsvp'
  const trigger = b('preference:' + name, '<span>' + e(value || empty) + '</span>' + ic('ChevronDown', 18),
    'pref-trigger' + (value ? '' : ' empty'), 'aria-expanded="false"' + (dialog ? ' aria-haspopup="dialog"' : ''))
  const field = `<label>${title}<input type=hidden name="${name}" value="${e(value)}">${trigger}</label>`
  return name === 'cuisine' && !dialog ? `<div class=diet-field>${field}</div>` : field
}
function dietField(u) {
  const selected = u.shareAllergies ? u.diet : u.bookingDiet
  return `<div class=diet-field>${preference('diet', 'Dietary needs', u.diet, 'Optional')}
    <input type=hidden name=bookingDiet value="${e(selected || '')}"></div>`
}
function diningFields(u) {
  return input('budget', 'Max per person before tax and tip ($)', u.budget || '', 'number', 'min=1 max=100000 placeholder="No limit"') +
    preference('cuisine', 'Favorite cuisine', u.cuisine, 'Any cuisine') +
    dietField(u)
}
const firstName = (name, optional = false) => input('display', 'First name', name, 'text',
  (optional ? '' : 'required ') + 'maxlength=22 autocomplete=given-name placeholder="First name..."')
const temporaryName = () => (account.username.startsWith('email:') && /^Diner [0-9A-F]{4}$/.test(account.name)) ||
  (guestUser() && account.name === 'Guest')
const emailInput = (autocomplete) => input('email', 'Email', '', 'email',
  'required maxlength=254 inputmode=email autocapitalize=none autocorrect=off spellcheck=false autocomplete=' + autocomplete)

function linkEmailPage() {
  const active = account?.needsEmail
  draw(`${bar(active ? 'profile' : 'login', '', null, '', 'X')}
    <div class="pad mid"><h1>Link your email</h1>
    <p class=copy>Keep your meals and current password. Next time, sign in with your email.</p></div>${sp}
    <form id=emailLink class="pad stack">
    ${active ? '' : input('oldUsername', 'Previous username', '', 'text', 'required maxlength=32 autocapitalize=none autocorrect=off autocomplete=username')}
    ${emailInput('email')}
    ${input('password', 'Current password', '', 'password', 'required minlength=12 maxlength=256 autocomplete=current-password')}
    <button type=submit data-a=saveEmail class="btn pill">Link email</button>
    </form>`)
}

function loginPage() {
  const signup = screen === 'signup'
  const title = signup ? 'Create an account' : 'Sign in'
  draw(`${bar(loginBack, '', null, '', 'X')}
    <div class="pad mid"><div class="toast-art trim"><img src=cheers.svg width=108 alt=""></div>
    <h1>${title}</h1>${m?.invited ? '<p class="invite-context">' + e(m.title) + ' · ' + when(m.date) + '<br>Continue to your private reply</p>' : ''}${signup ? '' : b('signup', 'Create an account', 'link mid-link')}</div>${sp}
    <form id=credentials class="pad stack">
    ${emailInput('username')}
    ${input('password', 'Password', '', 'password', 'required minlength=12 maxlength=256 autocomplete=' + (signup ? 'new-password placeholder="At least 12 characters"' : 'current-password'))}
    ${signup && canUpgrade() ? '<p class=sm>Your meals and profile will move to your new account. Sign in again on your other devices.</p>' : ''}
    <button type=submit data-a=authenticate class="btn pill"><span class=btn-label>${signup ? 'Create account' : 'Sign in'}</span></button>
    ${signup && !legacySession() ? b('login', 'Already have an account? Sign in', 'link') : ''}
    </form>`)
}

function profilePage() {
  draw(`${bar(pageBack, '<b>My profile</b>', null)}
    <div class=pad>
      <div class="between profile-heading">
        ${plate}<h1>${guestUser()?'Guest':'My profile'}</h1>${b('signout', 'Sign out', 'link')}
      </div>
      ${canUpgrade()?b('upgrade','Create an account to keep my meals','link'):''}
      ${account.needsEmail ? b('linkEmail','Link an email for future sign-ins','link') : ''}
      <form id=profileForm>
        ${temporaryName() ? firstName('', true) : firstName(account.name)}
        <p class=sm>Friends see this name on invitations and replies.</p>
        <h2>When I host</h2>
        ${input('defaultArea', 'Usual area', account.defaultArea, 'text', 'maxlength=60 placeholder="City or area"')}
        <h2>Dining preferences</h2>
        <div class=stack>${diningFields(account)}</div>
        <button type=submit data-a=profileSave class="btn pill"><span class=btn-label>Save profile</span></button>
      </form>
    </div>`)
}

const replyHeading = () => when(m.date) + ' · ' + timeLabel() + ' · ' + areaLabel(m)
function updateReplyTime(last) {
  const form = $('#reply')
  if (!form) return
  $('#reply-time').textContent = replyHeading()
  const { start, end } = form.elements
  const time = currentTime()
  // Only recenter untouched defaults. Keep a typed range and the rest of the form intact.
  if (start && !m.me?.id && [start,end].every(field => field.value === field.defaultValue)) {
    start.value = start.defaultValue = hm(Math.max(0, time - 45))
    end.value = end.defaultValue = hm(Math.min(1439, time + 30))
  }
  if (time !== (last.timing?.current ?? last.time)) toast('Time changed to ' + fmt(time) + '. Review your hours.')
}
function rsvp() {
  const u = m.me?.id ? m.me : (account||{}),
    t = currentTime()
  const submit = decline ? 'Send decline' : m.me?.needsReply ? 'Confirm new date'
    : m.me && !m.me.declined ? 'Save changes'
    : m.agreement ? (m.needsAdmission ? 'Confirm and request to join' : 'Confirm dinner') : m.needsAdmission ? 'Request to join' : 'Join meal'
  draw(`${bar(m.me ? 'table' : 'invitation', '<strong>Your reply</strong>', null)}<div class=pad>
 <h1>${decline ? 'Can’t make it?' : m.agreement ? 'Confirm dinner?' : 'What works for you?'}</h1><p class=copy id=reply-time aria-live=polite>${e(replyHeading())}</p>${sp}
 ${m.me?.needsReply ? '<p class=soft>The date changed. Confirm your availability for ' + when(m.date) + '.</p>' : ''}
 ${m.acceptedTimes?.length && !decline ? '<p class=soft>Also accepted for this date · ' + m.acceptedTimes.map(fmt).join(', ') + '. Changing your hours resets this choice.</p>' : ''}
 <form class=stack id=reply>${
   !decline
     ? `
 ${!account || (guestUser() && account.name==='Guest')?firstName(''):''}
 ${m.agreement ? `<div class=soft>${e(agreementText())}<br>${e(m.agreement.address || m.area)}
 ${(m.agreement.terms || []).map(t=>'<p>'+e(t)+'</p>').join('')}</div>
 <input type=hidden name=start value="${hm(t)}"><input type=hidden name=end value="${hm(t)}">` : `
 <div class=duo>${input('start', 'Earliest start', hm(u.start ?? Math.max(0, t - 45)), 'time', 'required')}${input('end', 'Latest start', hm(u.end ?? Math.min(1439, t + 30)), 'time', 'required')}</div>
 <div class=soft>${ic('LockKeyhole', 17)}<span>Your range is private. We’ll ask before suggesting a time up to 30 minutes outside it.</span></div>`}<details><summary><span>Dining preferences<span class=sm>Budget, cuisine and dietary needs</span></span>${ic('ChevronDown', 18)}</summary><div class=stack>
 ${diningFields(u)}
 ${account?.diet && u.diet !== account.diet ? b('useProfileDiet','Use profile needs · ' + e(account.diet),'link') : ''}
 </div></details>`
     : `<p>${account?'Send your reply as '+e(account.name)+'?':'You can change your reply later on this device.'}</p>`
 }</form></div>
 ${foot(b('reply', submit) + (m.me && !m.me.declined && !m.host && !decline ? b('decline', 'Decline instead', 'link') : ''))}`)
}

const find = (pid) => m.places.find((v) => v.id === pid)
const fit = (p) => m.open.find((v) => v.pid === p.id)
const status = (p) => {
  if (m.agreement) return p.id === m.agreement.pid ? fmt(m.agreement.time) + (m.agreement.mode === 'walk' ? ' · Walk-in' : ' · Awaiting confirmations') : 'Backup option'
  if (m.awaiting) return 'Waiting for new replies'
  if (m.statuses[p.id] === 'contact') return 'Contact the restaurant for this group size'
  if (p.checkFailed && !fit(p)) return 'Couldn’t check seats · Check directly'
  if (p.termsPending && fit(p)) return fmt(fit(p).time) + ' · Check terms'
  if (policyDisputed(p)) {
    const time = fit(p) ? fmt(fit(p).time) + ' fits' :
      m.statuses[p.id] === 'sold' ? 'No table' : m.statuses[p.id] === 'conflict' ? 'No shared time' : 'Check availability'
    return time + ' · Price check paused'
  }
  if (p.checked && !p.times && m.statuses[p.id] === 'unknown') return 'Availability expired or party changed · Recheck'
  if (m.statuses[p.id] === 'terms') return p.terms?.split(' · ')[0]?.match(/^(Closed|Walk-ins|Reservations|Contact|Private|Buyout)/) ? p.terms.split(' · ')[0] : 'Doesn’t fit the group’s needs'
  if (m.statuses[p.id] === 'review') return 'Over the group budget'
  if (fit(p)){
    const time=fit(p).time
    const label=p.termsUnclear?'Check terms':m.host && p.source==='Bilt'?routeLabel(p.routes?.[time]):'Time fits'
    return fmt(time)+' · '+label
  }
  return (
    {
      sold: 'No table for ' + m.guests.length,
      unknown: 'Check availability',
      conflict: 'No shared time yet',
    }[m.statuses[p.id]] || p.kind
  )
}
// Clock positions in join order. Keep the host at six and fill opposite gaps in pairs.
const seatHours = [6, 12, 9, 3, 7, 1, 5, 11, 8, 2, 4, 10]
function tableArt() {
  const seats = m.guests.slice(0, seatHours.length).map((guest, i) => {
    const angle = seatHours[i] * Math.PI / 6
    return { guest, x: Math.sin(angle), y: -Math.cos(angle) }
  })
  const remaining = m.guests.length - seats.length
  // Leave room for adjacent utensils as the diagonal seats fill in.
  const scale = seats.length > 8 ? 0.65 : seats.length > 4 ? 0.85 : 1
  const settings = seats.map(({ x, y }) => {
    const dx = 89 * x, dy = 60 * y
    // Rotate the whole setting about the plate, using the oval's actual offsets.
    const inward = Math.atan2(-dx, dy) * 180 / Math.PI
    return `<g transform="translate(${170 + dx} ${128 + dy}) rotate(${inward}) scale(${scale}) translate(-22 -22)">${plate}</g>`
  }).join('')
  const center = m.booked
    ? `<div class=num><div class=red>${fmt(m.booked.time).split(' ')[0]}</div>${m.booked.source === 'Walk-in' ? 'walk-in' : 'reserved'}</div>`
    : m.host || m.invite ? b('share', `<span>${ic('Plus', 18)}</span>Invite`, 'invite-seat')
    : ''
  return `<div class="mealart${seats.length > 7 ? ' crowded' : ''}">
    <svg viewBox="0 0 340 256" aria-hidden="true">
      <ellipse cx="170" cy="128" rx="124" ry="85" fill="none" stroke="#df9ba5"/>
      <ellipse cx="170" cy="128" rx="119" ry="80" stroke="white" stroke-width="2" fill="none"/>
      ${settings}
    </svg>
    ${center}
    ${seats.map(({ guest: g, x, y }) =>
      `<div class="seat${y < -0.01 ? ' upper' : ''}" style="left:${50 + 140 * x / 340 * 100}%;top:${50 + 104 * y / 256 * 100}%">
        ${ava(g, 0)}<span>${g.id === m.me?.id ? 'You' : e(g.name)}</span>
      </div>`,
    ).join('')}
  </div>${remaining ? b('options', '+' + remaining + ' more · See everyone', 'link mid-link') : ''}`
}
const tool = (a, i, t) => b(a, ic(i) + t, '')
function partyTerms(p) {
  if (p.contactRequired) return p.terms || 'Contact the restaurant directly'
  if (needsTermsCheck(p)) return termsAdvice(p.termsState) || 'Confirm current terms with the restaurant'
  const { summary } = partyPricing(p, m.guests.length, m.menuQuote)
  if (!summary) return p.terms || termsAdvice(p.termsState)
  return (policyResult(p)?.status === 'verified' ? '' : 'Saved terms · ') + summary
}
function mealChecks(p) {
  const note = needsTermsCheck(p) ? 'Confirm costs directly before deciding. ' :
    m.me.budget && p.id === 'gran' && m.me.budget < p.price ? 'Family style is above your limit. ' :
    !p.rule ? 'Check menu prices with the restaurant. ' : ''
  return '<p class=sm>' + note + 'Confirm dietary needs directly with the restaurant.</p>'
}
function remainingTime(expires) {
  const seconds = Math.ceil((expires - Date.now()) / 1000)
  return seconds > 0 ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0') + ' left' : 'Check expired'
}
function countdown() {
  return '<span data-expires="' + m.timing.expiresAt + '">' + remainingTime(m.timing.expiresAt) + '</span>'
}
setInterval(() => {
  if (document.hidden || !['ask','table','review','check','settings','bilt'].includes(screen)) return
  for (const clock of document.querySelectorAll('[data-expires]')) {
    const remaining = remainingTime(Number(clock.dataset.expires))
    if (clock.textContent === remaining) continue
    clock.textContent = remaining
    if (Number(clock.dataset.expires) <= Date.now()) void refresh()
  }
}, 1000)
function recovery() {
  const { checked, total, failed } = m.progress || {}
  const progress = checked || failed ? checked + ' of ' + total + ' checked · ' : ''
  if (m.checking) return '<p class=sm role=status>' + progress + 'Checking tables for ' + m.guests.length + '…</p>'
  if (m.awaiting || m.waiting || !m.places.length) return ''
  let message = ''
  if (m.open.length) message = 'No seat held · ' + countdown()
  else if (m.host && m.checkError && !m.autoPaused) message = e(m.checkError)
  else if (m.host && m.autoCheck && m.recoverNeeded) message = 'Waiting for the next automatic check.'
  else if (progress) message = 'No shared table yet.'
  return message ? '<p class=sm>' + progress + message + '</p>' : ''
}
function tableAction() {
  if (m.agreement) return ''
  if (!m.host || m.awaiting || m.checking || !m.places.length) return ''
  const progress = m.progress
  const remaining = progress?.remaining && (progress.checked || progress.failed) ? 'Check remaining ' + progress.remaining : ''
  if (m.open.length) return foot(b('review', 'Review plan · ' + fmt(currentTime())) +
    (remaining ? b('checkRemaining', remaining, 'link') : ''))
  const recheck = b('check', 'Recheck tables', 'link mid-link')
  if (m.waiting) return recheck
  if (remaining) return foot(b('checkRemaining', remaining))
  const statuses = Object.values(m.statuses)
  const direct = m.places.find(p => m.statuses[p.id] === 'contact')
  if (direct && !statuses.includes('unknown'))
    return foot(b('detail:' + direct.id, 'Contact ' + e(direct.name)) + recheck)
  if (statuses.includes('unknown') || progress?.failed)
    return foot(b('checkTables', 'Check tables'))
  const canWiden = m.places.some(p => m.statuses[p.id] === 'conflict' && p.times?.some(t => t < m.me.start || t > m.me.end))
  const action = canWiden ? b('in', 'Review my available hours') :
    m.places.length < 20 ? b('backup','Find a nearby backup') : b('editplan','Change the plan')
  return foot(action + recheck)
}
function table() {
  if(canAlert() && account && !m.me.declined) prepareAlerts(api)
  if (m.me.declined || m.closedForMe)
    return draw(
      `${bar('home', '', null)}<div class="mid pad"><img src=house.svg width="80%" alt=""><h1>Maybe next time</h1><p class=copy>${m.me.excluded || m.closedForMe ? 'You’re not included in' : 'You declined'} ${e(m.title)}.</p></div>${m.closedForMe ? '' : foot(b('in', 'Change my reply')+(canUpgrade()?b('upgrade','Create an account','link'):''))}`,
    )
  if (m.booked) return done()
  if (m.reserving) return pendingReservation()
  for (const p of m.places) if (p.rule && !policyResult(p)) void loadPolicy(p.id)
  const count = m.guests.length
  const sorted = [...m.places].sort(
    (a, b) => (fit(a) ? m.open.indexOf(fit(a)) : 50) - (fit(b) ? m.open.indexOf(fit(b)) : 50),
  )
  selected = m.open[0]?.pid
  pickedTime = null
  const canShare = m.host || m.invite
  draw(`${bar('home', '', canShare ? 'share' : 'options', canShare ? 'Share' : 'Ellipsis')}<div class="pad">
 <div class=mid><h1>${e(m.title)}</h1><div class="sm table-when">${when(m.date)} · ${timeLabel()}</div></div>
 ${m.zone || !sorted.length ? b('map', ic('MapPin', 16) + e(areaLabel(m)), 'link mid-link') : ''}
 ${tableArt()}
 <div class=tools>${tool('in', 'PencilLine', 'My reply')}${tool('chat', 'MessageCircle', 'Chat')}${tool('map', 'Map', 'Map')}${sorted.length ? tool('vote', 'Heart', 'Vote') : ''}${tool('options', 'Ellipsis', 'More')}</div>
 ${m.me.needsReply ? b('in', 'New date · Confirm your availability', 'btn pill') :
   m.awaiting ? '<p class="soft mid">Date changed · Waiting for ' + m.awaiting + (m.awaiting === 1 ? ' reply' : ' replies') + ' before checking tables.</p>' : ''}
 ${m.host && m.awaiting ? b('proceed', 'Continue with ' + count + ' confirmed', 'link') : ''}
 ${m.agreement ? `<div class=soft><strong>${count} of ${m.agreement.count} confirmed</strong>
   <p>${e(agreementText())}</p>${m.host ? b('stopAgreement','Stop automatic confirmation','link') : ''}</div>` : ''}
 ${m.planIssue ? '<p class=soft>'+e(m.planIssue)+'</p>' : ''}
 ${pairedStatus()}
 ${m.host && (m.autoCheck || m.autoPaused) ? automaticChecks(true) : ''}
 ${m.reopened ? '<p class="soft mid">' + (m.reopened.source === 'Walk-in' ? 'Planning reopened for ' : 'The host reported a cancellation at ') + e(m.reopened.name) + '. Review your availability for the new plan.</p>' : ''}
 ${m.ask ? b('ask', ic('LockKeyhole', 16) + 'A private time request · ' + countdown(), 'btn pill') : m.waiting ? '<div class="soft mid">Waiting for private replies · ' + countdown() + '</div>' : ''}
 ${!m.host && !m.ask && !m.me.needsReply && canAlert() && !alertsOn() && Notification.permission==='default' ? b('toggleAlerts','Notify me about dinner changes','link mid-link'):''}
 ${m.menuRequired ? b('receipt', menuAction(), 'link mid-link') : ''}
 ${m.requests.length ? b('settings', m.requests.length + ' waiting for approval', 'link') : ''}
 ${m.host && m.recoverable?.length ? `<details><summary class=link>Already booked? Record it here ${ic('ChevronDown', 16)}</summary>
 <p class=sm>These checks expired. Choose only a time the restaurant already confirmed for your group.</p>
 <div class=stack>${m.recoverable.map(({pid, time}) => b('matchSeat:' + pid + ':' + time, e(find(pid).name) + ' · ' + fmt(time), 'link')).join('')}</div></details>` : ''}
 ${sorted.length ? `<div class=between><span class=sec>${m.open.length ? 'Times that work' : 'Our shortlist'}</span>${m.host || m.suggest ? b('add', ic('Plus', 17) + 'Add place', 'link') : ''}</div>` : emptyPlaces()}
 ${recovery()}
 ${sorted
   .map(
     (
       p,
       i,
     ) => `${i === 0 && m.open.length ? '' : i > 0 && fit(sorted[i - 1]) && !fit(p) ? '<h2>Other options</h2>' : ''}
 <div class="between choice">${place(p, 'detail:' + p.id, status(p))}${m.host && fit(p) ? b('select:' + p.id, ic(selected === p.id ? 'CircleCheck' : 'Circle', 24, selected === p.id ? red : '#948d8e'), 'ball', `aria-pressed="${selected === p.id}" aria-label="Choose ${e(p.name)}"`) : ''}</div>`,
   )
   .join('')}
 </div>
 ${tableAction()}`)
}
function ask() {
  let a = m.ask
  if (!a) return table()
  const p = find(a.pid),
    d = a.time - a.from
  draw(`${bar('table', `<div class="row sm">${ic('LockKeyhole', 15)}Only you can see this</div>`, 'table', 'X')}<div class=pad ><h1>Can you do ${Math.abs(d)} minutes ${d > 0 ? 'later' : 'earlier'}?</h1>
 <p class=copy>${countdown()} to reply · No seat held.</p></div>
 <div class="red ctr proposed-time">${fmt(a.time).split(' ')[0]}<span style="font-size:20px;letter-spacing:0">${fmt(a.time).split(' ')[1]}</span></div>
 <div style="margin:0 14px;position:relative;height:81px;background:repeating-linear-gradient(90deg,#aaa 0 1px,transparent 1px calc(100% / 36)) 0 0 /100% 14px no-repeat,repeating-linear-gradient(90deg,#aaa 0 1px,transparent 1px calc(100% / 12)) 0 0 /100% 29px no-repeat"><div style="width:3px;height:44px;margin:auto;background:var(--r)"></div><div class="between sm">${[-30, -15, 0, 15, 30].map((n) => (n ? '<span>' + fmt((a.time + n + 1440) % 1440).split(' ')[0] + '</span>' : `<span class=red>${d > 0 ? '+' : ''}${d} min</span>`)).join('')}</div></div>
 <div class=pad><hr>${place(p, 'detail:' + p.id, when(m.date) + ' · ' + m.area)}<hr>${sp}<p class=sm>Your private yes covers this time on this date at any restaurant. It doesn’t approve a cost or book a table.</p></div>
 ${foot(`<div class=stack>${b('yes', 'Yes, ' + fmt(a.time).split(' ')[0] + ' works', 'btn pill')}${b('no', 'Keep ' + fmt(a.from).split(' ')[0], 'btn pill ghost')}</div>`)}`)
}

function share() {
  const can = m.host || m.invite
  draw(`${bar('table', '<strong>Invite friends</strong>', null)}
 <div class="pad mid">
 <h1>${e(m.title)}</h1><p class=copy>${when(m.date)} · ${e(areaLabel(m))}<br>${timeLabel()}</p>
 ${
   can && link
     ? `<div class="gingham qr"><div class=paper><img src="/qr?url=${encodeURIComponent(link)}" alt="Invitation QR code"></div></div>
 <p class=sm>${e(inviteStatus())}<br>${m.invite ? 'Anyone with the link can join and invite others.' : 'You choose who joins when guests reply.'}</p>
 <div class=ctr>${b('preview', ic('Eye', 17) + 'Preview invitation', 'link')}</div>
 </div>${foot(`<div class=stack>${b('send', ic('Share', 18) + 'Share invitation', 'btn pill')}${b('copy', ic('Copy', 17) + 'Copy link', 'btn pill ghost')}</div>${b('table', 'Go to the table', 'link')}`)}`
     : '<p>Only the host can invite more guests.</p></div>'
 }`)
}
function settings() {
  draw(`${bar('table', '<strong>Host settings</strong>', null)}
 <div class=pad>${m.requests.map((v) => `<div class="between pop"><b>${e(v.name)}</b>${b('permit:' + v.id, 'Admit', 'link')}${b('deny:' + v.id, 'Decline', 'link')}</div>`).join('')}
 ${b('editplan', ic('MapPin') + '<div class=short><div class=name>' + e(areaLabel(m)) + '</div><div class=sm>' + when(m.date) + ' · ' + timeLabel() + '</div></div>' + ic('PencilLine', 18), 'place')}
 <h2>Guests can</h2><form id=options>${toggle('invite', 'Invite more friends', m.invite)}${toggle('suggest', 'Suggest restaurants', m.suggest)}
 <p class=sm>When invitations are restricted, you approve new diners. Existing guests stay.</p></form>${m.agreement ? '' : automaticChecks()}<h2>Guest list</h2>
 ${m.guests.map((v) => `<div class="row line">${ava(v)}${e(v.name)}</div>`).join('')}</div>${foot(b('settingsSave', 'Save settings'))}`)
}
function options() {
  draw(`${bar('table', '<b>Meal details</b>', null)}<div class=pad><h1>${e(m.title)}</h1><p class=copy>${e(areaLabel(m))} · ${when(m.date)}<br>${timeLabel()}</p>
 ${[
   ...(m.host && !m.booked
     ? [
         ['settings', 'Settings2', 'Host settings'],
         ...(m.places.length && !m.agreement
           ? [
               ['check', 'Clock', 'Check tables'],
               ['bilt', 'TicketPercent', 'Bilt dining'],
             ]
           : []),
       ]
     : []),
   ...(!m.host && !m.booked && biltState.member && isHostComputer() && !guestUser() ? [['connection','TicketPercent','Bilt dining']] : []),
   ...(!m.booked && (m.host || m.invite) ? [['share', 'Share', 'Invite friends']] : []),
   ...(m.host && m.booked ? [['manageBooking','CalendarClock','Change or cancel plans']] : []),
   ...(m.host ? [['repeat','CalendarPlus','Plan again']] : []),
   ...(m.host && m.checkout ? [['checkout','ReceiptText','Test checkout status']] : []),
   ['returnLink','Copy','Copy my return link'],
   ...(m.host && !m.booked ? [['nudgeGroup','Share','Remind the group']] : []),
   ...(canAlert() ? [['toggleAlerts','MessageCircle',alertsOn()?'Turn off dinner alerts':'Turn on dinner alerts']] : []),
   ...(canUpgrade() ? [['upgrade','LockKeyhole','Create an account']] : []),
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
  draw(`${bar('table', '<b>Restaurant</b>', null)}<div class=pad>${p.id.startsWith('nyc-') && !hasPhoto(p) ? '' : exploreHero(p)}<h1>${e(p.name)}</h1><div class=pick-details><p class=copy>${e(p.kind)} · ${e(p.address || m.area)}</p>
 <h2>For ${m.guests.length} ${m.guests.length === 1 ? 'diner' : 'diners'}</h2><div class=soft>${e(status(p))}</div>${mealChecks(p)}
 ${p.contactRequired ? restaurantContact(p) : ''}
 ${termsPanel}
 ${p.id === 'gran' && !needsTermsCheck(p) ? b('menu', m.menuQuote?.required ? menuAction() : 'Family-style estimate · $' + p.price + ' each', 'link') : ''}
 ${p.times?.length ? `<h2>Table times</h2><div class=row style="flex-wrap:wrap">${p.times.map((t) => (m.open.some((s) => s.time === t && s.pid === p.id) ? (m.host?b('time:' + t, fmt(t), 'tag'):'<span class=tag>'+fmt(t)+'</span>') : `<span class=sm>${fmt(t)} · Conflict</span>`)).join('')}</div>` : ''}
 ${m.host && !m.agreement && !m.awaiting && !m.checking ? b('checkTables:' + p.id, 'Check tables', 'btn pill') : ''}
 ${m.host && !m.agreement && !m.awaiting ? b('slots', 'Enter checked times', 'link') : ''}${menuPanel}
 ${linkout('https://maps.apple.com/?q=' + encodeURIComponent(p.name + ' ' + (p.address || m.area)), 'Directions')}
 ${favoriteControl(p)}
 ${m.host ? b('drop', 'Remove from shortlist', 'link') : ''}</div></div>${foot(m.host && v ? b('select:' + p.id, 'Choose ' + e(p.name)) : backButton('table', 'Back to the table', 'btn ghost'))}`)
  fillMenu(p)
  fillTerms(p)
}
function restaurantContact(p, primary = false) {
  const site = reservation(p)
  if (site) return linkout(site, 'Restaurant website', primary)
  return linkout('https://maps.apple.com/?q=' + encodeURIComponent(p.name + ' ' + (p.address || m.area)),
    'Find restaurant in Maps', primary)
}
function slots() {
  const p = find(focused)
  draw(`${bar('detail:' + p.id, '<b>Availability</b>', null)}<div class=pad><h1>${e(p.name)}</h1><p class=copy>${when(m.date)} · ${m.guests.length} guests</p>
 <div class=pop>Available times expire after 15 minutes.${restaurantContact(p)}</div>
 <form id=slots class=stack>${[0, 1, 2, 3].map((i) => input('time', 'Time ' + (i + 1), p.source === 'Host' && p.times?.[i] != null ? hm(p.times[i]) : '', 'time')).join('')}</form></div>
 ${foot(b('times', 'Save available times') + b('none', 'No tables available', 'link'))}`)
}
function resumeConfirmation(previous) {
  if (!m.host || !previous || m.bookingRev !== previous.rev ||
      !m.recoverable?.some(s => s.pid === previous.pid && s.time === previous.time)) return false
  selected = previous.pid
  pickedTime = previous.time
  go('review')
  return true
}
function menuAction() {
  if (m.menuQuote.unavailable) return 'Review changed menu terms'
  if (!m.me.menu) return 'Review required menu · $' + m.menuQuote.price + ' before tax'
  return 'Review your choice · ' + m.menuAgree + ' of ' + m.guests.length + ' agreed'
}
function review() {
  if (!m.host || m.booked || m.reserving) return go('table')
  const p = find(selected),
    t = pickedTime ?? (p && fit(p)?.time)
  const matches = s => s.pid === selected && s.time === t
  const existing = m.recoverable?.some(matches)
  if (!p || (!existing && !m.open.some(matches))) return go('table')
  lastReview = { pid: p.id, count: m.guests.length, time: t, rev: m.bookingRev ?? m.rev }
  const details = `<h1>${e(p.name)}</h1><p class=copy>${e(p.address || m.area)}</p>${sp}
 ${field('CalendarDays', 'Date', when(m.date))}${field('Clock', 'Local time', fmt(t))}${field('UsersRound', 'Party size', m.guests.length)}`
  const waitingForMenu = p.id === 'gran' && m.menuQuote.required && m.menuAgree < m.guests.length
  const menuNotice = waitingForMenu ? 'Recording a reservation keeps menu agreement pending. ' +
    (m.menuQuote.unavailable ? 'Check the current terms with the restaurant.' :
      'Everyone must agree to $' + m.menuQuote.price + ' each before tax for in-app booking or test checkout.') : ''
  if (existing) {
    Object.assign(lastReview, { recordExisting: true, date: m.date, checked: p.checked })
    draw(`${bar('table', '<b>Existing booking</b>', null)}<div class=pad>${details}${sp}
    <p class=soft>The availability check expired. Check these details against your confirmation. Saving updates the group only. It won’t send a reservation. ${menuNotice}</p>
    ${mealChecks(p)}${termsPanel}</div>
    ${foot(b('confirm', 'Record existing booking') + backButton('table', 'Back to table', 'link'))}`)
    return fillTerms(p)
  }
  const route = p.routes?.[t]
  const directCheck = p.slotStates?.[t] === 'incomplete' && !policyDisputed(p)
  const canReview = !waitingForMenu && !needsTermsCheck(p, t) && p.source === 'Bilt' && connected()
  const live = canReview && route?.method==='api' && biltState.booking
  const redirect = canReview && route?.method==='redirect'
  const handoff = redirect && bookingPreview?.mid === mid && bookingPreview.pid === p.id &&
    bookingPreview.time === t && bookingPreview.rev === m.bookingRev && bookingPreview.url
  const direct = restaurantContact(p, !live && !redirect)
  const action = waitingForMenu ? b('receipt','Review required menu · '+m.menuAgree+' of '+m.guests.length+' agreed') : live ? b('previewBooking', 'Review reservation with Bilt') :
    handoff ? linkout(handoff, 'Open ' + e(route.platform) + ' via Bilt', true) :
    redirect ? b('previewBooking', 'Review link with Bilt') : direct
  let guidance = 'Recheck the table and terms with the restaurant. Mark it booked only after receiving confirmation.'
  if (waitingForMenu) guidance = menuNotice
  else if (directCheck) guidance = 'Ask the restaurant whether it accepts this party at this time and what each person must spend.'
  else if (needsTermsCheck(p, t)) guidance = 'Confirm the terms directly with the restaurant. In-app booking is paused.'
  else if (live) guidance = 'Bilt found this table. Check the latest terms before confirming a real reservation.'
  else if (redirect) guidance = route.payment
    ? 'Bilt found a table that may require a card or deposit. Review the terms on ' + e(route.platform) + ' before paying. Return after confirmation.'
    : 'Bilt found this seating. Finish on ' + e(route.platform) + ' and return after confirmation.'
  else if (route?.payment) guidance = 'This seating may require a card or deposit. Confirm the terms and booking with the restaurant.'
  draw(`${bar('table', '<b>Review table</b>', null)}
 <div class=pad><img class=hero-photo src=${photo(p)} alt="">${details}
 ${sp}<div class=soft>${guidance}</div>${sp}
 <p class=sm>${timeLabel()} · No seat held.<br>Checked ${new Date(m.timing.checkedAt).toLocaleTimeString()} · ${countdown()}</p>
 ${directCheck ? `<form id=directTerms class=stack>
   <h2>Restaurant confirmation</h2>
   <label>Required spend per person ($)<input name=minimum type=number min=0 max=100000 step=0.01 inputmode=decimal required></label>
   <p class=sm>Before tax and tip. Enter 0 only if the restaurant confirmed there’s no minimum. For a group minimum, split evenly and round up to the next cent.</p>
   <label class="between toggle">The restaurant confirmed this amount and can seat ${m.guests.length} at ${fmt(t)} on ${when(m.date)}.<input name=accepted type=checkbox required></label>
   ${b('confirmTerms','Save and check group fit','btn ghost')}</form>` : ''}
 ${mealChecks(p)}${termsPanel}${menuPanel}
 ${live || (waitingForMenu && needsTermsCheck(p, t)) ? direct : ''}
 ${!live && !waitingForMenu ? b('copyPlan','Copy booking details','link') : ''}
 ${!waitingForMenu && connected() && biltState.tables?b('liveTable','Find a replacement','link'):''}
 ${!waitingForMenu && p.id === 'gran' && !policyDisputed(p) ? b('receipt', ic('ReceiptText', 17) + 'Review group menu', 'link') : ''}
 ${b('bilt', 'Bilt dining options', 'link')}</div>
 ${foot(action + b('confirm', waitingForMenu ? 'Record existing external booking' : 'I have a confirmed booking', 'link'))}`)
  fillMenu(p)
  fillTerms(p)
}
function familyMenu() {
  const gran = find('gran')
  if (!gran || !m.menuQuote || !m.me || m.me.declined || m.me.needsReply) return
  if (!m.booked || m.booked.pid === 'gran') return gran
}
function receipt() {
  const gran = familyMenu()
  if (!gran) return go('table')
  const count = m.guests.length
  const back = pages.previous() === 'detail' ? 'detail:gran' :
    m.host && !m.booked && selected === 'gran' && fit(gran) ? 'review' : 'table'
  const { price, fee, required, unavailable } = m.menuQuote
  if (unavailable || policyDisputed(gran)) {
    draw(`${bar(back, '<strong>Meal details</strong>', null)}<div class=pad><h1>Gran Morsi</h1>
      <p class=soft>Check the current menu and charges with the restaurant. Approvals and test checkout are paused.</p>
      ${restaurantContact(gran)}
      ${termsPanel}</div>${foot(backButton('table', 'Back to table'))}`)
    return fillTerms(gran)
  }
  const needsApproval = required && !m.me.menu
  const checkout = m.host && !m.awaiting && (m.checkout || (!m.menuPending && (m.booked||m.proposal)?.pid==='gran'))
  const amount = n => '$' + n.toFixed(2)
  const chosen = m.open.find(slot => slot.pid === 'gran' && selected === 'gran' && slot.time === pickedTime)
  const seating = m.booked?.time ?? chosen?.time ?? fit(gran)?.time
  draw(
    `${bar(back, '<strong>Meal details</strong>', null)}
 <div style="filter:drop-shadow(0 4px 10px #321b0d12)"><div class=ticket>
 <div class=mid><strong>GRAN MORSI</strong><br>22 Warren St, Tribeca</div>${sp}
 ${[
   ['Date', when(m.date)],
   [m.booked ? 'Reserved time' : seating == null && m.timing.state === 'planning' ? 'Preferred time' : 'Proposed time', fmt(seating ?? currentTime())],
   ['Guests', count === 1 ? '1 person' : count + ' people'],
   [required ? 'Required family menu' : 'Full table estimate', amount(gran.price * count)],
   ...(fee ? [['Automatic gratuity · ' + fee + '%', amount((price - gran.price) * count)],
     ['Before tax · $' + price + ' each', amount(price * count)]] : []),
   required ? ['Menu agreement', m.menuAgree + ' of ' + count] :
     ['Opted-in subtotal · ' + m.menuAgree + ' of ' + count, amount(gran.price * m.menuAgree)],
 ]
   .map(
     ([t, v]) =>
       `<div class=between style="border-top:1px dashed #bbb;padding:14px 0">${t}<b>${v}</b></div>`,
   )
   .join('')}
 <div class=sm>${e(partyPricing(gran, count).summary)}. ${required ? 'Your budget excludes tax and tip. This agreement includes automatic gratuity.' :
   'Before tax and tip. Individual choices are estimates until the restaurant confirms partial participation.'}</div>${sp}
 <div class=between>${faces()}<b class=red style="transform:rotate(-8deg);border:4px double;padding:5px;font:800 17px var(--t)">${count} GOING</b></div>
 <div style="width:200px;margin:24px auto 6px;height:35px;background:repeating-linear-gradient(90deg,#222 0 2px,white 2px 4px,black 4px 5px,white 5px 7px,black 7px 11px,white 11px 14px,black 14px 15px,white 15px 17px)"></div></div></div>
 ${needsApproval ? '' : '<div class="pad mid">' + b('agree', m.me.menu ? 'Withdraw menu choice' : 'I’m in for family style', 'link') + '</div>'}
 ${foot(needsApproval ? b('agree', 'Agree to $' + price + ' before tax') + backButton('table', 'Back to table', 'link') :
   checkout ? b('checkout', m.menuPending ? 'Earlier checkout status' : 'Review Bilt checkout') : backButton('table', 'Back to table'))}`,
  )
}
function manageBooking() {
  if (!m.host || !m.booked) return go('table')
  const p = find(m.booked.pid)
  if (m.booked.source === 'Walk-in') return draw(`${bar('options','<b>Walk-in dinner</b>',null)}
    <div class=pad><h1>${e(p.name)}</h1><p class=copy>There’s no reservation to cancel. Reopening lets the group make new plans.</p>
    <form id=cancelled><label class="between toggle">Reopen this dinner for everyone<input type=checkbox required></label></form></div>
    ${foot(b('reopen','Reopen planning') + b('table','Keep confirmed plan','link'))}`)
  draw(`${bar('options','<b>Manage reservation</b>',null)}<div class=pad>
    <h1>${e(p.name)}</h1><p class=copy>${when(m.date)} · ${fmt(m.booked.time)} · ${m.booked.count} going</p>
    <h2>Contact the restaurant first</h2>
    <p class=copy>Manage your booking ${m.booked.source === 'Bilt' ? 'in Bilt' : 'through your booking provider'}. Check the cancellation policy before you make changes.</p>
    ${restaurantContact(p)}
    <h2>Plan another time</h2>
    <p class=copy>Only reopen after the original reservation is cancelled. Everyone will see the change. Your group, time replies and shortlist stay together. Menu approvals reset. ${m.autoCheck ? 'We’ll recheck with Bilt while connected.' : 'Check new times and update your calendars.'}</p>
    <form id=cancelled><label class="between toggle">The provider confirmed cancellation<input type=checkbox required></label></form>
    <p class=sm>This only updates the group plan. It cannot cancel a booking or issue a refund.</p></div>
    ${foot(b('reopen','Reopen planning') + b('table','Keep confirmed plan','link'))}`)
}
function favoriteControl(p){
  const saved=account?.favorites?.some(v=>v.id===p.id)
  return b('favorite:'+p.id,ic('Heart',16)+(saved?'Remove from favorites':'Save to favorites'),'link')
}
function reservationLabel() {
  if (m.booked.source === 'Walk-in') return 'Dinner confirmed · Walk-in'
  const source = m.booked.source === 'Bilt' ? 'Reserved through Bilt' : 'Reserved externally'
  return source + (m.menuPending ? ' · menu agreement pending' : m.menuRequired ? ' · everyone agreed' : '')
}
function done() {
  const p = find(m.booked.pid)
  draw(`${bar('home', '', 'options', 'Ellipsis')}<div class="mid pad">${sp}<div class="ctr red">${ic(m.menuPending ? 'Clock' : 'CircleCheck', 18)}${reservationLabel()}</div><h1>${e(p.name)}</h1><p class=table-when>${when(m.date)} · <strong>${fmt(m.booked.time)}</strong></p>
 ${m.booked.source === 'Walk-in' ? '<p class=sm>No reservation made. Seating depends on availability when you arrive.</p>' : m.booked.source !== 'Bilt' ? '<p class=sm>Reported by the host</p>' : ''}
 ${m.booked.source === 'Host' && (m.me.bookingDiet || m.me.shareAllergies) ? '<p class=sm>Mealtime couldn’t send your allergies for this booking. Tell the restaurant directly.</p>' : ''}
 ${m.booked.source !== 'Walk-in' && needsTermsCheck(p, m.booked.time) ? '<p class=soft>' + e(partyTerms(p)) + '</p>' + restaurantContact(p) : ''}
 ${m.menuRequired ? `<p class=copy>${m.menuAgree} of ${m.guests.length} agreed${m.menuQuote.unavailable ? ' · terms need review' : ' to $' + m.menuQuote.price + ' each before tax'}</p>
   ${b('receipt', m.me.menu ? 'Review or withdraw menu choice' : menuAction(), m.me.menu ? 'link' : 'btn pill')}` : ''}
 ${tableArt()}<div class=booking-address>${e(p.address || m.area)}
 ${linkout('https://maps.apple.com/?q=' + encodeURIComponent(p.name + ' ' + (p.address || m.area)), 'Directions')}</div>
 ${m.confirmation?'<p class=sm>Confirmation '+e(m.confirmation)+'</p>':''}
 ${m.host?b('repeat','Plan again','link'):''}${favoriteControl(p)}
 ${menuPanel}
 ${!m.menuRequired && p.id === 'gran' && !policyDisputed(p) ? b('receipt', 'Group menu estimate', 'link') : ''}
 </div>${foot(b('shareDone', ic('Share', 19) + 'Share meal plans', 'btn pill') + b('calendar', ic('CalendarPlus', 17) + 'Add to calendar', 'link').replace('class="link"', 'class="link" style="margin:auto"'))}`)
  fillMenu(p)
}

function chat(previous, sent = false) {
  const heading = `<div class=mid><b>${e(m.title)}</b><div class=sm>${e(m.area)} · ${m.guests.length} going</div></div>`
  const plan = ic('CalendarDays', 17) + when(m.date) + ' · ' + fmt(currentTime()) +
    '<span class=row>Plan ' + ic('ChevronRight', 16) + '</span>'
  const thread = ` ${m.messages.length ? '' : `<div class="mid chat-start"><div class=ctr>${faces()}</div><h2>What sounds good?</h2><p class=sm>Message the group here. Keep your availability in My reply.</p></div>`}
 ${m.messages.map((a) => `<div class="row chat-line ${a.uid === m.me.id ? 'mine' : ''}">${ava({ name: a.from }, 37)}<div class=short><b>${e(a.from)}</b> <span class=sm>${new Date(a.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span><div class=bubble>${e(a.text)}</div></div></div>`).join('')}
 ${m.ask ? `<div class=pop><span class="row red">${ic('LockKeyhole', 15)}Private · Only you</span><h2>Does ${fmt(m.ask.time)} work?</h2>${b('ask', 'Review time', 'link')}</div>` : ''}
`
  // Live replies must not replace the input, dismiss the keyboard or erase a draft.
  if (previous && $('#message')) {
    const follow = sent || document.documentElement.scrollHeight - innerHeight - scrollY < 72
    $('.bar-title').innerHTML = heading
    $('.chat-plan .btn-label').innerHTML = plan
    $('.conversation').innerHTML = thread
    if (follow) scrollTo(0, document.body.scrollHeight)
    if (m.messages.at(-1)?.at !== previous.messages.at(-1)?.at) {
      const latest = $('.chat-line:last-of-type .bubble')
      if (latest && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        latest.animate([{opacity:0, transform:'translateY(6px)'}, {opacity:1, transform:'none'}],
          {duration:180, easing:'ease-out'})
    }
    return
  }
  draw(`${bar('table', heading, 'options', 'UsersRound')}
 <div class=pad>${b('table', plan, 'btn ghost chat-plan')}
 <div class=conversation>${thread}</div>
 </div>${foot('<form id=message class=row><input aria-label="Message everyone" name=text maxlength=420 placeholder="Message everyone" enterkeyhint=send required><button class="ball red" aria-label="Send" disabled>' + ic('Send', 20) + '</button></form>')}`)
  const form = $('#message')
  form.oninput = () => { form.querySelector('button').disabled = !form.elements.text.value.trim() }
}

function emptyPlaces() {
  return `<div class="open-list"><strong>Restaurant undecided</strong>
  ${m.host || m.suggest ? b('add', ic('Plus', 17) + 'Suggest the first place', 'link mid-link') : '<p class=sm>' + e(m.organizer) + ' will choose a place.</p>'}</div>`
}
function sharedMap(invited = false) {
  const located = m.zone || m.places.some((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
  const back = invited ? 'invitation' : 'table'
  const query = m.zone
    ? 'll=' + m.zone.lat + ',' + m.zone.lon + '&q=Restaurants'
    : 'q=' + encodeURIComponent(m.area + ' restaurants')
  draw(`${bar(back, '<b>Meal area</b>', !invited && (m.suggest || m.host) ? 'add' : null, 'Plus')}
    ${located ? mapCanvas : '<div class="mid"><img src=house.svg width="64%" alt=""></div>'}
    <div class="pad area-details"><h2>${e(areaLabel(m))}</h2>
    ${linkout('https://maps.apple.com/?' + query, 'Open area in Maps')}
    ${
      invited
        ? ''
        : m.places.length
          ? m.places
              .map((p, i) => {
                const miles = distance(m.zone, p)
                const info = !m.zone
                  ? e(status(p))
                  : miles === null
                    ? 'Distance unknown'
                    : miles.toFixed(2) + ' mi' + (miles > m.zone.radius ? ' · Outside area' : '')
                return b(
                  'detail:' + p.id,
                  '<span class=ball>' +
                    (i + 1) +
                    '</span><div class=short><b>' +
                    e(p.name) +
                    '</b><div class=sm>' +
                    info +
                    '</div></div>' +
                    (selected === p.id ? ic('CircleCheck', 20, red) : ''),
                  'between line',
                )
              })
              .join('')
          : emptyPlaces()
    }</div>
    ${foot(backButton(back, invited ? 'Back to invitation' : 'Back to table'))}`)
  if (located) activeMap = mountArea(app.firstElementChild, m)
}
function vote() {
  const p = m.places[viewVote]
  if (!p) {
    const liked = m.places.filter(v => m.votes[v.id] === 1)
    return draw(`${bar('table','<b>Your votes</b>',null)}<div class=pad><h1>Votes saved privately</h1>
      <p class=copy>${liked.length} liked · ${m.places.filter(v => m.votes[v.id] === -1).length} passed</p>
      ${liked.map(v => place(v, 'detail:' + v.id, status(v))).join('')}
      ${b('undo','Undo last vote','link') + b('restartVotes','Review all votes','link')}</div>${foot(backButton('table','Back to table'))}`)
  }
  const author = m.guests.find((g) => g.name === (p.by || m.organizer))
  draw(`${bar('table', '<b>Pick a place</b>', null)}<div class=pad>
 <div class="between line">${when(m.date)} · ${fmt(fit(p)?.time ?? currentTime())}<span class=sm>${viewVote + 1} of ${m.places.length}</span></div>
 <div class="taste-card trim">
 <img src=${photo(p)} draggable=false alt=""><div class=tag>${author ? ava(author, 24) : ''}${e(p.by || m.organizer)}’s pick</div>
 <div class=taste-details>
 ${b('detail:' + p.id, e(p.name) + ic('ArrowUpRight'), 's')}
 <p class=sm>${e(p.kind)} · ${e(m.area)}</p><hr>
 <div class=row>${ic(fit(p) ? 'Check' : 'Clock3', 18, red)}${e(status(p))}</div>
 <div class=row>${ic('Utensils', 18, red)}${e(partyTerms(p) || p.address || 'Check the menu')}</div></div></div>
 <div class="ctr reactions">${b('cast:-1', ic('X', 27) + '<span>Pass</span>', 'ball', 'aria-label="Pass"')}${b('cast:1', ic('Heart', 34) + '<span>Like</span>', 'ball', 'aria-label="Like"')}${b('undo', ic('Undo2') + '<span>Undo</span>', 'ball', viewVote ? 'aria-label="Undo last vote"' : 'aria-label="Undo last vote" disabled')}</div>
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
    if (Math.abs(delta) <= 6 && !card.classList.contains('drag')) return
    card.classList.add('drag')
    card.classList.toggle('like', delta > 68)
    card.classList.toggle('pass', delta < -68)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      card.style.transform = 'translateX(' + delta * 0.5 + 'px) rotate(' + delta * 0.026 + 'deg)'
  })
  card.addEventListener('pointercancel', reset)
  card.addEventListener('pointerup', (event) => {
    if (!card.hasPointerCapture(event.pointerId)) return
    if (Math.abs(delta) > 68) {
      const vote = delta > 0 ? 'cast:1' : 'cast:-1'
      run(() => action(vote), app.querySelector('[data-a="' + vote + '"]')).finally(reset)
    } else reset()
  })
}
function render() {
  switch (screen) {
    case 'explore':
      return explore.show(catalog,connected() && biltState.dining ? feed : null,today(), account?.cuisine, account?.defaultArea)
    case 'cityMap':
      return cityMapPage()
    case 'browse':
      return browsePage()
    case 'manual':
      return draw(bar(pages.previous() || 'explore', '<b>Add a restaurant</b>', null) +
        '<div class=pad><h1>Where to eat?</h1><p class=copy>' + e(explore.center()?.label) +
        '</p>' + customForm() + '</div>')
    case 'around':
      return explore.locationPage(meals)
    case 'home':
      return homePage()
    case 'areaPicker':
      return areaPicker()
    case 'inviteMap':
      return sharedMap(true)
    case 'joinLink':
      return draw(
        bar(pageBack, '<b>Join a table</b>', null) +
          '<form id=join-link class="pad mid"><div class="toast-art trim"><img src=cheers.svg width=108 alt=""></div><h1>You’re invited</h1><p class=copy>Paste the invitation link from your host.</p>' +
          sp +
          input(
            'inviteURL',
            'Invitation link',
            '',
            'url',
            'autocomplete="off" autocapitalize="none" enterkeyhint="go" placeholder="https://…"',
          ) +
          '</form>' +
          foot(b('openLink', 'Open invitation')),
      )
    case 'availability':
      return availabilityPage()
    case 'connection':
      return connectionPage()
    case 'allPicks':
      return allPicks()
    case 'pick':
      return showPick()
    case 'signup':
    case 'login':
      return loginPage()
    case 'linkEmail':
      return linkEmailPage()
    case 'profile':
      return profilePage()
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
        bar('home', '', null) +
          '<div class="pad mid"><h1>Invitation closed</h1><p class=copy>The host closed this request. Check with them about the next meal.</p></div>' +
          foot(b('home', 'My meals')),
      )
    case 'pending':
      return draw(
        `${bar('home', '', null)}<div class="pad mid"><img width=170 src=cheers.svg alt=""><h1>Waiting for the host</h1><p class=copy>${when(m.date)} · ${timeLabel()}</p><p class=sm>No seat held. We’ll open the table when the host approves your request.</p></div>${foot(b('explore', 'Explore')+(canUpgrade()?b('upgrade','Create an account','link'):''))}`,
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
    case 'drop':
      return draw(
        bar('detail:' + focused, '<b>Remove restaurant</b>', null) +
          '<div class=pad><h1>Remove ' +
          e(find(focused).name) +
          '?</h1><p class=copy>This will remove the restaurant and its votes for everyone.</p></div>' +
          foot(b('removePlace', 'Remove restaurant') + b('detail:' + focused, 'Keep it', 'link')),
      )
    case 'slots':
      return slots()
    case 'review':
      return review()
    case 'receipt':
      return receipt()
    case 'chat':
      return chat()
    case 'map':
      return sharedMap()
    case 'vote':
      return vote()
    case 'check':
      return draw(
        `${bar('table', '<b>Check tables</b>', null)}<div class=pad><h1>Table for ${m.guests.length}</h1><p class=copy>${when(m.date)} · ${e(m.area)}</p>${sp}${!m.checking && !m.awaiting && m.places.length ? b('checkTables', 'Check tables', 'btn pill') : ''}${automaticChecks()}${m.places.map((p) => place(p, 'detail:' + p.id, status(p))).join('')}${b('bilt', 'Bilt dining options', 'link')}${b('editplan', 'Change time or area', 'link')}</div>`,
      )
    case 'manageBooking':
      return manageBooking()
    case 'reserve':
      return reservationPage()
    case 'checkout':
      return checkoutPage()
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
  finishMealTitle($('#plan [name=title]'))
  const v = Object.fromEntries(new FormData($('#plan')))
  Object.assign(draft, {
    ...v,
    time: v.time ? mins(v.time) : 1170,
    invitePrevious: !!v.invitePrevious,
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
  const dt = new Date(seatingInstant(m.date, m.booked.time, m.timeZone)),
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
    'DTSTART:' + str(dt) + 'Z',
    'DTEND:' + str(new Date(+dt + 5400000)) + 'Z',
    'SUMMARY:' + safe(m.title + ' at ' + p.name + (m.booked.source === 'Walk-in' ? ' · Walk-in' : m.menuPending ? ' · menu agreement pending' : '')),
    'LOCATION:' + safe(p.address || m.area),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
  if (window.webkit?.messageHandlers?.calendar)
    return window.webkit.messageHandlers.calendar.postMessage(data)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/calendar' }))
  a.download = 'Meal.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
async function invite() {
  const v = await change('link')
  link = location.origin + '/#join/' + mid + '/' + v.code
  return v.code
}
function requireAccount(cmd, back = screen, page = 'signup') {
  afterLogin = cmd
  loginBack = back
  push(page)
}
function loadAccount(data) {
  account = data.account
  biltState = data.bilt || {}
  feed = data.feed
  if (account) storage.removeItem('dining:' + account.username)
  meals = data.meals || []
}
async function authenticate() {
  const { email, password } = form('#credentials')
  const signup = screen === 'signup'
  const details = { email: email.trim(), password }
  if (signup) Object.assign(details, {
    upgradeFrom: canUpgrade() ? account.username : undefined, legacyKey: get('identity'), meals: get('meals', []).map(v => v.id),
  })
  const transfer=signup && canUpgrade() && alertsOn()
  loadAccount(await api(signup ? 'signup' : 'signin', details))
  if(transfer){
    try{await setAlerts(api,true);set('alerts',account.username)}
    catch{storage.removeItem('alerts');toast('Enable alerts again in Meal details.')}
  }
  return signedIn(signup)
}
async function signedIn(signup) {
  pages.clear()
  if (signup) {
    for (const k of ['identity', 'name', 'meals', 'dining']) storage.removeItem(k)
  }
  storage.setItem('accountChange', String(Date.now()))
  if (mid) {
    await openMeal(mid, code)
    if (!m.invited) return
  }
  return action(afterLogin || 'home')
}

async function action(cmd, source) {
  const [a, i] = cmd.split(':')
  if (!catalog.length && ['explore','availability','add','backup','new','repeat','editplan'].includes(a)) await loadCatalog()
  if (screen === 'pending' && a === 'explore') leaveMeal()
  if(screen==='explore'||screen==='home') pageBack=screen
  if (screen === 'create' && a === pageBack) sessionStorage.removeItem('pendingPlan')
  if (screen === 'preview') return pages.backTo('share') || go('share')
  const slideBack = source?.dataset.nav === 'back'
  if ((!i || (a === 'detail' && i === focused)) && pages.backTo(a, slideBack)) return
  if ((a === 'signup' && screen === 'login') || (a === 'login' && ['signup','linkEmail'].includes(screen)))
    return showPage(a)
  if (!account && a === 'profile') return requireAccount('profile', pageBack, 'login')
  if (!account && a==='connection')
    return requireAccount(cmd)
  if (a === 'login' && screen !== 'signup') return requireAccount('home', 'home', 'login')
  switch (a) {
    case 'explore':
      return screen === 'home' ? push('explore') : go('explore')
    case 'browse':
      return push('browse')
    case 'manual': {
      const query = $('#restaurant-query')?.value.trim() || ''
      push('manual')
      const name = $('#custom [name=name]')
      name.value = query.slice(0, name.maxLength)
      name.focus()
      return
    }
    case 'locate':
      return explore.locate()
    case 'branchMap': {
      cityBack = 'pick'
      const plan = previewBack === 'add' && (returnTo === 'create' ? draft : m)
      const origin = plan ? planCity(plan) : explore.center()
      const city = previewPlace.cityId && (origin?.cityId === previewPlace.cityId ? origin :
        { cityId:previewPlace.cityId, label:previewPlace.area, lat:previewPlace.lat, lon:previewPlace.lon })
      cityView = {lat:previewPlace.lat, lon:previewPlace.lon, zoom:18, focus:previewPlace, city, zone:plan?.zone}
      return push('cityMap')
    }
    case 'cityMap': {
      if (screen !== 'pick') {
        cityBack = screen
        const plan = screen === 'add' && (returnTo === 'create' ? draft : m)
        const city = plan ? planCity(plan) : explore.city() && explore.center()
        const origin = plan ? plan.zone : explore.center()
        cityView = city ? {lat:city.lat, lon:city.lon, zoom:11, city} : origin && origin.lat > 40.48 && origin.lat < 40.93 && origin.lon > -74.27 && origin.lon < -73.69
          ? {lat:origin.lat,lon:origin.lon,zoom:15} : {lat:40.717,lon:-74.007,zoom:14}
        if (plan?.zone) cityView.zone = plan.zone
      }
      return screen === 'pick' ? go('cityMap') : push('cityMap')
    }
    case 'branch':
      previewPlace = cityResults.get($('.city-list, #restaurant-results'))[Number(i)]
      previewBack = screen
      return openRestaurant(app, source, () => push('pick'))
    case 'venue':
      previewPlace=explore.at(Number(i))
      previewBack='explore'
      return openRestaurant(app, source, () => push('pick'))
    case 'home':
      return screen === 'explore' ? push('home') : home()
    case 'openLink': {
      const v = $('[name=inviteURL]').value.trim()
      if (
        !v.startsWith(location.origin + '/#join/') ||
        !/^#join\/[a-f0-9]{40}\/[a-f0-9]{40}$/.test(new URL(v).hash)
      )
        throw Error('Paste a complete invitation link.')
      const [, meal, ticket] = new URL(v).hash.split('/')
      return openMeal(meal, ticket, push)
    }
    case 'removeMeal': {
      const item = $('.meal-item.revealed')
      if (!item || item.querySelector('.delete-meal').dataset.a !== cmd) return
      const keyboard = item.querySelector(':focus-visible')
      const meal = meals.find(v => v.id === i)
      if (!await decision('Hide this meal from My meals? This keeps your RSVP and any reservation. ' +
        (meal.done ? 'Manage bookings through the restaurant or provider.' : meal.host ? 'Keep the invite link to reopen it.' : 'To leave, open My reply and decline.'), 'Hide meal')) return
      await api('removeMeal', { mid: i })
      feedback('success')
      await collapseMeal(item, meals.length === 1)
      meals = meals.filter(v => v.id !== i)
      render()
      if (keyboard) ($('.meal-row') || $('[data-a=new]')).focus({ preventScroll: true })
      return toast(meal.done ? 'Removed from your list. Your reservation is unchanged.' : 'Removed from your list.')
    }
    case 'open':
      return openMeal(i, '', push)
    case 'day':
      if (i === day) return
      feedback()
      day = i
      render()
      settleSelection(app.querySelector('.day.on'))
      return
    case 'authenticate':
      return authenticate()
    case 'saveEmail': {
      const data = form('#emailLink')
      if (account?.needsEmail) data.oldUsername = account.username
      await api('linkEmail', data)
      if (account?.needsEmail) {
        delete account.needsEmail
        pages.clear()
        go('profile')
      } else {
        go('login')
        $('#credentials [name=email]').value = data.email
      }
      return toast('Email linked. Use your current password to sign in.')
    }
    case 'profile':
      return push('profile')
    case 'profileSave': {
      const { display, budget, cuisine, diet, bookingDiet, defaultArea } = form('#profileForm')
      const saved = await api('profile', {
        name: display.trim() || (temporaryName() ? account.name : ''), budget: +budget, cuisine, diet, bookingDiet, defaultArea,
      })
      account = saved.account
      feed = saved.feed
      pages.clear()
      toast('Profile saved.')
      return pageBack === 'explore' ? go('explore') : home()
    }
    case 'returnLink':
      await navigator.clipboard.writeText(location.origin + '/#meal/' + mid)
      return toast('Copied. Open in this browser or sign in to return to your seat.')
    case 'nudgeGroup':
      return shareText('Please check our latest dinner plan in Mealtime.', location.origin + '/#meal/' + mid)
    case 'toggleAlerts': {
      const enable=!alertsOn()
      await setAlerts(api,enable)
      set('alerts',enable?account.username:null)
      pages.clear()
      render()
      return toast(enable?'Dinner alerts on':'Dinner alerts off')
    }
    case 'inviteLogin':
      return requireAccount('in','invitation','login')
    case 'upgrade':
      return requireAccount('home',screen,'signup')
    case 'signout':
      if (legacySession() && !await decision('Signing out will end access to these meals. Create an account first to keep them.', 'Sign out')) return
      if(alertsOn()) await setAlerts(api,false).catch(()=>{})
      storage.removeItem('alerts')
      await api('signout')
      sessionStorage.removeItem('pendingPlan')
      storage.setItem('accountChange', String(Date.now()))
      location.reload()
      return
    case 'peek':
      previewPlace=displayedPicks[Number(i)]
      previewBack=screen
      return openRestaurant(app, source, () => push('pick'))
    case 'useProfileDiet': {
      const input = $('#reply [name=diet]')
      input.value = account.diet
      $('#reply [name=bookingDiet]').value = account.bookingDiet || ''
      input.dispatchEvent(new Event('change', {bubbles:true}))
      const trigger = $('[data-a="preference:diet"]')
      trigger.querySelector('span').textContent = account.diet
      trigger.classList.remove('empty')
      $('[data-a=useProfileDiet]').remove()
      return
    }
    case 'preference':
      return openPreference($('[data-a="preference:' + i + '"]'), ic)
    case 'resumePlan':
      if (!draft) return home()
      pages.clear()
      return go('create')
    case 'favorite': {
      const ok=!account.favorites?.some(p=>p.id===i)
      account=(await api('favorite',{pid:i,ok})).account
      pages.clear()
      render()
      return toast(ok?'Saved to favorites':'Removed from favorites')
    }
    case 'repeat': {
      if(!m.host) return
      const lead=m.booked?.pid ?? m.proposal?.pid
      const places=m.places.slice().sort((a,b)=>Number(b.id===lead)-Number(a.id===lead))
        .map(({id,name,address,kind,img,book,picture,cityId,area,lat,lon})=>({id,name,address,kind,img,book,picture,cityId,area,lat,lon}))
      const todayHere=nyClock(Date.now(),m.timeZone).date
      let date=nextDay(7,m.date)
      while(date<=todayHere) date=nextDay(7,date)
      draft={title:m.title,date,time:currentTime(),places,area:m.area,city:m.city,zone:m.zone,timeZone:m.timeZone,
        repeatFrom:m.id,groupSize:m.guests.length-1,invitePrevious:false,invite:false,suggest:false}
      leaveMeal()
      pages.clear()
      pageBack='home'
      return go('create')
    }
    case 'planPick':
    case 'new':
      sessionStorage.removeItem('pendingPlan')
      draft = {
        title: '',
        area: account?.defaultArea || '',
        date: day >= today() ? day : today(),
        time: 1170,
        places: [],
      }
      let destination = explore.center()?.cityId && explore.center()
      if (a === 'planPick' && previewPlace?.cityId && previewBack === 'browse') {
        const cities = await loadCities().catch(() => null)
        destination = cities?.search(previewPlace.area, 1, true)[0]
      }
      const selectedCity = a === 'planPick' && previewPlace?.cityId &&
        (previewBack === 'browse' || previewPlace.cityId === destination?.cityId)
      if (destination && (screen === 'explore' || screen === 'manual' || selectedCity)) {
        draft.area = destination.label
        draft.city = destination.gps ? undefined : destination
        draft.timeZone = destination.timeZone
        const localDate = nyClock(Date.now(),draft.timeZone).date
        draft.date = day >= localDate ? day : localDate
      }
      if (!futureSeating(draft.date, draft.time, Date.now(), draft.timeZone)) draft.date = nextDay(1,draft.date)
      if(a==='planPick'){
        const p=previewPlace
        draft.area = draft.city?.label || (p.area && p.area!=='Nearby' ? p.area : p.id ? (p.id==='nobu'?'Financial District, NYC':'Tribeca, NYC') : p.address.split(',').slice(1).join(',').trim()||p.address).slice(0,60)
        draft.places=[publicPlace(p)]
      }
      draft.title = autoTitle(draft)
      return push('create')
    case 'pickarea':
      keep()
      pickerBack = screen
      return push('areaPicker')
    case 'usearea':
      Object.assign(draft, activeMap.selection())
      return go(pickerBack)
    case 'unpin':
      keep()
      draft.zone = null
      if (draft.area === 'Pinned area') draft.area = ''
      render()
      return $('#where').focus()
    case 'newplace':
      restaurantQuery = ''
      keep()
      returnTo = 'create'
      return push('add')
    case 'backup': {
      const meal = mid, rev = m.bookingRev
      const center = m.zone || m.places.find(p => Number.isFinite(p.lat) && Number.isFinite(p.lon))
      const choices = center ? await listingsFor(planCity(m)).catch(() => []) : []
      if (meal !== mid || rev !== m?.bookingRev) return
      const ids = nearby(choices, m.zone || {...center, radius:2})
        .filter(p => p.id && !m.places.some(v => sameVenue(p, v))).slice(0,20).map(p => p.id)
      const pick = ids.length && await api('backup', {rev, ids})
      if (meal !== mid || rev !== m?.bookingRev) return
      if (!pick?.id) {
        toast('No nearby match found. Try another restaurant.')
        return action('add')
      }
      const details = pick.checked ? 'Bilt found ' + fmt(pick.time) + '. No seat held. We’ll recheck.' :
        'Availability still needs checking.'
      const note = pick.known ? 'Checked against known group rules.' : termsAdvice(pick.termsState) || 'Confirm group terms with the restaurant.'
      if (!await decision(pick.name + ' · ' + pick.address + '. ' + note + ' ' + details, 'Add to shortlist')) return
      if (meal !== mid || rev !== m?.bookingRev) return
      await change('add', { place:{id:pick.id}, backupRev:rev })
      if (!m.autoCheck && connected() && biltState.tables) return checkBiltTables(pick.id)
      return returnWithPlace('table')
    }
    case 'add':
      if (screen === 'pick' || screen === 'cityMap') return go('add')
      restaurantQuery = ''
      returnTo = 'table'
      return push('add')
    case 'setupConnect':
      keep()
      sessionStorage.pendingPlan = JSON.stringify(draft)
      return location.assign((await api('biltStart',{mid:''})).url)
    case 'resetTable':
      keep()
      delete draft.choice
      return render()
    case 'setupWalk':
    case 'setupTime': {
      keep()
      const index = Number(i), p = draft.places[index]
      const walk = a === 'setupWalk'
      if (!walk) draft.time = Number(cmd.split(':')[2])
      if (!walk && source.dataset.auto !== 'true') {
        delete draft.choice
        render()
        return toast('Time updated. Complete this reservation directly with the provider.')
      }
      draft.choice = { mode:walk?'walk':'reserve', index, name:p.name,
        count:Number(draft.diners), date:draft.date, time:draft.time }
      return render()
    }
    case 'quick':
      keep()
      draft.places.push(catalog.find((p) => p.id === i))
      feedback()
      render()
      settleSelection(app.querySelector('.picked-place:last-child'))
      return
    case 'remove':
      if (source && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await source.animate([
          {opacity:1, transform:'none'},
          {opacity:0, transform:'translateY(5px) scale(.94)'},
        ], {duration:135, easing:'ease-out', fill:'forwards'}).finished.catch(() => {})
      }
      keep()
      delete draft.choice
      draft.places.splice(+i, 1)
      feedback()
      return render()
    case 'custom':
    case 'addBranch':
    case 'addFavorite':
    case 'addid': {
      const p = a==='addFavorite'?account.favorites.find(v=>v.id===i):a === 'addBranch' ? previewPlace : a === 'custom' ? { ...form('#custom'), img: 13 } : catalog.find((v) => v.id === i)
      if (a === 'custom' && p.book && !reservation(p)) throw Error('Use the restaurant’s own HTTPS website or leave the link blank.')
      if (screen === 'manual') {
        previewPlace = {...p, area:explore.center()?.label}
        return action('planPick')
      }
      if (returnTo === 'create') {
        if (draft.places.some(v => sameVenue(v, p))) throw Error('Already on the shortlist.')
        if (draft.places.length >= 20) throw Error('A meal can have up to 20 places.')
        if (!draft.area.trim() && !draft.zone && p.area) draft.area = p.area
        draft.places.push(p)
        return returnWithPlace('create')
      }
      await change('add', { place: p.cityId ? {id:p.id,picture:p.picture} : p })
      return returnWithPlace('table')
    }
    case 'editplan':
      draft = { ...m }
      return push('edit')
    case 'saveplan': {
      form('#plan')
      keep()
      if (!futureSeating(draft.date, draft.time, Date.now(), draft.timeZone)) throw Error(futureMessage)
      draft.area = draft.area.trim() || (draft.zone ? 'Pinned area' : '')
      if (!draft.area) throw Error('Enter a location or choose an area on the map.')
      if (screen === 'edit') {
        const { date, time, area, zone, title } = draft
        await change('edit', { date, time, area, zone: zone ?? null, title })
        draft = null
        return go('table')
      }
      if (!account) {
        const {title,date,time,area,places,zone,invite,suggest} = draft
        sessionStorage.pendingPlan = JSON.stringify({title,date,time,area,places,zone,invite,suggest,diners:draft.diners,city:draft.city,timeZone:draft.timeZone})
        return requireAccount('resumePlan', 'create')
      }
      const agreement = draft.choice && await reviewSetup(draft)
      if (draft.choice && !agreement) return
      day = draft.date
      await change('create', {
        ...draft, choice:undefined, agreement,
        city:undefined,
        places:draft.places.map(p=>p.cityId ? {id:p.id,picture:p.picture} : p),
        start: Math.max(0, draft.time - 60),
        end: Math.min(1439, draft.time + 60),
      })
      draft = null
      sessionStorage.removeItem('pendingPlan')
      selected = null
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
    case 'stopAgreement':
      await change('stopAgreement',{agreementId:m.agreement.id})
      return go('table')
    case 'permit':
    case 'deny':
      await change('permit', { uid: i, ok: a === 'permit' })
      return go(m.booked || m.reserving || m.planIssue ? 'table' : 'settings')
    case 'share':
      await invite()
      return screen === 'create' ? go('share') : push('share')
    case 'copy':
      await navigator.clipboard.writeText(link)
      return toast('Invitation copied')
    case 'send':
      return shareText(m.title + ' · ' + when(m.date) + ' · ' + timeLabel() + '\n' + inviteStatus(), link)
    case 'reopen':
      if (!$('#cancelled').reportValidity()) return
      await change('reopen',{rev:m.rev,cancelled:true})
      selected = pickedTime = null
      link = ''
      return go('table')
    case 'shareDone':
      return shareText(
        `${m.title}\n${find(m.booked.pid).name} · ${find(m.booked.pid).address || m.area}\n${when(m.date)} · ${fmt(m.booked.time)} · ${m.guests.length} guests\n${reservationLabel()}`,
      )
    case 'calendar':
      return calendar()
    case 'reload':
      return boot()
    case 'in':
    case 'decline':
    case 'flex':
      decline = a === 'decline'
      push('rsvp')
      if(a==='flex') $('#reply [name=start]')?.focus()
      return
    case 'reply': {
      const o = form('#reply')
      await change(!account?'guestJoin':m.me ? 'reply' : 'join', {
        ...o,name:o.display,
        dateVersion: m.dateVersion,
        replyTime: currentTime(), agreementId:m.agreement?.id,
        budget: +o.budget || 0,
        start: o.start ? mins(o.start) : currentTime(),
        end: o.end ? mins(o.end) : currentTime(),
        declined: decline,
      })
      saveMealRoute()
      connect()
      return go(m.pending ? 'pending' : m.ask ? 'ask' : 'table')
    }
    case 'yes':
    case 'no':
      try {
        await change('respond', { keyReply: m.ask.key, yes: a === 'yes' })
      } catch (err) {
        await openMeal(mid, code)
        throw err
      }
      return go(m.ask ? 'ask' : 'table')
    case 'detail':
      focused = i
      return source?.matches('.place') ? openRestaurant(app, source, () => push('detail')) : push('detail')
    case 'removePlace':
      await change('remove', { pid: focused })
      selected = null
      return go('table')
    case 'times':
    case 'none': {
      const times =
        a === 'none' ? [] : new FormData($('#slots')).getAll('time').filter(Boolean).map(mins)
      if (!times.length && a !== 'none') throw Error('Enter at least one time.')
      if (times.some(t => !futureSeating(m.date, t, Date.now(), m.timeZone))) throw Error(futureMessage)
      await change('slots', { pid: focused, count: m.guests.length, date: m.date, times })
      return go('table')
    }
    case 'select':
      if(!m.host) return go('table')
      if (selected !== i) {
        await change('propose',{pid:i,time:fit(find(i)).time,rev:m.bookingRev})
        feedback()
      }
      selected = i
      pickedTime = null
      if (screen !== 'table') return go('table')
      render()
      settleSelection(app.querySelector('.choice [aria-pressed=true] svg'))
      return
    case 'time':
      feedback()
      if(!m.host) return go('table')
      await change('propose',{pid:focused,time:+i,rev:m.bookingRev})
      selected = focused
      pickedTime = +i
      return m.host ? push('review') : go('table')
    case 'copyPlan': {
      if(!lastReview || lastReview.rev!==m.bookingRev) return go('table')
      const p=find(lastReview.pid)
      const text=[p.name,p.address||m.area,m.date,fmt(lastReview.time)+' local time',lastReview.count+' guests'].join(' · ')
      try {await navigator.clipboard.writeText(text);return toast('Copied booking details')}
      catch{return shareText(text)}
    }
    case 'proceed': {
      const count = m.guests.length, rev = m.bookingRev
      if (!await decision('Continue with ' + count + ' confirmed? Exclude ' + m.awaiting + ' unanswered guests from this date. They can rejoin before booking.', 'Continue')) return
      await change('proceed', { count, rev })
      return go('table')
    }
    case 'confirmTerms': {
      const reviewed = lastReview
      const form = $('#directTerms')
      if (!m.host || screen !== 'review' || !reviewed || !form?.reportValidity()) return
      const cents = Math.round(form.elements.minimum.valueAsNumber * 100)
      await change('confirmTerms', {...reviewed, checked:find(reviewed.pid).checked, date:m.date, cents,
        confirmed:form.elements.accepted.checked})
      if (!m.open.some(s => s.pid === reviewed.pid && s.time === reviewed.time)) {
        toast('This table doesn’t fit the group. Review another option.')
        return go('table')
      }
      selected = reviewed.pid
      pickedTime = reviewed.time
      return go('review')
    }
    case 'confirm': {
      const reviewed = lastReview
      if (!m.host || screen !== 'review' || !reviewed || reviewed.rev !== (m.bookingRev ?? m.rev)) return go('table')
      if (reviewed.recordExisting && !await decision(
        'Does your confirmation match ' + find(reviewed.pid).name + ' on ' + when(reviewed.date) +
        ' at ' + fmt(reviewed.time) + ' for ' + reviewed.count + '?', 'Yes, save booking')) return
      try {
        await change('confirm', { ...reviewed, confirmed: true })
      } catch (err) {
        await openMeal(mid, code)
        if (!reviewed.recordExisting && resumeConfirmation(reviewed)) return
        throw err
      }
      return go('table')
    }
    case 'vote': {
      const first = m.places.findIndex(p => !m.votes[p.id])
      viewVote = first < 0 ? m.places.length : first
      return push('vote')
    }
    case 'restartVotes':
      viewVote = 0
      return push('vote')
    case 'cast':
      await change('vote', { pid: m.places[viewVote].id, vote: +i })
      viewVote++
      go('vote')
      nextVote($('.taste-card'), +i)
      return
    case 'undo':
      if (viewVote > 0) {
        await change('vote', { pid: m.places[viewVote - 1].id, vote: 0 })
        viewVote--
        render()
        nextVote($('.taste-card'))
        return
      }
      return go('table')
    case 'menu':
    case 'receipt':
      if (screen === 'checkout') return go('receipt')
      return push('receipt')
    case 'agree': {
      if (!familyMenu()) return go('table')
      const checkout = app.querySelector('[data-a="checkout"]')
      if (checkout) checkout.disabled = true
      try {
        await change('menu', {ok:!m.me.menu,rev:m.bookingRev,price:m.menuQuote.price,version:m.menuQuote.version})
      } finally {
        if (checkout) checkout.disabled = false
      }
      return render()
    }
    case 'message': {
      const { text } = form('#message')
      if (!text.trim()) return
      const previous = m, composer = $('#message')
      await change('message', { text })
      if (composer.elements.text.value === text) {
        composer.reset()
        composer.oninput()
      }
      return chat(previous, true)
    }
    case 'checkout':
      push('checkout')
      if(m.checkout && biltState.staging) return checkCart(false)
      return
    case 'availability':
      tableQuery ??= {pid:'gran',date:nextDay(3),count:2,time:1170}
      return push('availability')
    case 'queryBilt': {
      if (!$('#tableQuery').reportValidity()) return
      const x = form('#tableQuery')
      tableQuery = {pid:x.pid,date:x.date,time:mins(x.time),count:Number(x.count)}
      if (!futureSeating(tableQuery.date, tableQuery.time)) throw Error(futureMessage)
      const result = await api('biltAvailability',tableQuery).catch(err=>{
        if (/Connect Bilt again/i.test(err.message)) throw err
        return {error:err.message}
      })
      if (!$('#tableQuery')) return
      const current = new FormData($('#tableQuery'))
      if (screen === 'availability' && Object.keys(x).every(key => x[key]===current.get(key))) {
        lastAvailability = result
        availabilityPage()
      }
      return
    }
    case 'planTime':
      if (!lastAvailability || Date.now()-lastAvailability.checked>=300000) {
        availabilityPage()
        return toast('Please check Bilt again for fresh availability.')
      }
      previewPlace = catalog.find(p=>p.id===tableQuery.pid)
      previewBack = 'availability'
      pageBack = 'availability'
      day = tableQuery.date
      await action('planPick')
      draft.time = Number(i)
      draft.diners = tableQuery.count
      draft.title = autoTitle(draft)
      return render()
    case 'checkTables':
    case 'checkRemaining':
      void checkTables(i, a === 'checkRemaining')
      return
    case 'remaining':
      return checkBiltTables(undefined,true)
    case 'liveTable':
      return checkBiltTables(i)
    case 'matchSeat':
      selected = cmd.slice(a.length + 1,cmd.lastIndexOf(':'))
      pickedTime = Number(cmd.split(':').at(-1))
      if(m.open.some(s=>s.pid===selected && s.time===pickedTime))
        await change('propose',{pid:selected,time:pickedTime,rev:m.bookingRev})
      return push('review')
    case 'previewBooking':
      try { bookingPreview = { ...lastReview, mid, ...await api('biltPreview', lastReview) } }
      catch(err){return recoverBooking(err)}
      if (bookingPreview.url) return review()
      return push('reserve')
    case 'reserveNow':
      if ($('#seat') && !$('#seat').reportValidity()) return
      try {
        await change('biltReserve', {ticket:bookingPreview.ticket, confirmed:true, seat:$('#seat')?.value})
        if (m.booked) feedback('success')
        return go('table')
      } catch (err) {
        return recoverBooking(err)
      }
    case 'automatic':
      await change('autoCheck',{enabled:i==='enable'})
      pages.clear()
      render()
      return toast(m.autoCheck?'Automatic checks on':'Automatic checks off')
    case 'resumeChecks':
      return location.assign((await api('biltStart',{resumeChecks:true})).url)
    case 'enterChecked':
      focused=i
      return push('slots')
    case 'resolveBooking':
      await change('resolveBooking', {rev:m.rev, exists:i==='yes'})
      return go('table')
    case 'prepareCart':
      return checkCart('prepare')
    case 'launchCart':
      return checkCart(true)
    case 'browserCart':
      return checkCart('browser')
    case 'refreshCart':
      return checkCart(false)
    case 'handoff':
      return shareText('Continue planning on your laptop',location.origin + '/#meal/' + mid)
    case 'connectBilt':
      return location.assign((await api('biltStart')).url)
    case 'preferBilt':
      await change('preferBilt',{enabled:!m.preferBilt})
      return render()
    case 'checkDining': {
      const panel = $('#diningCheck')
      const details = panel.closest('details')
      panel.replaceChildren()
      const result = await api('biltDiningCheck',{consent:true})
      if (panel !== $('#diningCheck') || !details.open || document.hidden || !connected()) return
      const history = {
        noCard:'Bilt found no Bilt Card on this account.',
        empty:'Bilt returned no card transactions in this period.',
        returned:'Bilt returned card transactions. No restaurant matched.',
        matched:'Bilt returned card transactions and matched a restaurant.',
        unrecognized:'Mealtime couldn’t verify the card data format.',
      }
      const offers = {
        skipped:'Offers weren’t checked.',
        empty:'Bilt returned no offers.',
        returned:'No eligible restaurant offer matched.',
        matched:'An eligible restaurant offer matched.',
        unrecognized:'Mealtime couldn’t verify the offer format.',
      }
      const note = document.createElement('p')
      note.textContent = (history[result.history] || 'Card history unavailable.') + ' ' +
        (offers[result.offers] || 'Offers unavailable.')
      panel.append(note)
      const hide = () => {
        note.remove()
        details.removeEventListener('toggle', hide)
        document.removeEventListener('visibilitychange', hide)
      }
      details.addEventListener('toggle', hide)
      document.addEventListener('visibilitychange', hide)
      setTimeout(hide, Math.min(60000,biltState.until - Date.now()))
      return
    }
    case 'privateDining': {
      const enabled = i === 'on'
      const result = await api('biltDining', {enabled, useMeal:!!m && !m.booked})
      biltState = result.bilt
      feed = result.feed
      if (result.meal?.id === mid && result.meal) {
        m = result.meal
        saveMeal()
      }
      if (!enabled) storage.setItem('diningOff',String(Date.now()))
      render()
      return toast(!enabled ? 'Private preferences cleared.' : biltState.dining ?
        'Private preferences on for this session.' : 'No verified dining matches. Your usual order is unchanged.')
    }
    case 'disconnectBilt':
      feed = null
      biltState = await api('biltDisconnect')
      if (m?.host && m.autoCheck) {
        m=await api('read')
        pages.clear()
        saveMeal()
      }
      storage.setItem('biltDisconnected', String(Date.now()))
      lastAvailability = null
      previewPlace = null
      return render()
    case 'table':
    case 'create':
    case 'invitation':
      return go(a)
    default:
      return push(a)
  }
}

async function run(f, button) {
  if (loading) return
  loading = true
  let restore
  const transition = pages.buttonTransition(button)
  const busy =
    button && !button.matches('.plate-button') &&
    setTimeout(() => {
      if (button.isConnected) restore = pending(button)
    }, 240)
  try {
    const result = await f()
    transition?.(result?.addedPlace)
  } catch (err) {
    if (/Connect Bilt again/i.test(err.message)) {
      biltState = {...biltState,connected:false}
      lastAvailability = null
      go(m?.host && !m.booked && !m.reserving ? 'bilt' : 'connection')
    }
    if (err.name === 'TimeoutError' || err.name === 'TypeError')
      toast('Connection interrupted. Check the latest plan before trying again.')
    else if (err.name !== 'AbortError') toast(err.message)
    if (!sessionReady) {
      draw('<div class=pad><h1>Couldn’t load meals</h1><p class=copy>Check your connection and try again.</p>' + b('reload','Try again') + '</div>')
    } else if (!app.textContent.trim()) home()
  } finally {
    clearTimeout(busy)
    restore?.()
    loading = false
    if (missedUpdate) { missedUpdate = false; void refresh() }
  }
}
const autoTitle = d => when(d.date || today(), {weekday:'long'}) + ' ' + period(d.time / 60)[1].toLowerCase()
function sizeMealTitle(field) {
  field.style.setProperty('--length', (field.value || field.placeholder).length)
}
function setMealTitle(field, value) {
  // Keep the last accepted name separate from the day-and-meal suggestion.
  if (value) field.defaultValue = value
  field.value = value
  sizeMealTitle(field)
}
function finishMealTitle(field) {
  setMealTitle(field, field.value.trim() || field.defaultValue || field.placeholder)
}
app.addEventListener('change', (event) => {
  const input = event.target
  if (input.type === 'checkbox') feedback()
  if (input.name === 'jump' && input.value) {
    day = input.value
    feedback()
    return render()
  }
  if (screen === 'create' && input.matches('#plan [name=date], #plan [name=time], #diners, #where')) {
    delete draft.choice
    if (account) $('[data-a=saveplan] .btn-label').textContent = 'Create invitation'
    if (input.name === 'area') checkSetup()
  }
  if (!input.matches('#plan [name=date], #plan [name=time]')) return
  if (!input.value) {
    ++setupVersion
    if ($('#setupTables')) $('#setupTables').textContent = 'Choose a date and time.'
    return
  }
  if (document.getElementById('toast').textContent === futureMessage) toast('')
  const title = $('#plan [name=title]')
  const automatic = title.value === title.placeholder
  draft[input.name] = input.name === 'date' ? input.value : mins(input.value)
  checkSetup()
  title.placeholder = autoTitle(draft)
  if (automatic) setMealTitle(title, title.placeholder)
  input.parentElement.firstChild.textContent =
    input.name === 'date'
      ? when(input.value, { month: 'short', day: 'numeric' })
      : fmt(mins(input.value))
})
app.addEventListener('input', (event) => {
  if (screen === 'create' && event.target.name === 'area' && !draft.zone && !draft.places.length) {
    $('.quick-list').hidden = !showCatalog(event.target.value)
  }
  if (event.target.name === 'title') sizeMealTitle(event.target)
  if (screen === 'create' && event.target.id === 'diners') {
    delete draft.choice
    if (account) $('[data-a=saveplan] .btn-label').textContent = 'Create invitation'
    checkSetup()
  }
})
app.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-a]')
  if (btn) {
    event.preventDefault()
    if (btn.matches('.plate-button')) {
      return run(async () => {
        // Location results can redraw Explore while the utensils are moving.
        const origin = screen
        await settlePlate(btn)
        if (screen === origin) return action(btn.dataset.a)
      }, btn)
    }
    run(() => action(btn.dataset.a, btn), btn)
  }
})
app.addEventListener('submit', (event) => {
  event.preventDefault()
  const a = {
    credentials: 'authenticate',
    emailLink: 'saveEmail',
    'join-link': 'openLink',
    profileForm: 'profileSave',
    message: 'message',
    reply: 'reply',
    plan: 'saveplan',
    custom: 'custom',
    slots: 'times',
    directTerms: 'confirmTerms',
    options: 'settingsSave',
  }[event.target.id]
  if (a) run(() => action(a), event.submitter || app.querySelector('[data-a="' + a + '"]'))
})
let sessionReady = false, catalogRequest
function loadCatalog() {
  if (catalog.length) return
  return catalogRequest ??= (async () => {
    const opening = await window.openingPlaces ||
      await fetch('/places?menus=1&v=4', {signal:AbortSignal.timeout(15000)}).then(r => r.json())
    // Older servers can still return the inline menu array during a rolling update.
    const places = Array.isArray(opening) ? opening : opening?.places
    if (!Array.isArray(places)) throw Error('Could not load restaurants. Please reload.')
    catalog = places.map(({ menu, ...place }) => {
      if (menu && !menus.has(place.id)) menus.set(place.id, visibleMenu(menu))
      return place
    })
    seedRefresh = opening.seedRefresh || 0
    for (const [key, menu] of Object.entries(opening.menus || {})) {
      if (menus.has(key)) continue
      menus.set(key, visibleMenu(menu))
      refreshAt.set(key, opening.seedRefresh)
    }
  })().finally(() => { catalogRequest = null })
}
async function boot() {
  pages.clear()
  let [kind, i, c] = location.hash.slice(1).split('/')
  if (!draft && sessionStorage.pendingPlan) {
    try { draft = JSON.parse(sessionStorage.pendingPlan) }
    catch { sessionStorage.removeItem('pendingPlan') }
  }
  if (!sessionReady) {
    const invite = kind === 'join'
    if (!kind && !draft) explore.preloadLocation(window.openingPlaces)
    const session = window.openingSession
    delete window.openingSession
    const [data] = await Promise.all([
      Promise.resolve(session).then(value => value || api('session', invite ? {invite:true} : {feed:true})),
      invite ? null : loadCatalog(),
    ])
    loadAccount(data)
    sessionReady = true
    // Only the guest profile and this meal are needed to reply. The normal
    // agenda watcher loads other meals on return to My meals or Explore.
    if (invite) void loadCatalog().catch(() => {})
  } else if (kind !== 'join' && kind !== 'meal') await loadCatalog()
  if (kind === 'link-email') {
    history.replaceState(null, '', '/')
    if (!account) return requireAccount('profile', 'home', 'linkEmail')
    return go(account.needsEmail ? 'linkEmail' : 'profile')
  }
  if (['connect-bilt','bilt-connected','bilt-error','bilt-result'].includes(kind)) {
    history.replaceState(null, '', '/')
    if (!account) return requireAccount('connection', 'home', 'login')
    if (kind === 'bilt-error') toast('Bilt could not connect. Check member access and try again.')
    if (!i && draft && sessionStorage.pendingPlan && kind === 'bilt-connected') return go('create')
    if (kind === 'bilt-result') i = sessionStorage.biltMid
    if (i) {
      await openMeal(i)
      if (!m.host) return kind === 'bilt-connected' ? go('connection') : undefined
      if (kind === 'bilt-result' && screen!=='checkout' && m.checkout) {
        go('checkout')
        return checkCart(false)
      }
      if (kind!=='bilt-result' && !m.booked && !m.reserving) return go('bilt')
      return
    }
    if (kind === 'bilt-result'){
      const returns=meals.filter(meal=>meal.host && get('returnCart:'+meal.id))
      if(returns.length===1) return openMeal(returns[0].id)
      return home()
    }
    home()
    return go('connection')
  }
  if (kind === 'meal' && !account) return requireAccount('open:' + i, 'home', 'login')
  if (kind === 'meal' || kind === 'join') return openMeal(i, c)
  if(kind==='meals'||kind==='demo')return home()
  if (!kind && draft && sessionStorage.pendingPlan) return go('create')
  disconnect()
  mid=code=''
  m=null
  go('explore')
}
window.addEventListener('storage', event => {
  if (event.key === 'accountChange') location.reload()
  if (event.key === 'diningOff' || event.key === 'biltDisconnected') {
    feed = null
    biltState = {...biltState,dining:false}
    if (screen === 'explore') render()
  }
  if (event.key === 'biltDisconnected' && connected()) {
    biltState = {...biltState, connected:false}
    if (['explore','home','allPicks','pick','connection'].includes(screen)) render()
  }
})
window.addEventListener('hashchange', () => run(boot))
run(boot)

async function checkTables(pid, remaining) {
  if (m.checking) return
  const meal = mid, rev = m.bookingRev
  m.checking = true
  if (screen === 'table') render()
  else go('table')
  try {
    const result = await api('checkTables', {pid, rev, remaining})
    if (mid !== meal) return
    if (loading) missedUpdate = true
    else await refresh(result)
  } catch (error) {
    if (mid !== meal) return
    toast(error.name === 'Error' ? error.message : 'Couldn’t check tables. Try again.')
    if (loading) missedUpdate = true
    else await refresh()
  }
}
async function checkBiltTables(pid,remaining=false) {
  const meal=mid
  checks=new Map()
  go('bilt')
  $('#biltProgress').textContent=pid?'Checking '+find(pid).name+'…':'Checking the shortlist…'
  try {
    const next=await api('biltBatch',{pid,rev:m.bookingRev,remaining})
    if(mid!==meal) return
    if(next.rev>=m.rev){
      m=next
      pages.clear()
      selected=pickedTime=null
      saveMeal()
    }
    if(screen==='bilt') go(m.open.length || m.waiting?'table':'bilt')
  }catch(err){
    if(mid!==meal) return
    biltState=await api('biltState').catch(()=>({...biltState,connected:false}))
    await refresh()
    if(screen==='bilt') render()
    throw err
  }
}
async function recoverBooking(err) {
  bookingPreview=null
  await openMeal(mid,code)
  if(!m.reserving && !m.booked && connected() && /no longer available|method changed|terms changed|declined this reservation/i.test(err.message)){
    toast('That seating changed. Checking alternatives…')
    return checkBiltTables()
  }
  throw err
}
function automaticChecks(compact=false){
  if(m.autoCheck && m.autoUntil > Date.now()) {
    const remaining = '<span data-expires="'+m.autoUntil+'">'+remainingTime(m.autoUntil)+'</span>'
    return '<p class=sm>Automatic checks · '+remaining+'</p>'+
      (compact ? '' : b('automatic:stop','Stop automatic checks','link'))
  }
  const paused=m.autoPaused || m.autoCheck
  const live=connected() && biltState.tables
  if (!paused && !live) return ''
  const label=m.autoPaused==='enable' ? 'Enable background checks' :
    m.recoverNeeded ? 'Resume automatic checks' : 'Recheck when attendance changes'
  const action=live ? b('automatic:enable',label,'link') : !biltState.member ? '' :
    isHostComputer() ? b('resumeChecks','Reconnect Bilt and resume','link') : b('handoff','Share my laptop link','link')
  const enter=p=>b('enterChecked:'+p.id,e(p.name),'link')
  const manual=paused && !m.awaiting && m.places.length ?
    m.places.length===1 ? b('enterChecked:'+m.places[0].id,'Enter checked times','link') :
    '<details><summary class=link>Enter checked times</summary>'+m.places.map(enter).join('')+'</details>' : ''
  return (paused ? '<p class=sm>Automatic checks paused.'+(m.recoverNeeded?' Your table check is pending.':'')+'</p>' : '')+
    (action ? '<p class=sm>For this meal, Mealtime saves your encrypted Bilt connection for up to 15 minutes to check up to five places in the background. Only you can book.</p>'+action : '')+
    manual+(paused && !compact ? b('automatic:stop','Turn off automatic checks','link') : '')
}
function bilt() {
  if (!m.host || m.booked || m.reserving) return go('table')
  draw(`${bar(m.open.length && selected ? 'review' : 'table','<b>Bilt dining</b>',null)}<div class=pad>
    <h1>Table for ${m.guests.length}</h1><p class=copy>${when(m.date)} · ${e(m.area)}<br>${timeLabel()}</p>${sp}
    ${connected() && biltState.tables ? b('liveTable','Check shortlist with Bilt','btn pill') +
    sp + '<p class=sm>Checks last five minutes.</p>' : ''}
    ${automaticChecks()}
    ${m.progress ? '<p class=sm>'+m.progress.checked+' of '+m.progress.total+' checked'+
      (m.progress.failed?' · '+m.progress.failed+' failed':'')+
      (m.progress.pending?' · '+m.progress.pending+' with unverified terms':'')+'</p>':''}
    ${!m.checking && connected() && biltState.tables && m.progress?.remaining && m.progress.checked ?
      b('remaining','Check remaining '+m.progress.remaining,'link'):''}
    ${connected() && biltState.booking ? b('preferBilt',m.preferBilt ? 'Stop preferring in-app bookings' : 'Prefer in-app bookings for ties','link') : ''}
    <div role=status id=biltProgress>${m.checking?'Checking the shortlist…':e(m.checkError||'')}</div>
    ${!m.checking && !m.awaiting && !m.waiting && !m.open.length && m.places.length < 20 &&
      (m.checkError || m.progress?.checked) ? b('backup','Find a nearby backup','link') : ''}
    ${m.places.map(p => place(p,'detail:' + p.id, status(p)) +
      (p.source === 'Bilt' && p.times ? '<p class=sm>' + p.times.length + ' seating times · Party of ' + p.count + '</p>' +
        (m.open.filter(slot => slot.pid === p.id).slice(0,4).map(slot =>
          b('matchSeat:' + p.id + ':' + slot.time,fmt(slot.time) + ' · ' + e(routeLabel(p.routes?.[slot.time])), 'link')).join('')) : '') +
      (checks.has(p.id) ? '<p class=sm>' + e(checks.get(p.id)) + '</p>' : '')).join('')}
    ${memberControls()}

    </div>${foot(m.open.length ? b('table','See matching tables') : b('check','Other ways to check','btn ghost'))}`)
}

function reservationPage() {
  const r = bookingPreview
  if (!r || r.mid !== mid || r.rev !== (m.bookingRev ?? m.rev)) return go('table')
  const p = find(r.pid)
  if (!p || needsTermsCheck(p, r.time)) return go('review')
  draw(`${bar('review','<b>Confirm with Bilt</b>',null)}<div class=pad>
    <h1>${e(p.name)}</h1><p class=copy>${e(p.address)}</p>${sp}
    ${field('CalendarDays','Date',when(r.date))}${field('Clock','Local time',fmt(r.time))}${field('UsersRound','Party size',r.count)}
    ${r.platform ? field('Utensils','Provider',r.platform) : ''}
    ${r.seats?.length ? '<label>Seating<select id=seat required><option value="">Choose a seating type</option>' +
      r.seats.map(v=>'<option value="'+e(v)+'">'+e(({indoor:'Indoor',bar:'Bar',highTop:'High top',outdoor:'Outdoor'})[v] || v)+'</option>').join('') + '</select></label>' : ''}
    ${reservationTerms(p, r.terms)}
    ${sp}<div class=soft>This makes a real reservation on your Bilt account. Check the details carefully. Test checkout is separate.</div>
    </div>${foot(b('reserveNow','Confirm real reservation') + b('table','Cancel','link','data-nav=close'))}`)
}

function pendingReservation() {
  const r = m.reserving
  draw(`${bar('home','<b>Reservation status</b>',null)}<div class=pad>
    <h1>Awaiting confirmation</h1><p class=copy>${e(find(r.pid).name)} · ${when(m.date)} · ${fmt(r.time)} · ${r.count} going</p>${sp}
    ${m.host ? `<div class=soft>Bilt hasn’t confirmed the outcome. Check your Bilt reservations or contact the restaurant before trying again. Changes are paused to prevent duplicate bookings.</div>
      <p class=sm>After one minute, record the outcome only if you’ve verified it.</p>
      ${b('resolveBooking:yes','I verified the booking exists','btn pill')}${b('resolveBooking:no','I verified there is no booking','link')}`
      : 'Your host is checking the booking.'}</div>`)
}

function checkoutPage() {
  if (!m.host || (!m.checkout && (m.awaiting || !familyMenu()))) return go('table')
  const active=familyMenu() && !m.awaiting && (m.booked||m.proposal)?.pid==='gran'
  const wrapper=window.webkit?.messageHandlers?.share
  const cart = m.checkout
  const count = m.menuAgree
  const quantity = m.menuRequired ? m.guests.length : count
  const eligible = active && count > 0 && !m.menuPending && !m.menuQuote.unavailable &&
    !policyDisputed(find('gran')) && find('gran').price === 95
  const labels = {
    OPEN:'Test cart open · Unpaid', AUTHORIZED:'Test payment authorized · Awaiting capture',
    PROCESSING:cart?.pendingProof === 'event' ? 'Session complete · Waiting for a signed event' :
      cart?.pendingProof === 'session' ? 'Signed event received · Checking the session' : 'Waiting for confirmation',
    COMPLETED:cart?.partialRefund ? 'Test checkout partially refunded' : 'Test checkout completed',
    REVERSED:'Payment reversed', FAILED:'Payment failed', CANCELLED:'Checkout cancelled',
    EXPIRED:'Session expired', STARTING:'Waiting for a session',
  }
  const changed = cart && (cart.partyChanged || cart.date !== m.date || cart.count !== count)
  const expired = cart?.status === 'OPEN' && cart.expiresAt && cart.expiresAt < Date.now()
  const open = cart?.status === 'OPEN' && !expired
  const locked = ['COMPLETED','PROCESSING','AUTHORIZED'].includes(cart?.status) || (changed && open && cart.handedOff!==false)
  const action = !changed && open && ['available', 'protected'].includes(cart.access)
    ? b(cart.access === 'protected' ? 'browserCart' : 'launchCart', 'Continue to Bilt')
    : b('prepareCart', cart?.status === 'STARTING' ? 'Resume checkout' : changed || expired || cart ? 'Prepare a new cart' : 'Review with Bilt')
  const message = expired ? 'Session expired' : labels[cart?.status]
  const notice = wrapper ? 'Open this plan in a signed-in browser to continue checkout.' :
    changed && open && locked ? 'An earlier checkout may still be open. Refresh after '+(cart.expiresAt?new Date(cart.expiresAt).toLocaleString():'it expires')+'.' :
    !active ? 'Select a current Gran Morsi table before starting another checkout.' :
    active && (m.menuQuote.unavailable || policyDisputed(find('gran')) || find('gran').price !== 95) ? 'Review the changed menu terms.' :
    !eligible ? (m.menuRequired ? 'Everyone must choose family style for parties of 12 or more.' :
      'Choose family style on the menu to continue.') :
    !biltState.staging ? 'Checkout is currently unavailable.' :
    open && !changed && cart.access === 'unknown' ? 'Bilt checkout is temporarily unavailable.' : ''
  draw(`${bar(active?'receipt':'table','<b>Test checkout</b>',null)}<div class=pad><h1>Gran Morsi</h1>
    <p class=copy>${when(m.date)}</p>${sp}
    ${field('UsersRound','Family style',quantity + ' × $95')}
    ${field('ReceiptText','Subtotal','$' + 95 * quantity + '.00')}
    ${m.menuRequired ? '<p class=copy>' + count + ' of ' + quantity + ' agreed' + (m.menuQuote.unavailable ? '' : ' to $' + m.menuQuote.price + ' each before tax') + '</p>' : ''}
    <p class=sm>${m.menuRequired && !m.menuQuote.unavailable ? 'Test subtotal excludes gratuity and tax. With ' + m.menuQuote.fee + '% automatic gratuity, the full table is $' + (m.menuQuote.price * m.guests.length).toFixed(2) + ' before tax.' : 'Estimate before tax and tip.'}</p>
    <p class=sm>Bilt guest checkout uses a test merchant. It does not pay the restaurant or reserve a table.</p>
    ${message || changed ? `<div class=dining-note role=status>
      ${cart?.webhookVerified ? '<p>Verified by Bilt session and signed event.</p>' :
        cart?.status === 'COMPLETED' ? '<p>Verified by the Bilt staging API only.</p>' : ''}
      ${message ? '<strong>' + e(message) + '</strong>' : ''}
      ${changed ? `<p>This checkout is for an earlier plan. ${when(cart.date)} · ${cart.count} × $95 · $${95 * cart.count} subtotal</p>` : ''}
    </div>` : ''}
    ${notice ? '<p class=copy>' + e(notice) + '</p>' : ''}
    ${termsPanel}
    </div>${foot((wrapper?b('handoff','Share plan to browser'):biltState.staging && eligible && !locked ? action : '') +
      (cart && biltState.staging ? b('refreshCart','Refresh payment status','link') : '') + backButton(active?'receipt':'table',active?'Back to menu':'Back to table','link'))}`)
  if(find('gran')) fillTerms(find('gran'))
}
async function checkCart(create, retries = 5) {
  clearTimeout(cartTimer)
  const action = create === 'prepare' ? 'biltPrepare' : create ? 'biltCheckout' : 'biltStatus'
  let result
  try {
    result = await api(action, {rev:m.bookingRev ?? m.rev,count:m.menuAgree,
      ...(create === 'browser' && {stagingAccess:true})})
  } catch (err) {
    const meal = await api('read').catch(() => null)
    if (meal && mid === meal.id && screen === 'checkout') {
      m = meal
      if (m.checkout || m.places.some(p => p.id === 'gran')) render()
      else go('table')
    }
    throw err
  }
  const {meal,cart} = result
  if(!['OPEN','PROCESSING','STARTING'].includes(cart.status)) storage.removeItem('returnCart:'+meal.id)
  if (mid !== meal.id || screen !== 'checkout' || meal.rev<m.rev) return
  if (m.rev !== meal.rev) pages.clear()
  m = meal
  saveMeal()
  render()
  if (screen !== 'checkout') return
  if (action === 'biltCheckout' && cart.status === 'OPEN' && cart.url) {
    sessionStorage.biltMid = mid
    set('returnCart:'+mid,true)
    location.assign(cart.url)
  } else if (['FAILED','EXPIRED','CANCELLED','REVERSED'].includes(cart.status)) {
    sessionStorage.removeItem('biltMid')
  } else if (cart.status === 'COMPLETED') {
    sessionStorage.removeItem('biltMid')
    if(!meal.checkout?.partyChanged && !meal.checkout?.partialRefund) feedback('success')
  } else if ((cart.status === 'PROCESSING' || (cart.status === 'OPEN' && meal.checkout?.handedOff)) && retries > 0) {
    cartTimer = setTimeout(() => {
      if (screen === 'checkout' && mid === meal.id && !document.hidden) run(() => checkCart(false,retries-1))
    }, 4000)
  }
}
window.addEventListener('pageshow', event => {
  if (event.persisted && screen === 'checkout') run(() => checkCart(false))
  else if (event.persisted && mid) refresh()
})
