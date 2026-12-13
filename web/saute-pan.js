export const sautePan = `<svg class="saute-pan" viewBox="0 0 104 84" role="img" aria-label="Finding restaurants">
  <ellipse cx="43" cy="75" rx="25" ry="2.5" fill="currentColor" opacity=".12"/>
  <g class="saute-food">
    <g class="saute-tomato">
      <circle cx="28" cy="36" r="6" fill="currentColor"/>
      <path d="M25 35q0-2 2-2" fill="none" stroke="white" stroke-linecap="round" stroke-width="1.6"/>
    </g>
    <path class="saute-leaf" fill="currentColor" d="M39 26Q37 14 53 13Q54 28 42 27l7-10Z"/>
    <path class="saute-slice" d="M48 40q7 4 12-4" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
  </g>
  <g class="saute-skillet" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
    <path fill="white" d="M62 53l29-13c4-2 7 4 2 6L63 57Z"/>
    <path fill="currentColor" d="M13 50h56l-5 10q-3 6-10 6H29q-8 0-11-6Z"/>
    <path d="M21 54h40" stroke="white" stroke-width="2" stroke-linecap="round"/>
  </g>
</svg>`

// Match the food's apex and the return to rest in @keyframes pan-toss.
// Read the live CSS clock so adding a card never restarts the skillet.
export function nextToss(status) {
  const pan = status.querySelector('.saute-pan')
  if (!pan || pan.getBoundingClientRect().bottom > innerHeight) return
  const animation = pan.querySelector('.saute-food').getAnimations().find(a => a.animationName === 'pan-toss')
  if (!animation || animation.currentTime == null) return
  const { delay, duration } = animation.effect.getTiming()
  const first = delay + duration * .4
  const cycle = Math.max(0, Math.ceil((animation.currentTime - first) / duration))
  return { pan, animation, peak: first + cycle * duration, duration: duration * (.74 - .4) }
}

export function liftFeed(list, status, row, top, toss) {
  // Measure the actual addition, including any section heading or wrapped
  // caption. Scroll once, then reveal the moving list above the stationary pan.
  // Don't measure the intrinsic placeholder of a buffered card.
  row.style.contentVisibility = 'visible'
  const height = status.getBoundingClientRect().top - top
  window.scrollBy(0, Math.round(height))
  row.style.removeProperty('content-visibility')
  const timing = { duration: toss.duration, easing: 'cubic-bezier(.22,.64,.32,1)' }
  const start = document.timeline.currentTime - (toss.animation.currentTime - toss.peak)
  const lift = list.animate([
    { transform: 'translateY(' + height + 'px)', clipPath: 'inset(0 0 ' + height + 'px 0)' },
    { transform: 'translateY(0)', clipPath: 'inset(0)' },
  ], timing)
  lift.startTime = start
  for (const el of [row.previousElementSibling, row]) {
    if (el === row || el?.matches('.nearby-label')) el.animate({ opacity: [0, 1] }, timing).startTime = start
  }
  return lift
}
