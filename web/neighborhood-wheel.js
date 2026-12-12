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
  let position = 0, target = 0, moving = false, snapping = false
  let drag, timer, frame, lastTime, widths
  const items = cycle.map(area => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = area.label
    button.onclick = () => apply(area)
    names.append(button)
    return button
  })
  function apply(area) {
    choose(area === cycle[0] ? center : area, true)
  }

  // Fit the entire cycle once per viewport, keeping the type and columns fixed
  // while scrolling or typing. Long free-form searches scroll inside the input.
  function fit() {
    phrase.style.removeProperty('font-size')
    const size = parseFloat(getComputedStyle(phrase).fontSize)
    const longest = Math.max(...items.map(item => item.getBoundingClientRect().width))
    const fixed = prefix.offsetWidth + parseFloat(getComputedStyle(phrase).columnGap)
    const scale = (fixed + wheel.clientWidth - 3) / (fixed + longest)
    phrase.style.fontSize = Math.max(18, size * Math.min(1, scale)) + 'px'
    widths = items.map(item => item.getBoundingClientRect().width)
    underline()
  }
  function underline() {
    let width
    if (moving) {
      // Interpolate between adjacent labels, including the cycle boundary.
      const start = Math.floor(position)
      const a = widths[wrap(start, widths.length)]
      const b = widths[wrap(start + 1, widths.length)]
      width = a + (b - a) * (position - start)
    } else {
      measure.textContent = input.value
      width = measure.getBoundingClientRect().width
    }
    names.style.setProperty('--underline', width + 'px')
  }
  function paint() {
    underline()
    const n = cycle.length
    items.forEach((item, i) => {
      const delta = wrap(i - position + n / 2, n) - n / 2
      const d = Math.abs(delta)
      item.style.visibility = d >= 2.5 || (!moving && d < 0.01) ? 'hidden' : 'visible'
      item.style.transform = 'translateY(' + delta * 100 + '%)'
      item.style.opacity = Math.max(0, 1 - d * 0.39)
    })
  }
  function settle() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    frame = null
    position = target = wrap(Math.round(target), cycle.length)
    moving = snapping = false
    wheel.classList.remove('moving')
    input.value = cycle[position].label
    if (initialPrefix.endsWith(' near')) {
      prefix.textContent = position ? initialPrefix.replace(/ near$/, ' in') : initialPrefix
    }
    done.textContent = 'Done'
    paint()
  }
  // Animate a single wheel position. Independent row transitions would send
  // recycled names through the visible rows when the cycle wraps quickly.
  function tick(now) {
    frame = null
    const elapsed = Math.max(0, now - lastTime)
    lastTime = now
    position += (target - position) * (1 - Math.exp(-elapsed / 36))
    if (Math.abs(target - position) < .005) {
      if (snapping) return settle()
      position = target
    } else frame = requestAnimationFrame(tick)
    paint()
  }
  function glide() {
    if (frame != null) return
    lastTime = performance.now()
    frame = requestAnimationFrame(tick)
  }
  function move(next, smooth = false) {
    if (!moving) {
      input.blur()
      clearResults()
      moving = true
      wheel.classList.add('moving')
    }
    clearTimeout(timer)
    snapping = false
    target = next
    if (smooth && !reduced.matches) return glide()
    cancelAnimationFrame(frame)
    frame = null
    position = target
    paint()
  }
  function snap() {
    if (!moving) return
    target = Math.round(target)
    if (reduced.matches || position === target) return settle()
    snapping = true
    glide()
  }
  function step() { return wheel.clientHeight / 5 }
  phrase.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: position, moved: false }
  }
  phrase.onpointermove = event => {
    if (drag?.id !== event.pointerId) return
    const dy = drag.y - event.clientY
    if (!drag.moved) {
      const dx = Math.abs(event.clientX - drag.x)
      if (Math.max(dx, Math.abs(dy)) < 6) return
      if (dx > Math.abs(dy)) {
        drag = null
        return
      }
      drag.moved = true
      phrase.setPointerCapture(event.pointerId)
    }
    move(drag.start + dy / step())
  }
  // WebKit can take over a pan that starts on the editable row and cancel
  // pointer events. Leave taps alone so the same row still opens search.
  phrase.addEventListener('touchmove', event => {
    if (drag?.moved && event.cancelable) event.preventDefault()
  }, { passive: false })
  phrase.onpointerup = phrase.onpointercancel = phrase.onlostpointercapture = event => {
    if (event.type === 'lostpointercapture' && event.target !== phrase) return
    if (drag?.id !== event.pointerId) return
    if (drag.moved) {
      // Let a short swipe advance one row without making small jitters count.
      const dy = drag.y - event.clientY
      if (event.type === 'pointerup' && event.pointerType === 'touch' && Math.abs(dy) >= 14) {
        const rows = dy / step()
        target = drag.start + Math.sign(rows) * Math.max(1, Math.abs(rows))
      }
      snap()
    }
    drag = null
  }
  form.addEventListener('wheel', event => {
    if (!event.deltaY || event.ctrlKey || event.target.closest('.area-results')) return
    event.preventDefault()
    const dy = event.deltaMode ? Math.sign(event.deltaY) : event.deltaY / step()
    move(target + Math.max(-1, Math.min(1, dy)), true)
    timer = setTimeout(snap, 110)
  }, { passive: false })
  input.onfocus = () => {
    if (moving) settle()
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
    move(Math.round(position) + (event.key === 'ArrowDown' ? 1 : -1))
    settle()
    input.focus({preventScroll:true})
  })
  function currentChoice() {
    if (moving) settle()
    const typed = input.value.trim().toLowerCase()
    return cycle.find(a => a.label.toLowerCase() === typed)
  }
  close.onclick = () => apply(currentChoice() || cycle[position])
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
    cancelAnimationFrame(frame)
  })
  fit()
  paint()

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
  moveHeading(from, [prefix, input], true)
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
