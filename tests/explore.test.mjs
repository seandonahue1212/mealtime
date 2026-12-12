import test from 'node:test'
import assert from 'node:assert/strict'
import { order, photo, publicPlace } from '../web/explore.js'
import { areas, cells, localCatalog, period } from '../web/neighborhoods.js'
import { venues } from '../netlify/server/meal.mjs'
import { cell } from '../netlify/server/discover.mjs'
import { sources } from '../scripts/venue-photos.mjs'
import { diningProfile } from '../web/dining.js'

const all = localCatalog(venues)
const day = '2026-12-12'
test('time of day changes the opening picks and favors bars late at night', () => {
  assert.deepEqual(
    [4, 5, 10, 11, 15, 16, 20, 21].map((h) => period(h)[0]),
    ['n', 'b', 'b', 'l', 'l', 'd', 'd', 'n'],
  )
  const top = (h) => order(all, areas[0], h, null, day, '', 3)
  assert.notDeepEqual(top(8), top(19))
  assert.ok(top(23).some((p) => /pub|bar/i.test(p.kind)))
  assert.ok(!top(8).some((p) => /pub|bar/i.test(p.kind)))
})
test('closer places win and a page does not repeat or exceed its limit', () => {
  const places = areas.map((a) => ({ ...a, kind: 'Restaurant', name: a.label }))
  for (const a of [areas[0], areas[8]]) {
    const result = order(places, a, 12, null, day, '', 4)
    assert.equal(result[0].name, a.label)
    assert.equal(new Set(result).size, 4)
    assert.equal(result.length, 4)
  }
})
test('private visit and benefit caps also apply to the opening feed', () => {
  const picks = all.slice(0, 4)
  const profile = diningProfile(
    all,
    picks.map((p) => ({ ...p, amount: 50, category: 'restaurant' })),
    picks.map((p) => ({ restaurant: p, eligible: true, title: 'Private perk' })),
    [],
  )
  assert.equal(profile.benefits.length, 4)
  const result = order(all, areas[0], 13, profile, new Date().toISOString().slice(0, 10), '', 3)
  assert.ok(!picks.includes(result[0]))
  assert.ok(result.filter((p) => picks.includes(p)).length <= 1)
  assert.ok(!JSON.stringify(result).includes('Private perk'))
})
test('photo sources cover the marked venues and shared places omit map and ranking data', () => {
  const photos = all.filter((p) => p.photo)
  assert.deepEqual(photos.map((p) => p.photo).sort(), Object.keys(sources).sort())
  for (const p of photos) assert.equal(photo(p), 'venue-' + p.photo + '.webp')
  const pub = publicPlace({
    name: 'Café',
    kind: 'Café',
    address: 'Near 1st St',
    coordinates: '40,-74',
    path: 'internal',
    area: 'Current location',
    profile: 'private',
  })
  assert.equal(pub.address, 'Near 1st St (40,-74)')
  assert.ok(!JSON.stringify(pub).match(/internal|location|private/))
})
test('discovery requests use unique, bounded grid cells', async () => {
  const grid = Array.from(cells(areas[0]))
  assert.equal(new Set(grid.map(({ x, y }) => [x, y].join())).size, grid.length)
  for (const x of [-1, 1.5, 16384, NaN, '0']) await assert.rejects(cell(x, 0), /Invalid cell/)
})
