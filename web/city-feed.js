// A typed match, a selection and a fast trip to Search share one stream.
// The server receives a public city ID only, never keystrokes or GPS.
const feeds = new Map()
export function listingPhoto(token) {
  if (/^\d+-\d+$/.test(token))
    return 'https://resizer.otstatic.com/v4/photos/' + token + '?width=960&height=720'
}
async function loadPhoto(place) {
  for (const token of place.photos) {
    const url = listingPhoto(token)
    if (!url) continue
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.src = url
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
  const response = await fetch('/city-restaurants?city=' + encodeURIComponent(cityId), {
    signal: AbortSignal.timeout(23000),
    credentials: 'omit',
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
  const listeners = new Set(),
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
  feed.ready = readListings(cityId, ({ place, menu }) => {
    warmMenu(place, menu)
    photos.push(
      loadPhoto(place).then((p) => {
        if (!p || feed.places.some((v) => v.picture === p.picture)) return
        feed.places.push(p)
        update()
      }),
    )
  })
    .catch(() => {
      feed.error = true
    })
    .then(async () => {
      await Promise.allSettled(photos)
      feed.loading = false
      feed.error ||= !feed.places.length && photos.length > 0
      feed.until = Date.now() + (feed.places.length ? 1800000 : 0)
      update()
      return feed.places
    })
  return feed
}
