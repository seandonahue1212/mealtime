// Only extract a code from the registered return for this sign-in. Never
// forward arbitrary clipboard contents, navigate to them or put them in history.
export function readBiltReturn(text, authorization) {
  const expected = new URL(authorization).searchParams
  const address = text.trim().replace(/^localhost:/, 'http://localhost:')
  if (address.length > 8192 || !address.startsWith(expected.get('redirect_uri') + '?') ||
      /[\s#]/.test(address)) return
  const params = new URL(address).searchParams
  if (params.getAll('state').length !== 1 || params.get('state') !== expected.get('state')) return
  if (params.has('error')) return {denied:true}
  const code = params.get('code')
  if (params.getAll('code').length !== 1 || !/^[A-Za-z0-9._~-]{1,2048}$/.test(code || '')) return
  return {state:params.get('state'), authorizationCode:code}
}

export async function biltLogin(api, linkout) {
  const {url} = await api('biltStart', {mid:''})
  const state = new URL(url).searchParams.get('state')
  const dialog = document.createElement('dialog')
  dialog.className = 'pref-menu bilt-login'
  dialog.setAttribute('aria-label', 'Connect Bilt')
  dialog.innerHTML = `<h2>Connect Bilt</h2>
    <div class=stack>
      <p class=copy>Find a table that fits your group’s schedule and review the details before booking.</p>
      ${linkout(url, 'Continue to Bilt', true)}
    </div>
    <div class=stack hidden>
      <p class=copy>After you approve access, copy the full address from the Bilt tab. Look for <strong>localhost</strong> in the address bar, even if the page can’t load.</p>
      <label>Return address<input type=text autocomplete=off autocapitalize=off spellcheck=false
        placeholder="Paste here to connect"></label>
      <p class=sm>Keep this address private. Only paste it here.</p>
      <button type=button class=btn><span class=btn-label>Paste and connect</span></button>
    </div>
    <p role=status aria-live=polite></p>
    <button type=button class=btn hidden><span class=btn-label>Try again</span></button>
    <button type=button class=link>Cancel</button>`
  const [intro, finish] = dialog.querySelectorAll('.stack')
  const input = dialog.querySelector('input')
  const paste = dialog.querySelector('button.btn')
  const retry = dialog.querySelector('button.btn[hidden]')
  const cancel = dialog.querySelector('.link')
  const status = dialog.querySelector('[role=status]')
  const link = dialog.querySelector('a')
  let connected, busy = false
  const done = new Promise(resolve => { dialog.onclose = resolve })
  function complete(next) {
    if (!dialog.open || !next.connected || next.until <= Date.now()) return
    connected = next
    dialog.close()
  }
  function restart(message) {
    dialog.querySelector('h2').textContent = 'Sign in again'
    intro.hidden = finish.hidden = true
    status.textContent = message
    retry.hidden = false
    retry.onclick = () => dialog.close('retry')
  }
  async function submit(text) {
    if (!dialog.open || busy) return
    const result = readBiltReturn(text, url)
    if (!result) {
      status.textContent = 'Copy the entire address from the last page of this sign-in.'
      return
    }
    if (result.denied) return restart('Bilt access wasn’t approved.')
    busy = input.disabled = paste.disabled = cancel.disabled = true
    status.textContent = 'Connecting to Bilt…'
    try {
      complete(await api('biltFinish', result))
    } catch {
      // The optional local callback or a previous request may have finished first.
      const next = await api('biltState').catch(() => null)
      if (next?.connected) complete(next)
      else restart('Bilt couldn’t finish sign-in. Please try again.')
    } finally {
      busy = input.disabled = paste.disabled = cancel.disabled = false
    }
  }
  input.oninput = () => {
    const text = input.value
    input.value = ''
    if (text) void submit(text)
  }
  paste.hidden = !navigator.clipboard?.readText
  paste.onclick = async () => {
    try { await submit(await navigator.clipboard.readText()) }
    catch {
      status.textContent = 'Paste the address directly into the field above.'
      input.focus()
    }
  }
  cancel.onclick = () => dialog.close()
  dialog.oncancel = event => { if (busy) event.preventDefault() }
  // A companion can still redirect to Mealtime in the other tab. Check only
  // this browser session, never another device's connection.
  const events = new AbortController()
  function checkReturn() {
    if (!document.hidden && !busy && !finish.hidden) api('biltState').then(complete).catch(() => {})
  }
  link.onclick = () => {
    dialog.querySelector('h2').textContent = 'Finish connecting'
    intro.hidden = true
    finish.hidden = false
    window.addEventListener('focus', checkReturn, {signal:events.signal})
    window.addEventListener('storage', event => {
      if (event.key === 'biltConnected') checkReturn()
    }, {signal:events.signal})
    document.addEventListener('visibilitychange', checkReturn, {signal:events.signal})
  }
  document.body.append(dialog)
  dialog.showModal()
  const timer = setTimeout(() => {
    if (!busy) restart('This sign-in expired.')
  }, 600000)
  await done
  clearTimeout(timer)
  events.abort()
  dialog.remove()
  if (!connected) {
    if (dialog.returnValue === 'retry') return biltLogin(api, linkout)
    await api('biltCancel', {state}).catch(() => {})
  }
  return connected
}
