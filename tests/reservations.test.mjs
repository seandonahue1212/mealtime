import { test } from 'node:test'
import assert from 'node:assert/strict'
import rows from '../web/nyc.json' with {type:'json'}
import { cityPlaces, searchCity } from '../web/nyc.js'
import { exploreCatalog, publicPlace } from '../web/explore.js'
import { bookable, reservation, provider } from '../web/reservations.js'
import { retainReservations } from '../web/venue-filter.js'
import { venue, venues } from '../netlify/server/meal.mjs'

const directory = cityPlaces(rows, venues)
const feed = exploreCatalog(venues)
test('reservation links cover each branch once and agree across search, feed and shortlists', () => {
  assert.deepEqual(retainReservations(rows, rows), rows)
  const links = new Set(directory.map(reservation))
  assert.equal(links.size, directory.length)
  for (const p of directory) {
    const url = new URL(reservation(p))
    assert.equal(url.protocol, 'https:')
    assert.equal(url.username + url.password + url.search + url.hash, '')
    assert.doesNotMatch(p.name + ' ' + p.kind, /bakery|patisserie|dunkin|starbucks|bagels?|ice cream/i)
  }
  for (const p of feed) {
    assert.ok(links.has(reservation(p)),p.name)
    assert.equal(reservation(venue(publicPlace(p))), reservation(p),p.name)
  }
  for (const text of ['Great NY Noodletown','Bar Pisellino','Bobwhite Counter','Duane Park Patisserie','Takahachi Bakery','McSorley','Russ & Daughters Cafe']) {
    assert.deepEqual(searchCity(directory, text), [], text)
  }
})
test('both reservation providers appear together and missing evidence is rejected', () => {
  for (const list of [directory, feed]) {
    const results = bookable([...list, {book:'https://example.org/'}])
    assert.deepEqual(results, list)
    assert.deepEqual(new Set(results.map(provider)), new Set(['Resy', 'OpenTable']))
  }
})
test('inspection imports cannot add unverified venues or transfer a booking link', () => {
  const approved = rows[0]
  for (const url of ['https://example.org/', 'https://www.sevenrooms.com/reservations/venue',
    'https://resy.com.example.org/', 'https://opentable.com@example.org/']) {
    const other = [...approved.slice(0,8), url]
    assert.deepEqual(bookable([{reservation:url}]), [])
    assert.deepEqual(retainReservations([other],[other]), [])
    assert.deepEqual(cityPlaces([other],venues),cityPlaces([],venues))
  }
  assert.throws(() => venue({id:'featured-french'}), /unavailable/)
  for (const index of [0,1,2,3,4,5]) {
    const row = approved.slice(0,8)
    row[index] = index === 5 ? 'Bakery Products/Desserts' : 'Changed'
    assert.deepEqual(retainReservations([row],[approved]),[])
  }
  assert.throws(() => venue({id:'nyc-40732665', reservation:'https://resy.com/'}), /unavailable/)
})
