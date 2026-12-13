import { loadCities, newYork } from './cities.js'
import { cityFeed, listingPhoto } from './city-feed.js'
import { bookable } from './reservations.js'
import listings from './explore-list.js'
import { nycPlace } from './nyc.js'
import { neighborhood } from './districts.js'
import { featuredKey, areas, localCatalog, period, serviceScore } from './neighborhoods.js'
import { distance } from './area.js'
import { neighborhoodWheel, closeNeighborhoodWheel } from './neighborhood-wheel.js'
import { defaultOrder } from './dining.js'

const geoOK = (p) =>
  p &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lon) &&
  Math.abs(p.lat) < 85 &&
  Math.abs(p.lon) <= 180
const known = ['gran', 'white', 'odeon', 'bubby', 'pep', 'nobu', 'tamarind']
const unavailable = new Set()
const sautePan = `<svg class="saute-pan" viewBox="0 0 104 84" role="img" aria-label="Finding restaurants">
  <ellipse cx="43" cy="75" rx="25" ry="2.5" fill="currentColor" opacity=".12"/>
  <g class="saute-food">
    <g class="saute-tomato">
      <circle cx="28" cy="36" r="6" fill="currentColor"/>
      <path d="M25 35q0-2 2-2" fill="none" stroke="white" stroke-linecap="round" stroke-width="1.6"/>
    </g>
    <path class="saute-leaf" fill="currentColor" d="M39 26Q37 14 53 13Q54 28 42 27l7-10Z"/>
    <path class="saute-slice" d="M48 40q7 4 12-4" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
  </g>
  <g class="saute-skillet" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path fill="white" d="M62 53l29-13c4-2 7 4 2 6L63 57Z"/>
    <path fill="currentColor" d="M13 50h56l-5 10q-3 6-10 6H29q-8 0-11-6Z"/>
    <path d="M21 54h40" stroke="white" stroke-width="2" stroke-linecap="round"/>
  </g>
</svg>`
// Keep directory IDs for maps, menus and shortlists. Only these reviewed
// branches can resolve a venue photo, even when a chain shares a name.
const branches = new Map(listings.map(([row, area]) => {
  const place = { ...nycPlace(row), area, photo: 'ny' + row[0] }
  return [place.id, place]
}))
const cityPhoto = p => p.id?.startsWith('us-') && listingPhoto(p.picture || p.photos?.[0])
const photoKey = (p) => cityPhoto(p) || branches.get(p.id)?.photo || (known.includes(p.id) ? p.id : featuredKey(p))
export function exploreCatalog(catalog) {
  return [...localCatalog(catalog), ...branches.values()]
}
// Directory pins and generic meal artwork are never restaurant photos.
export function hasPhoto(p) {
  const key = photoKey(p)
  return !!key && !unavailable.has(key)
}
export function photo(p) {
  if (cityPhoto(p)) return cityPhoto(p)
  const token = photoKey(p)
  return token ? 'venue-' + token + '.webp' : 'p' + (Number(p.img) || 13) + '.jpg'
}
const nearNY = (p) => distance(p, areas[0]) < 16
function hourAt(p, now) {
  if (!p.timeZone && !nearNY(p)) return now.getHours()
  return Number(
    new Intl.DateTimeFormat('en-US', {
      hourCycle: 'h23',
      hour: 'numeric',
      timeZone: p.timeZone || 'America/New_York',
    }).format(now),
  )
}
export function contextScore(p, center, slot) {
  return serviceScore(p, slot) - Math.min(10, 2.35 * (distance(center, p) ?? 1.2)) + (p.photo ? 1 : 0)
}
export function order(list, center, hour, ids, day, cuisine, limit = 10) {
  const slot = period(hour)[0]
  const ranked = defaultOrder(list, day, cuisine, p => contextScore(p, center, slot), list.length)
  if (ids?.length) {
    const positions = new Map(ids.map((id,i) => [id,i]))
    const pos = p => positions.get(p.id || 'featured-' + p.photo) ?? ids.length
    ranked.sort((a,b) => pos(a) - pos(b))
  }
  return ranked.slice(0,limit)
}
// Keep the chosen neighborhood first. Beyond it, prioritize proximity while
// still ranking restaurants within each half-mile band by dining preferences.
export function feedOrder(list, center, district, hour, feed, day, cuisine) {
  const bands = new Map()
  for (const place of list) {
    if (!hasPhoto(place)) continue
    const local = district && place.area === district
    const miles = distance(center, place)
    if (center.cityId !== newYork && !local && (miles == null || miles >= 3.2)) continue
    const band = local || (!district && center.cityId !== newYork) ? 0 : 1 + Math.floor(miles * 2)
    if (!bands.has(band)) bands.set(band, [])
    bands.get(band).push(place)
  }
  return [...bands.keys()].sort((a, b) => a - b).flatMap((band) => {
    const places = bands.get(band)
    const ids = band === 0 && district && feed?.date === day && feed.slot === period(hour)[0]
      ? feed.order[district] : null
    return order(places, center, hour, ids, day, cuisine, places.length)
  })
}
export function createExplorer({ b, ic, e, draw, accountButton, app, go, toast, watchVenues, warmMenu }) {
  let state, watch, previews, cleanup, saved, selected
  let locationRequest = 0, locating = false, localPlaces
  // The heading can wrap, and a signed-in diner may also have a meal alert.
  const headerSize = new ResizeObserver(([entry]) => {
    entry.target.parentElement.style.setProperty('--header-height', entry.borderBoxSize[0].blockSize + 'px')
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const introDistance = 180
  let revealed = false
  function expandPhoto(y = window.scrollY) {
    const list = state?.list
    if (!list || !app.contains(list)) return
    const first = list.querySelector('.venue-row')
    if (!first) return
    const progress = Math.min(1, Math.max(0, y / introDistance))
    if (progress === 1 || (reduced.matches && progress > 0)) revealed = true
    const inset = revealed ? 0 : 1 - progress
    first.style.setProperty('--intro', inset)
    state.dock.style.setProperty('--intro', inset)
    // Keep the spacer during the initial fling. Retire it on the way back to
    // the pinned position, so the next downward scroll moves the feed at once.
    if (revealed && state.pinned && progress < 1) {
      state.pinned = false
      list.closest('section').style.setProperty('--intro-distance', '0px')
      if (!reduced.matches && scrollY > 0) window.scrollTo(0, 0)
    }
  }
  window.addEventListener('scroll', () => expandPhoto(), { passive: true })
  reduced.addEventListener('change', () => expandPhoto())
  // A feed can sit behind a restaurant detail screen while lazy images load.
  // Keep data-a indices stable when dropping a failed card from either layer.
  document.addEventListener(
    'error',
    (event) => {
      const img = event.target
      if (img.tagName !== 'IMG') return
      const key = img.src.startsWith('https://resizer.otstatic.com/v4/photos/') ? img.src :
        img.getAttribute('src')?.match(/^venue-([a-z0-9]+)\.webp$/)?.[1]
      if (!key) return
      const row = img.closest('.venue-row, [data-a^="peek:"]')
      if (!row) {
        img.hidden = true
        return
      }
      unavailable.add(key)
      const shelf = row.closest('.pick-shelf')
      const list = row.closest('.feed-list')
      row.remove()
      if (list) expandPhoto()
      if (shelf && !shelf.querySelector('.pick-card')) shelf.remove()
      if (list && list === state?.list && !list.querySelector('.venue-row')) more(state)
    },
    true,
  )
  try {
    saved = JSON.parse(localStorage.getItem('exploreArea'))
  } catch {}
  if (!geoOK(saved) || typeof saved.label !== 'string') saved = null
  function leave() {
    cleanup?.abort()
    // A covered feed still owns its rows and intersection observers.
    if (state?.list?.isConnected && !app.contains(state.list)) return
    if (state && app.querySelector('[data-screen=explore]')) state.scroll = window.scrollY
    headerSize.disconnect()
    watch?.disconnect()
    previews?.disconnect()
  }
  const remote = p => p?.cityId && p.cityId !== newYork
  function warm(p) {
    if (navigator.connection?.saveData || document.hidden) return
    if (remote(p)) return cityFeed(p.cityId, warmMenu)
    if (!localPlaces) return
    const district = areas.includes(p) ? p.label : neighborhood(p)
    const nearby = feedOrder(localPlaces, p, district, hourAt(p,new Date()), null, '', '')
    for (const place of nearby.slice(0,4)) {
      const img = new Image()
      img.src = photo(place)
      warmMenu(place)
    }
  }
  function choose(p, save) {
    if (!state) return
    warm(p)
    if (!geoOK(p)) return toast('Choose a different area.')
    if (p !== state.center) {
      locationRequest++
      locating = false
      selected = p
      try {
        if (save) localStorage.setItem('exploreArea', JSON.stringify(p))
        else localStorage.removeItem('exploreArea')
      } catch {}
    }
    revealed = false
    state.unsubscribe?.()
    state = null
    closeNeighborhoodWheel(app, () => go('explore'))
  }
  function locate(initial = false) {
    const id = ++locationRequest
    const btn = initial ? null : app.querySelector('[data-a=locate]')
    if (btn) btn.disabled = true
    locating = true
    async function finish(position) {
      if (btn) btn.disabled = false
      if (id !== locationRequest) return
      if (btn && !app.contains(btn) && !app.querySelector('[data-locating]')) { locating = false; return }
      if (position) {
        const { latitude: lat, longitude: lon } = position.coords
        const label = neighborhood({ lat, lon })
        const city = !label && await loadCities().then(index=>index.near({lat,lon})).catch(()=>null)
        if (id !== locationRequest) return
        selected = { ...city, lat, lon, label: label || city?.label || 'Current location', gps: true }
        if (btn && app.contains(btn)) return choose(selected, false)
      } else if (btn && app.contains(btn)) {
        toast('Location Unavailable, please choose')
      }
      locating = false
      // A permission prompt can resolve underneath the picker or another page.
      if (app.querySelector('[data-locating]')) go('explore')
    }
    if (!navigator.geolocation) return finish()
    try {
      navigator.geolocation.getCurrentPosition(finish, () => finish(), {
        maximumAge: 0,
        timeout: 8000,
      })
    } catch {
      finish()
    }
  }
  function locationPage() {
    const source = state.list.closest('section').querySelector('.feed-location')
    const current = source.querySelector('.area-label').textContent
    const prefix = source.querySelector('.meal-prefix').textContent
    draw(
      '<div class="between pad wheel-actions">' +
        '<button type=button class=ball aria-label="Close">' + ic('X') + '</button>' +
        '<button type=button class="link city-search">' + ic('Search',18) + 'Search US cities</button>' +
        '<button class=link type=submit form=area-search hidden>Find</button></div>' +
      '<form id=area-search><div class=area-phrase><h1>' + e(prefix) + '</h1>' +
        '<div class=area-wheel><div class=wheel-names></div>' +
        '<input aria-label="City or area" role=combobox aria-controls=city-options aria-expanded=false aria-autocomplete=list placeholder="US city" name=q value="' + e(current) +
        '" autocomplete=off spellcheck=false required maxlength=120 enterkeyhint=search></div></div>' +
        '<div class=area-results id=city-options role=listbox aria-label="Cities and neighborhoods" aria-live=polite></div></form>' +
      b('locate', ic('Navigation', 18) + 'Use my location', 'link wheel-gps'),
    )
    cleanup = new AbortController()
    neighborhoodWheel(app, source, state.center, choose, cleanup.signal, warm)
  }
  function markup(p, i, s) {
    const miles = distance(s.center, p)
    const where = p.area || p.address.split(',')[0]
    const details = [p.kind, where].filter(Boolean).map(e).join(' · ') +
      '<span class=price-tier></span>' +
      (miles == null ? '' : ' · ' + (miles < 0.1 ? '&lt;0.1' : miles.toFixed(1)) + ' mi')
    const image =
      '<img width=864 height=560 src="' +
      photo(p) +
      '" alt="" decoding=async loading="' +
      (i < 4 || (s.district && i < 35 && !navigator.connection?.saveData) ? 'eager' : 'lazy') +
      '" fetchpriority="' +
      (i === 0 ? 'high' : i < 4 ? 'auto' : 'low') +
      '">'
    const beyond = s.city ? i === s.city.localCount :
      s.district && p.area !== s.district && (!i || s.shown[i-1].area === s.district)
    return (beyond ? '<h2 class="nearby-label">Nearby neighborhoods</h2>' : '') + b(
      'venue:' + i,
      image +
        '<span class=venue-copy><strong>' +
        e(p.name) +
        '</strong><span class=sm>' +
        details +
        '</span></span>',
      'venue-row',
    )
  }
  function more(s) {
    if (s !== state || !s.list.isConnected) return
    watch.disconnect()
    if (!s.remaining.length && s.city?.hasMore) return s.city.more(s.center)
    const start = s.shown.length
    // Load every local card immediately. Only append other neighborhoods on scroll.
    let count = 0
    if (!start && s.district) {
      while (count < s.remaining.length && s.remaining[count].area === s.district) count++
    }
    const items = s.remaining.splice(0, count || 8).filter(hasPhoto)
    s.shown.push(...items)
    if (items.length) {
      const before = s.list.childElementCount
      s.list.insertAdjacentHTML('beforeend', items.map((p, j) => markup(p, start + j, s)).join(''))
      for (const row of Array.from(s.list.children).slice(before)) {
        if (row.matches('.venue-row')) previews.observe(row)
      }
    }
    if (start) previews.add(items)
    else preload(s)
    watchNext(s)
  }
  function preload(s) {
    // Unnamed locations render only eight cards at a time. Give them the
    // same initial menu coverage as a full neighborhood.
    previews.add([...s.shown, ...s.remaining.slice(0, Math.max(0, 40 - s.shown.length))])
  }
  function watchNext(s) {
    if (s.city) {
      s.status.textContent = ''
      if (s.city.loading) {
        if (!s.shown.length) s.status.innerHTML = sautePan
        else if (s.city.localCount != null) s.status.textContent = 'Finding nearby restaurants…'
        return
      }
      if (!s.city.hasMore && s.city.error && !s.list.querySelector('.venue-row')) {
        s.status.innerHTML = '<p>Couldn’t load restaurants. Please try again.</p>' + b('explore','Try again','link')
        return
      }
    }
    if (s.remaining.length || s.city?.hasMore) watch.observe(s.status)
    else if (!s.list.querySelector('.venue-row')) {
      s.list.replaceChildren()
      s.status.innerHTML = '<p>No reservable restaurants with photos nearby. Try another ' +
        (s.city ? 'city' : 'neighborhood') + '.</p>' + b('around','Choose area','link')
    }
  }
  function show(catalog, feed, day, cuisine, area) {
    if (!locationRequest && !saved) locate(true)
    const center = selected || saved ||
      areas.find((a) => area?.toLowerCase().includes(a.label.toLowerCase())) || areas[0]
    // The named dropdown choices are authoritative even at a disputed border.
    const district = center.cityId ? undefined : areas.find(a => a.label === center.label &&
      a.lat === center.lat && a.lon === center.lon)?.label || neighborhood(center)
    const hour = hourAt(center, new Date())
    const slot = period(hour)
    const key = JSON.stringify([feed?.order[district], day, cuisine, center.label, center.lat, center.lon, slot[0], locating])
    localPlaces ??= bookable(exploreCatalog(catalog))
    const city = remote(center) ? cityFeed(center.cityId,warmMenu) : null
    if (!state || state.key !== key || state.city !== city) {
      state?.unsubscribe?.()
      state = {
        key,
        center,
        district,
        city,
        remaining: city ? [] : feedOrder(localPlaces, center, district, hour, feed, day, cuisine),
        shown: [],
        scroll: 0,
      }
    }
    const s = state
    const prefix = slot[1] + (!district && center.gps ? ' near' : ' in')
    const label = district || (center.gps ? 'me' : center.cityId ? center.label : center.label.split(',')[0])
    const heading = prefix + ' ' + label
    draw(
      '<div class=explore-content><header class="pad explore-head"><div class="between masthead"><span class=word>mealtime</span><div class=row>' +
        b('home', ic('CalendarDays', 23), 'ball', 'aria-label="My meals"') +
        accountButton() +
        '</div></div>' +
        '<div class="agenda-alert" aria-live="polite"></div><h1>' +
        b(
          'around',
          '<span><span class=meal-prefix>' + e(prefix) + '</span> <span class=area-label>' +
            e(label) + '</span></span>' + ic('ChevronDown', 24),
          'feed-location',
          'aria-label="' + e(heading) + ', change area"',
        ) +
        '</h1><div class="ctr explore-tools">' +
        b('cityMap',ic('Map',18)+'Map','link city-link','aria-label="' + e(city ? center.label : 'NYC') + ' restaurant map"') +
        b('browse', ic('Search', 18) + 'Search', 'link city-link', 'aria-label="Search restaurants"') + '</div></header>' +
        '<div class=feed-list></div><div class="feed-status sm" role=status></div></div>' +
        '<div class="explore-dock pad">' +
        b('joinLink', ic('Link', 18) + 'Join a table', 'btn pill ghost') +
        b('new', ic('Plus', 19) + 'Create a table', 'btn pill') +
        '</div>',
      '--intro-distance:' + (revealed ? 0 : introDistance) + 'px',
    )
    if (revealed && s.pinned && !reduced.matches) s.scroll = Math.max(0, s.scroll - introDistance)
    s.pinned = !revealed
    s.list = app.querySelector('.feed-list')
    s.dock = app.querySelector('.explore-dock')
    headerSize.observe(app.querySelector('.explore-head'))
    s.status = app.querySelector('.feed-status')
    if (locating) {
      s.status.dataset.locating = ''
      s.status.textContent = 'Finding your neighborhood…'
    }
    previews = watchVenues(s.shown, s.list)

    watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((v) => v.target === s.status && v.isIntersecting)) more(s)
      },
      // Remote pages need time for discovery and photo checks. Start while
      // the diner still has a few cards left, even on a three-result feed.
      { rootMargin: city ? '1500px 0px' : '760px 0px' },
    )
    s.unsubscribe?.()
    if (s.shown.length) {
      s.list.innerHTML = s.shown.map((p,i)=>hasPhoto(p) ? markup(p,i,s) : '').join('')
      for (const row of s.list.querySelectorAll('.venue-row')) previews.observe(row)
      preload(s)
    }
    if (city) {
      function append() {
        if (s !== state || !s.list.isConnected) return
        const start = s.received || 0
        const batch = city.places.slice(start, city.localCount)
        const nearby = city.places.slice(Math.max(start, city.localCount ?? city.places.length))
        s.received = city.places.length
        s.remaining.push(...order(batch, center, hour, null, day, cuisine, batch.length), ...nearby)
        if (s.remaining.length) more(s)
        else watchNext(s)
        expandPhoto()
      }
      s.unsubscribe = city.subscribe(append)
      append()
    } else if (!s.shown.length) more(s)
    else watchNext(s)
    expandPhoto(s.scroll)
    if (s.scroll)
      requestAnimationFrame(() => {
        if (s.list.isConnected) window.scrollTo(0, s.scroll)
      })
  }
  return {
    show,
    leave,
    locationPage,
    resume() {
      if (!locating && app.querySelector('[data-locating]')) go('explore')
    },
    city: () => state?.city,
    center: () => locating ? undefined : state?.center,
    locate,
    at: (i) => state?.shown[i],
  }
}
export function exploreHero(p) {
  return '<div class=pick-photo><img class=hero-photo src="' + photo(p) + '" alt=""></div>'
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
    id: id || (p.photo ? 'featured-' + p.photo : undefined),
    ...(coordinates ? { address: address + ' (' + coordinates + ')' } : {}),
  }
}
