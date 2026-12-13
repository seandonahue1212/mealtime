import { exploreOrder } from './dining-order.mjs'
import { directoryVenue } from './nyc.mjs'
import { sealBilt, restoreBilt, biltConfig, authorize, memberState, liveMember, finishLogin, disconnectBilt,
  availability, lookup, applyLookup, previewBooking, reserve, cartFor } from './bilt.mjs'
import { begin, callback, flowCookie, identify, whopConfig } from './whop.mjs'
import { whopSignIn, deviceCode, redeemDevice } from './accounts.mjs'
import { hash, advanceRevision, bookingRevision, awaitingReplies } from './meal.mjs'
import {discovery, mapVenue} from './discover.mjs'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { getStore } from '@netlify/blobs'
import { WebSocketServer } from 'ws'
import QR from 'qrcode'
import { create, check, getView, mutate, venues, member } from './meal.mjs'
import {
  session, accountStore, authenticated, signIn, setSession, updateProfile,
  publicProfile, dinerKey, dashboard,
} from './accounts.mjs'
import { cachedPolicy, checkPolicy, menuService, seedRefresh, syncPolicies } from './string.mjs'
import { savedMenu, sources } from './menus.mjs'
import { cityDirectory } from './cities.mjs'
import { menuStore } from './menu-cache.mjs'
const cloud = !!process.env.PORT && !process.env.MEAL_LOCAL
const menuFor = menuService(undefined, Date.now, menuStore(cloud))
const cities = cityDirectory(menuStore(cloud,'.data/cities',{name:'city-listings-v1',consistency:'strong'}))
const openingCatalog = JSON.stringify({
  places: venues,
  menus: Object.fromEntries([...sources.keys()].map(id => [id, savedMenu(id)])),
  seedRefresh,
})
const whop = whopConfig(process.env, cloud)
const active = new Map(),
  queues = new Map(),
  rate = new Map()
async function read(k) {
  if (cloud)
    return await getStore({ name: 'meals', consistency: 'strong' }).getWithMetadata(k, {
      type: 'json',
    })
  try {
    return { data: JSON.parse(await readFile('.data/' + k)) }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
    return null
  }
}
async function save(k, m, etag, action) {
  advanceRevision(m, action)
  m.seen = Date.now()
  if (cloud) {
    const result = await getStore({ name: 'meals', consistency: 'strong' }).setJSON(
      k,
      m,
      etag ? { onlyIfMatch: etag } : { onlyIfNew: true },
    )
    check(result.modified, 'Changes were made elsewhere. Try again.')
    return result.etag
  }
  await mkdir('.data', { recursive: true })
  await writeFile('.data/' + k + '.new', JSON.stringify(m))
  await rename('.data/' + k + '.new', '.data/' + k)
}
function subscribe(key, socket) {
  if (!active.has(key)) active.set(key, new Set())
  active.get(key).add(socket)
  socket.on('close', () => {
    const group = active.get(key)
    group?.delete(socket)
    if (!group?.size) active.delete(key)
  })
}
function notify(m) {
  for (const key of [...Object.keys(m.members), ...Object.keys(m.pending)])
    for (const c of active.get('agenda:' + key) || [])
      if (c.readyState === 1) c.send('{"changed":true}')
  for (const c of active.get(m.id) || [])
    if (c.readyState === 1) c.send(JSON.stringify({ revision: m.rev }))
}
// Only explicit map searches go to Photon. Never forward the meal, invite or identity.
const searches = new Map()
async function locations(input, ip) {
  const q = typeof input === 'string' && input.trim()
  check(q && q.length <= 140, 'Enter a location.')
  const key = q.toLowerCase()
  if (searches.has(key)) return searches.get(key)
  const perIp = 'search:' + ip
  const count = rate.get(perIp) || 0
  check(count < 12 && (rate.get('search') || 0) < 45, 'Please wait a minute.')
  rate.set(perIp, count + 1)
  rate.set('search', (rate.get('search') || 0) + 1)
  const query = new URLSearchParams({ q, limit: 4, lang: 'en' })
  const response = await fetch('https://photon.komoot.io/api/?' + query, {
    headers: { 'User-Agent': 'Mealtime/1.0 (+https://mealtime-supper.netlify.app/)' },
    signal: AbortSignal.timeout(7000),
  })
  check(response.ok, 'Location search unavailable.')
  const { features } = await response.json()
  check(Array.isArray(features))
  // Area search is for geography. Restaurant search belongs to Add a place.
  const result = { features: features.filter(({properties:p}) =>
    !['amenity','shop','tourism','craft','office'].includes(p?.osm_key)).slice(0, 4) }
  if (searches.size >= 150) searches.delete(searches.keys().next().value)
  searches.set(key, result)
  return result
}
setInterval(() => searches.clear(), 900000).unref()
async function queued(k, run) {
  if (!k) return run()
  const task = (queues.get(k) || Promise.resolve()).catch(() => {}).then(run)
  queues.set(k, task)
  try {
    return await task
  } finally {
    if (queues.get(k) === task) queues.delete(k)
  }
}

function accountFeed(account) {
  return exploreOrder(venues, hash(account.key), account.profile.cuisine)
}

async function api(x, req, res, ip) {
  const auth = session(req.headers.cookie)
  const store = accountStore(x, auth)
  const loggingIn = x.action === 'signup' || x.action === 'signin' || x.action === 'redeemDevice'
  if (loggingIn) {
    const bucket = 'login:' + ip
    const count = rate.get(bucket) || 0
    check(count < 15, 'Please wait a minute.')
    rate.set(bucket, count + 1)
  }
  return queued(store, async () => {
    const snap = store && await read(store)
    if (loggingIn) {
      const { account, token } = x.action === 'redeemDevice' ?
        redeemDevice(snap?.data, x.device) : await signIn(x, snap?.data)
      await save(store, account, snap?.etag)
      setSession(res, cloud, account, token)
      return { ...await dashboard(account, read), feed: accountFeed(account) }
    }
    const account = authenticated(snap?.data, auth) ? snap.data : null
    if (account && (x.action === 'session' || x.action.startsWith('bilt'))) await restoreBilt(auth, account)
    const saveBilt = async result => {
      sealBilt(auth, account)
      await save(store, account, snap.etag)
      return result
    }
    if (x.action === 'session') return {
      ...(account ? await dashboard(account, read) : { account: null }),
      ...(x.feed && account ? { feed: accountFeed(account) } : {}),
      whop: !!whop,
      bilt: account ? memberState(auth.token) : biltConfig,
    }
    if (x.action === 'signout') {
      if (account) {
        disconnectBilt(auth.token)
        if (account.pairing?.issuer === auth.token) delete account.pairing
        account.sessions = account.sessions.filter(s => s.token !== auth.token)
        await save(store, account, snap.etag)
      }
      setSession(res, cloud)
      return { account: null }
    }
    if (x.username !== account?.username || (!account && x.action !== 'read')) {
      res.statusCode = 401
      return { error: 'Sign in again to continue.' }
    }
    if (x.action === 'deviceCode') {
      const code = deviceCode(account,auth)
      await save(store,account,snap.etag)
      return { code }
    }
    if (x.action === 'biltState') return memberState(auth.token)
    if (x.action === 'biltStart') return saveBilt(authorize(auth.token, x.mid))
    if (x.action === 'biltDisconnect') {
      disconnectBilt(auth.token)
      return saveBilt(memberState(auth.token))
    }
    if (x.action === 'biltAvailability') {
      // Read-only check before creating a meal. Never accept provider IDs from the browser.
      const place = venues.find(p => p.id === x.pid) || directoryVenue(x.pid)
      check(place && Number.isInteger(x.count) && x.count > 0 && x.count <= 32 &&
        typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
        Number.isInteger(x.time) && x.time >= 0 && x.time < 1440, 'Check the date, time and party size.')
      const {times,checked,routes} = await availability(liveMember(auth.token),{date:x.date,time:x.time,count:x.count},place)
      return {times,checked,routes}
    }
    if (x.action === 'profile') {
      updateProfile(account, x)
      await save(store, account, snap.etag)
      return { account: publicProfile(account), feed: accountFeed(account) }
    }
    // Reserve a dashboard entry before committing a new seat. Reads verify membership.
    async function remember(mid) {
      if (account.meals.includes(mid)) return
      account.meals = [...account.meals.slice(-59), mid]
      await save(store, account, snap.etag)
    }
    if (x.action === 'create') {
      const verified = await cities.resolve(x.places || [])
      const m = create({ ...x, ...account.profile, diet: x.diet ?? account.profile.diet,
        shareAllergies: typeof x.diet === 'string' && x.shareAllergies === true }, account.key, verified)
      await remember(m.id)
      await save(m.id, m)
      void warmMenus(m.places)
      return getView(m, account.key)
    }
    check(typeof x.mid === 'string' && /^[a-f0-9]{40}$/.test(x.mid), 'Invalid meal code.')
    // Removing a plan from one agenda does not cancel a group meal or a restaurant booking.
    if (x.action === 'removeMeal') {
      if (account.meals.includes(x.mid)) {
        account.meals = account.meals.filter(mid => mid !== x.mid)
        await save(store, account, snap.etag)
      }
      return { ok: true }
    }
    let found
    if (x.action === 'biltTables') {
      const meal = (await read(x.mid))?.data
      check(meal && meal.host === hash(dinerKey(account, meal)) && bookingRevision(meal) === x.rev && !awaitingReplies(meal),
        'Review the latest meal before checking.')
      found = await lookup(liveMember(auth.token), meal, x.pid)
    }
    return queued(x.mid, async () => {
      const mealSnap = await read(x.mid)
      const m = mealSnap?.data
      check(m && !m.demo, 'Meal unavailable or expired.')
      const key = dinerKey(account, m)
      if (x.action === 'read') return getView(m, key, x.code)
      if (x.action.startsWith('bilt')) {
        check(m.host === hash(key), 'Host only.')
        let tag = mealSnap.etag
        const persist = async () => {
          tag = await save(m.id, m, tag)
          notify(m)
          if (cloud) check(tag, 'Reload to see the latest status.')
        }
        if (found) {
          check(bookingRevision(m) === x.rev, 'The meal changed. Refresh and check again.')
          applyLookup(m, found)
          await persist()
        } else if (x.action === 'biltPreview') {
          const preview = await previewBooking(liveMember(auth.token),auth.token,m,x)
          return preview.url ? preview : saveBilt(preview)
        } else if (x.action === 'biltReserve') {
          let first = true
          await reserve(liveMember(auth.token),auth.token,m,x,async () => {
            // Consume the ticket using the account ETag before locking the meal.
            if (first) await saveBilt()
            first = false
            await persist()
          })
        } else if (['biltPrepare','biltCheckout','biltStatus'].includes(x.action)) {
          check(biltConfig.staging, 'Staging Checkout is available on the host laptop.')
          if (x.action !== 'biltStatus') {
            const bucket = 'cart:' + ip
            const n = rate.get(bucket) || 0
            check(n < 8, 'Wait a minute before opening another test cart.')
            rate.set(bucket, n + 1)
          }
          const cart = await cartFor(m,x,persist)
          return { meal:getView(m,key), cart }
        } else check(false,'Unknown action.')
        return getView(m,key)
      }
      const verified = x.action === 'add' ? await cities.resolve([x.place]) : undefined
      const extra = mutate(m, key, { ...x, name: account.profile.name }, verified)
      const view = getView(m, key, x.code)
      if (x.action === 'join') await remember(m.id)
      // Declining an invitation leaves the party unchanged. A member withdrawing
      // via "reply" still invalidates the host's review.
      const action = x.action === 'join' && view.me?.declined ? 'decline' : x.action
      await save(m.id, m, mealSnap.etag, action)
      if (x.action === 'add') void menuFor(m.places.at(-1))
      notify(m)
      return { ...view, rev: m.rev, bookingRev: bookingRevision(m), ...extra }
    })
  })
}
// Prime the whole shortlist in order without bursting the provider quota.
async function warmMenus(places) {
  for (const place of places) await menuFor(place)
}

// Menu retrieval never holds the account or meal write queue. Previews
// must reference the public catalog or a verified tile. Custom venues require membership.
async function venueMenu(x, req) {
  const known = venues.find(v => v.id === x.pid)
  if (known) return menuFor(known, x.preview === true)
  if (sources.get(x.pid)?.featured) return menuFor({id: x.pid}, x.preview === true)
  const branch = directoryVenue(x.pid)
  if (branch) return menuFor(branch, x.preview === true)
  const listing = await cities.read(x.pid)
  if (listing) {
    if (listing.menu?.updatedAt > Date.now()-12*3600000) return listing.menu
    const menu = await menuFor(listing.place, x.preview === true)
    return menu.sections.length ? menu : listing.menu || menu
  }
  if (x.mapRef) {
    const key = 'mapMenu:' + (req.headers['x-nf-client-connection-ip'] || req.socket.remoteAddress)
    const count = rate.get(key) || 0
    check(count < 20)
    rate.set(key, count + 1)
    const place = await mapVenue(x.mapRef)
    check(place)
    return menuFor(place)
  }
  const auth = session(req.headers.cookie)
  check(auth && typeof x.mid === 'string' && /^[a-f0-9]{40}$/.test(x.mid))
  const account = (await read(auth.store))?.data
  check(authenticated(account, auth) && account.username === x.username)
  const m = (await read(x.mid))?.data
  check(m && !m.demo && member(m, dinerKey(account, m)))
  const place = m.places.find(v => v.id === x.pid)
  check(place)
  return menuFor(place)
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'),
    path = url.pathname
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  try {
    if (path === '/auth/bilt/callback' && req.method === 'GET') {
      const auth = session(req.headers.cookie)
      res.setHeader('Referrer-Policy','no-referrer')
      const dest = await queued(auth?.store, async () => {
        const snap = auth && await read(auth.store)
        if (!authenticated(snap?.data, auth)) return '/#bilt-error'
        await restoreBilt(auth, snap.data)
        const result = await finishLogin(auth.token, url.searchParams)
        sealBilt(auth, snap.data)
        await save(auth.store, snap.data, snap.etag)
        return result
      }).catch(() => '/#bilt-error')
      res.writeHead(303, { Location: dest })
      return res.end()
    }
    if (path === '/auth/bilt/result') {
      // The URL is untrusted. The signed-in host will re-read their saved session.
      res.writeHead(303, { Location: '/#bilt-result', 'Referrer-Policy':'no-referrer' })
      return res.end()
    }
    if (path === '/auth/whop' && whop && req.method === 'GET') {
      const flow = begin(whop)
      res.writeHead(303, { Location: flow.url, 'Set-Cookie': flow.cookie })
      return res.end()
    }
    if (path === callback && whop && req.method === 'GET') {
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Set-Cookie', flowCookie(whop))
      try {
        const user = await identify(whop, url.searchParams, req.headers.cookie)
        const store = 'account-' + hash(user.username)
        await queued(store, async () => {
          const snapshot = await read(store)
          const { account, token } = whopSignIn(user, snapshot?.data)
          await save(store, account, snapshot?.etag)
          setSession(res, cloud, account, token)
          res.setHeader('Set-Cookie', [res.getHeader('Set-Cookie'), flowCookie(whop)])
        })
        res.writeHead(303, { Location: '/#whop' })
      } catch {
        res.writeHead(303, { Location: '/#whop-error' })
      }
      return res.end()
    }
    if (path === '/health') {
      // Exercise the configured store. Netlify Server need not set a global context flag.
      if (cloud) await read('health-probe')
      res.end(
        JSON.stringify({
          status: 'ok',
          revision: process.env.MEAL_REVISION,
          blobs: cloud,
          store: cloud ? 'netlify' : 'disk',
          live: 'websockets',
        }),
      )
      return
    }
    if (path === '/city-restaurants' && req.method === 'GET') {
      const id = url.searchParams.get('city')
      check(cities.known(id), 'Choose a listed city.')
      const bucket = 'city:' + (req.headers['x-nf-client-connection-ip'] || req.socket.remoteAddress)
      const count = rate.get(bucket) || 0
      check(req.headers['sec-fetch-site'] !== 'cross-site' && count < 10 && (rate.get('city') || 0) < 60,
        'Please wait a minute before searching again.')
      rate.set(bucket, count+1)
      rate.set('city', (rate.get('city') || 0)+1)
      res.setHeader('Content-Type','application/x-ndjson')
      const send = row => { if (!res.destroyed) res.write(JSON.stringify(row)+'\n') }
      try {
        await cities.stream(id,send)
        send({done:true})
      } catch { send({error:true}) }
      return res.end()
    }
    if (path === '/discover' && req.method === 'GET') return discovery(req,res,url,rate)
    if (path === '/places' && url.searchParams.get('menus') === '1') {
      res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400')
      return res.end(openingCatalog)
    }
    if (path === '/places') {
      res.end(JSON.stringify(venues.map(p => ({ ...p, menu: savedMenu(p.id) }))))
      return
    }
    if (path === '/qr') {
      let link = url.searchParams.get('url') || ''
      check(/^https?:\/\/[a-zA-Z0-9.:-]+\/#join\/[a-f0-9]{40}\/[a-f0-9]{40}$/.test(link))
      res.setHeader('Content-Type', 'image/png')
      res.end(await QR.toBuffer(link, { width: 400, margin: 2 }))
      return
    }
    if (path === '/api' && req.method === 'POST') {
      check(req.headers['content-type']?.split(';')[0] === 'application/json')
      check(req.headers['sec-fetch-site'] !== 'cross-site')
      const ip = req.headers['x-nf-client-connection-ip'] || req.socket.remoteAddress
      const count = rate.get(ip) || 0
      check(count < 450, 'Please wait a minute.')
      rate.set(ip, count + 1)
      let raw = ''
      for await (const b of req) {
        raw += b
        check(raw.length < 24000)
      }
      let x
      try {
        x = JSON.parse(raw)
      } catch {
        check(false, 'Invalid request.')
      }
      check(typeof x?.action === 'string')
      // Read shared policy evidence separately from the meal and account
      // queues. Only a policy or booking check ever waits on a live page.
      if (cloud && !['locations','venueMenu'].includes(x.action)) {
        const booking = ['confirm','biltPreview','biltReserve','biltPrepare','biltCheckout'].includes(x.action)
        const shared = syncPolicies(getStore({name:'venue-policies-v1', consistency:'strong'}), booking)
        if (booking || ['checkPolicy','read','session','respond'].includes(x.action)) await shared
      }
      if (x.action === 'checkPolicy') {
        const p = venues.find(v => v.id === x.pid)
        check(p && sources.get(p.id)?.policy, 'No published group terms for this restaurant.')
        const bucket = 'policy:' + ip
        const n = rate.get(bucket) || 0
        check(n < 30, 'Try checking the policy again in a minute.')
        rate.set(bucket,n + 1)
        const policy = await checkPolicy(p)
        return res.end(JSON.stringify({ ...policy, policyReview:cachedPolicy(p.id).policyReview }))
      }
      if (x.action === 'venueMenu') {
        res.end(JSON.stringify(await venueMenu(x, req)))
        return
      }
      if (x.action === 'locations') {
        res.end(JSON.stringify(await locations(x.q, ip)))
        return
      }
      res.end(JSON.stringify(await api(x, req, res, ip)))
      return
    }
    if (!cloud && /^\/(?:fonts\/)?[a-zA-Z0-9_.-]*$/.test(path) && !path.includes('..')) {
      let file = path === '/' ? 'index.html' : path.slice(1)
      const root = /^maplibre-gl\.(js|css)$/.test(file) ? 'node_modules/maplibre-gl/dist/' : 'web/'
      const data = await readFile(root + file)
      if (/^venue-[a-z0-9]+\.webp$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400')
      res.setHeader(
        'Content-Type',
        {
          html: 'text/html; charset=utf-8',
          css: 'text/css',
          js: 'text/javascript',
          json: 'application/json',
          jpg: 'image/jpeg',
          webp: 'image/webp',
          png: 'image/png',
          svg: 'image/svg+xml',
          woff2: 'font/woff2',
          webmanifest: 'application/manifest+json',
        }[file.split('.').pop()] || 'text/plain',
      )
      res.end(data)
      return
    }
    res.writeHead(404)
    res.end()
  } catch (e) {
    let msg = e.message
    const internal = !/meal\.mjs.*check|at check \(/.test(e.stack)
    if (internal) {
      console.error(
        'request error',
        e.name,
        String(e.message)
          .split('\n')[0]
          .replace(/[\w-]{25,}/g, '…')
          .slice(0, 100),
      )
      msg = 'Service unavailable. Please retry.'
    }
    res.writeHead(internal ? 503 : 400)
    res.end(JSON.stringify({ error: msg }))
  }
})
const sockets = new WebSocketServer({ server, path: '/live', maxPayload: 1024 })
sockets.on('connection', (s, req) => {
  const auth = session(req.headers.cookie)
  const timer = setTimeout(() => s.close(), 7000)
  s.once('message', async (raw) => {
    try {
      const { mid, code, agenda } = JSON.parse(raw.toString())
      if (agenda === true) {
        const account = auth && (await read(auth.store))?.data
        check(authenticated(account, auth) && s.readyState === 1)
        clearTimeout(timer)
        subscribe('agenda:' + hash(account.key), s)
        if (account.legacyKey) subscribe('agenda:' + hash(account.legacyKey), s)
        s.send('{"ready":true}')
        return
      }
      check(typeof mid === 'string' && /^[a-f0-9]{40}$/.test(mid))
      const m = (await read(mid))?.data
      const data = auth && (await read(auth.store))?.data
      getView(m, dinerKey(authenticated(data, auth) ? data : null, m), code)
      clearTimeout(timer)
      check(s.readyState === 1)
      subscribe(mid, s)
      s.send(JSON.stringify({ revision: m.rev }))
    } catch {
      s.close()
    }
  })
})
setInterval(() => rate.clear(), 60000).unref()
setInterval(() => {
  for (const c of sockets.clients) if (c.readyState === 1) c.ping()
}, 18000).unref()
server.listen(Number(process.env.PORT) || 4130, cloud ? undefined : '127.0.0.1')
