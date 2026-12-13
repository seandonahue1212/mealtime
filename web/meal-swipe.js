// Drag the row and the action together. Only the separate Delete button can commit.
export function installMealSwipes(root, busy) {
  let gesture, suppressClick
  const openItem = () => root.querySelector('.meal-item.revealed')
  function reveal(item, open) {
    item.classList.toggle('revealed', open)
    const toggle = item.querySelector('.meal-actions')
    toggle.setAttribute('aria-expanded', String(open))
    toggle.tabIndex = open ? -1 : 0
    item.querySelector('.delete-meal').disabled = !open
    const track = item.querySelector('.meal-track')
    track.classList.remove('dragging')
    track.style.removeProperty('--pull')
  }
  function closeActions(item) {
    reveal(item, false)
    item.querySelector('.meal-actions').focus({ preventScroll: true })
  }
  root.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return
    if (busy()) {
      suppressClick = true
      return
    }
    suppressClick = false
    const item = event.target.closest('.meal-item')
    const previous = openItem()
    if (previous && previous !== item) reveal(previous, false)
    const button = event.target.closest('button:enabled')
    if (!item || !button) return
    const track = item.querySelector('.meal-track')
    const width = track.querySelector('.delete-meal').offsetWidth
    const offset = -new DOMMatrixReadOnly(getComputedStyle(track).transform).m41
    gesture = {
      item,
      track,
      width,
      offset,
      open: item === previous,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
    }
    button.setPointerCapture(event.pointerId)
  })
  root.addEventListener('pointermove', (event) => {
    const g = gesture
    if (g?.id !== event.pointerId) return
    const dx = g.x - event.clientX
    if (!g.dragging) {
      const dy = Math.abs(g.y - event.clientY)
      if (Math.max(Math.abs(dx), dy) < 6) return
      // A closed row leaves rightward swipes to page navigation.
      if ((!g.open && dx < 0) || dy >= Math.abs(dx)) {
        gesture = null
        suppressClick = true
        return
      }
      g.dragging = true
      g.track.classList.add('dragging')
    }
    const distance = Math.max(0, g.offset + dx)
    // A little resistance at the end keeps long swipes from moving the action offscreen.
    const extra = Math.max(0, distance - g.width)
    g.distance = Math.min(distance, g.width) + (14 * extra) / (extra + 50)
    g.track.style.setProperty('--pull', g.distance + 'px')
  })
  function end(event) {
    const g = gesture
    if (g?.id !== event.pointerId) return
    gesture = null
    if (!g.dragging) return
    suppressClick = true
    const dx = g.x - event.clientX
    const flick = Math.abs(dx) > 18 && Math.abs(dx) > (event.timeStamp - g.time) * 0.45
    const open = event.type !== 'pointerup' ? g.open : flick ? dx > 0 : g.distance > g.width * 0.45
    reveal(g.item, open)
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    root.addEventListener(event, end)

  root.addEventListener(
    'click',
    (event) => {
      const item = event.target.closest('.meal-item')
      if (!item) return
      const dragged = suppressClick && event.detail !== 0
      const toggle = event.target.closest('.meal-actions')
      const close = item === openItem() && event.target.closest('.meal-row')
      if (!dragged && !toggle && !close) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (busy() || dragged) return
      const open = item !== openItem()
      reveal(item, open)
      if (open && event.detail === 0)
        item.querySelector('.delete-meal').focus({ preventScroll: true })
    },
    true,
  )
  root.addEventListener('keydown', (event) => {
    if (busy()) return
    const item = event.target.closest('.meal-item')
    if (event.key === 'Escape' && openItem()) {
      closeActions(openItem())
    } else if (event.key === 'Delete' && item) {
      event.preventDefault()
      reveal(item, true)
      item.querySelector('.delete-meal').focus({ preventScroll: true })
    }
  })
  root.addEventListener('focusin', (event) => {
    const current = openItem()
    if (current && !current.contains(event.target) && !busy()) reveal(current, false)
  })
  return closeActions
}

export async function collapseMeal(item, last) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const group = item.parentElement
  const only = group.querySelectorAll('.meal-item').length === 1
  const target = only && (last || !group.classList.contains('selected-day')) ? group : item
  const height = target.offsetHeight
  const remaining = only && target === item ? parseFloat(getComputedStyle(group).lineHeight) : 0
  await target.animate(
    [
      { height: height + 'px', opacity: 1 },
      { height: height + 'px', opacity: 0, offset: 0.3 },
      { height: remaining + 'px', opacity: 0 },
    ],
    { duration: 260, easing: 'cubic-bezier(.32,0,.18,1)', fill: 'forwards' },
  ).finished
}
