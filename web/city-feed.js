// A typed match, a selection and a fast trip to Search share one stream.
// The server receives a public city ID only, never keystrokes or GPS.
const feeds = new Map()
export function listingPhoto(token) {
  if (/^\d+-\d+$/.test(token))
    return 'https://resizer.otstatic.com/v4/photos/' + token + '?width=960&height=720'
}
function requestPhoto(token, priority) {
  const url = listingPhoto(token)
  if (!url) return
  const img = new Image()
  img.referrerPolicy = 'no-referrer'
  img.fetchPriority = priority
  img.src = url
  return img
}
async function loadPhoto(place, previews, priority) {
  for (const token of place.photos) {
    const img = previews.get(token) || requestPhoto(token, priority)
    if (!img) continue
    let timer
    try {
      await Promise.race([
        img.decode(),
        new Promise((_, reject) => {
          timer = setTimeout(reject, 6000)
        }),
      ])
      if (img.naturalWidth >= 300 && img.naturalHeight >= 180) return { ...place, picture: token }
    } catch {
      /* Try the next photo from this branch. */
    } finally {
      clearTimeout(timer)
    }
  }
}
async function readListings(cityId, receive) {
  const response = await fetch('/city-restaurants?city=' + encodeURIComponent(cityId) + '&preview=1', {
    signal: AbortSignal.timeout(23000),
    credentials: 'omit',
    priority: 'high',
  })
  if (!response.ok) throw Error()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) throw Error('Incomplete city search')
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      const entry = JSON.parse(line)
      if (entry.done) return
      if (entry.error) throw Error()
      receive(entry)
    }
  }
}
export function cityFeed(cityId, warmMenu) {
  const cached = feeds.get(cityId)
  if (cached && cached.until > Date.now()) return cached
  // Open the photo connection while String is finding branches.
  if (!document.querySelector('link[rel=preconnect][href="https://resizer.otstatic.com"]')) {
    const link = document.createElement('link')
    link.rel = 'preconnect'
    link.href = 'https://resizer.otstatic.com'
    document.head.append(link)
  }
  const listeners = new Set(),
    previews = new Map(),
    photos = []
  const feed = {
    places: [],
    loading: true,
    until: Infinity,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  if (feeds.size >= 10) feeds.delete(feeds.keys().next().value)
  feeds.set(cityId, feed)
  const update = () => listeners.forEach((fn) => fn())
  feed.ready = readListings(cityId, ({ place, menu, photo }) => {
    if (photo) {
      previews.set(photo, requestPhoto(photo, 'high'))
      return
    }
    photos.push(
      loadPhoto(place, previews, photos.length < 2 ? 'high' : 'auto').then((p) => {
        if (!p || feed.places.some((v) => v.picture === p.picture)) return
        feed.places.push(p)
        update()
      }),
    )
    warmMenu(place, menu)
  })
    .catch(() => {
      feed.error = true
    })
    .then(async () => {
      await Promise.allSettled(photos)
      previews.clear()
      feed.loading = false
      feed.error ||= !feed.places.length && photos.length > 0
      feed.until = Date.now() + (feed.places.length ? 1800000 : 0)
      update()
      return feed.places
    })
  return feed
}
