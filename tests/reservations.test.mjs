import { test } from 'node:test'
import assert from 'node:assert/strict'
import rows from '../web/nyc.json' with {type:'json'}
import { cityPlaces, searchCity } from '../web/nyc.js'
import { exploreCatalog, publicPlace } from '../web/explore.js'
import { bookable, reservation } from '../web/reservations.js'
import { retainReservations } from '../web/venue-filter.js'
import { bookingRoute } from '../netlify/server/tables.mjs'
import { publicProfile } from '../netlify/server/accounts.mjs'
import { create, getView, venue, venues } from '../netlify/server/meal.mjs'

const directory = cityPlaces(rows, venues)
const feed = exploreCatalog(venues)
test('reviewed branches stay discoverable without directory booking links', () => {
  assert.deepEqual(retainReservations(rows, rows), rows)
  assert.doesNotMatch(JSON.stringify([rows, directory, feed]), /resy\.com|opentable\.com/i)
  assert.ok(directory.length > 2400)
  assert.ok(feed.length > 210)
  for (const p of directory) {
    assert.doesNotMatch(p.name + ' ' + p.kind, /bakery|patisserie|dunkin|starbucks|bagels?|ice cream/i)
  }
  for (const p of feed) {
    assert.ok(directory.some(item => item.id === publicPlace(p).id), p.name)
    assert.equal(reservation(venue(publicPlace(p))), reservation(p),p.name)
  }
  for (const text of ['Great NY Noodletown','Bar Pisellino','Bobwhite Counter','Duane Park Patisserie','Takahachi Bakery','McSorley','Russ & Daughters Cafe']) {
    assert.deepEqual(searchCity(directory, text), [], text)
  }
})
test('a website alone never establishes discovery eligibility', () => {
  for (const list of [directory, feed]) {
    const results = bookable([...list, {book:'https://example.org/'}])
    assert.deepEqual(results, list)
    assert.ok(results.some(p => p.name === 'One White Street'))
  }
})
test('inspection imports cannot add unverified branches or provider links', () => {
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

test('old plans, favorites and custom links cannot open a booking provider directly', () => {
  const host = 'host'
  const plan = create({area:'NYC', date:'2099-01-02', time:1080, start:1050, end:1200,
    places:[{id:'white'}, {id:'gran'}, {id:'nyc-50000641'}, {name:'Example Cafe'}]}, host)
  for (const link of ['https://resy.com/cities/ny/cafe', 'https://BOOK.RESY.com./cafe',
    'https://www.opentable.com/r/cafe', 'https://www.sevenrooms.com/reservations/example',
    'https://dinewithbilt.com/example', 'https://resy.com.example.org/']) {
    assert.equal(venue({name:'Example Cafe',book:link}).book, '')
    for (const place of plan.places) Object.assign(place, {book:link, reservation:link})
    const view = getView(plan, host)
    assert.equal(reservation(view.places[0]), 'https://onewhitestreetnyc.com/')
    assert.equal(reservation(view.places[1]), 'https://www.granmorsi.com/')
    assert.equal(reservation(view.places[2]), 'https://www.americancutsteakhouse.com/')
    assert.equal(reservation(view.places[3]), undefined)
    const profile = publicProfile({profile:{}, favorites:plan.places})
    assert.ok(!JSON.stringify([view, profile]).includes(link))
  }
  assert.equal(venue({name:'Example Cafe',book:'https://example.org/dinner?token=secret'}).book,
    'https://example.org/dinner')
})

test('Bilt links are never booking options, including for known providers', () => {
  for (const payment of [false, true]) {
    const url = 'https://resy.com/cities/ny/example'
    const slot = { row:{ platform:'resy', requires_credit_card:payment },
      method:'redirect', context:{platform_info:{resy:{booking_url:url}}} }
    assert.equal(bookingRoute(slot).method, 'direct')
    assert.equal(bookingRoute({...slot, ambiguous:true}).method, 'direct')
    for (const booking_url of [undefined, 'https://resy.com.evil.example/', 'https://www.opentable.com/r/x',
      'https://evil.example@resy.com/', 'http://resy.com/cities/ny/example']) {
      slot.context.platform_info.resy.booking_url = booking_url
      assert.equal(bookingRoute(slot).method, 'direct')
      assert.equal(bookingRoute(slot).url, undefined)
    }
  }
})

test('simple inventory cannot authorize external checkout or old provider redirects', () => {
  for (const row of [{booking_method:'redirect'}, {booking_url:'https://resy.com/'},
    {redirect_reason:'Confirm elsewhere'}, {bookingMethod:'unsupported'}, {requires_credit_card:true}])
    assert.equal(bookingRoute({row}).method,'direct')
  const m = create({area:'NYC',date:'2099-01-02',time:1170,start:1155,end:1200,
    places:[{id:'pep'}]},'host')
  const p = m.places[0]
  Object.assign(p,{checked:Date.now(),source:'Bilt',count:1,times:[1170,1185,1215],
    routes:{1170:{method:'redirect'},1185:{method:'api'},1215:{method:'direct'}}})
  const view = getView(m,'host')
  assert.deepEqual(view.open.map(s=>s.time),[1185])
  p.times = [1170,1215]
  assert.equal(getView(m,'host').statuses.pep,'unsupported')
  assert.equal(getView(m,'host').waiting,false)
})
