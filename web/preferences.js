import { allergens, bookingDiet } from './allergens.js'

// The NYC restaurant directory uses some combined labels. Keep search terms
// separate from the value saved on the profile or reply.
const cuisines = [
  'African',
  'American',
  'Asian Fusion',
  'Caribbean',
  'Chinese',
  'Eastern European',
  'French',
  'Greek',
  'Indian',
  'Irish',
  'Italian',
  'Japanese',
  'Jewish',
  'Korean',
  'Latin American',
  'Mediterranean',
  'Mexican',
  'Middle Eastern',
  'New American',
  'Peruvian',
  'Pizza',
  'Seafood',
  'Southeast Asian',
  'Spanish',
  'Steakhouse',
  'Tex-Mex',
  'Thai',
  'Turkish',
  'Vietnamese',
]
const needs = [
  'Dairy-free',
  'Egg allergy',
  'Fish allergy',
  'Gluten-free',
  'Halal',
  'Kosher',
  'Milk allergy',
  'Peanut allergy',
  'Pescatarian',
  'Sesame allergy',
  'Shellfish allergy',
  'Soy allergy',
  'Tree nut allergy',
  'Vegan',
  'Vegetarian',
  'Wheat allergy',
]
const aliases = {
  Italian: 'pasta tuscan',
  Japanese: 'sushi',
  Mexican: 'tacos',
  Vietnamese: 'pho',
  'Dairy-free': 'lactose milk',
  'Milk allergy': 'dairy',
  'Egg allergy': 'eggs',
  'Tree nut allergy': 'nuts almonds pecans walnuts cashews pistachios hazelnuts',
  'Peanut allergy': 'peanuts',
  'Soy allergy': 'soybeans soya',
  'Shellfish allergy': 'crustaceans shrimp crab lobster',
  'Gluten-free': 'celiac',
}
const normalize = (s) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[-\s]+/g, ' ')

function updateValue(trigger, value, empty) {
  const input = trigger.previousElementSibling
  if (input.value === value) return
  input.value = value
  trigger.querySelector('span').textContent = value || empty
  trigger.classList.toggle('empty', !value)
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function searchableList(panel, options, values, select, empty = '') {
  const search = panel.querySelector('input[type=search]')
  const list = panel.querySelector('.pref-list')
  function render() {
    const query = normalize(search.value)
    const matches = [...options]
      .sort((a, b) => a.localeCompare(b, 'en'))
      .filter((s) => normalize(s + ' ' + (aliases[s] || '')).includes(query))
    if (empty && normalize(empty).includes(query)) matches.unshift('')
    list.replaceChildren()
    if (!matches.length)
      list.textContent = empty ? 'No cuisines found.' : 'No matches. Choose Other to add an allergen.'
    for (const value of matches) {
      const row = document.createElement('button')
      row.type = 'button'
      row.textContent = value || empty
      row.setAttribute('aria-label', value || empty)
      row.setAttribute('aria-pressed', values.has(value))
      row.onclick = () => {
        select(value)
        row.setAttribute('aria-pressed', values.has(value))
      }
      list.append(row)
    }
    list.scrollTop = 0
  }
  search.oninput = render
  panel.addEventListener('keydown', (event) => {
    if (event.isComposing || (event.target !== search && !list.contains(event.target))) return
    const first = list.firstElementChild || panel.querySelector('.other-pref')
    if (event.target === search && event.key === 'Enter') {
      event.preventDefault()
      first?.click()
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = event.key === 'ArrowDown'
        ? event.target === search ? first : event.target.nextElementSibling
        : event.target.previousElementSibling
      ;(next || search).focus()
    }
  })
  return render
}

function closeDiet(field, restoreFocus = false) {
  const trigger = field.querySelector('.pref-trigger')
  trigger.setAttribute('aria-expanded', 'false')
  trigger.removeAttribute('aria-controls')
  field.querySelector('.diet-dropdown').remove()
  if (restoreFocus) trigger.focus({ preventScroll: true })
}

// Close after a tap has landed, so collapsing the list can't move its target.
function closeOutside(event) {
  const field = document.querySelector('main .diet-dropdown')?.parentElement
  if (field && !field.contains(event.target)) closeDiet(field)
}
document.addEventListener('click', closeOutside, true)
document.addEventListener('keyup', event => {
  if (event.key === 'Tab') closeOutside(event)
})

function openDiet(trigger, icon) {
  const field = trigger.closest('.diet-field')
  if (field.querySelector('.diet-dropdown')) return closeDiet(field, true)
  const booking = field.querySelector('[name=bookingDiet]')
  const saved = trigger.previousElementSibling.value.split(',').map(s => s.trim()).filter(Boolean)
  const values = new Set(saved.map(s => needs.find(item => normalize(item) === normalize(s)) || s))
  const options = new Set([...needs, ...values])
  const panel = document.createElement('div')
  panel.className = 'diet-dropdown'
  panel.id = 'diet-options'
  panel.setAttribute('role', 'group')
  panel.setAttribute('aria-label', 'Dietary needs')
  panel.innerHTML = `
    <div class="row diet-search">${icon('Search', 18)}
      <input type=search aria-label="Search dietary needs" placeholder="Search dietary needs" autocomplete=off enterkeyhint=search>
    </div>
    <div class=custom-allergen hidden>
      <input placeholder="Enter an allergen" aria-label="Custom allergen" maxlength=80 autocomplete=off enterkeyhint=done>
      <button type=button class=link>Add</button>
      <button type=button class=close-custom aria-label="Cancel custom allergen">${icon('X', 17)}</button>
    </div>
    <div role=alert></div>
    <div class=sm>New allergies go in the host’s booking note.</div>
    <div class=pref-list></div>
    <div class="between diet-actions">
      <button type=button class="link other-pref">${icon('Plus', 16)}Other</button>
      <button type=button class="link clear-pref">Clear all</button>
      <button type=button class=done-pref>Done</button>
    </div>`
  field.append(panel)
  trigger.setAttribute('aria-controls', panel.id)
  trigger.setAttribute('aria-expanded', 'true')
  const find = selector => panel.querySelector(selector)
  const search = find('input[type=search]'), other = find('.other-pref')
  const customRow = find('.custom-allergen'), custom = customRow.querySelector('input')
  const error = find('[role=alert]'), clear = find('.clear-pref'), done = find('.done-pref')

  function sync() {
    const value = [...values].join(', ')
    booking.value = bookingDiet(value, booking.value)
    updateValue(trigger, value, 'Optional')
    clear.disabled = !values.size
    done.textContent = values.size ? 'Done (' + values.size + ')' : 'Done'
  }
  function add(value) {
    if ([...values, value].join(', ').length > 500) {
      error.textContent = 'Keep dietary needs within 500 characters.'
      return false
    }
    values.add(value)
    booking.value = [...allergens(booking.value), ...allergens(value)].join(', ')
    return true
  }
  const render = searchableList(panel, options, values, value => {
    error.textContent = ''
    if (!values.delete(value)) add(value)
    sync()
  })
  function hideCustom() {
    customRow.hidden = true
    search.parentElement.hidden = false
    other.hidden = false
    error.textContent = custom.value = ''
  }
  function commitCustom() {
    const value = custom.value.trim()
    if (!value || value.includes(',')) {
      error.textContent = value ? 'Add one allergen at a time.' : 'Enter an allergen.'
      custom.focus()
      return false
    }
    const existing = [...options].find(item => normalize(item) === normalize(value))
    if (!values.has(existing) && !add(existing || value)) return false
    options.add(existing || value)
    hideCustom()
    search.value = ''
    sync()
    render()
    const list = find('.pref-list')
    const row = [...list.children].find(el => el.textContent === (existing || value))
    if (row) list.scrollTop = row.offsetTop - list.offsetTop
    return true
  }
  other.onclick = () => {
    other.hidden = true
    customRow.hidden = false
    custom.value = search.value.trim().slice(0, 80)
    search.parentElement.hidden = true
    search.value = ''
    render()
    custom.focus()
  }
  custom.oninput = () => { error.textContent = '' }
  find('.close-custom').onclick = () => {
    hideCustom()
    other.focus()
  }
  const addButton = find('.custom-allergen .link')
  addButton.onclick = () => {
    if (commitCustom()) search.focus({preventScroll:true})
  }
  clear.onclick = () => {
    values.clear()
    hideCustom()
    search.value = ''
    sync()
    render()
    search.focus({preventScroll:true})
  }
  done.onclick = () => {
    if (customRow.hidden || !custom.value.trim() || commitCustom()) closeDiet(field, true)
  }
  panel.onkeydown = event => {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (customRow.hidden) closeDiet(field, true)
      else find('.close-custom').click()
    } else if (event.target === custom && event.key === 'Enter') {
      event.preventDefault()
      addButton.click()
    }
  }
  render()
  sync()
  // Leave the mobile keyboard closed for diners who just want to scroll.
  if (trigger.matches(':focus-visible') || matchMedia('(pointer: fine)').matches)
    search.focus({preventScroll:true})
  field.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

export function openPreference(trigger, icon) {
  const input = trigger.previousElementSibling
  if (input.name === 'diet') return openDiet(trigger, icon)
  const empty = 'Any cuisine'
  const current = cuisines.find(item => normalize(item) === normalize(input.value)) || input.value
  const options = new Set(cuisines)
  if (current) options.add(current)
  const dialog = document.createElement('dialog')
  dialog.className = 'pref-menu'
  dialog.setAttribute('aria-labelledby', 'pref-title')
  dialog.innerHTML = `
    <div class="between"><strong id=pref-title>Favorite cuisine</strong>
      <button type=button class=close-pref aria-label="Cancel">${icon('X', 18)}</button></div>
    <input type=search aria-label="Search cuisines" placeholder="Search cuisines" autocomplete=off autofocus>
    <div class=pref-list></div>`
  document.body.append(dialog)
  const find = (selector) => dialog.querySelector(selector)
  const render = searchableList(dialog, options, new Set([current]), value => {
    updateValue(trigger, value, empty)
    dialog.close()
  }, empty)
  function dismiss() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return dialog.close()
    if (dialog.inert) return
    dialog.inert = true
    const exit = dialog.animate([
      {opacity:1, transform:'none'},
      {opacity:0, transform:'translateY(12px)'},
    ], {duration:160, easing:'ease-out', fill:'forwards'})
    exit.onfinish = () => dialog.close()
  }
  find('.close-pref').onclick = dismiss
  dialog.oncancel = event => {
    event.preventDefault()
    dismiss()
  }
  dialog.onclick = (event) => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      dismiss()
  }
  const viewport = window.visualViewport
  function position() {
    const rect = trigger.getBoundingClientRect()
    const h = viewport?.height || innerHeight,
      y = viewport?.offsetTop || 0
    const width = Math.min(innerWidth - 24, Math.max(rect.width, 330))
    const height = Math.min(h - 24, 408)
    dialog.classList.toggle('compact', height < 340)
    const top =
      rect.bottom + 6 + height <= h + y - 12
        ? rect.bottom + 6
        : rect.top - 6 - height >= y + 12
          ? rect.top - 6 - height
          : y + (h - height) / 2
    Object.assign(dialog.style, {
      width: width + 'px',
      height: height + 'px',
      top: top + 'px',
      left: Math.max(12, Math.min(rect.left, innerWidth - width - 12)) + 'px',
    })
  }
  render()
  position()
  viewport?.addEventListener('resize', position)
  viewport?.addEventListener('scroll', position)
  trigger.setAttribute('aria-expanded', 'true')
  dialog.onclose = () => {
    viewport?.removeEventListener('resize', position)
    viewport?.removeEventListener('scroll', position)
    trigger.setAttribute('aria-expanded', 'false')
    dialog.remove()
  }
  dialog.showModal()
}
