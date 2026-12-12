// Keep the original sections laid out at their own scroll positions. Only the
// foreground belongs to #app, so delegated actions always target the live page.
export function installPageSwipes(app, busy, restore) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const stack = []
  let drag, settling, suppressClick
  const previous = () => stack.at(-1)

  function push(screen, map, state) {
    const layer = document.createElement('div')
    layer.className = 'back-layer'
    layer.inert = true
    const y = window.scrollY
    const focus = app.querySelector(':focus-visible')
    app.querySelector('.plate-button.opening')?.classList.remove('opening')
    document.body.append(layer)
    layer.append(app.firstElementChild)
    layer.scrollTop = y
    stack.push({ screen, map, state, layer, y, focus, title: document.title })
    app.classList.add('can-go-back')
  }

  function reset() {
    if (settling) {
      settling.onfinish = null
      settling.cancel()
    }
    settling = drag = null
    previous()?.layer.classList.remove('revealing')
    app.classList.remove('sliding')
    app.style.removeProperty('transform')
    app.style.removeProperty('--page-y')
  }

  function discardFrom(index) {
    reset()
    for (const page of stack.splice(index)) {
      page.map?.destroy()
      page.layer.remove()
    }
    app.classList.toggle('can-go-back', !!stack.length)
  }

  function back() {
    reset()
    const page = stack.pop()
    restore(page)
    app.replaceChildren(page.layer.firstElementChild)
    page.layer.remove()
    app.classList.toggle('can-go-back', !!stack.length)
    document.title = page.title
    window.scrollTo(0, page.y)
    const focus = page.focus || app.querySelector('h1, .bar-title') || app.firstElementChild
    focus.focus({ preventScroll: true })
  }

  function backTo(screen, slide = false) {
    const index = stack.findLastIndex(page => page.screen === screen)
    if (index < 0) return false
    if (index < stack.length - 1) discardFrom(index + 1)
    if (slide && !reduced.matches) {
      reveal()
      settle(0, app.getBoundingClientRect().width, true)
    } else back()
    return true
  }

  function move(x) {
    return 'translate3d(' + x + 'px,0,0)'
  }

  function reveal() {
    app.querySelector('[data-contact]')?.removeAttribute('data-contact')
    app.style.setProperty('--page-y', window.scrollY + 'px')
    app.classList.add('sliding')
    previous().layer.classList.add('revealing')
  }

  app.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return reset()
    if (settling) return
    suppressClick = false
    if (!previous() || busy() || event.button !== 0 ||
        event.target.closest('.meal-item, .taste-card, .area-canvas, input, textarea, select')) return
    const { left, width } = app.getBoundingClientRect()
    if (event.clientX - left > Math.min(80, width * 0.22)) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, width }
  })
  app.addEventListener('pointermove', (event) => {
    const g = drag
    if (!g || g.id !== event.pointerId) return
    const dx = event.clientX - g.x
    if (!g.started) {
      const dy = Math.abs(event.clientY - g.y)
      if (Math.max(Math.abs(dx), dy) < 7) return
      if (dx <= dy * 1.25 || busy()) {
        drag = null
        return
      }
      g.started = suppressClick = true
      app.setPointerCapture(g.id)
      reveal()
    }
    g.distance = Math.max(0, Math.min(dx, g.width))
    app.style.transform = move(g.distance)
  })

  function end(event) {
    // Touch transfers implicit capture from the starting child to the page.
    if (event.type === 'lostpointercapture' && event.target !== app) return
    const g = drag
    if (!g || g.id !== event.pointerId) return
    drag = null
    if (!g.started) return
    const flick = g.distance > 38 && g.distance > (event.timeStamp - g.time) * 0.55
    const commit = event.type === 'pointerup' && !busy() && (g.distance > g.width * 0.35 || flick)
    settle(g.distance, g.width, commit)
  }
  function settle(distance, width, commit) {
    const finish = commit ? back : reset
    if (reduced.matches) return finish()
    const to = commit ? width : 0
    settling = app.animate([{ transform: move(distance) }, { transform: move(to) }], {
      duration: 100 + 160 * Math.abs(to - distance) / width,
      easing: 'cubic-bezier(.2,.75,.25,1)',
      fill: 'forwards',
    })
    settling.onfinish = finish
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    app.addEventListener(name, end)
  window.addEventListener('blur', reset)
  app.addEventListener('click', (event) => {
    if (!settling && !(suppressClick && event.detail)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
  return {
    push, backTo, reset,
    previous: () => previous()?.screen,
    clear: () => discardFrom(0),
    unwind(screen) {
      const index = stack.findLastIndex(page => page.screen === screen)
      discardFrom(index < 0 ? 0 : index)
    },
  }
}
