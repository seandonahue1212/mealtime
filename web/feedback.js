// Only clicks commit actions. This layer paints contact, including in iOS web views.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const target = 'button:enabled, a[href], summary, .toggle, .month, .when-line label'
const primary = '.btn:not(.ghost)'
const navigation = [
  'new',
  'in',
  'review',
  'check',
  'checkout',
  'table',
  'slots',
  'ask',
  'vote',
  'add',
]
export function feedback(type = 'selection') {
  window.webkit?.messageHandlers?.feedback?.postMessage(type)
}
export function installFeedback(root, blocked) {
  let active, pointer, bounds
  const clear = () => {
    active?.removeAttribute('data-contact')
    active = pointer = bounds = null
  }
  function press(event) {
    const el = event.target.closest(target)
    if (!el || (blocked() && el.matches('button'))) return
    clear()
    active = el
    pointer = event.pointerId
    bounds = el.getBoundingClientRect()
    el.setAttribute('data-contact', '')
    if (el.matches(primary) && navigation.includes(el.dataset.a)) feedback('prepare')
  }
  root.addEventListener(
    'pointerdown',
    (e) => {
      if (e.isPrimary && e.button === 0) press(e)
    },
    { passive: true },
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!active || pointer !== e.pointerId) return
      const { left, right, top, bottom } = bounds
      if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) clear()
    },
    { passive: true },
  )
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(
      name,
      (e) => {
        if (e.pointerId === pointer) clear()
      },
      true,
    )
  }
  root.addEventListener('keydown', (e) => {
    if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) press(e)
  })
  for (const name of ['keyup', 'pagehide', 'scroll']) window.addEventListener(name, clear, true)
  window.addEventListener('blur', clear)
  document.addEventListener('visibilitychange', clear)
  root.addEventListener(
    'click',
    (e) => {
      const button = e.target.closest('button:enabled')
      if (blocked() || !button) return
      if (button.matches(primary) && navigation.includes(button.dataset.a)) feedback('impact')
    },
    true,
  )
}

const messages = {
  saveplan: 'Saving meal…',
  reply: 'Sending reply…',
  confirm: 'Confirming…',
  copy: 'Copying…',
  yes: 'Updating time…',
  no: 'Saving reply…',
  times: 'Saving times…',
  none: 'Saving times…',
  settingsSave: 'Saving settings…',
  custom: 'Adding place…',
  addid: 'Adding place…',
  removePlace: 'Removing place…',
  removeMeal: 'Deleting…',
  message: 'Sending message…',
  share: 'Preparing invitation…',
  openLink: 'Opening invitation…',
  open: 'Opening meal…',
  cast: 'Saving vote…',
  undo: 'Undoing vote…',
  agree: 'Updating menu…',
}

// Keep the accessible button name and a stable hit box during a slow request.
export function pending(button) {
  const label = button.querySelector('.btn-label')
  const message = messages[button.dataset.a?.split(':')[0]] || 'Working…'
  const status = document.getElementById('progress')
  button.setAttribute('aria-busy', 'true')
  button.setAttribute('aria-disabled', 'true')
  const original = label && Array.from(label.childNodes)
  const previousName = button.getAttribute('aria-label')
  if (label) {
    button.setAttribute('aria-label', label.textContent.trim())
    label.textContent = message
  }
  status.textContent = message
  return () => {
    status.textContent = ''
    button.removeAttribute('aria-disabled')
    button.removeAttribute('aria-busy')
    if (label) {
      label.replaceChildren(...original)
      if (previousName === null) button.removeAttribute('aria-label')
      else button.setAttribute('aria-label', previousName)
    }
  }
}

export async function settlePlate(button) {
  button.classList.add('opening')
  if (reduced.matches) return

  // Let a quick tap start its transitions before collecting the two animations.
  await new Promise(requestAnimationFrame)
  const movements = Array.from(button.querySelectorAll('.fork, .knife'))
    .flatMap(utensil => utensil.getAnimations())
  await Promise.allSettled(movements.map(animation => animation.finished))

  // The finished promises resolve before paint. Show the final pose briefly.
  await new Promise(requestAnimationFrame)
  await new Promise(resolve => setTimeout(resolve, 100))
}

export function settleSelection(element) {
  if (!element || reduced.matches) return
  element.animate(
    [
      { transform: 'scale(.88)' },
      { transform: 'scale(1.035)', offset: 0.68 },
      { transform: 'scale(1)' },
    ],
    { duration: 195, easing: 'ease-out' },
  )
}
