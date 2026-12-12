const mile = 1609.344
const center = ({ lat, lon }) => [lat, lon]
const initial = { lat: 40.717, lon: -74.007, radius: 0.5 }
const areaLabel = ({ area, zone }) =>
  zone ? `${area || 'Pinned area'} · ${zone.radius.toFixed(2)} mi radius` : area
function distance(zone, place) {
  if (!zone || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) return null
  const rad = Math.PI / 180
  const h =
    Math.sin(((zone.lat - place.lat) * rad) / 2) ** 2 +
    Math.cos(zone.lat * rad) *
      Math.cos(place.lat * rad) *
      Math.sin(((zone.lon - place.lon) * rad) / 2) ** 2
  return (2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))) / mile
}
function nearby(places, zone) {
  if (!zone) return places
  return places
    .filter((p) => (distance(zone, p) ?? Infinity) <= zone.radius)
    .sort((a, b) => distance(zone, a) - distance(zone, b))
}
function searchForm(form, choose, signal) {
  const input = form.elements.q
  const results = form.querySelector('.area-results')
  let request
  function clear() {
    request?.abort()
    request = null
    results.replaceChildren()
  }
  signal.addEventListener('abort', clear)
  input.addEventListener('input', clear)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const q = input.value.trim()
    if (!q) return
    input.blur()
    clear()
    const controller = (request = new AbortController())
    const timer = setTimeout(() => controller.abort(), 9000)
    results.textContent = 'Finding places…'
    try {
      const response = await fetch('/api', {
        signal: controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'locations', q }),
      })
      if (!response.ok) throw Error()
      const { features } = await response.json()
      if (request !== controller) return
      results.replaceChildren()
      for (const item of features) {
        const [lon, lat] = item.geometry.coordinates
        const { name, street, housenumber, city, state, country } = item.properties
        const title = name || [housenumber, street].filter(Boolean).join(' ') || city
        if (
          !title ||
          !Number.isFinite(lat) ||
          Math.abs(lat) > 85 ||
          !Number.isFinite(lon) ||
          Math.abs(lon) > 180
        )
          continue
        const option = document.createElement('button')
        option.type = 'button'
        option.textContent = [...new Set([title, city, state, country].filter(Boolean))].join(', ')
        option.addEventListener('click', () => {
          clear()
          input.value = ''
          choose([lat, lon], title.slice(0, 60))
        })
        results.append(option)
      }
      if (!results.childElementCount)
        results.textContent = 'No matches. Try a city or move the map.'
    } catch {
      if (request === controller)
        results.textContent = 'Search unavailable. Move the map or type a location without a pin.'
    } finally {
      clearTimeout(timer)
    }
  })
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clear()
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!form.contains(e.target)) clear()
    },
    { signal },
  )
}

function mountArea(root, plan) {
  const lifetime = new AbortController()
  const signal = lifetime.signal
  let map, resize, read
  const note = root.querySelector('.map-note')
  const save = root.querySelector('[data-a=usearea]')
  async function start() {
    await import('./leaflet.js')
    if (signal.aborted) return
    const L = window.L
    const el = root.querySelector('.area-map')
    const zone = plan.zone || initial
    let label = plan.zone ? plan.area : ''
    let radius = zone.radius
    map = L.map(el, {
      zoomSnap: 0.25,
      minZoom: 3,
      maxZoom: 19,
      zoomAnimation: false,
      fadeAnimation: false,
      scrollWheelZoom: !!save,
      doubleClickZoom: !save,
      maxBounds: [
        [-85, -180],
        [85, 180],
      ],
      maxBoundsViscosity: 1,
    })
    map.attributionControl.setPrefix(false)
    map.zoomControl.setPosition('bottomleft')
    const hint = save ? 'Drag the map or tap to move the pin' : ''
    note.textContent = hint
    const ring = L.circle(center(zone), {
      radius: radius * mile,
      color: '#bf233b',
      weight: 2,
      fillOpacity: 0.13,
      interactive: false,
    }).addTo(map)
    const dot = L.circleMarker(center(zone), {
      radius: 7,
      color: 'white',
      weight: 3,
      fillColor: '#bf233b',
      fillOpacity: 1,
      interactive: false,
    }).addTo(map)
    function fit() {
      map.fitBounds(ring.getBounds(), { padding: [46, 46], animate: false })
    }
    map.setView(center(zone), 13)
    fit()
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      referrerPolicy: 'origin',
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    })
    tiles
      .on('load', () => {
        note.textContent = el.querySelector('img.leaflet-tile-loaded')
          ? hint
          : 'Map unavailable. Check your connection.'
      })
      .addTo(map)
    resize = new ResizeObserver(() => map.invalidateSize({ pan: true, animate: false }))
    resize.observe(el)
    if (!save) {
      plan.places.forEach((p, i) => {
        if (distance(zone, p) === null) return
        const marker = document.createElement('button')
        marker.type = 'button'
        marker.dataset.a = 'detail:' + p.id
        marker.setAttribute('aria-label', p.name)
        marker.textContent = i + 1
        L.marker(center(p), {
          keyboard: false,
          icon: L.divIcon({ html: marker, iconSize: [36, 36], className: 'area-marker' }),
        }).addTo(map)
      })
      return
    }
    const range = root.querySelector('#range')
    const value = root.querySelector('output')
    const pin = root.querySelector('.pin-title')
    function update() {
      const c = map.getCenter()
      ring.setLatLng(c)
      dot.setLatLng(c)
      pin.textContent = label || `${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}`
    }
    map.on('move', update)
    map.on('click', (e) => map.panTo(e.latlng, { animate: false }))
    let origin = map.getCenter()
    map.on('moveend', () => {
      if (map.getCenter().distanceTo(origin) > Math.max(350, radius * mile)) {
        label = ''
        update()
      }
    })
    searchForm(
      root.querySelector('#area-search'),
      (point, title) => {
        map.setView(point, map.getZoom(), { animate: false })
        origin = map.getCenter()
        label = title
        update()
        fit()
      },
      signal,
    )
    function change() {
      radius = range.valueAsNumber
      ring.setRadius(radius * mile)
      const miles = radius.toFixed(2)
      value.textContent = `${miles} mi`
      range.setAttribute('aria-valuetext', `${miles} miles`)
      const progress = (radius - range.min) / (range.max - range.min)
      range.style.setProperty('--progress', `${100 * progress}%`)
    }
    // Keep the map still while dragging. Reframe only after the thumb settles.
    function frameCircle() {
      const bounds = ring.getBounds()
      const diameter =
        map.latLngToLayerPoint(bounds.getNorthEast()).x -
        map.latLngToLayerPoint(bounds.getSouthWest()).x
      const size = map.getSize()
      if (diameter > Math.min(size.x, size.y) - 24 || diameter < Math.min(size.x, size.y) * 0.28)
        fit()
    }
    range.addEventListener('input', change)
    range.addEventListener('change', frameCircle)
    update()
    change()
    read = () => {
      const c = map.getCenter()
      return {
        area: label || 'Pinned area',
        zone: { lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6), radius },
      }
    }
    save.disabled = false
  }
  start().catch(() => {
    note.textContent = 'Map unavailable. Go back and type a location.'
  })
  return {
    selection: () => read(),
    destroy() {
      lifetime.abort()
      resize?.disconnect()
      map?.remove()
    },
  }
}

export { areaLabel, nearby, distance, mountArea }
