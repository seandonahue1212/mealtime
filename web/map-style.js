// An allowlist keeps retail, advertising and other incidental POIs off the map.
const font = ['Noto Sans Regular']
const name = ['coalesce', ['get', 'name:en'], ['get', 'name']]
const source = 'streets'
const roads = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'minor',
  'residential',
  'unclassified',
  'living_street',
  'pedestrian',
]
const streetFilter = ['in', ['get', 'class'], ['literal', roads]]
const major = ['in', ['get', 'class'], ['literal', roads.slice(0, 5)]]
const scale = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops]
function text(color) {
  return { 'text-color': color, 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 }
}
function streetStyle() {
  return {
    version: 8,
    sources: { [source]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': '#eeeeee' } },
      {
        id: 'water',
        type: 'fill',
        source,
        'source-layer': 'water',
        paint: { 'fill-color': '#d2d2d2' },
      },
      {
        id: 'blocks',
        type: 'fill',
        source,
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-color': '#dedede',
          'fill-outline-color': '#e9e9e9',
          'fill-opacity': scale(13, 0, 15, 1),
        },
      },
      {
        id: 'streets',
        type: 'line',
        source,
        'source-layer': 'transportation',
        filter: streetFilter,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': scale(10, 1, 13, ['case', major, 5, 2.5], 16, ['case', major, 20, 12], 19, [
            'case',
            major,
            100,
            65,
          ]),
        },
      },
      {
        id: 'street-names',
        type: 'symbol',
        source,
        'source-layer': 'transportation_name',
        minzoom: 11,
        filter: ['all', streetFilter, ['has', 'name']],
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 320,
          'text-font': font,
          'text-field': name,
          'text-size': scale(12, 10, 16, 12.5),
          'text-letter-spacing': 0.02,
          'text-max-angle': 25,
          'text-padding': 6,
        },
        paint: text('#707070'),
      },
      {
        id: 'restaurants',
        type: 'symbol',
        source,
        'source-layer': 'poi',
        minzoom: 14,
        filter: ['all', ['==', ['get', 'class'], 'restaurant'], ['has', 'name']],
        layout: {
          'text-field': name,
          'text-font': font,
          'text-size': 12,
          'text-padding': scale(14, 33, 16, 20, 18, 14),
          'text-max-width': 8,
          'icon-image': 'dining',
          'text-offset': [0, 0.65],
          'text-anchor': 'top',
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 100],
        },
        paint: text('#a92338'),
      },
      {
        id: 'stations',
        type: 'symbol',
        source,
        'source-layer': 'poi',
        minzoom: 12,
        filter: [
          'all',
          ['==', ['get', 'class'], 'railway'],
          ['in', ['get', 'subclass'], ['literal', ['subway', 'station', 'halt']]],
          ['has', 'name'],
        ],
        layout: {
          'text-field': ['step', ['zoom'], '', 14, name],
          'text-font': font,
          'text-size': 11,
          'text-padding': 16,
          'icon-padding': scale(12, 25, 15, 6),
          'icon-size': 0.87,
          'text-max-width': 9,
          'icon-image': 'station',
          'text-anchor': 'top',
          'text-offset': [0, 1],
        },
        paint: text('#393939'),
      },
    ],
  }
}

function installSymbols(map, picking) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 40
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.beginPath()
  ctx.arc(10, 10, 4, 0, Math.PI * 2)
  ctx.fillStyle = '#bf233b'
  ctx.fill()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.5
  ctx.stroke()
  map.addImage('dining', ctx.getImageData(0, 0, 40, 40), { pixelRatio: 2 })
  ctx.clearRect(0, 0, 20, 20)
  ctx.beginPath()
  ctx.roundRect(1, 1, 18, 18, 5)
  ctx.fillStyle = '#434343'
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.roundRect(6, 4, 8, 9, 2)
  ctx.fill()
  ctx.fillStyle = '#434343'
  ctx.fillRect(7.3, 5.6, 5.4, 3.3)
  ctx.fillRect(7.3, 10.3, 1.4, 1.4)
  ctx.fillRect(11.3, 10.3, 1.4, 1.4)
  ctx.beginPath()
  ctx.moveTo(8, 12)
  ctx.lineTo(6, 15.5)
  ctx.moveTo(12, 12)
  ctx.lineTo(14, 15.5)
  ctx.stroke()
  map.addImage('station', ctx.getImageData(0, 0, 40, 40), { pixelRatio: 2 })
  if (picking) {
    // Reserve space in the label layout for the center dot drawn above the canvas.
    const point = () => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: map.getCenter().toArray() },
      properties: {},
    })
    map.addSource('center', { type: 'geojson', data: point() })
    map.addLayer({
      id: 'center-space',
      type: 'symbol',
      source: 'center',
      layout: { 'icon-image': 'dining', 'icon-padding': 4, 'icon-allow-overlap': true },
      paint: { 'icon-opacity': 0 },
    })
    let lastCenter = map.getCenter()
    map.on('moveend', () => {
      if (lastCenter.distanceTo(map.getCenter()) > 0.1) {
        lastCenter = map.getCenter()
        map.getSource('center').setData(point())
      }
    })
  }
}

export { streetStyle, installSymbols }
