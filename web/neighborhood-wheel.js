import { areas } from './neighborhoods.js'
import { distance, searchForm } from './area.js'

const wrap = (value, length) => ((value % length) + length) % length

// Alternate the closest choices above and below the current neighborhood.
export function nearbyCycle(center, label) {
  const current = areas.find(a => a.label === label) || { ...center, label }
  const nearby = areas.filter(a => a !== current)
    .sort((a, b) => distance(center, a) - distance(center, b))
  return [current, ...nearby.filter((_, i) => i % 2 === 0),
    ...nearby.filter((_, i) => i % 2 === 1).reverse()]
}

export function neighborhoodWheel(app, source, center, choose, signal) {
  const page = app.firstElementChild
  const form = page.querySelector('#area-search')
  const input = form.elements.q
  const wheel = form.querySelector('.area-wheel')
  const names = wheel.querySelector('.wheel-names')
  const phrase = form.querySelector('.area-phrase')
  const prefix = phrase.querySelector('h1')
  const done = page.querySelector('[type=submit]')
  const close = page.querySelector('.wheel-actions .ball')
  document.title = source.textContent.trim()
  const cycle = nearbyCycle(center, input.value)
  const initialPrefix = prefix.textContent
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const measure = document.createElement('span')
  measure.className = 'measure-name'
  measure.setAttribute('aria-hidden', 'true')
  names.append(measure)
  // Keep enough rows on either side for a long native fling. Only rebase
  // near an end, after scrolling stops, onto an identical set of rows.
  const n = cycle.length
  const middle = 4 * n
  const track = document.createElement('div')
  track.className = 'wheel-track'
  const line = document.createElement('div')
  line.className = 'wheel-line'
  names.append(track, line)
  let index = middle, step, widths, columnWidth, timer, drag, touching = false
  const items = Array.from({ length: 9 * n }, (_, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = cycle[i % n].label
    button.tabIndex = -1
    button.setAttribute('aria-hidden', 'true')
    button.onclick = () => {
      if (i === index) input.focus({ preventScroll:true })
      else apply(cycle[i % n])
    }
    track.append(button)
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
  function underline(width) {
    if (width == null) {
      measure.textContent = input.value
      width = measure.getBoundingClientRect().width
    }
    line.style.transform = 'scaleX(' + Math.min(1, width / columnWidth) + ')'
  }
  function align() {
    track.style.setProperty('--gutter', wheel.offsetLeft + 'px')
    columnWidth = wheel.getBoundingClientRect().width
  }
  function fit() {
    phrase.style.removeProperty('font-size')
    const size = parseFloat(getComputedStyle(phrase).fontSize)
    const labels = items.slice(0, n)
    const longest = Math.max(...labels.map(item => item.getBoundingClientRect().width))
    const fixed = prefix.offsetWidth + parseFloat(getComputedStyle(phrase).columnGap)
    const scale = (fixed + wheel.clientWidth - 3) / (fixed + longest)
    phrase.style.fontSize = Math.max(18, size * Math.min(1, scale)) + 'px'
    widths = labels.map(item => item.getBoundingClientRect().width)
    align()
    const height = items[0].getBoundingClientRect().height
    if (height !== step) {
      step = height
      track.scrollTop = (index - 2) * step
    }
    underline()
  }
  function position() { return track.scrollTop / step + 2 }
  function settle(row = Math.round(position())) {
    clearTimeout(timer)
    if (row < n || row >= items.length - n) row = middle + wrap(row, n)
    if (Math.abs(position() - row) * step > 0.75) track.scrollTop = (row - 2) * step
    expose(index, false)
    index = row
    expose(index, true)
    wheel.classList.remove('moving')
    wheel.classList.toggle('editing', document.activeElement === input)
    input.value = cycle[index % n].label
    if (initialPrefix.endsWith(' near')) {
      prefix.textContent = index % n ? initialPrefix.replace(/ near$/, ' in') : initialPrefix
      align()
    }
    done.textContent = 'Done'
    underline()
  }
  function finish() {
    if (!drag && !touching && wheel.classList.contains('moving')) settle()
  }
  function onScroll() {
    const pos = position()
    if (!wheel.classList.contains('moving')) {
      if (Math.abs(pos - index) * step < 0.75) return
      input.blur()
      clearResults()
      wheel.classList.remove('editing', 'opening')
      wheel.classList.add('moving')
    }
    // Only the underline follows scroll events. WebKit moves and fades the
    // entire column independently, even when the main thread is busy.
    const start = Math.floor(pos)
    const a = widths[wrap(start, n)], b = widths[wrap(start + 1, n)]
    underline(a + (b - a) * (pos - start))
    clearTimeout(timer)
    timer = setTimeout(finish, 160)
  }
  track.addEventListener('scroll', onScroll, { passive:true })
  track.addEventListener('scrollend', finish)
  track.addEventListener('touchstart', () => { touching = true }, { passive:true })
  function release() {
    touching = false
    clearTimeout(timer)
    timer = setTimeout(finish, 160)
  }
  track.addEventListener('touchend', release, { passive:true })
  track.addEventListener('touchcancel', release, { passive:true })

  // A mouse can't drag a scroll view natively. Keep this path off touch.
  track.onpointerdown = event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    drag = { id:event.pointerId, y:event.clientY, top:track.scrollTop }
  }
  track.onpointermove = event => {
    if (drag?.id !== event.pointerId) return
    const dy = drag.y - event.clientY
    if (!drag.moved) {
      if (Math.abs(dy) < 5) return
      drag.moved = true
      track.setPointerCapture(event.pointerId)
      track.classList.add('dragging')
    }
    track.scrollTop = drag.top + dy
    onScroll()
  }
  track.onpointerup = track.onpointercancel = track.onlostpointercapture = event => {
    if (drag?.id !== event.pointerId) return
    if (drag.moved) {
      track.classList.remove('dragging')
      settle()
    }
    drag = null
  }
  input.onfocus = () => {
    if (wheel.classList.contains('moving')) settle()
    wheel.classList.add('editing')
    input.select()
  }
  input.oninput = () => {
    done.textContent = 'Find'
    underline()
  }
  page.addEventListener('keydown', event => {
    if (event.key === 'Escape') return apply(cycle[0])
    if (event.target === prefix && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      input.focus({preventScroll:true})
      return
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    settle(Math.round(position()) + (event.key === 'ArrowDown' ? 1 : -1))
    input.focus({preventScroll:true})
  })
  function currentChoice() {
    if (wheel.classList.contains('moving') || Math.round(position()) !== index) settle()
    const typed = input.value.trim().toLowerCase()
    return cycle.find(a => a.label.toLowerCase() === typed)
  }
  close.onclick = () => apply(currentChoice() || cycle[index % n])
  form.addEventListener('submit', event => {
    const match = currentChoice()
    if (!match) return
    event.preventDefault()
    event.stopImmediatePropagation()
    apply(match)
  })
  const clearResults = searchForm(form, ([lat, lon], label) => choose({ lat, lon, label }, true), signal)
  const resize = new ResizeObserver(fit)
  resize.observe(form)
  document.fonts.ready.then(() => { if (!signal.aborted) fit() })
  signal.addEventListener('abort', () => {
    resize.disconnect()
    clearTimeout(timer)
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
  for (const el of [names, done.parentElement, page.querySelector('.wheel-gps')]) {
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
