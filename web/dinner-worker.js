self.addEventListener('push', (event) => {
  const { mid, question } = event.data.json()
  if (!/^[a-f0-9]{40}$/.test(mid)) return
  event.waitUntil(
    self.registration.showNotification('Mealtime', {
      body: question ? 'A private time question is waiting.' : 'Your dinner plan has an update.',
      icon: '/icon.png',
      tag: 'dinner-' + mid,
      data: { mid, question },
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  const { mid, question } = event.notification.data
  event.notification.close()
  if (/^[a-f0-9]{40}$/.test(mid))
    event.waitUntil(clients.openWindow('/#meal/' + mid + (question ? '/question' : '')))
})
