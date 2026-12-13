import { areas } from './neighborhoods.js'
import { loadCities, newYork } from './cities.js'
import { distance } from './area.js'

const wrap = (value, length) => ((value % length) + length) % length
// Keep the full label and city ID for search and selection, even across state lines.
const wheelName = place => place.label.replace(/, [A-Z]{2}$/, '')

// Alternate the closest choices above and below the current neighborhood.
export function nearbyCycle(center, label) {
  const current = areas.find(a => a.label === label) || { ...center, label }
  const nearby = areas.filter(a => a !== current)
    .sort((a, b) => distance(center, a) - distance(center, b))
  return [current, ...nearby.filter((_, i) => i % 2 === 0),
    ...nearby.filter((_, i) => i % 2 === 1).reverse()]
}

// Velocity is in CSS pixels per millisecond. Keep small corrections precise,
// while a full flick can coast for up to two complete turns in either direction.
export function wheelGlide(position, dy, speed, step, count, reduced) {
  const nearest = Math.round(position)
  if (Math.abs(dy) < step / 2) {
    const flick = Math.abs(dy) >= 14 && Math.sign(dy) * speed > .035
    const from = Math.round(position - dy / step)
    return { to:flick ? from + Math.sign(dy) : nearest, duration:300 }
  }
  if (reduced || Math.abs(speed) < .1) return { to:nearest, duration:220 }
  const velocity = speed / step
  const travel = velocity * 320 * Math.min(1, Math.abs(dy) / step)
  const to = Math.round(position + Math.max(-2 * count, Math.min(2 * count, travel)))
  // A cubic ease-out starts at three times its average velocity.
  const duration = Math.max(180, Math.min(1250, 3 * (to - position) / velocity))
  return { to, duration }
}

export function neighborhoodWheel(app, source, center, choose, signal, warm, editorPosition) {
  const page = app.firstElementChild
  const form = page.querySelector('#area-search')
  const input = form.elements.q
  const wheel = form.querySelector('.area-wheel')
  const names = wheel.querySelector('.wheel-names')
  const phrase = form.querySelector('.area-phrase')
  const prefix = phrase.querySelector('h1')
  const find = page.querySelector('[type=submit]')
  const close = page.querySelector('.wheel-actions .ball')
  document.title = source.textContent.trim()
  const initial = input.value
  const cycle = nearbyCycle(center, initial)
  input.value = wheelName(cycle[0])
  let prefill = initial === center.label ? center : areas.find(a => a.label === initial)
  const initialPrefix = prefix.textContent
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const measure = document.createElement('span')
  measure.className = 'measure-name'
  measure.setAttribute('aria-hidden', 'true')
  names.append(measure)
  // The middle cycle has room for two turns and a full viewport on each
  // side. Every new gesture starts here, independent of the last direction.
  const n = cycle.length
  const middle = 3 * n
  const track = document.createElement('div')
  track.className = 'wheel-track'
  const strip = document.createElement('div')
  strip.className = 'wheel-strip'
  track.append(strip)
  const line = document.createElement('div')
  line.className = 'wheel-line'
  names.append(track, line)
  let index = middle, position = middle, step, widths, columnWidth
  let motion, timer, drag, suppressClick
  const items = Array.from({ length: 7 * n }, (_, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = wheelName(cycle[i % n])
    button.tabIndex = -1
    button.setAttribute('aria-hidden', 'true')
    button.onclick = () => {
      if (i === index) input.focus({ preventScroll:true })
      else apply(cycle[i % n])
    }
    strip.append(button)
    return button
  })
  function apply(area) {
    choose(area === cycle[0] ? center : area, true)
  }
  // The input represents the center row. Only its four visible neighbors
  // should be additional stops for keyboard and screen-reader navigation.
  function expose(row, visible) {
    for (const offset of [-2, -1, 1, 2]) {
      const button = items[row + offset]
      button.tabIndex = visible ? 0 : -1
      if (visible) button.removeAttribute('aria-hidden')
      else button.setAttribute('aria-hidden', 'true')
    }
    items[row].classList.toggle('current', visible)
  }
  function scale(width) {
    return 'scaleX(' + Math.min(1, width / columnWidth) + ')'
  }
  function underline() {
    measure.textContent = input.value || input.placeholder
    line.style.transform = scale(measure.getBoundingClientRect().width)
  }
  function align() {
    form.style.setProperty('--gutter', wheel.offsetLeft + 'px')
    columnWidth = wheel.getBoundingClientRect().width
  }
  function fit() {
    phrase.style.removeProperty('font-size')
    const size = parseFloat(getComputedStyle(phrase).fontSize)
    const labels = items.slice(0, n)
    measure.textContent = input.placeholder
    const longest = Math.max(measure.getBoundingClientRect().width, ...labels.map(item => item.getBoundingClientRect().width))
    const fixed = prefix.offsetWidth + parseFloat(getComputedStyle(phrase).columnGap)
    const scale = (fixed + wheel.clientWidth - 3) / (fixed + longest)
    phrase.style.fontSize = Math.max(18, size * Math.min(1, scale)) + 'px'
    widths = labels.map(item => item.getBoundingClientRect().width)
    align()
    const height = items[0].getBoundingClientRect().height
    if (height !== step) {
      stop()
      step = height
      if (wheel.classList.contains('moving') && !drag) settle()
      else paint(position)
    }
    if (!wheel.classList.contains('moving')) underline()
  }
  function translate(row) {
    return 'translate3d(0,' + (2 - row) * step + 'px,0)'
  }
  function lineAt(row) {
    const i = Math.floor(row)
    const a = widths[wrap(i, n)], b = widths[wrap(i + 1, n)]
    return scale(a + (b - a) * (row - i))
  }
  function paint(row) {
    // Wrap the whole strip by exact multiples of one cycle. No row is ever
    // removed, repositioned or remeasured while the finger is moving.
    position = middle + wrap(row, n)
    strip.style.transform = translate(position)
    line.style.transform = lineAt(position)
  }
  function begin() {
    clearTimeout(timer)
    if (wheel.classList.contains('moving')) return
    input.blur()
    clearResults()
    wheel.classList.remove('editing', 'opening')
    wheel.classList.add('moving')
  }
  function stop() {
    clearTimeout(timer)
    if (!motion) return
    // A second swipe picks up at the displayed position, even mid-fling.
    const progress = motion.slide.effect.getComputedTiming().progress ?? 0
    const row = position + (motion.to - position) * progress
    motion.slide.onfinish = null
    motion.slide.cancel()
    motion.rule.cancel()
    motion = null
    paint(row)
  }
  function settle(row = Math.round(position)) {
    stop()
    expose(index, false)
    paint(row)
    index = position
    expose(index, true)
    wheel.classList.remove('moving')
    wheel.classList.toggle('editing', document.activeElement === input)
    input.value = wheelName(cycle[index % n])
    if (initialPrefix.endsWith(' near')) {
      prefix.textContent = index % n ? initialPrefix.replace(/ near$/, ' in') : initialPrefix
      align()
    }
    find.hidden = true
    underline()
    const choice = cycle[index % n]
    clearTimeout(warmTimer)
    if (choice.cityId && choice.cityId !== center.cityId)
      warmTimer = setTimeout(() => warm(choice), 150)
  }
  function glide(to, duration) {
    const distance = to - position
    if (reduced.matches || Math.abs(distance) < .005) return settle(to)
    // Both transforms run on the same timeline. The ease-out starts at the
    // release velocity and reaches zero exactly at the chosen row.
    const timing = { duration, easing:'cubic-bezier(.333333,1,.666667,1)', fill:'both' }
    const frames = [{ transform:lineAt(position), offset:0 }]
    const sign = Math.sign(distance)
    for (let i = sign > 0 ? Math.floor(position) + 1 : Math.ceil(position) - 1; i !== to; i += sign) {
      frames.push({ transform:lineAt(i), offset:(i - position) / distance })
    }
    frames.push({ transform:lineAt(to), offset:1 })
    const slide = strip.animate({ transform:[translate(position), translate(to)] }, timing)
    const rule = line.animate(frames, timing)
    motion = { slide, rule, to }
    slide.onfinish = () => settle(to)
  }
  track.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick = wheel.classList.contains('moving')
    stop()
    drag = {
      id:event.pointerId, x:event.clientX, y:event.clientY, start:position,
      lastY:event.clientY, time:event.timeStamp, velocity:0,
    }
  }
  track.onpointermove = event => {
    if (drag?.id !== event.pointerId) return
    const dy = drag.y - event.clientY
    if (!drag.moved) {
      const dx = Math.abs(event.clientX - drag.x)
      if (Math.max(dx, Math.abs(dy)) < 5) return
      if (dx > Math.abs(dy)) {
        drag = null
        if (suppressClick) glide(Math.round(position), 210)
        return
      }
      drag.moved = suppressClick = true
      track.setPointerCapture(event.pointerId)
      begin()
    }
    // Sample only recent movement so a pause or reversal cancels old speed.
    const dt = Math.max(1, event.timeStamp - drag.time)
    const instant = (drag.lastY - event.clientY) / dt
    drag.velocity += (instant - drag.velocity) * (1 - Math.exp(-dt / 34))
    drag.lastY = event.clientY
    drag.time = event.timeStamp
    paint(drag.start + dy / step)
  }
  track.onpointerup = track.onpointercancel = track.onlostpointercapture = event => {
    if (event.type === 'lostpointercapture' && event.target !== track) return
    if (drag?.id !== event.pointerId) return
    const gesture = drag
    drag = null
    if (!gesture.moved && !suppressClick) return
    const dy = gesture.y - gesture.lastY
    const speed = event.type === 'pointerup' && event.pointerType === 'touch'
      ? gesture.velocity * Math.exp(-Math.max(0, event.timeStamp - gesture.time - 20) / 35)
      : 0
    const { to, duration } = wheelGlide(position, dy, speed, step, n, reduced.matches)
    glide(to, duration)
  }
  track.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return
    event.stopPropagation()
    event.preventDefault()
  }, true)
  track.addEventListener('wheel', event => {
    if (!event.deltaY || event.ctrlKey || drag) return
    event.preventDefault()
    stop()
    begin()
    paint(position + (event.deltaMode ? Math.sign(event.deltaY) : event.deltaY / step))
    timer = setTimeout(() => glide(Math.round(position), 190), 100)
  }, { passive:false })
  let checkedPosition = false
  function selectLocation() {
    const place = cycle[index % n]
    if (!form.classList.contains('typing') && input.value !== place.label && input.value === wheelName(place)) {
      input.value = input.placeholder = place.label
      fit()
    }
    input.select()
  }
  input.onfocus = async () => {
    stop()
    if (wheel.classList.contains('moving')) settle()
    wheel.classList.add('editing')
    selectLocation()
    if (checkedPosition || generation || index !== middle) return
    checkedPosition = true
    const place = await editorPosition(signal)
    if (!place || signal.aborted || generation || index !== middle ||
        document.activeElement !== input || input.value !== initial) return
    if (place.label === initial) return
    prefill = place
    input.value = input.placeholder = place.label
    input.select()
    find.hidden = false
    fit()
  }
  const results = form.querySelector('.area-results')
  const search = page.querySelector('.city-search')
  let matches = [], active = -1, generation = 0, warmTimer
  void loadCities().then(indexData => {
    if (signal.aborted) return
    prefill ??= indexData.search(initial).find(city => city.label === initial)
    if (!prefill?.cityId || prefill.cityId === newYork || index !== middle || motion || drag || form.classList.contains('typing')) return
    const nearby = indexData.nearby(prefill).filter(v=>v.cityId !== prefill.cityId)
    if (nearby.length < n-1) return
    const alternatives = nearby.slice(0,n-1)
    cycle.splice(1,n-1,...alternatives.filter((_,i)=>i%2===0),...alternatives.filter((_,i)=>i%2===1).reverse())
    items.forEach((button,i)=>{ button.textContent = wheelName(cycle[i%n]) })
    fit()
  }).catch(()=>{})
  function clearResults() {
    generation++
    clearTimeout(warmTimer)
    matches = []
    active = -1
    results.replaceChildren()
    input.setAttribute('aria-expanded','false')
    input.removeAttribute('aria-activedescendant')
  }
  function highlight(i) {
    clearTimeout(warmTimer)
    if (active >= 0) results.children[active].setAttribute('aria-selected','false')
    active = i
    const button = results.children[i]
    button.setAttribute('aria-selected','true')
    // Scroll only the matches, even when the software keyboard covers the page.
    if (button.offsetTop < results.scrollTop) results.scrollTop = button.offsetTop
    else if (button.offsetTop + button.offsetHeight > results.scrollTop + results.clientHeight)
      results.scrollTop = button.offsetTop + button.offsetHeight - results.clientHeight
    input.setAttribute('aria-activedescendant',button.id)
    warmTimer = setTimeout(()=>warm(matches[i]),100)
  }
  function positionResults() {
    if (!form.classList.contains('typing') || !window.visualViewport) return
    const { offsetTop, height } = window.visualViewport
    const { top, bottom } = input.getBoundingClientRect()
    const below = offsetTop + height - bottom
    const above = top - offsetTop
    const flip = below < 150 && above > below
    form.classList.toggle('results-above', flip)
    results.style.setProperty('--room', Math.max(0, (flip ? above : below) - 8) + 'px')
  }
  window.visualViewport?.addEventListener('resize', positionResults, {signal})
  window.visualViewport?.addEventListener('scroll', positionResults, {signal})
  function startSearch() {
    form.classList.add('typing')
    wheel.classList.add('editing')
    track.inert = true
    search.hidden = true
    underline()
    positionResults()
  }
  search.onclick = () => {
    input.focus({preventScroll:true})
    selectLocation()
    startSearch()
    find.hidden = !input.value
  }
  input.oninput = async () => {
    const previous = matches[0]
    clearResults()
    startSearch()
    const query = input.value.trim()
    find.hidden = !query
    if (!query) return
    const id = generation
    const local = areas.filter(a => a.label.toLowerCase().startsWith(query.toLowerCase()))
    const cities = await loadCities().catch(()=>null)
    if (generation !== id || signal.aborted) return
    matches = [...local, ...(cities?.search(query) || [])]
    if (!matches.length) {
      results.textContent = cities ? 'No matches. Try a US city and state.' : 'Can’t load cities. Check your connection and try again.'
      return
    }
    input.setAttribute('aria-expanded','true')
    for (const [i,place] of matches.entries()) {
      const button = document.createElement('button')
      button.type = 'button'
      button.id = 'city-option-'+i
      button.setAttribute('role','option')
      button.setAttribute('aria-selected','false')
      button.tabIndex = -1
      const name = document.createElement('span'), state = document.createElement('small')
      name.textContent = place.name || place.label
      state.textContent = place.state || 'NY'
      button.append(name,state)
      button.onpointerdown = event => {
        if (event.pointerType==='mouse') event.preventDefault()
        if (place.cityId && event.isPrimary) warm(place)
      }
      button.onclick = () => apply(place)
      results.append(button)
    }
    results.scrollTop = 0
    const best = matches[0]
    if (query.length < 3) return
    // Start on a confident match while the diner is still typing. Repeated
    // prefixes and the final tap share the same cityFeed request.
    const exact = [best.label,best.name].some(v=>v?.toLowerCase()===query.toLowerCase())
    if (matches.length === 1 || exact) warm(best)
    else if (query.length >= 3 && best.cityId && best.cityId === previous?.cityId && best.name !== matches[1]?.name)
      warmTimer = setTimeout(()=>warm(best), query.length === 3 ? 180 : 60)
    else if (query.length >= 4 && best.name !== matches[1]?.name)
      warmTimer = setTimeout(()=>warm(best),180)
  }
  page.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Escape') return apply(cycle[0])
    if (event.target === prefix && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      input.focus({preventScroll:true})
      return
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    if (form.classList.contains('typing')) {
      if (matches.length) highlight(active < 0 ? (direction > 0 ? 0 : matches.length-1) : wrap(active+direction,matches.length))
      return
    }
    stop()
    checkedPosition = true
    input.focus({preventScroll:true})
    settle(Math.round(position) + direction)
    input.select()
  })
  function currentChoice() {
    stop()
    if (wheel.classList.contains('moving')) settle()
    const typed = input.value.trim().toLowerCase()
    return cycle.find(a => a.label.toLowerCase() === typed)
  }
  close.onclick = () => apply(!generation && index === middle ? cycle[0] :
    currentChoice() || (form.classList.contains('typing') ? cycle[0] : cycle[index % n]))
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!generation && index === middle) {
      if (!prefill) await loadCities().catch(() => {})
      if (generation || signal.aborted || index !== middle) return
      if (prefill) return choose(prefill, !prefill.gps)
      return input.oninput()
    }
    if (index !== middle && input.value === cycle[index % n].label && active < 0) return apply(cycle[index % n])
    if (!form.classList.contains('typing')) return apply(currentChoice() || cycle[index % n])
    const id = generation
    await loadCities().catch(()=>{})
    if (generation !== id || signal.aborted) return
    if (active >= 0) return apply(matches[active])
    const q = input.value.trim().toLowerCase()
    const exact = matches.filter(v => [v.label,v.name,v.name+' '+v.state].some(name=>name?.toLowerCase() === q))
    if (exact.length === 1 || matches.length === 1 || ['sf','la','dc','nyc','philly'].includes(q)) return apply(exact[0] || matches[0])
    if (matches.length) highlight(0)
  })
  signal.addEventListener('abort',clearResults)
  const resize = new ResizeObserver(fit)
  resize.observe(form)
  document.fonts.ready.then(() => { if (!signal.aborted) fit() })
  signal.addEventListener('abort', () => {
    resize.disconnect()
    stop()
  })
  fit()
  expose(index, true)

  if (reduced.matches) return
  const layer = source.closest('.back-layer')
  const from = headingParts(source).map(el => geometry(el))
  if (layer) {
    source.classList.add('opening-area')
    const exit = layer.animate({visibility:['visible','visible']}, 170)
    exit.onfinish = exit.oncancel = () => source.classList.remove('opening-area')
    page.animate({backgroundColor:['transparent','white'], zIndex:[1,1]}, {
      duration: 170, easing: 'ease-out',
    })
  }
  wheel.classList.add('opening')
  moveHeading(from, [prefix, input], true)
  Promise.allSettled(input.getAnimations().map(anim => anim.finished))
    .then(() => wheel.classList.remove('opening'))
  for (const el of [names, close.parentElement, page.querySelector('.wheel-gps')]) {
    el.animate([{opacity:0}, {opacity:1}], { delay:235, duration:220, fill:'backwards' })
  }
}

function headingParts(button) {
  return [button.querySelector('.meal-prefix'), button.querySelector('.area-label')]
}
function geometry(el, scroll = 0) {
  const rect = el.getBoundingClientRect()
  return { x: rect.left, y: rect.top + rect.height / 2 + scroll, size: parseFloat(getComputedStyle(el).fontSize) }
}

// Separate the words horizontally before closing the vertical gap on a wrapped
// heading. Play the same path in reverse on the way back to Explore.
function moveHeading(from, parts, opening) {
  const to = parts.map(el => geometry(el, opening ? scrollY : 0))
  const feed = opening ? from : to
  const picker = opening ? to : from
  const mid = (feed[0].y + feed[1].y) / 2
  const wrapped = Math.abs(feed[0].y - feed[1].y) > 2
  parts.forEach((el, i) => {
    const a = feed[i], b = picker[i]
    const frames = Array.from({length: 21}, (_, k) => {
      const t = opening ? k / 20 : 1 - k / 20
      const across = wrapped ? 1 - (1 - t) ** 4 : t
      const x = a.x + (b.x - a.x) * across - to[i].x
      const y = mid + (b.y - mid) * t + (a.y - mid) * (1 - t ** 3) - to[i].y
      const scale = (a.size + (b.size - a.size) * across) / to[i].size
      return { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }
    })
    el.animate(frames, { delay: 55, fill:'backwards', duration: 415, easing: 'cubic-bezier(.3,.6,.25,1)' })
  })
}

export function closeNeighborhoodWheel(app, openFeed) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return openFeed()
  const page = app.firstElementChild
  const from = [page.querySelector('.area-phrase h1'), page.querySelector('.area-wheel input')]
    .map(el => geometry(el))
  openFeed()
  const feed = app.firstElementChild
  const button = feed.querySelector('.feed-location')
  moveHeading(from, headingParts(button), false)
  for (const el of feed.querySelectorAll('.masthead, .agenda-alert, .feed-location svg, .explore-tools, .feed-list, .feed-status, .explore-dock')) {
    el.animate([{opacity:0}, {opacity:1}], { delay:240, duration:230, fill:'backwards' })
  }
  // Retain just the peripheral controls for the brief fade out.
  page.inert = true
  page.classList.add('closing-area')
  app.append(page)
  const exit = page.animate([{opacity:1}, {opacity:0}], { duration:110, easing:'ease-out', fill:'forwards' })
  exit.onfinish = exit.oncancel = () => page.remove()
}
