// Only clicks commit actions. This layer paints contact, including in iOS web views.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const target = 'button:enabled, a[href], summary, .toggle, .month, .when-line label'
const primary = '.btn:not(.ghost)'
const navigation = [
  'new',
  'planPick',
  'saveplan',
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
  authenticate: 'Signing in…',
  profileSave: 'Saving profile…',
  queryBilt: 'Checking tables…',
  liveTable: 'Checking tables…',
  reserveNow: 'Submitting reservation…',
  prepareCart: 'Preparing checkout…',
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
  addResult: 'Adding place…',
  addBranch: 'Adding place…',
  removePlace: 'Removing place…',
  removeMeal: 'Hiding meal…',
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
  // Keep the pan mounted while the submission is in flight.
  const label = button.dataset.a === 'reserveNow' ? null : button.querySelector('.btn-label')
  const message = button.matches('[data-screen=signup] [data-a=authenticate]') ? 'Creating account…'
    : messages[button.dataset.a?.split(':')[0]] || 'Working…'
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
  // Let the utensils land before the plate leaves the header.
  await new Promise(requestAnimationFrame)
}

export function animateAddSearch(page, button, start) {
  const field = page.querySelector('.restaurant-search')
  const end = field.getBoundingClientRect()
  const dx = start.left - end.left
  const dy = start.top - end.top + (start.height - end.height) / 2
  const timing = { duration: 340, easing: 'cubic-bezier(.25,.68,.25,1)' }
  const reveal = (target, delay) => target.animate({opacity:[0, 1]},
    {delay, duration:145, easing:'ease-out', fill:'backwards'})

  // Let the outline finish as the field settles. Focus and typing stay live.
  const trace = field.getAnimations({subtree:true}).find(a => a.animationName === 'trace-search')
  trace?.effect.updateTiming({delay:90, fill:'backwards'})
  return [
    // Move the outgoing label with the expanding field as its page fades.
    button.animate({transform:['none', `translate(${-dx + 13}px,${-dy}px)`]}, timing),
    field.animate([
      {transform:`translate(${dx}px,${dy}px)`, width:start.width+'px', backgroundColor:'transparent'},
      {transform:'none', width:end.width+'px', backgroundColor:'var(--field)'},
    ], timing),
    reveal(field.querySelector('svg'), 55),
    reveal(field.querySelector('input'), 105),
    reveal(field.querySelector('.search-hint'), 130),
    reveal(page.querySelector('.search-top .ball'), 140),
  ]
}

export function animateSearch(page, button) {
  const field = page.querySelector('.restaurant-search')
  const hint = field.querySelector('.search-hint')
  const timing = { duration: 340, easing: 'cubic-bezier(.25,.68,.25,1)' }
  // The saved Explore layer retains the original scroll offset. Measure both
  // parts separately so changes in icon size and spacing land precisely.
  function move(source, target) {
    const from = source.getBoundingClientRect()
    const to = target.getBoundingClientRect()
    const dx = from.x - to.x + (from.width - to.width) / 2
    const dy = from.y - to.y + (from.height - to.height) / 2
    const style = getComputedStyle(source)
    return target.animate([
      { transform: `translate(${dx}px,${dy}px) scale(${from.width / to.width})`,
        color: style.color, fontWeight: style.fontWeight },
      { transform: 'none', color: getComputedStyle(target).color, fontWeight: getComputedStyle(target).fontWeight },
    ], timing)
  }
  const motion = [
    button.animate({ opacity: [0, 0] }, { duration: 145, fill: 'forwards' }),
    page.animate({ backgroundColor: ['transparent', 'var(--paper)'], zIndex: [6, 6] }, 160),
    field.animate({ backgroundColor: ['transparent', 'var(--field)'] }, 240),
    move(button.querySelector('svg'), field.querySelector('svg')),
    move(button.querySelector('span'), hint.firstElementChild),
    hint.lastElementChild.animate({ opacity: [0, 1] }, { delay: 190, duration: 150, fill: 'backwards' }),
  ]
  for (const el of page.querySelectorAll('.search-top .ball, .search-top + .pad'))
    motion.push(el.animate({ opacity: [0, 1] }, { delay: 95, duration: 185, fill: 'backwards' }))
  return motion
}

export function animateMasthead(page, start, origin) {
  const motion = []
  const easing = 'cubic-bezier(.22,.76,.24,1)'
  const enter = (el, transform, delay = 70) => motion.push(el.animate([
    { opacity: 0, transform }, { opacity: 1, transform: 'none' },
  ], { delay, duration: 235, easing, fill: 'backwards' }))

  const toggle = page.querySelector('.masthead .ball svg')
  if (toggle) {
    // Calendar lives to the right of Explore. Only move the content below
    // the shared header so the logo and the two tap targets stay put.
    const direction = page.dataset.screen === 'home' ? 1 : -1
    const content = '.masthead ~ *, .explore-head ~ *, .datebook ~ *, .explore-dock'
    for (const el of origin.querySelectorAll(content)) {
      motion.push(el.animate({ transform: ['none', 'translateX(' + -14 * direction + 'px)'] },
        { duration: 145, easing: 'ease-in', fill: 'forwards' }))
    }
    for (const el of page.querySelectorAll(content)) enter(el, 'translateX(' + 24 * direction + 'px)', 85)
    motion.push(origin.querySelector('.masthead .ball svg').animate([
      { opacity: 1 }, { opacity: 0, transform: 'scale(.7)' },
    ], { duration: 80, fill: 'forwards' }))
    enter(toggle, 'scale(.7) rotate(' + -20 * direction + 'deg)', 50)
    return motion
  }

  const plate = page.querySelector('.profile-heading .plate')
  if (plate) {
    // Move the actual profile plate from the button, above the outgoing page.
    const end = plate.getBoundingClientRect()
    motion.push(
      origin.querySelector('.plate-button .plate').animate({ opacity: [0, 0] }, 150),
      page.animate({ backgroundColor: ['transparent', 'white'], zIndex: [6, 6] }, 150),
      plate.parentElement.animate({ borderBottomColor: ['transparent', 'var(--l)'] },
        { delay: 90, duration: 180, fill: 'backwards' }),
      plate.animate([
        { transform: `translate(${start.x - end.x}px, ${start.y - end.y}px)` },
        { transform: 'none' },
      ], { duration: 310, easing }),
    )
    enter(page.querySelector('.profile-heading h1'), 'translateX(32px)', 150)
    for (const el of page.querySelectorAll('.top, .profile-heading .link, .profile-heading ~ *'))
      enter(el, 'translateY(10px)', 95)
  } else {
    // Guest sign-in has no matching plate.
    for (const el of page.children) enter(el, 'translateY(12px)')
  }
  return motion
}

// Bring in the meal or its tools while keeping the back button stationary.
export function animateMealPage(page, start) {
  const motion = []
  const dx = Math.round((start.x + start.width / 2 - innerWidth / 2) * .06)
  function enter(selector, delay, dy, stagger = 0) {
    page.querySelectorAll(selector).forEach((el, i) => {
      // Full-width regions stay inside the viewport, including the live map.
      const x = el.parentElement === page ? 0 : dx
      motion.push(el.animate([
        { opacity:0, transform:`translate(${x}px, ${dy}px)` },
        { opacity:1, transform:'none' },
      ], {
        delay:delay + Math.min(i, 3) * stagger, duration:295,
        easing:'cubic-bezier(.22,.76,.24,1)', fill:'backwards',
      }))
    })
  }
  enter('.bar-title', 55, 5)
  switch (page.dataset.screen) {
    case 'rsvp':
      enter('.pad > :is(h1, #reply-time, .soft)', 65, 9)
      enter('#reply', 90, 12)
      break
    case 'chat':
      enter('.chat-plan', 65, 8)
      enter('.conversation', 90, 10)
      break
    case 'map':
      enter(':scope > .area-canvas, :scope > .mid', 65, 8)
      enter('.area-details', 110, 12)
      break
    case 'vote':
      // Leave the card's own transform free for swiping immediately.
      enter(':scope > .pad', 70, 12)
      break
    case 'options':
      enter('.pad > h1', 60, 9)
      enter('.pad > .copy', 76, 10)
      enter('.pad > button.line', 94, 12, 10)
      enter('.pad > h2, .pad > div.line', 136, 12)
      break
    default: {
      // An existing meal can open a table, a confirmed booking or a pending reply.
      enter(':scope > .pad', 65, 16)
      const graphic = page.querySelector('.mealart, .booking-time')
      if (graphic) motion.push(graphic.animate([
        { transform:'scale(.94)' }, { transform:'none' },
      ], { delay:80, duration:330, easing:'cubic-bezier(.22,.76,.24,1)', fill:'backwards' }))
    }
  }
  enter('.foot > *', 115, 8)
  return motion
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

// Keep a swiped card under the finger until the vote succeeds. The new card
// settles in place without moving the buttons or changing the next tap target.
export function nextVote(card, direction = 0) {
  if (!card || reduced.matches) return
  const motion = card.animate([
    { transform: direction ? 'scale(.96)' : 'translateX(-24px) rotate(-2deg)', opacity: .5 },
    { transform: 'none', opacity: 1 },
  ], {duration: 220, easing: 'cubic-bezier(.2,.78,.3,1)'})
  card.addEventListener('pointerdown', () => motion.cancel(), {once:true})
}

// The next primary action takes the place of the one just pressed. Keep the
// page itself stationary so fixed controls and scroll offsets stay intact.
export function animatePrimaryAction(page, start, origin, button, addedPlace) {
  const animations = []
  const easing = 'cubic-bezier(.22,.76,.24,1)'
  function enter(el, distance, delay) {
    animations.push(el.animate([
      { opacity:0, transform:'translateY(' + distance + 'px)' },
      { opacity:1, transform:'none' },
    ], { delay, duration:285, easing, fill:'backwards' }))
  }
  // Keep the gingham card above the outgoing table as it opens from either button.
  const qrCard = button.dataset.a === 'share' && page.querySelector('.qr')
  if (qrCard) {
    const to = qrCard.getBoundingClientRect()
    const dx = start.x - to.x + (start.width - to.width) / 2
    const dy = start.y - to.y + (start.height - to.height) / 2
    animations.push(page.animate({ backgroundColor:['transparent', 'var(--paper)'], zIndex:[6, 6] }, 155))
    animations.push(qrCard.animate([
      { transform:`translate(${dx}px,${dy}px) scale(${start.width / to.width},${start.height / to.height})`,
        borderRadius:'50%', overflow:'hidden' },
      { transform:'none', borderRadius:getComputedStyle(qrCard).borderRadius, overflow:'hidden' },
    ], { duration:420, easing }))
    animations.push(qrCard.querySelector('img').animate({ opacity:[0, 1] },
      { delay:145, duration:195, easing, fill:'backwards' }))
    for (const el of page.querySelectorAll('.top, .pad > :not(.qr), .foot'))
      enter(el, el.matches('.foot') ? 14 : 7, el.matches('.top, h1') ? 75 : 120)
    return animations
  }
  if (page.dataset.screen === 'preview') {
    // Let the QR frame open into the invitation. The rotated card's bounding
    // box gives its center, while its layout dimensions give the unrotated size.
    const qr = origin.querySelector('.qr')?.getBoundingClientRect()
    const card = page.querySelector('.gingham')
    for (const el of page.children) {
      if (el === card && qr?.width && qr.bottom > 0 && qr.top < innerHeight) {
        const to = card.getBoundingClientRect()
        const dx = qr.x - to.x + (qr.width - to.width) / 2
        const dy = qr.y - to.y + (qr.height - to.height) / 2
        animations.push(card.animate([
          { transform:`translate(${dx}px,${dy}px) scale(${qr.width / card.offsetWidth},${qr.height / card.offsetHeight})` },
          { transform:getComputedStyle(card).transform },
        ], { delay:65, duration:375, easing, fill:'backwards' }))
        for (const detail of card.querySelector('.paper').children) enter(detail, 8, 145)
      } else enter(el, el.matches('.top') ? 6 : 16, el.matches('.pad, .foot') ? 165 : 85)
    }
    return animations
  }
  const photo = origin.querySelector('.pick-photo img') || (addedPlace && button.closest('.restaurant-result')?.querySelector('img'))
  const thumb = addedPlace ? addedPlace.querySelector('img') : page.querySelector('.picked-place:last-child img')
  const title = origin.querySelector('.title-field input')
  const heading = page.querySelector('.mid h1')
  const visible = box => box.top >= 0 && box.bottom <= innerHeight && box.width > 0
  if (photo && thumb && photo.src === thumb.src) {
    const from = photo.getBoundingClientRect()
    const to = thumb.getBoundingClientRect()
    if (visible(from) && visible(to)) {
      // Keep object-fit: cover as the landscape image becomes a square.
      const image = document.createElement('img')
      image.src = photo.src
      image.alt = ''
      image.className = 'planning-photo'
      // Keep the landing point attached to the list if the diner scrolls mid-flight.
      if (addedPlace) {
        image.style.position = 'absolute'
        image.style.top = scrollY + 'px'
      }
      document.body.append(image)
      const crop = (box, el) => ({
        transform:`translate(${box.x}px,${box.y}px)`,
        width:box.width + 'px', height:box.height + 'px',
        borderRadius:getComputedStyle(el).borderRadius,
      })
      const flight = image.animate([crop(from, photo), crop(to, thumb)], {
        duration:375, delay:40, easing, fill:'both',
      })
      const remove = () => image.remove()
      flight.finished.then(remove, remove)
      animations.push(flight, photo.animate({opacity:[0,0]}, 160), thumb.animate({opacity:[0,0]}, 415))
    }
  }
  if (addedPlace) {
    // Reserve the final space immediately. Only the new venue moves as the list returns.
    animations.push(addedPlace.animate([
      { opacity:0, transform:'translateY(-28px) scale(.97)' },
      { opacity:1, offset:.62 },
      { opacity:1, transform:'none' },
    ], { delay:85, duration:365, easing:'cubic-bezier(.2,.75,.25,1.06)', fill:'backwards' }))
    return animations
  }
  const carryTitle = title && heading && title.value.trim() === heading.textContent &&
    visible(title.getBoundingClientRect())
  if (carryTitle) {
    const from = title.getBoundingClientRect()
    const to = heading.getBoundingClientRect()
    const dy = from.y - to.y + (from.height - to.height) / 2
    const scale = parseFloat(getComputedStyle(title).fontSize) / parseFloat(getComputedStyle(heading).fontSize)
    animations.push(heading.animate([
      {transform:`translateY(${dy}px) scale(${scale})`, opacity:0},
      {opacity:1, offset:.25},
      {transform:'none', opacity:1},
    ], {delay:90, duration:310, easing, fill:'backwards'}))
  }
  const foot = page.querySelector('.foot')
  for (const el of page.children) {
    if (el === foot) continue
    if (carryTitle && el.contains(heading)) {
      for (const child of el.children) if (child !== heading) enter(child, 12, 155)
    } else if (el.id === 'plan' && photo) {
      for (const field of el.children) enter(field, 12, field.matches('.plan-hero') ? 115 : 190)
    } else enter(el, el.matches('.top') ? 6 : 18, 85)
  }
  if (!foot) return animations
  const next = foot.querySelector('.btn:not(.ghost)')
  if (!next) {
    enter(foot, 10, 90)
    return animations
  }
  const end = next.getBoundingClientRect()
  const dx = start.x - end.x + (start.width - end.width) / 2
  const dy = start.y - end.y + (start.height - end.height) / 2
  if (end.width && Math.abs(dy) < 180) {
    animations.push(next.animate([
      { transform:`translate(${dx}px,${dy}px) scale(${start.width / end.width},${start.height / end.height})` },
      { transform:'none' },
    ], {delay:115, duration:275, easing, fill:'backwards'}))
    const label = next.querySelector('.btn-label')
    if (label) enter(label, 6, 125)
  } else enter(next, 12, 75)
  for (const el of foot.querySelectorAll('.btn, .link')) {
    if (el !== next) enter(el, 10, 190)
  }
  return animations
}

// Read the card before navigation moves the feed into its saved scroll layer.
// Animate the real destination elements so a quick back swipe needs no cleanup.
export function openRestaurant(app, card, open) {
  if (reduced.matches || !card) return open()
  const image = card.querySelector('img')
  const name = card.querySelector('strong, .name')
  const fromPhoto = image?.getBoundingClientRect()
  const radius = image && getComputedStyle(image).borderRadius
  const fromTitle = name?.getBoundingClientRect()
  const font = name && parseFloat(getComputedStyle(name).fontSize)
  open()

  const page = app.querySelector('[data-screen=pick], [data-screen=detail]')
  if (!page) return
  // The saved feed is inert. Fade its surroundings without duplicating the card.
  const layer = card.closest('.back-layer')
  if (layer) {
    card.classList.add('opening-restaurant')
    const exit = layer.animate({ visibility: ['visible', 'visible'] }, 150)
    exit.onfinish = exit.oncancel = () => card.classList.remove('opening-restaurant')
    page.animate({ backgroundColor: ['transparent', 'white'], zIndex: [1, 1] }, 150)
  }
  const photo = page.querySelector('.hero-photo')
  const title = page.querySelector('h1')
  const toPhoto = photo?.getBoundingClientRect()
  const toTitle = title.getBoundingClientRect()
  const move = { duration: 430, easing: 'cubic-bezier(.22,.76,.24,1)' }
  const fade = element => element.animate([{ opacity: 0 }, { opacity: 1 }], {
    delay: 120, duration: 310, easing: 'ease-out', fill: 'backwards',
  })
  const offset = (from, to) => `translate(${from.x - to.x}px, ${from.y - to.y}px)`
  if (photo && fromPhoto?.width && image.src === photo.src) {
    // Resize the crop, keeping object-fit: cover even for the tall opening card.
    photo.animate([
      { transform: offset(fromPhoto, toPhoto), width: fromPhoto.width + 'px',
        height: fromPhoto.height + 'px', borderRadius: radius },
      { transform: 'translate(0, 0)', width: toPhoto.width + 'px',
        height: toPhoto.height + 'px', borderRadius: '22px' },
    ], move)
  } else if (photo) fade(photo)
  if (fromTitle?.width) {
    const scale = font / parseFloat(getComputedStyle(title).fontSize)
    title.animate([
      { transform: offset(fromTitle, toTitle) + ' scale(' + scale + ')' },
      { transform: 'translate(0, 0) scale(1)' },
    ], move)
    // Keep the address below the title throughout its travel from a tall card.
    const shift = Math.max(0, fromTitle.y - toTitle.y)
    page.querySelector('.pick-details').animate([
      { transform: 'translateY(' + shift + 'px)' }, { transform: 'translateY(0)' },
    ], move)
  } else fade(title)
  for (const element of page.querySelectorAll('.top, .foot, .pick-details')) fade(element)
}
