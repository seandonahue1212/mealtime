import { sautePan, nextToss, liftFeed } from './saute-pan.js'
import { loadCities, newYork } from './cities.js'
import { cityFeed, listingPhoto, cityPriority } from './city-feed.js'
import { bookable } from './reservations.js'
import listings from './explore-list.js'
import { nycPlace } from './nyc.js'
import { neighborhood } from './districts.js'
import { lastMealArea, namedArea } from './meal-location.js'
import { featuredKey, areas, localCatalog, period, serviceScore } from './neighborhoods.js'
import { distance } from './area.js'
import { areaName, neighborhoodWheel, closeNeighborhoodWheel } from './neighborhood-wheel.js'
import { defaultOrder } from './dining.js'

const geoOK = (p) =>
  p &&
  Number.isFinite(p.lat) &&
  Number.isFinite(p.lon) &&
  Math.abs(p.lat) < 85 &&
  Math.abs(p.lon) <= 180
const known = ['gran', 'white', 'odeon', 'bubby', 'pep', 'nobu', 'tamarind']
const unavailable = new Set()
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
export function feedOrder(list, center, district, hour, feed, day, cuisine, favorites = []) {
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
    const priority = favorites.length ? [...new Set([...favorites.map(p => p.id), ...(ids || [])])] : ids
    return order(places, center, hour, priority, day, cuisine, places.length)
  })
}
export function createExplorer({ b, ic, e, draw, accountButton, app, go, toast, watchVenues, warmMenu, menuReady, preferences, currentPosition }) {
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
  window.addEventListener('scroll', () => {
    expandPhoto()
    if (state?.follow && active(state) && Math.abs(scrollY - state.follow.y) > 1) {
      state.follow = null
      trackPosition(state)
    }
  }, { passive: true })
  reduced.addEventListener('change', () => expandPhoto())
  function resetOpening() {
    revealed = false
    if (!state) return
    state.scroll = 0
    state.pinned = true
    state.list.closest('section').style.setProperty('--intro-distance', introDistance + 'px')
    expandPhoto(0)
  }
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
      if (list && list === state?.list) trackPosition(state)
    },
    true,
  )
  let lastLabel
  try {
    lastLabel = localStorage.getItem('lastExploreLabel')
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
  function warm(p, photosOnly = false) {
    if (navigator.connection?.saveData || document.hidden) return
    if (remote(p)) return cityFeed(p, warmMenu, preferences)
    if (!localPlaces) return
    const district = areas.find(a => a.label === p.label)?.label || neighborhood(p)
    const { feed, cuisine, favorites } = preferences()
    const nearby = feedOrder(localPlaces, p, district, hourAt(p,new Date()), feed, feed?.date || '', cuisine, favorites)
    for (const place of nearby.slice(0,4)) {
      const img = new Image()
      img.fetchPriority = 'high'
      img.src = photo(place)
      if (!photosOnly) warmMenu(place)
    }
  }
  function preloadLocation(opening) {
    // Do not wait for the account dashboard to start GPS or city discovery.
    // Explicitly saved areas take priority, including on a different device location.
    if (!saved && !locationRequest) locate(true)
    if (remote(saved)) return warm(saved)
    Promise.resolve(opening).then(data => {
      const places = Array.isArray(data) ? data : data?.places
      if (!Array.isArray(places) || state) return
      localPlaces ??= bookable(exploreCatalog(places))
      const center = selected || saved
      if (center && !remote(center)) warm(center, true)
    }).catch(() => {})
  }
  function choose(p, save) {
    if (!state) return
    warm(p)
    if (!geoOK(p)) return toast('Choose a different area.')
    if (p !== state.center || locating) {
      locationRequest++
      locating = false
      selected = p
      try {
        if (save && !p.gps) localStorage.setItem('exploreArea', JSON.stringify(p))
        else localStorage.removeItem('exploreArea')
      } catch {}
    }
    revealed = false
    state.unsubscribe?.()
    state = null
    closeNeighborhoodWheel(app, () => go('explore'))
  }
  async function placeAt(position) {
    const { latitude: lat, longitude: lon } = position.coords
    const label = neighborhood({ lat, lon })
    const city = !label && await loadCities().then(index => index.near({ lat, lon })).catch(() => null)
    return { ...city, lat, lon, label: label || city?.label || 'Current location', gps: true }
  }
  function rememberLocation(place) {
    // Keep only a public area name between visits, never the device coordinates.
    if (!namedArea(place.label)) return
    lastLabel = place.label
    try { localStorage.setItem('lastExploreLabel', lastLabel) } catch {}
  }
  async function editorPosition(signal) {
    // A manual search can outlive a trip. Refresh only with existing permission.
    try {
      const permission = await navigator.permissions?.query({ name: 'geolocation' })
      if (permission?.state !== 'granted' || signal.aborted) return
      const position = await currentPosition(true)
      if (!position || signal.aborted) return
      const place = await placeAt(position)
      if (!signal.aborted && namedArea(place.label)) {
        rememberLocation(place)
        return place
      }
    } catch {}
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
        const place = await placeAt(position)
        if (id !== locationRequest) return
        selected = place
        rememberLocation(place)
        if (btn && app.contains(btn)) return choose(selected, false)
        if (!state) warm(selected, true)
      } else if (btn && app.contains(btn)) {
        toast('Location Unavailable, please choose')
      }
      locating = false
      // A permission prompt can resolve underneath the picker or another page.
      if (app.querySelector('[data-locating]')) go('explore')
    }
    if (!navigator.geolocation) return finish()
    currentPosition(initial).then(finish)
  }
  function locationPage(meals) {
    const source = state.list.closest('section').querySelector('.feed-location')
    const current = namedArea((selected || saved)?.label) || namedArea(lastLabel) ||
      lastMealArea(meals) || namedArea(state.center.label)
    const prefix = source.querySelector('.meal-prefix').textContent
    draw(
      '<div class="between pad wheel-actions">' +
        '<button type=button class=ball aria-label="Close">' + ic('X') + '</button>' +
        '<button type=button class="link city-search">' + ic('Search',18) + 'Search US cities</button>' +
        '<button class=link type=submit form=area-search hidden>Find</button></div>' +
      '<form id=area-search><div class=area-phrase><h1>' + e(prefix) + '</h1>' +
        '<div class=area-wheel><div class=wheel-names></div>' +
        '<input aria-label="City or area" role=combobox aria-controls=city-options aria-expanded=false aria-autocomplete=list placeholder="' + e(current || 'City or area') + '" name=q value="' + e(current) +
        '" autocomplete=off spellcheck=false required maxlength=120 enterkeyhint=search></div></div>' +
        '<div class=area-results id=city-options role=listbox aria-label="Cities and neighborhoods" aria-live=polite></div></form>' +
      b('locate', ic('Navigation', 18) + 'Use my location', 'link wheel-gps'),
    )
    cleanup = new AbortController()
    neighborhoodWheel(app, source, state.center, choose, cleanup.signal, warm, editorPosition)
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
      (i < 4 || !navigator.connection?.saveData ? 'eager' : 'lazy') +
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
  function appendRows(s, items, { fromPan = false } = {}) {
    if (!items.length) return
    const start = s.shown.length
    const before = s.rows.length
    s.shown.push(...items)
    s.list.insertAdjacentHTML('beforeend', items.map((p, j) => markup(p, start + j, s)).join(''))
    for (let i = before; i < s.rows.length; i++) {
      const row = s.rows[i]
      if (fromPan && i > 0 && !reduced.matches) {
        row.classList.add('pan-pending')
        const heading = row.previousElementSibling
        if (heading?.matches('.nearby-label')) {
          heading.classList.add('pan-pending')
          watch.observe(heading)
        }
      }
      observeRow(row)
    }
    if (!before) expandPhoto()
  }
  function observeRow(row) {
    previews.observe(row)
    watch.observe(row)
  }
  // Start at the skillet's height on first sight, even for buffered results.
  function riseFromPan({ target, boundingClientRect }) {
    if (!target.classList.contains('pan-pending')) return
    target.classList.remove('pan-pending')
    if (boundingClientRect.top < 0 || reduced.matches || target.matches(':focus')) return
    target.animate([
      { opacity: 0, transform: 'translateY(48px)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 360, easing: 'cubic-bezier(.18,.7,.3,1)' })
  }
  function active(s) {
    return s === state && !document.hidden && app.contains(s.list) && !s.status.hasAttribute('data-locating')
  }
  // Count real cards above the viewport, excluding section labels and broken
  // images. Absolute action indices stay stable for back navigation and taps.
  function trackPosition(s) {
    if (!active(s)) return
    let low = 0, high = Math.max(0, s.rows.length - 1)
    while (low < high) {
      const mid = (low + high) >>> 1
      if (s.rows[mid].getBoundingClientRect().bottom <= 0) low = mid + 1
      else high = mid
    }
    s.cursor = low
    fill(s)
  }
  // Only a diner's own scrolling extends the lookahead and search radius.
  function readerPosition(s) {
    return s.follow?.cursor ?? s.cursor
  }
  function room(s) {
    return readerPosition(s) + 1 + (navigator.connection?.saveData ? 2 : 100) - s.rows.length
  }
  function release(s, toss) {
    s.frame = null
    if (!active(s) || room(s) <= 0) return
    if (reduced.matches || !s.rows.length || !scrollY) toss = null
    else if (!toss) {
      toss = nextToss(s.status)
      if (toss) {
        const image = new Image()
        image.src = photo(s.ready[0])
      }
    }
    if (toss && (!toss.pan.isConnected || toss.animation.currentTime == null ||
      toss.pan.getBoundingClientRect().bottom > innerHeight)) toss = null
    if (toss && toss.animation.currentTime < toss.peak) {
      s.frame = requestAnimationFrame(() => release(s, toss))
      return
    }
    const next = s.ready.shift()
    if (hasPhoto(next)) {
      const top = toss && (s.follow?.top ?? s.status.getBoundingClientRect().top)
      appendRows(s, [next], { fromPan: !toss })
      if (toss) {
        s.lift = liftFeed(s.list, s.status, s.rows[s.rows.length - 1], top, toss)
        s.follow = { cursor: s.follow?.cursor ?? s.cursor, y: scrollY, top }
        s.lift.onfinish = s.lift.oncancel = () => {
          s.lift = null
          trackPosition(s)
        }
      }
    }
    fill(s)
  }
  function fill(s) {
    if (!active(s)) return
    // Reserve a slot for each pending preview. Completion order, not candidate
    // order, determines the next card. A slow lookup never stalls the others.
    let slots = room(s) - s.running - s.ready.length - s.queued.length
    while (slots > 0 && s.remaining.length) {
      const p = s.remaining.shift()
      if (!hasPhoto(p)) continue
      slots--
      // Cache hits and embedded menus never wait behind a network read.
      if (menuReady(p)) s.ready.push(p)
      else s.queued.push(p)
    }
    while (s.queued.length && s.running < 4 && s.running + s.ready.length < room(s)) {
      const p = s.queued.shift()
      s.running++
      Promise.resolve(warmMenu(p)).finally(() => {
        s.running--
        if (s !== state) return
        // Keep the existing menu link when the provider has no dishes.
        if (hasPhoto(p)) s.ready.push(p)
        fill(s)
      })
    }
    if (s.ready.length && !s.frame && !s.lift && room(s) > 0) {
      s.frame = requestAnimationFrame(() => release(s))
    }
    const nearEnd = s.rows.length - s.cursor <= 5
    if (slots > 0 && s.city?.hasMore && !s.city.loading) {
      // Widen one band as the diner advances. Keep going through sparse
      // bands at the bottom, but don't search an entire region on open.
      const cursor = readerPosition(s)
      const low = s.rows.length + s.ready.length - cursor <= 5 && (s.expandedAt == null || scrollY > 0)
      if (!s.city.atBoundary || low || cursor > (s.expandedAt ?? 0)) {
        if (s.city.atBoundary) s.expandedAt = cursor
        void s.city.more(s.center)
        return
      }
    }
    if (s.lift) return
    const waiting = s.running || s.ready.length || s.queued.length || s.city?.loading
    // A fast fling can reach the bottom before the pan mounts. Reserve its
    // space so the dock won't cover it, and keep it through the final landing.
    s.status.classList.toggle('pan-space', !!(s.follow || (s.rows.length && waiting && room(s) > 0)))
    if (waiting && nearEnd && room(s) > 0 && (!s.rows.length || s.city?.localCount != null || !s.city)) {
      if (!s.status.querySelector('.saute-pan')) s.status.innerHTML = sautePan
      return
    }
    s.status.textContent = ''
    if (waiting || s.rows.length || s.remaining.length) return
    if (s.city?.error) {
      s.status.innerHTML = '<p>Couldn’t load restaurants. Please try again.</p>' + b('explore','Try again','link')
      return
    }
    s.list.replaceChildren()
    s.status.innerHTML = '<p>No reservable restaurants with photos nearby. Try another ' +
      (s.city ? 'city' : 'neighborhood') + '.</p>' + b('around','Choose area','link')
  }
  document.addEventListener('visibilitychange', () => {
    if (state && !document.hidden) trackPosition(state)
  })
  function show(catalog, feed, day, cuisine, area) {
    if (!locationRequest && !saved) locate(true)
    const center = selected || saved ||
      areas.find((a) => area?.toLowerCase().includes(a.label.toLowerCase())) || areas[0]
    // The named dropdown choices are authoritative even at a disputed border.
    const district = center.cityId ? undefined : areas.find(a => a.label === center.label &&
      a.lat === center.lat && a.lon === center.lon)?.label || neighborhood(center)
    const hour = hourAt(center, new Date())
    const slot = period(hour)
    const { favorites } = preferences()
    const key = JSON.stringify([feed?.order[district], day, cuisine, favorites?.map(p => p.id), center.label, center.lat, center.lon, slot[0], locating])
    localPlaces ??= bookable(exploreCatalog(catalog))
    const city = remote(center) ? cityFeed(center, warmMenu, preferences) : null
    if (!state || state.key !== key || state.city !== city) {
      state?.unsubscribe?.()
      state = {
        key,
        center,
        district,
        city,
        remaining: city || locating ? [] : feedOrder(localPlaces, center, district, hour, feed, day, cuisine, favorites),
        shown: [],
        queued: [],
        ready: [],
        running: 0,
        cursor: 0,
        scroll: 0,
      }
    }
    const s = state
    const prefix = slot[1] + (!district && center.gps ? ' near' : ' in')
    const label = district || (center.gps ? 'me' : areaName(center))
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
    s.follow = null
    s.dock = app.querySelector('.explore-dock')
    headerSize.observe(app.querySelector('.explore-head'))
    s.status = app.querySelector('.feed-status')
    if (locating) {
      s.status.dataset.locating = ''
      s.status.textContent = 'Finding your neighborhood…'
      return
    }
    previews = watchVenues(s.shown, s.list)

    s.rows = s.list.getElementsByClassName('venue-row')
    watch = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) riseFromPan(entry)
      if (entries.some(e => e.isIntersecting || e.boundingClientRect.bottom <= 0)) trackPosition(s)
    })
    s.unsubscribe?.()
    if (s.shown.length) {
      s.list.innerHTML = s.shown.map((p,i)=>hasPhoto(p) ? markup(p,i,s) : '').join('')
      for (const row of s.rows) observeRow(row)
      previews.add(s.shown)
    }
    if (city) {
      function append() {
        if (s !== state || !s.list.isConnected) return
        const start = s.received || 0
        const end = city.localCount ?? city.places.length
        const batch = city.places.slice(start, end)
        s.received = city.places.length
        // The opening city's own results still appear as soon as photos load.
        if (batch.length) {
          const ranked = order(batch, center, hour, null, day, cuisine, batch.length).filter(hasPhoto)
          if (center.gps || favorites?.length) ranked.sort(cityPriority(center, { cuisine, favorites }))
          appendRows(s, ranked)
          previews.add(ranked)
        }
        s.remaining.push(...city.places.slice(Math.max(start, end)))
        fill(s)
      }
      s.unsubscribe = city.subscribe(append)
      append()
    } else {
      if (!s.shown.length) {
        // Preserve the opening neighborhood (or eight cards for an unnamed area).
        let count = 0
        if (district) while (s.remaining[count]?.area === district) count++
        const opening = s.remaining.splice(0, count || 8).filter(hasPhoto)
        appendRows(s, opening)
        previews.add(opening)
      }
      fill(s)
    }
    expandPhoto(s.scroll)
    if (s.scroll)
      requestAnimationFrame(() => {
        if (s.list.isConnected) window.scrollTo(0, s.scroll)
      })
  }
  return {
    show,
    leave,
    preloadLocation,
    locationPage,
    resetOpening,
    resume() {
      if (!locating && app.querySelector('[data-locating]')) go('explore')
      else if (state) trackPosition(state)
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
