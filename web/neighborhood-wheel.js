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
  const cancel = page.querySelector('[data-a=explore]')
  document.title = source.textContent.trim()
  const cycle = nearbyCycle(center, input.value)
  const initialPrefix = prefix.textContent
  const measure = document.createElement('span')
  measure.className = 'measure-name'
  measure.ariaHidden = 'true'
  wheel.append(measure)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let position = 0, drag, timer, moving = false
  const items = cycle.map(area => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = area.label
    button.onclick = () => apply(area)
    names.append(button)
    return button
  })
  function apply(area) {
    if (area === cycle[0]) cancel.click()
    else choose(area, true)
  }

  // Keep the names on one axis. Center the full phrase around the selected name.
  function fitInput() {
    prefix.textContent = input.value === 'me' ? initialPrefix : initialPrefix.replace(/ near$/, ' in')
    measure.textContent = input.value
    const width = wheel.clientWidth
    const size = parseFloat(getComputedStyle(phrase).fontSize)
    const natural = measure.offsetWidth
    const scale = Math.min(1, (width - 4) / Math.max(1, natural))
    input.style.fontSize = Math.max(18, size * scale) + 'px'
    prefix.style.transform = 'translateX(' + (width - natural * scale) / 2 + 'px)'
  }
  function fit() {
    const size = parseFloat(getComputedStyle(phrase).fontSize)
    const width = wheel.clientWidth - 4
    for (const item of items) item.style.fontSize = ''
    const sizes = items.map(item => Math.min(size, size * width / item.offsetWidth))
    items.forEach((item, i) => { item.style.fontSize = sizes[i] + 'px' })
    fitInput()
  }
  function paint() {
    const n = cycle.length
    items.forEach((item, i) => {
      const delta = wrap(i - position + n / 2, n) - n / 2
      const d = Math.abs(delta)
      item.style.visibility = d >= 2.5 || (!moving && d < 0.01) ? 'hidden' : 'visible'
      item.style.transform = 'translate(-50%, ' + delta * 100 + '%)'
      item.style.opacity = Math.max(0, 1 - d * 0.39)
    })
  }
  function settle() {
    clearTimeout(timer)
    position = wrap(Math.round(position), cycle.length)
    moving = false
    wheel.classList.remove('moving', 'snapping')
    input.value = cycle[position].label
    fitInput()
    done.textContent = 'Done'
    paint()
  }
  function move(next) {
    if (!moving) {
      input.blur()
      clearResults()
      prefix.style.transform = ''
      moving = true
      wheel.classList.add('moving')
    }
    wheel.classList.remove('snapping')
    position = next
    paint()
    clearTimeout(timer)
  }
  function snap() {
    if (!moving) return
    position = Math.round(position)
    if (reduced.matches) return settle()
    wheel.classList.add('snapping')
    paint()
    timer = setTimeout(settle, 145)
  }
  function step() { return wheel.clientHeight / 5 }
  wheel.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return
    drag = { id: event.pointerId, y: event.clientY, start: position, moved: false }
  }
  wheel.onpointermove = event => {
    if (drag?.id !== event.pointerId) return
    const dy = drag.y - event.clientY
    if (!drag.moved && Math.abs(dy) < 6) return
    if (!drag.moved) {
      drag.moved = true
      wheel.setPointerCapture(event.pointerId)
    }
    move(drag.start + dy / step())
  }
  wheel.onpointerup = wheel.onpointercancel = event => {
    if (drag?.id !== event.pointerId) return
    if (drag.moved) snap()
    drag = null
  }
  form.addEventListener('wheel', event => {
    if (!event.deltaY || event.ctrlKey || event.target.closest('.area-results')) return
    event.preventDefault()
    const dy = event.deltaMode ? Math.sign(event.deltaY) : event.deltaY / step()
    move(position + Math.max(-1, Math.min(1, dy)))
    timer = setTimeout(snap, 110)
  }, { passive: false })
  input.onfocus = () => {
    if (moving) settle()
    input.select()
  }
  input.oninput = () => {
    done.textContent = 'Find'
    fitInput()
  }
  page.addEventListener('keydown', event => {
    if (event.key === 'Escape') return cancel.click()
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
  form.addEventListener('submit', event => {
    if (moving) settle()
    const typed = input.value.trim().toLowerCase()
    const match = cycle.find(a => a.label.toLowerCase() === typed)
    if (!match) return
    event.preventDefault()
    event.stopImmediatePropagation()
    apply(match)
  })
  const clearResults = searchForm(form, ([lat, lon], label) => choose({ lat, lon, label }, true), signal)
  const resize = new ResizeObserver(fit)
  resize.observe(wheel)
  signal.addEventListener('abort', () => {
    resize.disconnect()
    clearTimeout(timer)
  })
  fit()
  paint()

  if (reduced.matches) return
  const layer = source.closest('.back-layer')
  const from = source.querySelector('span').getBoundingClientRect()
  const to = prefix.getBoundingClientRect()
  if (layer) {
    source.classList.add('opening-area')
    const exit = layer.animate({visibility:['visible','visible']}, 170)
    exit.onfinish = exit.oncancel = () => source.classList.remove('opening-area')
    page.animate({backgroundColor:['transparent','white'], zIndex:[1,1]}, {
      duration: 170, easing: 'ease-out',
    })
  }
  const travel = 'translate(' + (from.x - to.x) + 'px,' + (from.y - to.y - scrollY) + 'px)'
  phrase.animate([{transform:travel}, {transform:'none'}], {
    delay: 65, fill: 'backwards', duration: 415, easing: 'cubic-bezier(.26,.7,.24,1)',
  })
  for (const el of [names, done.parentElement, page.querySelector('.wheel-gps')]) {
    el.animate([{opacity:0}, {opacity:1}], { delay:160, duration:260, fill:'backwards' })
  }
}
