import { nycPlace } from './nyc.js'
import {
  featuredKey,
  streetPlan,
  areas,
  cells,
  localCatalog,
  period,
  serviceScore,
} from './neighborhoods.js'
import { distance, searchForm } from './area.js'
import { recommend } from './dining.js'

const normalize = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]/gu, '')
const geoOK = (p) =>
  p &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lon) &&
  Math.abs(p.lat) < 85 &&
  Math.abs(p.lon) <= 180
const known = ['gran', 'white', 'odeon', 'bubby', 'pep', 'nobu', 'tamarind']
export function photo(p) {
  const token = known.includes(p.id) ? p.id : featuredKey(p)
  return token ? 'venue-' + token + '.webp' : 'p' + (Number(p.img) || 13) + '.jpg'
}
const nearNY = (p) => distance(p, areas[0]) < 16
function hourAt(p, now) {
  if (!nearNY(p)) return now.getHours()
  return Number(
    new Intl.DateTimeFormat('en-US', {
      hourCycle: 'h23',
      hour: 'numeric',
      timeZone: 'America/New_York',
    }).format(now),
  )
}
export function order(list, center, hour, profile, day, cuisine, limit = 10) {
  const slot = period(hour)[0]
  // Combine private ranking signals with local distance without sending GPS to Bilt.
  return recommend(
    list,
    profile ? { ...profile, extra: [] } : null,
    day,
    Date.now(),
    cuisine,
    (p) =>
      serviceScore(p, slot) - Math.min(10, 2.35 * (distance(center, p) ?? 1.2)) + (p.photo ? 1 : 0),
    limit,
  )
}
function streetsAt(p) {
  const { path, name } = streetPlan(p, p.tile)
  p.path = path
  p.address ||= (name ? 'Near ' + name + ', ' : '') + (nearNY(p) ? 'New York' : p.area)
  p.coordinates = p.lat + ',' + p.lon
  delete p.tile
}
const pin = (p) =>
  '<svg class="mini-plan" viewBox="-260 -260 520 520" aria-hidden="true"><path fill="none" stroke="white" stroke-width="27" d="' +
  p.path +
  '"/><circle r="77" fill="var(--r)" fill-opacity=".15"/><circle r="39" stroke="white" stroke-width="15" fill="var(--r)"/></svg>'
export function createExplorer({ b, ic, e, draw, bar, accountButton, app, go, toast, watchVenues }) {
  let state, watch, previews, cleanup, manual
  app.addEventListener(
    'error',
    (ev) => {
      const img = ev.target
      if (img.tagName === 'IMG' && img.getAttribute('src')?.startsWith('venue-')) {
        img.src = 'house.svg'
        img.classList.add('missing')
      }
    },
    true,
  )
  try {
    manual = JSON.parse(localStorage.getItem('exploreArea'))
  } catch {}
  if (!geoOK(manual) || typeof manual.label !== 'string') manual = null
  function leave() {
    cleanup?.abort()
    // A covered feed still owns its rows and intersection observers.
    if (state?.list?.isConnected && !app.contains(state.list)) return
    if (state && app.querySelector('[data-screen=explore]')) state.scroll = window.scrollY
    watch?.disconnect()
    previews?.disconnect()
  }
  function choose(p, save) {
    if (!geoOK(p)) return toast('Choose a different area.')
    manual = p
    if (save) {
      localStorage.setItem('exploreArea', JSON.stringify(p))
      localStorage.removeItem('nearMe')
    } else {
      localStorage.removeItem('exploreArea')
      localStorage.setItem('nearMe', '1')
    }
    state = null
    go('explore')
  }
  function locate() {
    if (!navigator.geolocation) return toast('Search for an area instead.')
    const target = app.firstElementChild
    const btn = target.querySelector('[data-a=locate]')
    btn.disabled = true
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        btn.disabled = false
        if (target.isConnected)
          choose(
            { lat: coords.latitude, lon: coords.longitude, label: 'Current location', gps: true },
            false,
          )
      },
      () => {
        btn.disabled = false
        if (target.isConnected) toast('Location unavailable. Choose an area below.')
      },
      { maximumAge: 300000, timeout: 9000 },
    )
  }
  function locationPage() {
    draw(
      bar('explore', '<strong>Explore nearby</strong>', null) +
        '<div class=pad><form id=area-search><div class=row>' +
        ic('Search', 19) +
        '<input aria-label="City or area" name=q type=search placeholder="City or area" required maxlength=120 enterkeyhint=search><button class=link type=submit>Find</button></div><div class=area-results></div></form>' +
        b('locate', ic('Navigation', 18) + 'Use my location', 'link') +
        '<h2>New York</h2>' +
        areas
          .map((a, i) =>
            b(
              'neighborhood:' + i,
              '<span>' +
                a.label +
                '</span>' +
                ic(state?.center.label === a.label ? 'Check' : 'ChevronRight', 17),
              'between line',
            ),
          )
          .join('') +
        '</div>',
    )
    cleanup = new AbortController()
    searchForm(
      app.querySelector('#area-search'),
      ([lat, lon], label) => choose({ lat, lon, label }, true),
      cleanup.signal,
    )
  }
  function markup(p, i, s) {
    const miles = distance(s.center, p)
    const where = p.area || p.address.split(',')[0]
    const details = [
      p.kind,
      p.mapRef || p.id?.startsWith('nyc-') ? p.address.split(',')[0] : where,
      miles == null ? '' : (miles < 0.1 ? '<0.1' : miles.toFixed(1)) + ' mi',
    ]
      .filter(Boolean)
      .map(e)
      .join(' · ')
    const image =
      p.path !== undefined
        ? pin(p)
        : '<img width=864 height=560 src="' +
          photo(p) +
          '" alt="" decoding=async loading="' +
          (i < 4 ? 'eager' : 'lazy') +
          '" fetchpriority="' +
          (i === 0 ? 'high' : 'auto') +
          '">'
    return b(
      'venue:' + i,
      image +
        '<span class=venue-copy><strong>' +
        e(p.name) +
        '</strong><span class=sm>' +
        details +
        '</span></span>' +
        ic('ChevronRight', 18),
      'venue-row' + (p.path !== undefined ? ' mapped' : ''),
    )
  }
  function append(s, items) {
    const start = s.shown.length
    for (const p of items) {
      if (p.tile) streetsAt(p)
      s.seen.add(normalize(p.name))
      s.shown.push(p)
    }
    if (state === s && s.list.isConnected) {
      s.list.insertAdjacentHTML('beforeend', items.map((p, j) => markup(p, start + j, s)).join(''))
      for (let i = start; i < s.shown.length; i++) previews.observe(s.list.children[i])
    }
  }
  async function expand(s) {
    if (s.fetching || s.exhausted) return
    s.fetching = true
    try {
      for (let i = 0; i < 5 && s.pool.size < 35; i++) {
        const next = s.next || s.grid.next().value
        if (!next) {
          s.exhausted = true
          break
        }
        s.next = next
        const { x, y } = next
        const response = await fetch('/discover?x=' + x + '&y=' + y + '&v=2', {
          signal: AbortSignal.timeout(10500),
        })
        if (!response.ok) throw Error()
        const { places, streets, branches = [] } = await response.json()
        if (state !== s) return
        const tile = { x, y, streets }
        s.next = null
        for (const row of branches) {
          const place = nycPlace(row)
          const k = normalize(place.name)
          if (!k || s.reserve.has(k) || s.seen.has(k)) continue
          if (!s.pool.has(k) || distance(s.center, place) < distance(s.center, s.pool.get(k)))
            s.pool.set(k, {...place,tile})
        }
        for (const [index, [name, kind, lat, lon]] of places.entries()) {
          const k = normalize(name)
          if (!k || s.reserve.has(k) || s.seen.has(k) || s.pool.get(k)?.id) continue
          const place = {
            name,
            kind,
            lat,
            lon,
            tile,
            area: s.center.gps ? 'Nearby' : s.center.label,
            mapRef: { x, y, index, name },
            img: kind === 'Bar' ? 12 : 13,
          }
          if (!s.pool.has(k) || distance(s.center, place) < distance(s.center, s.pool.get(k)))
            s.pool.set(k, place)
        }
      }
      s.failed = false
    } catch {
      s.failed = true
    } finally {
      s.fetching = false
    }
  }
  async function more(s) {
    if (s.loading || s !== state || !s.list.isConnected) return
    s.loading = true
    watch?.disconnect()
    s.tail.innerHTML = ''
    if ((!s.featured.length || s.localFirst) && !s.pool.size) {
      s.tail.textContent = 'Finding nearby places…'
      await (s.pending || expand(s))
    }
    if (s !== state) return
    const count = s.featured.length ? 4 : 12
    const candidates = Array.from(s.pool.values())
      .sort((a, b) => distance(s.center, a) - distance(s.center, b))
      .slice(0, 100)
    const nearby = order(candidates, s.center, s.hour, s.profile, s.day, s.cuisine, count)
    for (const p of nearby) s.pool.delete(normalize(p.name))
    const items = []
    if (s.localFirst) items.push(...nearby.splice(0, 2))
    while (s.featured.length && items.length < 8) {
      items.push(...s.featured.splice(0, 2))
      if (s.shown.length + items.length >= 6) items.push(...nearby.splice(0, 1))
    }
    items.push(...nearby)
    append(s, items)
    s.loading = false
    if (!s.list.isConnected) return
    if (!items.length) {
      s.tail.innerHTML =
        '<p>' +
        (s.failed ? 'Nearby places are temporarily unavailable.' : 'No more places in this area.') +
        '</p>' +
        b(
          s.exhausted ? 'around' : 'moreVenues',
          s.exhausted ? 'Change area' : s.failed ? 'Retry' : 'Search farther',
          'link',
        )
      return
    }
    s.tail.innerHTML = b('moreVenues', 'More places', 'link')
    watch.observe(s.tail)
    if (s.pool.size < 25 && !s.failed && !s.exhausted)
      s.pending = expand(s).finally(() => {
        s.pending = null
      })
  }
  let requested = false
  function show(catalog, profile, day, cuisine, area) {
    if (!requested && !manual && localStorage.getItem('nearMe') === '1' && navigator.geolocation) {
      requested = true
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (manual || !app.querySelector('[data-screen=explore]') || scrollY > 40) return
          choose(
            { lat: coords.latitude, lon: coords.longitude, label: 'Current location', gps: true },
            false,
          )
        },
        () => {},
        { maximumAge: 300000, timeout: 8000 },
      )
    }
    const center =
      manual || areas.find((a) => area?.toLowerCase().includes(a.label.toLowerCase())) || areas[0]
    const hour = hourAt(center, new Date())
    const slot = period(hour)
    const key = JSON.stringify([profile?.at, day, cuisine, center.label, slot[0]])
    if (!state || state.key !== key) {
      const options = localCatalog(catalog).filter((p) => distance(center, p) < 3.2)
      const names = new Set(options.map((v) => normalize(v.name)))
      for (const p of profile?.extra || []) {
        const k = normalize(p.name)
        if (
          !names.has(k) &&
          ((nearNY(center) && /new york|nyc/i.test(p.address)) ||
            (!center.gps &&
              normalize(center.label) &&
              normalize(p.address).includes(normalize(center.label))))
        ) {
          options.push(p)
          names.add(k)
        }
      }
      const localFirst = !options.some((p) => p.photo && distance(center, p) < 1)
      state = {
        key,
        center,
        day,
        cuisine,
        profile,
        hour,
        localFirst,
        grid: cells(center),
        pool: new Map(),
        seen: new Set(),
        reserve: names,
        featured: order(options, center, hour, profile, day, cuisine, options.length),
        shown: [],
        scroll: 0,
      }
    }
    const s = state
    const label = center.gps ? 'near me' : 'in ' + center.label.split(',')[0]
    draw(
      '<header class="pad explore-head"><div class="between masthead"><span class=word>mealtime</span><div class=row>' +
        b('home', ic('CalendarDays', 23), 'ball', 'aria-label="My meals"') +
        accountButton() +
        '</div></div>' +
        '<div class="agenda-alert" aria-live="polite"></div><div class=between><h1>' +
        b(
          'around',
          '<span>' + slot[1] + ' ' + e(label) + '</span>' + ic('ChevronDown', 18),
          'feed-location',
          'aria-label="Change area, ' + e(label) + '"',
        ) +
        '</h1>' + b('cityMap',ic('Map',18)+'Map','link city-link','aria-label="NYC restaurant map"') + '</div></header>' +
        '<div class="pad feed-list"></div><div class="feed-tail sm" role=status></div>' +
        '<div class="explore-dock pad">' +
        b('joinLink', ic('Link', 18) + 'Join a table', 'btn pill ghost') +
        b('new', ic('Plus', 19) + 'Create a table', 'btn pill') +
        '</div>',
    )
    s.list = app.querySelector('.feed-list')
    s.tail = app.querySelector('.feed-tail')
    previews = watchVenues(s.shown)

    watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((v) => v.isIntersecting) && s.list.isConnected) more(s)
      },
      { rootMargin: '760px 0px' },
    )
    if (!s.shown.length) more(s)
    else {
      s.list.innerHTML = s.shown.map((p, i) => markup(p, i, s)).join('')
      for (const row of s.list.children) previews.observe(row)
      s.tail.innerHTML = b('moreVenues', 'More places', 'link')
      watch.observe(s.tail)
    }
    if (s.scroll)
      requestAnimationFrame(() => {
        if (s.list.isConnected) window.scrollTo(0, s.scroll)
      })
  }
  return {
    show,
    leave,
    clearDining() {
      if (state?.profile) {
        leave()
        state = null
      }
    },
    locationPage,
    center: () => state?.center,
    locate,
    select: (i) => choose(areas[i], true),
    more: () => more(state),
    at: (i) => state?.shown[i],
  }
}
export function exploreHero(p) {
  if (p.path !== undefined) return '<div class=hero-plan>' + pin(p) + '</div>'
  return '<img class=hero-photo src="' + photo(p) + '" alt="">'
}
export function publicPlace(p) {
  if (p.id?.startsWith('nyc-')) return {id:p.id, name:p.name, address:p.address, kind:p.kind}
  if (!p.photo && !p.coordinates) return p
  const { name, kind, address, book, img, id, coordinates } = p
  return {
    name,
    kind,
    address,
    book,
    img,
    id,
    ...(coordinates ? { address: address + ' (' + coordinates + ')' } : {}),
  }
}
