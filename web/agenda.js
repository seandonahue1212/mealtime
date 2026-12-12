// The socket carries no guest or meal data. Re-read only the current user's
// agenda when it changes, when returning to the app, or after a missed event.
export function agendaWatch(enabled, update) {
  let socket, retry, pending, again = false, last = 0
  function refresh() {
    if (document.hidden || !enabled()) return
    if (pending) { again = true; return }
    last = Date.now()
    pending = update().catch(() => {}).finally(() => {
      pending = null
      if (again) { again = false; refresh() }
    })
  }
  function sync() {
    if (!enabled() || document.hidden) {
      clearTimeout(retry)
      if (socket) {
        socket.onclose = null
        socket.close()
        socket = null
      }
      return
    }
    if (Date.now() - last > 9000) refresh()
    if (socket) return
    const s = socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/live')
    s.onopen = () => s.send(JSON.stringify({agenda:true}))
    s.onmessage = () => { if (s === socket) refresh() }
    s.onclose = () => {
      socket = null
      clearTimeout(retry)
      retry = setTimeout(sync, 5000)
    }
  }
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pageshow', sync)
  window.addEventListener('online', refresh)
  setInterval(() => { if (Date.now() - last > 9000) refresh() }, 5000)
  return sync
}
