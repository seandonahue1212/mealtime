import { animateMasthead, animatePrimaryAction, animateSearch, animateAddSearch, animateMealPage } from './feedback.js'

// Keep the original sections laid out at their own scroll positions. Only the
// foreground belongs to #app, so delegated actions always target the live page.
export function installPageSwipes(app, busy, restore) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const stack = []
  let drag, settling, suppressClick, finishMotion
  const previous = () => stack.at(-1)

  function layerFor(page, y) {
    const layer = document.createElement('div')
    layer.className = 'back-layer'
    layer.inert = true
    document.body.append(layer)
    layer.append(page)
    layer.scrollTop = y
    return layer
  }

  function push(screen, map, state) {
    finishMotion?.()
    const y = window.scrollY
    const focus = app.querySelector(':focus-visible')
    app.querySelector('.plate-button.opening')?.classList.remove('opening')
    const layer = layerFor(app.firstElementChild, y)
    stack.push({ screen, map, state, layer, y, focus, title: document.title })
    app.classList.add('can-go-back')
  }

  function reset() {
    finishMotion?.()
    resetSwipe()
  }

  // Live data can redraw the destination while the old page slides off.
  function resetSwipe() {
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

  function slide(element, distance, width, commit) {
    const to = commit ? width : 0
    return element.animate([{ transform: move(distance) }, { transform: move(to) }], {
      duration: 100 + 160 * Math.abs(to - distance) / width,
      easing: 'cubic-bezier(.2,.75,.25,1)',
      fill: 'forwards',
    })
  }

  // Capture the origin before navigation, but only animate a successful page
  // change. A validation error or a pending request keeps its original controls.
  function buttonTransition(button) {
    if (reduced.matches || !button) return
    const openingAdd = button.matches('.link:is([data-a=add], [data-a=newplace])')
    if (!openingAdd && !button.matches('[data-a^="open:"], .tools button, .masthead button, .city-link[data-a=browse], .btn, [data-nav], [data-a="preview"], [data-a="share"], .add-result')) return
    finishMotion?.()
    const origin = app.firstElementChild
    const y = scrollY
    const kind = button.closest('.masthead') ? 'masthead' : button.dataset.nav
    const start = button.getBoundingClientRect()
    return addedPlace => {
      const page = app.firstElementChild
      if (settling || page === origin || (!addedPlace && page.dataset.screen === origin.dataset.screen)) return
      // Pushed pages already own a layer. Replaced pages (e.g. after saving)
      // need one only for the exit, never an entry in the navigation history.
      const saved = origin.isConnected && origin.closest('.back-layer')
      const layer = saved || layerFor(origin, y)
      layer.classList.add('leaving-page')
      let exit, incoming = []
      if (kind === 'back') {
        exit = slide(layer, 0, layer.clientWidth, true)
      } else if (kind === 'close') {
        exit = layer.animate([
          { opacity:1, transform:'translateY(0)' },
          { opacity:0, transform:'translateY(32px)' },
        ], { duration:225, easing:'cubic-bezier(.32,0,.2,1)', fill:'forwards' })
        incoming.push(page.animate([{opacity:0}, {opacity:1}], {delay:105, duration:175, fill:'backwards'}))
      } else {
        exit = layer.animate([{opacity:1}, {opacity:0}], {duration:145, easing:'ease-out', fill:'forwards'})
        if (openingAdd && page.dataset.screen === 'add')
          incoming = animateAddSearch(page, button, start)
        else if (kind === 'tool' || button.closest('.tools') || button.matches('[data-a^="open:"]'))
          incoming = animateMealPage(page, start)
        else if (page.dataset.screen === 'browse' && button.matches('.city-link'))
          incoming = animateSearch(page, button)
        else incoming = kind === 'masthead' ? animateMasthead(page, start, origin) : animatePrimaryAction(page, start, origin, button, addedPlace)
      }
      function hideOrigin() {
        layer.classList.remove('leaving-page')
        if (!saved) layer.remove()
      }
      exit.onfinish = hideOrigin
      const motion = [exit, ...incoming]
      function cleanup() {
        if (finishMotion !== cleanup) return
        finishMotion = null
        exit.onfinish = null
        hideOrigin()
        for (const animation of motion) animation.cancel()
      }
      finishMotion = cleanup
      Promise.allSettled(motion.map(a => a.finished)).then(cleanup)
    }
  }

  function reveal() {
    finishMotion?.()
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
        event.target.closest('.meal-item.revealed, .taste-card, .area-canvas, input, textarea, select')) return
    const { right, width } = app.getBoundingClientRect()
    // Near the right edge a deliberate drag has less room to travel.
    const threshold = Math.min(width * 0.35, Math.max(38, (right - event.clientX) * 0.6))
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, width, threshold }
  })
  // A native image or link drag can otherwise interrupt the page mid-slide.
  app.addEventListener('dragstart', event => {
    if (drag?.started) event.preventDefault()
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
    const commit = event.type === 'pointerup' && !busy() && (g.distance > g.threshold || flick)
    settle(g.distance, g.width, commit)
  }
  function settle(distance, width, commit) {
    const finish = commit ? back : reset
    if (reduced.matches) return finish()
    settling = slide(app, distance, width, commit)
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
    push, backTo, resetSwipe, buttonTransition,
    previous: () => previous()?.screen,
    clear: () => discardFrom(0),
    unwind(screen) {
      const index = stack.findLastIndex(page => page.screen === screen)
      discardFrom(index < 0 ? 0 : index)
    },
  }
}
