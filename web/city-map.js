import { bookable, provider } from './reservations.js'
import { streetStyle, installSymbols } from './map-style.js'
import { sautePan } from './saute-pan.js'

const centerOf = (p) => [p.lon, p.lat]
const suburbs = [
  [-74.29, 40.46],
  [-73.67, 40.95],
]
const font = ['Noto Sans Regular']
const layer = (id, type, paint, filter, layout = {}) => ({
  id,
  type,
  source: 'venues',
  paint,
  filter,
  layout,
})
const group = ['has', 'point_count']
const single = ['!', group]

export function mountCityMap(root, listings, view, list) {
  const el = root.querySelector('.area-map')
  el.setAttribute('aria-label', (view.city?.label || 'NYC')+' restaurant map')
  const status = root.querySelector('.map-note')
  let map,
    resize,
    disposed = false
  async function start() {
    const [venues] = await Promise.all([listings, import('./maplibre-gl.js')])
    if (disposed) return
    const places = bookable(venues).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
    const gl = window.maplibregl
    const style = streetStyle()
    style.layers = style.layers.filter((l) => l.id !== 'restaurants')
    style.sources.venues = {
      type: 'geojson',
      cluster: true,
      clusterRadius: 38,
      clusterMaxZoom: 16,
      maxzoom: 18,
      attribution: view.city ? '<a href="https://www.opentable.com/">OpenTable</a>' : '<a href="https://data.cityofnewyork.us/d/43nn-pn8j">NYC Open Data</a>',
      data: {
        type: 'FeatureCollection',
        features: places.map((p, index) => ({
          type: 'Feature',
          properties: { index, name: p.name },
          geometry: { type: 'Point', coordinates: centerOf(p) },
        })),
      },
    }
    style.layers.push(
      layer(
        'groups',
        'circle',
        {
          'circle-radius': ['step', ['get', 'point_count'], 16, 100, 20, 1000, 24],
          'circle-color': '#bf233b',
          'circle-stroke-width': 2,
          'circle-stroke-color': 'white',
        },
        group,
      ),
      layer('counts', 'symbol', { 'text-color': '#fff' }, group, {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': font,
        'text-size': 12,
        'text-allow-overlap': true,
      }),
      layer(
        'branches',
        'circle',
        {
          'circle-radius': 6,
          'circle-color': '#bf233b',
          'circle-stroke-width': 2,
          'circle-stroke-color': 'white',
        },
        single,
      ),
      {
        ...layer(
          'branch-names',
          'symbol',
          { 'text-color': '#85152c', 'text-halo-width': 2, 'text-halo-color': 'white' },
          single,
          {
            'text-field': ['get', 'name'],
            'text-font': font,
            'text-size': 12,
            'text-max-width': 10,
            'text-anchor': 'top',
            'text-offset': [0, 0.8],
            'text-padding': 6,
          },
        ),
        minzoom: 15,
      },
    )
    map = new gl.Map({
      container: el,
      style,
      center: centerOf(view),
      zoom: view.zoom,
      maxBounds: view.city ? undefined : suburbs,
      maxZoom: 20,
      maxPitch: 0,
      dragRotate: false,
      renderWorldCopies: false,
      attributionControl: false,
      fadeDuration: 0,
    })
    if (view.city && !view.focus && places.length) {
      const bounds = new gl.LngLatBounds()
      places.forEach(p => bounds.extend(centerOf(p)))
      map.fitBounds(bounds,{padding:55,maxZoom:15,duration:0})
    }
    if (view.focus && !provider(view.focus)) delete view.focus
    if (view.focus) {
      const pin = new gl.Marker({ color: '#bf233b' }).setLngLat(centerOf(view.focus)).addTo(map)
      pin.getElement().setAttribute('aria-label', view.focus.name)
    }
    map.touchZoomRotate.disableRotation()
    map.addControl(new gl.NavigationControl({ showCompass: false }), 'bottom-left')
    map.addControl(new gl.AttributionControl({ compact: false }), 'bottom-right')
    map.once('style.load', () => installSymbols(map))
    const update = () => {
      const { lat, lng: lon } = map.getCenter()
      Object.assign(view, { lat, lon, zoom: map.getZoom() })
      const bounds = map.getBounds()
      const west = bounds.getWest(),
        east = bounds.getEast(),
        north = bounds.getNorth(),
        south = bounds.getSouth()
      const dist = (p) => (p.lat - lat) ** 2 + ((p.lon - lon) * 0.76) ** 2
      const visible = places.filter(
        (p) => p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east,
      )
      list(visible.sort((a, b) => dist(a) - dist(b)))
    }
    map.on('moveend', update)
    map.once('load', () => {
      el.dataset.loaded = 'true'
      status.textContent = ''
      update()
      if (view.focus) list([view.focus], true)
    })
    map.on('error', (event) => {
      if (!el.dataset.loaded)
        status.textContent = 'Map partially unavailable. Browse the list below.'
      console.warn('NYC map', event.error?.message)
    })
    for (const id of ['groups', 'branches', 'branch-names']) {
      map.on('mouseenter', id, () => {
        map.getCanvas().style.cursor = 'pointer'
      })
      map.on('mouseleave', id, () => {
        map.getCanvas().style.cursor = ''
      })
    }
    map.on('click', async ({ point }) => {
      const hits = map.queryRenderedFeatures(point, {
        layers: ['groups', 'branches', 'branch-names'],
      })
      const cluster = hits.find((f) => f.layer.id === 'groups')
      if (cluster) {
        const zoom = await map
          .getSource('venues')
          .getClusterExpansionZoom(cluster.properties.cluster_id)
        if (!disposed)
          map.easeTo({
            center: cluster.geometry.coordinates,
            zoom: Math.max(zoom, map.getZoom() + 1),
            duration: 300,
          })
        return
      }
      const selection = [...new Set(hits.map((f) => places[f.properties.index]))]
      if (selection.length) list(selection, true)
      else update()
    })
    resize = new ResizeObserver(() => map.resize())
    resize.observe(el)
    update()
  }
  status.innerHTML = sautePan
  start().catch(() => {
    if (!disposed) status.textContent = 'Map unavailable. Check your connection.'
  })
  return {
    destroy() {
      disposed = true
      resize?.disconnect()
      map?.remove()
    },
  }
}
