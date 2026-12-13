import { streetStyle, installSymbols } from './map-style.js'
const mile = 1609.344
const center = ({ lat, lon }) => [lon, lat]
export const defaultRadius = 0.15
const initial = { lat: 40.717, lon: -74.007, radius: defaultRadius }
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
  return clear
}

// The projected world is 512 pixels wide at zoom 0. Using the same spherical
// radius as distance() keeps the map and the restaurant filter in agreement.
function radiusAtZoomZero(lat, pixels) {
  return (2 * Math.PI * 6371000 * Math.cos((lat * Math.PI) / 180) * pixels) / (512 * mile)
}
function diameter(el) {
  return Math.min(el.clientWidth * 0.75, el.clientHeight - 56)
}

function setupPicker(root, map, zone, name, signal) {
  const el = map.getContainer()
  const range = root.querySelector('#range')
  const value = root.querySelector('output')
  const pin = root.querySelector('.pin-title')
  const ring = document.createElement('div')
  ring.className = 'area-ring'
  ring.setAttribute('aria-hidden', 'true')
  // Keep the fixed ring completely outside the moving, clipped WebGL canvas.
  el.after(ring)
  // Keep the pin out of MapLibre’s collision layout. Soften only the pin
  // when a restaurant label would otherwise be obscured by it.
  map.on('render', () => {
    if (!map.getLayer('restaurants')) return
    const point = [el.clientWidth / 2, el.clientHeight / 2]
    const features = map.queryRenderedFeatures(point, { layers: ['restaurants'] })
    ring.classList.toggle(
      'over-name',
      features.some((f) => {
        const anchor = map.project(f.geometry.coordinates)
        return anchor.y < point[1] - 5
      }),
    )
  })
  const min = Number(range.min),
    max = Number(range.max)
  let radius = zone.radius,
    label = name,
    origin = map.getCenter(),
    scale,
    latitude,
    positioning = false
  function display() {
    const miles = radius.toFixed(2)
    value.textContent = `${miles} mi`
    range.setAttribute('aria-valuetext', `${miles} miles`)
    range.style.setProperty('--progress', `${(100 * (radius - min)) / (max - min)}%`)
  }
  function showCenter() {
    const c = map.getCenter()
    pin.textContent = label || 'Drag the map or tap to move the pin'
    pin.title = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`
  }
  function frame(point = map.getCenter()) {
    const size = diameter(el)
    ring.style.width = `${size}px`
    latitude = point.lat
    scale = radiusAtZoomZero(latitude, size / 2)
    positioning = true
    try {
      map.setMaxZoom(Math.log2(scale / min))
      map.setMinZoom(Math.log2(scale / max))
      map.jumpTo({ center: point, zoom: Math.log2(scale / radius) })
    } finally {
      positioning = false
    }
    showCenter()
  }
  frame()
  display()
  map.on('move', showCenter)
  map.on('click', (e) => map.jumpTo({ center: e.lngLat }))
  map.on('moveend', () => {
    if (positioning) return
    const c = map.getCenter()
    if (c.distanceTo(origin) > Math.max(350, radius * mile)) {
      label = ''
      showCenter()
    }
    if (Math.abs(c.lat - latitude) > 1e-6) frame(c)
  })
  map.on('zoom', () => {
    if (positioning) return
    radius = Math.max(min, Math.min(max, scale / 2 ** map.getZoom()))
    range.value = String(radius)
    display()
  })
  map.on('resize', () => frame())
  range.addEventListener(
    'input',
    () => {
      radius = range.valueAsNumber
      display()
      positioning = true
      try {
        map.jumpTo({ zoom: Math.log2(scale / radius) })
      } finally {
        positioning = false
      }
    },
    { signal },
  )
  searchForm(
    root.querySelector('#area-search'),
    ([lat, lng], title) => {
      label = title
      frame({ lat, lng })
      origin = map.getCenter()
    },
    signal,
  )
  return () => {
    const c = map.getCenter()
    return {
      area: label || 'Pinned area',
      zone: { lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6), radius },
    }
  }
}
function showSharedArea(gl, map, plan) {
  const zone = plan.zone
  if (zone) {
    const ring = document.createElement('div')
    ring.className = 'area-ring shared-ring'
    const scale = radiusAtZoomZero(zone.lat, 1)
    function adjust() {
      ring.style.width = `${(2 * zone.radius * 2 ** map.getZoom()) / scale}px`
    }
    adjust()
    map.on('zoom', adjust)
    new gl.Marker({ element: ring, subpixelPositioning: true }).setLngLat(center(zone)).addTo(map)
  }
  const bounds = new gl.LngLatBounds()
  plan.places.forEach((p, i) => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return
    bounds.extend(center(p))
    const marker = document.createElement('button')
    marker.className = 'area-marker'
    marker.type = 'button'
    marker.dataset.a = 'detail:' + p.id
    marker.setAttribute('aria-label', p.name)
    marker.textContent = i + 1
    new gl.Marker({ element: marker }).setLngLat(center(p)).addTo(map)
  })
  if (!zone && !bounds.isEmpty()) map.fitBounds(bounds, { padding: 68, maxZoom: 15, duration: 0 })
}

function mountArea(root, plan, city) {
  const lifetime = new AbortController()
  let map, resize, read
  const note = root.querySelector('.map-note')
  const save = root.querySelector('[data-a=usearea]')
  async function start() {
    await import('./maplibre-gl.js')
    if (lifetime.signal.aborted) return
    const gl = window.maplibregl
    const el = root.querySelector('.area-map')
    const zone =
      plan.zone ||
      (save ? city ? {...city,radius:defaultRadius} : initial : plan.places.find((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)))
    map = new gl.Map({
      container: el,
      style: streetStyle(),
      center: center(zone),
      zoom: zone.radius
        ? Math.log2(radiusAtZoomZero(zone.lat, diameter(el) / 2) / zone.radius)
        : 15,
      minZoom: 4,
      maxZoom: 23,
      maxPitch: 0,
      dragRotate: false,
      touchPitch: false,
      boxZoom: false,
      doubleClickZoom: false,
      touchZoomRotate: save ? { around: 'center' } : true,
      scrollZoom: save ? { around: 'center' } : false,
      attributionControl: false,
      renderWorldCopies: false,
      fadeDuration: 0,
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new gl.NavigationControl({ showCompass: false }), 'bottom-left')
    map.addControl(new gl.AttributionControl({ compact: false }), 'bottom-right')
    map.once('style.load', () => installSymbols(map))
    map.once('load', () => {
      el.dataset.loaded = 'true'
      note.textContent = ''
    })
    map.on('error', (e) => {
      if (!el.dataset.loaded) note.textContent = 'Map unavailable. Check your connection.'
      console.warn('Map rendering', e.error?.message)
    })
    if (save) {
      read = setupPicker(root, map, zone, plan.zone || city ? plan.area : '', lifetime.signal)
      save.disabled = false
    } else showSharedArea(gl, map, plan)
    resize = new ResizeObserver(() => map.resize())
    resize.observe(el)
  }
  start().catch((err) => {
    if (lifetime.signal.aborted) return
    console.warn('Map initialization', err.message)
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

export { areaLabel, nearby, distance, mountArea, radiusAtZoomZero, searchForm }
