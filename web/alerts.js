const supported = () =>
  globalThis.isSecureContext &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window
export function canAlert() {
  return supported() && !window.webkit?.messageHandlers?.share
}
let ready
export function prepareAlerts(api) {
  if (canAlert())
    ready ??= Promise.all([
      navigator.serviceWorker.register('/dinner-worker.js').then(() => navigator.serviceWorker.ready),
      api('pushKey').then((r) => r.publicKey),
    ]).catch(() => {
      ready = null
      return null
    })
}
export async function setAlerts(api, enable) {
  if (!enable) {
    await api('pushSubscribe', { subscription: null })
    const registration = await navigator.serviceWorker.getRegistration()
    await (await registration?.pushManager.getSubscription())?.unsubscribe()
    return
  }
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted')
    throw Error('Allow notifications in your browser settings to get dinner updates.')
  prepareAlerts(api)
  const state = await ready
  if (!state) throw Error('Notifications are unavailable. Try again.')
  const [registration, key] = state
  const current = await registration.pushManager.getSubscription()
  const subscription =
    current ||
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  await api('pushSubscribe', { subscription: subscription.toJSON() })
}
