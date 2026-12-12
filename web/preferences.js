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

export function openPreference(trigger, icon) {
  const input = trigger.previousElementSibling
  const multi = input.name === 'diet'
  const empty = multi ? 'Optional' : 'Any cuisine'
  const title = multi ? 'Dietary needs' : 'Favorite cuisine'
  const saved = multi
    ? input.value
        .split(/,\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [input.value]
  const defaults = multi ? needs : cuisines
  const values = new Set(
    saved.map((s) => defaults.find((item) => normalize(item) === normalize(s)) || s),
  )
  const options = new Set(defaults)
  for (const value of values) if (value) options.add(value)
  const dialog = document.createElement('dialog')
  dialog.className = 'pref-menu'
  dialog.setAttribute('aria-labelledby', 'pref-title')
  dialog.innerHTML = `
    <div class="between"><strong id=pref-title>${title}</strong>
      <button type=button class=close-pref aria-label="Cancel">${icon('X', 18)}</button></div>
    <input type=search aria-label="Search ${multi ? 'dietary needs' : 'cuisines'}" placeholder="Search ${multi ? 'dietary needs' : 'cuisines'}" autocomplete=off autofocus>
    <div class=pref-list></div>
    ${
      multi
        ? `<button type=button class=other-pref>Other ${icon('Plus', 17)}</button>
      <form hidden><input placeholder="Enter an allergen" aria-label="Custom allergen" maxlength=80 required>
      <button class=link>Add</button></form>
      <div role=alert></div>
      <div class=between><button class=link type=button>Clear all</button>
        <button type=button class=done-pref>Done</button></div>`
        : ''
    }`
  document.body.append(dialog)
  const find = (selector) => dialog.querySelector(selector)
  const search = find('input[type=search]'),
    list = find('.pref-list')
  const form = find('form'),
    other = find('.other-pref')
  const save = (value) => {
    input.value = value
    input.dispatchEvent(new Event("change", { bubbles: true }))
    trigger.querySelector('span').textContent = value || empty
    trigger.classList.toggle('empty', !value)
    dialog.close()
  }
  function add(value) {
    if ([...values, value].join(', ').length > 500) {
      find('[role=alert]').textContent = 'Keep dietary needs within 500 characters.'
      return false
    }
    values.add(value)
    return true
  }
  function render() {
    const query = normalize(search.value)
    const matches = [...options]
      .sort((a, b) => a.localeCompare(b, 'en'))
      .filter((s) => normalize(s + ' ' + (aliases[s] || '')).includes(query))
    if (!multi && normalize(empty).includes(query)) matches.unshift('')
    list.replaceChildren()
    if (!matches.length)
      list.textContent = multi ? 'No matches. Add yours below.' : 'No cuisines found.'
    for (const value of matches) {
      const row = document.createElement('button')
      row.type = 'button'
      row.textContent = value || empty
      row.setAttribute('aria-label', value || empty)
      row.setAttribute('aria-pressed', values.has(value))
      row.onclick = () => {
        if (!multi) return save(value)
        find('[role=alert]').textContent = ''
        if (!values.delete(value)) add(value)
        row.setAttribute('aria-pressed', values.has(value))
        count()
      }
      list.append(row)
    }
    list.scrollTop = 0
    if (multi) count()
  }
  function count() {
    find('.done-pref').textContent = values.size ? 'Done (' + values.size + ')' : 'Done'
  }
  if (multi) {
    const custom = form.querySelector('input')
    const hideCustom = () => {
      form.hidden = true
      other.hidden = false
      custom.value = ''
      custom.setCustomValidity('')
    }
    function commitCustom() {
      const value = custom.value.trim()
      const existing = [...options].find((s) => normalize(s) === normalize(value))
      custom.setCustomValidity(
        !value ? 'Enter an allergen.' : value.includes(',') ? 'Add one allergen at a time.' : '',
      )
      if (!custom.reportValidity()) return false
      if (!values.has(existing) && !add(existing || value)) return false
      options.add(existing || value)
      hideCustom()
      search.value = ''
      render()
      const row = [...list.children].find((el) => el.textContent === (existing || value))
      row?.scrollIntoView({ block: 'nearest' })
      return true
    }
    other.onclick = () => {
      other.hidden = true
      form.hidden = false
      custom.value = search.value.trim().slice(0, 80)
      custom.focus()
    }
    custom.oninput = () => custom.setCustomValidity('')
    form.onsubmit = (event) => {
      event.preventDefault()
      if (commitCustom()) search.focus({ preventScroll: true })
    }
    find('.between .link').onclick = () => {
      values.clear()
      hideCustom()
      find('[role=alert]').textContent = search.value = ''
      render()
    }
    find('.done-pref').onclick = () => {
      if (form.hidden || !custom.value.trim() || commitCustom()) save([...values].join(', '))
    }
  }
  search.oninput = render
  dialog.onkeydown = (event) => {
    if (event.isComposing) return
    const first = list.firstElementChild || other
    if (event.target === search && event.key === 'Enter') {
      event.preventDefault()
      first?.click()
    }
    if (event.target !== search && !list.contains(event.target)) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next =
        event.key === 'ArrowDown'
          ? event.target === search
            ? first
            : event.target.nextElementSibling
          : event.target.previousElementSibling
      ;(next || search).focus()
    }
  }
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
    const height = Math.min(h - 24, multi ? 468 : 408)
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
