import { automaticBooking } from './automatic-booking.mjs'
import { futureSeating } from '../../web/meal-time.js'
import { dinerLimit } from '../../web/party-terms.js'
import { availabilityWorker } from './availability-worker.mjs'
import { checkoutRecovery, signedCheckout } from './checkout-recovery.mjs'
import { checkBackup, findBackup } from './backup.mjs'
import { exploreOrder, memberDining, checkMemberDining, groupContribution, loadContributions } from './dining-order.mjs'
import { directoryVenue } from './nyc.mjs'
import { sealTables, stageTables, applyDraftTables, sealBilt, mergeBiltCalls, restoreBilt, diningSignals, biltConfig, authorize, memberState, liveMember, finishLogin, disconnectBilt,
  finishProfileLogin, availability, canOfferTime, planOffer, lookup, applyLookup, previewBooking, reserve, cartFor } from './bilt.mjs'
import { alerts, notices } from './alerts.mjs'
import { currentTerms } from './terms.mjs'
import { checkTables, recordTermsCheck, termsRefreshDue, recoveryPolicy, beginCheck, gather, finishCheck, checkpoint, retryWrite, settleLostCheck } from './recovery.mjs'
import { id, match, partyKey, hash, advanceRevision, bookingRevision, awaitingReplies, pauseChecks } from './meal.mjs'
import {discovery, mapVenue} from './discover.mjs'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises'
import { getStore } from '@netlify/blobs'
import { WebSocketServer } from 'ws'
import QR from 'qrcode'
import { agreeOnTable, allConfirmed, finishWalkIn, termsFor, venue, create, check, getView, mutate, venues, member, policyStatus } from './meal.mjs'
import {
  session, accountStore, authenticated, signIn, setSession, updateProfile, oldAccountStore, verifyOldAccount,
  guestSession, upgradeAccount, publicProfile, dinerKey, dashboard,
} from './accounts.mjs'
import { cachedPolicy, checkPolicy, menuService, seedRefresh, syncPolicies } from './string.mjs'
import { savedMenu, sources } from './menus.mjs'
import { cityDirectory, zoneForArea } from './cities.mjs'
import { menuStore } from './menu-cache.mjs'
const cloud = !!process.env.PORT && !process.env.MEAL_LOCAL
const menuFor = menuService(undefined, Date.now, menuStore(cloud))
const cities = cityDirectory(menuStore(cloud,'.data/cities',{name:'city-listings-v1',consistency:'strong'}),
  undefined, undefined, {menuFor})
const openingCatalog = JSON.stringify({
  places: venues,
  menus: Object.fromEntries([...sources.keys()].map(id => [id, savedMenu(id)])),
  seedRefresh,
})
const active = new Map(),
  queues = new Map(),
  rate = new Map()
const cityLimit = new Error('City search limit')
let rateReset = Date.now() + 60000
async function read(k) {
  const snap = await readStored(k)
  if (snap?.data?.diningRefs) await loadContributions(snap.data, readStored)
  return snap
}
async function readStored(k) {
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
  if (m.members && m.id === k && !m.rechecking &&
      !['message','link','decline','settings','autoCheck','checkpoint'].includes(action)) m.noticeAt = m.seen
  if (cloud) {
    const result = await getStore({ name: 'meals', consistency: 'strong' }).setJSON(
      k,
      m,
      etag ? { onlyIfMatch: etag } : { onlyIfNew: true },
    )
    if (!result.modified) throw Object.assign(new Error('Changes were made elsewhere. Try again.'), { code: 'MEAL_CONFLICT' })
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
const checkoutJobs = checkoutRecovery({cloud,read:readStored,save,notify,queued})
if (biltConfig.staging) checkoutJobs.start()
const backgroundTables = cloud && availabilityWorker({
  read: readStored, save, queued, notify,
  enabled: () => biltConfig.member,
  remove: key => getStore({ name:'meals', consistency:'strong' }).delete(key),
})
const autoBookings = automaticBooking({
  read, save, notify, enabled: () => biltConfig.member,
  remove: key => cloud ? getStore({name:'meals',consistency:'strong'}).delete(key) :
    unlink('.data/' + key).catch(() => {}),
})
const push=alerts({read,save,queued,durable:cloud})
const watchers=new Map()
const pendingNotices=new Map()
// Rebuild the current recipients from the shared meal after a worker loss.
// No guest details are sent over sockets or written to a shared event queue.
const recentNotices = new Map()
function announceMeal(m, changed=false) {
  if (!m.noticeAt || m.noticeAt < Date.now()-3600000 || m.rechecking?.until>Date.now()) return
  if (!changed && (pendingNotices.has(m.id) || recentNotices.get(m.id)>Date.now())) return
  clearTimeout(pendingNotices.get(m.id))
  pendingNotices.set(m.id,setTimeout(async()=>{
    pendingNotices.delete(m.id)
    const current=(await read(m.id).catch(()=>null))?.data
    if(!current || current.rechecking?.until>Date.now()) return
    if(recentNotices.size>1000) recentNotices.delete(recentNotices.keys().next().value)
    recentNotices.set(m.id,Date.now()+30000)
    const events=notices(current)
    for(const key of Object.keys(current.reinvited||{}))
      if(!current.members[key] && !current.declines?.[key] && !current.booked) events.set(key,'invited')
    for(const [key,event] of events) void push.deliver(key,m.id,event).catch(()=>{})
  },900))
}
function notify(m,announce=true) {
  if(announce) announceMeal(m,true)

  for (const key of [...Object.keys(m.members), ...Object.keys(m.pending), ...Object.keys(m.reinvited||{})])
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

async function refreshRules(mid,places){
  if (!process.env.STRING_API_KEY?.trim()) return
  const evidence=new Map()
  const remaining=places.slice()
  async function collect(){
    while(remaining.length){
      const p=remaining.shift()
      const data=await recoveryPolicy(p).catch(()=>undefined)
      evidence.set(p.id,data)
    }
  }
  await Promise.all([collect(),collect()])
  if(!evidence.size) return
  await queued(mid,()=>retryWrite(async()=>{
    const snap=await read(mid),m=snap?.data
    if(!m||m.reserving) return
    let changed=false
    for(const place of m.places){
      if(m.booked && m.booked.pid !== place.id) continue
      if(evidence.has(place.id) && recordTermsCheck(place,evidence.get(place.id),m)) changed=true
    }
    if(changed){
      await save(mid,m,snap.etag)
      notify(m)
    }
  }))
}
const workerId = id()
const updateCheck = (mid, fn) => queued(mid, () => retryWrite(async () => {
  const snap = await read(mid)
  check(snap?.data && !snap.data.demo)
  return fn(snap.data, snap.etag)
}))
async function draftQuery(x,maxDiners) {
  // Read-only check before creating a meal. Never accept provider IDs from the browser.
  const place = x.pid ? venues.find(p => p.id === x.pid) || directoryVenue(x.pid) || (await cities.read(x.pid))?.place :
    x.candidate?.address && venue({name:x.candidate.name,address:x.candidate.address})
  check(place && Number.isInteger(x.count) && x.count > 0 &&
    x.count <= dinerLimit([place], maxDiners, x.time) &&
    typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
    Number.isInteger(x.time) && x.time >= 0 && x.time < 1440, 'Check the date, time and party size.')
  const timeZone = zoneForArea(typeof x.area === 'string' ? x.area.trim() : place.area)
  const plan = {date:x.date,time:x.time,count:x.count,timeZone}
  check(futureSeating(x.date,x.time,Date.now(),timeZone),'Choose a future table time.')
  return {place,plan}
}
async function batchSession(auth,options){
  const account=(await read(auth.store))?.data
  check(authenticated(account,auth) && (!options.publicTables || account.username === options.username),
    'Sign in again to check tables.')
  if (!options.publicTables) return {account, customer:liveMember(auth.token)}
  if (!biltConfig.member) return {account}
  await restoreBilt(auth,account)
  const state=memberState(auth.token)
  return {account, customer:state.tables && !(state.retryAt>Date.now()) ? liveMember(auth.token) : null}
}
function tableReader(auth,customer,until = Infinity) {
  return customer && {
    tools:customer.tools, booking:!!customer.booking, get retryAt(){return customer.retryAt},
    read(name,args,signal) {
      check(liveMember(auth.token)===customer && Date.now()<until,'Table check ended.')
      return customer.read(name,args,signal)
    },
  }
}
async function batch(mid,auth,rev,pid,auto=false,options={}){
  const {account,customer}=options.publicTables
    ? await queued(auth.store,()=>batchSession(auth,options)) : await batchSession(auth,options)
  const row=account.sessions.find(s=>s.token===auth.token)
  if(auto || options.resume) check(row.bilt && row.biltTablesUntil>Date.now() &&
    !(row.biltRetryAt>Date.now()),'Reconnect Bilt to resume.')
  if (!options.publicTables) check(!(customer.retryAt>Date.now()),'Bilt paused checks. Try again later.')
  const {job,snapshot,key}=await updateCheck(mid,async(m,etag)=>{
    const key=dinerKey(account,m)
    check(hash(key)===m.host && (!auto||(m.autoCheck && (m.recoverNeeded||options.resume))),'Host only.')
    if (auto) check(!cloud && m.autoUntil>Date.now() && m.autoLocal===hash(customer.connection),
      'Enable automatic checks on this connection.')
    const job=beginCheck(m,auto||options.resume?bookingRevision(m):rev,pid,auto,{...options,owner:workerId})
    await save(mid,m,etag)
    notify(m,false)
    return {job,snapshot:m,key}
  })
  const reader = auto || options.publicTables ? tableReader(auth,customer,auto ? snapshot.autoUntil : Infinity) : customer
  const results=await gather(job,snapshot,reader,undefined,recoveryPolicy,
    part=>updateCheck(mid,async(m,etag)=>{
      if(checkpoint(m,job,part)) await save(mid,m,etag,'checkpoint')
    }))
  if (customer) await queued(options.publicTables && auth.store,()=>persistBiltCalls(auth,customer))
  const view=await updateCheck(mid,async(m,etag)=>{
    check(finishCheck(m,job,results,options.publicTables ? undefined : customer?.retryAt),'The group changed. Review the latest table.')
    await save(mid,m,etag)
    notify(m)
    return getView(m,key)
  })
  const late=job.places.filter(p=>view.places.some(v=>v.id===p.id && v.termsPending))
  // A late answer should release only its own binding guard.
  for(const place of late) void refreshRules(mid,[{...place,termsPending:true}]).catch(()=>{})
  return view
}
function watch(mid,auth){
  clearTimeout(watchers.get(mid)?.timer)
  watchers.set(mid,{auth,until:memberState(auth.token).until||Date.now()})
}
async function enableChecks(m,auth,account,snap){
  const customer=liveMember(auth.token)
  // Bind pre-migration sessions to their current connection, then keep a
  // per-session index for immediate cleanup on disconnect or sign-out.
  const row=account.sessions.find(s=>s.token===auth.token)
  if(!customer.connection) customer.connection=id()
  if(!row.biltConnection) sealBilt(auth,account)
  if (backgroundTables) await backgroundTables.issue(m,auth,account,customer)
  else {
    m.autoUntil=Math.min(customer.until,Date.now()+900000)
    m.autoLocal=hash(customer.connection)
  }
  ;(row.biltGrants??={})[m.id]=m.autoGrant || m.autoLocal
  snap.etag=await save(auth.store,account,snap.etag)
}
async function stopChecks(auth,grants={}){
  for(const [mid,w] of watchers) if(w.auth.token===auth.token) watchers.delete(mid)
  if (backgroundTables) return backgroundTables.disconnect(auth,Object.values(grants))
  await Promise.allSettled(Object.entries(grants).map(([mid,ref])=>updateCheck(mid,async(m,etag)=>{
    if (!ref || m.autoLocal!==ref) return
    pauseChecks(m)
    await save(mid,m,etag,'checkpoint')
    notify(m,false)
  })))
}
// A guest can write on a different instance. The authorized worker polls only
// its active meals, and never copies the session key into a shared job.
setInterval(()=>{
  for(const [mid,w] of watchers) {
    if(w.until<=Date.now()) { watchers.delete(mid); continue }
    if(w.running || w.timer || w.reading) continue
    w.reading=true
    void read(mid).then(snap=>{
      if(!snap?.data || watchers.get(mid)!==w) return
      announceMeal(snap.data)
      settleInterrupted(snap.data)
      recover(snap.data)
    }).catch(()=>{}).finally(()=>{w.reading=false})
  }
},8000).unref()
function settleInterrupted(m){
  if(!m.rechecking || m.rechecking.until>Date.now() || (!m.rechecking.publicTables && m.rechecking.retries===0)) return
  void updateCheck(m.id,async(current,etag)=>{
    if(!settleLostCheck(current,m.rechecking.id)) return
    await save(current.id,current,etag)
    notify(current)
  }).catch(()=>{})
}
function recover(m){
  const w=watchers.get(m.id)
  if(!w || w.running || w.timer || w.until<=Date.now() || m.booked || m.reserving ||
      awaitingReplies(m) || !m.places.length || m.rechecking?.until>Date.now()) return
  const job=m.rechecking
  const resume=!job?.publicTables && job?.retries===0 && (!job.auto || m.autoCheck) && job.id
  if(!resume && !(m.recoverNeeded && m.autoCheck)) return
  // Legacy opt-ins require fresh consent. Never silently fall back to a
  // host session when a cloud grant is missing or expired.
  if ((!resume || job.auto) && (!(m.autoUntil>Date.now()) || (cloud && !m.autoGrant))) return
  const state=memberState(w.auth.token)
  if(!state.tables || state.retryAt>Date.now()) return
  w.timer=setTimeout(()=>{
    if(watchers.get(m.id)!==w) return
    w.timer=null
    w.running=true
    const work = m.autoGrant && (!resume || job.auto)
      ? backgroundTables.run(m.autoGrant)
      : batch(m.id,w.auth,null,null,resume ? job.auto : true,{resume})
    void work.catch(async()=>{
      // Losing a conditional claim is harmless. Retain the original worker
      // for later revisions unless its authorization is no longer valid.
      const account=(await read(w.auth.store).catch(()=>null))?.data
      if(watchers.get(m.id)===w && account && (!authenticated(account,w.auth) ||
        !account.sessions.find(s=>s.token===w.auth.token)?.bilt)) watchers.delete(m.id)
    }).finally(()=>{w.running=false})
  },700)
}
async function inviteAgain(m){
  for(const key of Object.keys(m.reinvited||{})){
    const k='inbox-'+key
    await queued(k,async()=>{
      const snap=await read(k)
      const data=snap?.data||{rev:0,invites:[]}
      data.invites=[...data.invites.slice(-29),m.id]
      await save(k,data,snap?.etag)
    })
  }
  notify(m)
}

function accountFeed(account, auth) {
  return exploreOrder(venues, diningSignals(auth?.token), account.profile.cuisine) ?? null
}

// Persist rate limits across cold starts, but never resurrect a disconnected
// session or overwrite an authorization from another process.
async function persistBiltCalls(auth, customer) {
  try {
    const snap = await read(auth.store)
    const row = snap?.data?.sessions.find(s => s.token === auth.token && s.until > Date.now())
    if (!row?.bilt || !auth.vaultKey || liveMember(auth.token) !== customer ||
        (row.biltTablesUntil && row.biltTablesUntil !== customer.until)) return
    if (mergeBiltCalls(auth,row,customer)) await save(auth.store, snap.data, snap.etag)
  } catch { /* A competing conditional write takes precedence. */ }
}

async function api(x, req, res, ip) {
  const auth = session(req.headers.cookie)
  const guest=x.action==='guestJoin'
  if(guest){
    const data=auth && (await read(auth.store))?.data
    check(!authenticated(data,auth),'Already signed in. Refresh your invitation.')
    x.guestName='guest~'+id()
  }
  const store = accountStore(x, guest?null:auth)
  const loggingIn = x.action === 'signup' || x.action === 'signin'
  if (loggingIn || guest || x.action === 'linkEmail') {
    const bucket = (guest?'guest:':'login:') + ip
    const count = rate.get(bucket) || 0
    check(count < (guest?45:15), 'Please wait a minute.')
    rate.set(bucket, count + 1)
  }
  // Speculative reads must not hold up creating the invitation.
  if (x.action === 'preloadTables' || x.action === 'planPolicy') {
    check(auth,'Sign in again to check tables.')
    const bucket = x.action + ':' + ip, n = rate.get(bucket) || 0
    check(n < 32,'Please wait a minute.')
    rate.set(bucket,n + 1)
    const {customer} = await queued(auth.store,()=>batchSession(auth,{publicTables:true,username:x.username}))
    const {place,plan} = await draftQuery(x,memberState(auth.token).maxDiners)
    if (x.action === 'planPolicy') {
      const branch = {...place, termsData:await recoveryPolicy(place)}
      const info = termsFor(branch,x.date,x.time,x.count)
      return {walk:!!(info.walk && !info.closed && !info.uncertain), closed:!!info.closed,
        maxDiners:info.state === 'confirmed' ? info.max : undefined}
    }
    const data = await checkTables(tableReader(auth,customer),plan,place,Date.now()+21000)
    if (customer) await queued(auth.store,()=>persistBiltCalls(auth,customer))
    if (!data?.times.length && !data?.partySizeIssue) return {}
    return {ticket:sealTables(auth,plan,place,data,customer?.connection),checked:data.checked,
      canAutoBook:!!customer?.booking && plan.count > 1 && data.times.some(t=>canOfferTime(plan,t,data.routes?.[t]))}
  }
  // A manual check holds only the meal lease. Keep the account queue free for
  // navigation, chat and changes to the plan while the listings load.
  if (x.action === 'checkTables') {
    check(auth && typeof x.mid === 'string' && /^[a-f0-9]{40}$/.test(x.mid), 'Invalid meal code.')
    const bucket = 'tables:' + ip, n = rate.get(bucket) || 0
    check(n < 8, 'Wait a minute before checking tables again.')
    rate.set(bucket, n + 1)
    return batch(x.mid,auth,x.rev,x.pid,false,{publicTables:true,remaining:x.remaining===true,username:x.username})
  }
  return queued(store, async () => {
    const snap = store && await read(store)
    // Legacy accounts stay at their original key so sessions, push devices
    // and existing meals survive. Only a password check can bind an address.
    if (x.action === 'linkEmail') {
      const old = oldAccountStore(x.oldUsername)
      return queued(old, async () => {
        const prior = await read(old)
        await verifyOldAccount(x, prior?.data)
        check(!prior.data.emailLogin || prior.data.emailLogin === store, 'This account already has an email.')
        check(!snap || snap.data.loginFor === old, 'That email is already in use.')
        // A competing signup can win the email slot. In that case the
        // owner may try another address without losing their old account.
        if (!prior.data.emailLogin) {
          prior.data.emailLogin = store
          const tag = await save(old, prior.data, prior.etag)
          try {
            if (!snap) await save(store, {loginFor:old, rev:0, sessions:[]})
          } catch (err) {
            if ((await read(store))?.data.loginFor !== old) {
              delete prior.data.emailLogin
              await save(old, prior.data, tag)
              throw err
            }
          }
        } else if (!snap) await save(store, {loginFor:old, rev:0, sessions:[]})
        return { linked:true }
      })
    }
    if (x.action === 'signin' && snap?.data.loginFor) {
      const old = snap.data.loginFor
      return queued(old, async () => {
        const prior = await read(old)
        const {account, token} = await signIn(x, prior?.data)
        await save(old, account, prior.etag)
        setSession(res, cloud, account, token)
        return { ...await dashboard(account, read), feed:null, bilt:memberState(hash(token), account) }
      })
    }
    if (loggingIn) {
      const { account, token } = await signIn(x, snap?.data)
      const source = x.action === 'signup' && auth && auth.store !== store
        ? (await read(auth.store))?.data : null
      if (x.action === 'signup' && x.upgradeFrom)
        check(source?.username === x.upgradeFrom && source.username.includes('~'),
          'Your session changed. Refresh before creating an account.')
      // Existing guest clients may still submit signup without upgradeFrom.
      if (source?.username.includes('~') && (x.upgradeFrom || authenticated(source, auth))) {
        await queued(auth.store,async()=>{
          const prior=await read(auth.store)
          upgradeAccount(account, prior?.data, auth)
          const sessions=prior.data.sessions
          prior.data.sessions=[]
          const tag=await save(auth.store,prior.data,prior.etag)
          try{
            await save(store,account,snap?.etag)
          }catch(error){
            prior.data.sessions=sessions
            await save(auth.store,prior.data,tag)
            throw error
          }
        })
      } else await save(store, account, snap?.etag)
      setSession(res, cloud, account, token)
      return { ...await dashboard(account, read), feed:null, bilt:memberState(hash(token), account) }
    }
    const visitor=guest && guestSession(x.guestName,x.declined?'Guest':x.name)
    if(guest){x.action='join';x.username=x.guestName}
    const account = visitor?.account || (authenticated(snap?.data, auth) ? snap.data : null)
    if (account && (['session','profile','create'].includes(x.action) || x.action.startsWith('bilt'))) await restoreBilt(auth, account)
    // Prune expired, inaccessible boxes and one-way meal signals on the next
    // authenticated visit. Reads already ignore both at the expiry deadline.
    if (account && x.action === 'session') {
      let expired = false
      for (const row of account.sessions) {
        if (row.biltGroup?.until <= Date.now()) { delete row.biltGroup; expired = true }
        if (row.biltUntil <= Date.now()) {
          for (const field of ['bilt','biltUntil','biltRetryAt','biltTablesUntil','biltConnection','biltGrants']) delete row[field]
          expired = true
        }
      }
      if (expired) await save(store,account,snap.etag).catch(() => {})
    }
    const saveBilt = async result => {
      sealBilt(auth, account)
      snap.etag = await save(store, account, snap.etag)
      return result
    }
    async function contribution(mid, profile) {
      return queued(mid, async () => {
        const meal = await read(mid)
        if (!meal) { check(!profile,'Meal unavailable.'); return }
        const m = meal.data, key = hash(dinerKey(account,m))
        if (profile) {
          const diner = m.members[key]
          check(!m.booked && !m.reserving && diner && !diner.declined && !diner.needsReply,
            'Join this meal before using dining preferences.')
          const row = account.sessions.find(s => s.token === auth.token)
          row.biltGroup = groupContribution(m,key,profile)
          await saveBilt()
          ;(m.diningRefs ??= {})[key] = {store, until:profile.until}
        } else {
          if (m.diningRefs?.[key]?.store !== store) return
          delete m.diningRefs[key]
        }
        await loadContributions(m,readStored)
        await save(mid,m,meal.etag,'vote')
        notify(m,false)
        return getView(m,dinerKey(account,m))
      })
    }
    const previousMeal = account?.sessions.find(s => s.token === auth?.token)?.biltGroup?.mid
    if (x.action === 'session') return {
      ...(account && x.invite !== true ? await dashboard(account, read) : { account: account ? publicProfile(account) : null }),
      ...(x.feed && account ? { feed: accountFeed(account, auth) } : {}),
      bilt: account ? memberState(auth.token, account) : biltConfig,
    }
    if (x.action === 'signout') {
      if (account) {
        const grants=account.sessions.find(s=>s.token===auth.token)?.biltGrants
        disconnectBilt(auth.token)
        account.sessions = account.sessions.filter(s => s.token !== auth.token)
        await save(store, account, snap.etag)
        await stopChecks(auth,grants)
        if (previousMeal) await contribution(previousMeal).catch(() => {})
      }
      setSession(res, cloud)
      return { account: null }
    }
    if (x.username !== account?.username || (!account && x.action !== 'read')) {
      res.statusCode = 401
      return { error: 'Sign in again to continue.' }
    }
    if(x.action==='pushKey') return {publicKey:await push.publicKey()}
    if(x.action==='pushSubscribe'){
      await push.subscribe(hash(account.key),auth,x.subscription)
      return {ok:true}
    }
    if (x.action === 'biltState') return memberState(auth.token, account)
    if (x.action === 'biltStart') return saveBilt(authorize(auth.token, x.mid, null, x.resumeChecks))
    if (x.action === 'biltFinish' || x.action === 'biltCancel') {
      const cancel = x.action === 'biltCancel'
      const result = await finishProfileLogin(auth.token, x.state, cancel ? null : x.authorizationCode)
      // Persist consumption even if Bilt declines the exchange.
      await saveBilt()
      if (cancel) return { cancelled:true }
      check(result === '/#bilt-connected/', 'Bilt couldn’t finish sign-in. Please start again.')
      return memberState(auth.token, account)
    }
    if (x.action === 'biltDiningCheck') {
      check(x.consent === true, 'Approve the one-time Bilt dining check first.')
      const customer = liveMember(auth.token)
      return checkMemberDining(customer,venues).finally(() => saveBilt())
    }
    if (x.action === 'biltDining') {
      const customer = liveMember(auth.token)
      check(typeof x.enabled === 'boolean', 'Choose whether to use private dining preferences.')
      const target = x.enabled && x.useMeal === true ? x.mid : ''
      if (x.enabled && x.useMeal === true) check(typeof target === 'string' && /^[a-f0-9]{40}$/.test(target))
      let profile, meal
      try {
        if (x.enabled) profile = customer.dining || await memberDining(customer, venues)
      } catch (error) {
        if (error.retryAt || error.message === 'Connect Bilt again.') {
          await saveBilt()
          throw error
        }
      }
      customer.dining = profile
      if (profile && target) meal = await contribution(target,profile)
      else await saveBilt()
      if (previousMeal && (!profile || previousMeal !== target)) {
        const old = await contribution(previousMeal)
        if (old?.id === x.mid) meal = old
      }
      return { bilt:memberState(auth.token,account), feed:accountFeed(account,auth), meal }
    }
    if (x.action === 'biltDisconnect') {
      const row=account.sessions.find(s=>s.token===auth.token)
      const grants=row.biltGrants
      delete row.biltGrants
      disconnectBilt(auth.token)
      await saveBilt()
      await stopChecks(auth,grants)
      if (previousMeal) await contribution(previousMeal).catch(() => {})
      return memberState(auth.token, account)
    }
    if (['biltAvailability','biltPlan'].includes(x.action)) {
      const {place,plan} = await draftQuery(x,memberState(auth.token).maxDiners)
      if (x.action === 'biltPlan') {
        const branch = {...place, termsData:await recoveryPolicy(place)}
        check(biltConfig.member, 'Bilt is unavailable.')
        return planOffer(liveMember(auth.token),auth.token,plan,branch).finally(() => saveBilt())
      }
      const {times,checked,routes} = await availability(liveMember(auth.token),plan,place)
        .finally(() => saveBilt())
      return {times,checked,routes}
    }
    if (x.action === 'profile') {
      updateProfile(account, x)
      await save(store, account, snap.etag)
      return { account: publicProfile(account), feed: accountFeed(account, auth) }
    }
    // Reserve a dashboard entry before committing a new seat. Reads verify membership.
    async function remember(mid) {
      if (account.meals.includes(mid)) return
      account.meals = [...account.meals.slice(-59), mid]
      await save(store, account, snap?.etag)
    }
    if (x.action === 'create') {
      const verified = await cities.resolve(x.places || [])
      const m = create({ ...x, ...account.profile, diet: x.diet ?? account.profile.diet,
        bookingDiet: x.diet == null ? account.profile.bookingDiet : x.bookingDiet,
        shareAllergies: typeof x.diet === 'string' ? x.shareAllergies : undefined }, account.key, verified)
      if (x.diners !== undefined) {
        const limit = dinerLimit(m.places, memberState(auth.token).maxDiners, m.time)
        const count = typeof x.diners === 'string' ? Number(x.diners) : x.diners
        check(Number.isInteger(count) && count >= 1 && count <= limit &&
          (!x.agreement || x.agreement.count === count), 'Choose a party of 1–' + limit + '.')
      }
      if (!x.agreement && x.diners !== undefined && Array.isArray(x.preload) && m.places.length) {
        m.draftCount = Number(x.diners)
        const row = account.sessions.find(s=>s.token===auth.token)
        for (const ticket of x.preload.slice(0,20)) stageTables(auth,row,m,ticket)
      }
      if(x.invitePrevious===true){
        check(typeof x.repeatFrom==='string' && /^[a-f0-9]{40}$/.test(x.repeatFrom))
        const prior=(await read(x.repeatFrom))?.data
        check(prior && !prior.demo && prior.host===hash(dinerKey(account,prior)),'Only the previous host can reuse a group.')
        m.reinvited=Object.fromEntries(Object.entries(prior.members)
          .filter(([key,u])=>key!==prior.host&&!u.declined&&!u.needsReply).map(([key])=>[key,true]))
      }
      if (x.agreement) {
        const request = x.agreement
        const place = m.places[request.index]
        check(Number.isInteger(request.index) && place && request.name === place.name &&
          (!m.reinvited || Object.keys(m.reinvited).length + 1 === request.count),
          'Review the venue and number of diners.')
        if (request.mode === 'walk') agreeOnTable(m,request,place)
        else {
          await autoBookings.issue(m,auth,liveMember(auth.token),place,request)
          // Consume this offer and remember the meal in one conditional account write.
          sealBilt(auth,account)
        }
      }
      await remember(m.id)
      if (process.env.STRING_API_KEY?.trim()) for (const p of m.places) p.termsPending = true
      await save(m.id, m)
      if (m.places.length) menuFor.recordShortlist()
      if(m.reinvited) await inviteAgain(m)
      void refreshRules(m.id,m.places).catch(()=>{})
      void warmMenus(m.places)
      return getView(m, account.key)
    }
    check(typeof x.mid === 'string' && /^[a-f0-9]{40}$/.test(x.mid), 'Invalid meal code.')
    // Removing a plan from one agenda does not cancel a group meal or a restaurant booking.
    if (x.action === 'removeMeal') {
      if (!account.hidden?.includes(x.mid) || account.meals.includes(x.mid)) {
        account.hidden=[...(account.hidden||[]).slice(-59),x.mid]
        account.meals = account.meals.filter(mid => mid !== x.mid)
        await save(store, account, snap.etag)
      }
      return { ok: true }
    }
    if (x.action === 'backup') {
      const meal = (await read(x.mid))?.data
      check(meal && meal.host === hash(dinerKey(account, meal)), 'Host only.')
      checkBackup(meal, x.rev)
      const bucket = 'backup:' + ip, n = rate.get(bucket) || 0
      check(n < 4, 'Wait a minute before searching for another backup.')
      rate.set(bucket, n + 1)
      const ids = Array.isArray(x.ids) ? x.ids.filter(id => typeof id === 'string' && id.length < 80).slice(0, 20) : []
      const verified = await cities.resolve(ids.map(id => ({ id })))
      await restoreBilt(auth, account)
      const customer = memberState(auth.token).tables ? liveMember(auth.token) : null
      try { return await findBackup(meal, ids, verified, customer) }
      finally { if (customer) await persistBiltCalls(auth, customer) }
    }
    if(x.action==='biltBatch'){
      const view=await batch(x.mid,auth,x.rev,x.pid,false,{remaining:x.remaining===true})
      if(view.autoCheck) watch(x.mid,auth)
      return view
    }
    if(x.action==='favorite'){
      const meal=(await read(x.mid))?.data
      check(meal && member(meal,dinerKey(account,meal)),'Join the meal first.')
      const place=meal.places.find(p=>p.id===x.pid)
      check(place,'Restaurant unavailable.')
      const {id,name,address,kind,book,img,picture,cityId,area,lat,lon}=place
      const others=(account.favorites||[]).filter(p=>p.id!==id)
      account.favorites=x.ok?[{id,name,address,kind,book,img,picture,cityId,area,lat,lon},...others.slice(0,19)]:others
      await save(store,account,snap.etag)
      return {account:publicProfile(account)}
    }
    let found
    if (x.action === 'biltTables') {
      const meal = (await read(x.mid))?.data
      check(meal && meal.host === hash(dinerKey(account, meal)) && bookingRevision(meal) === x.rev && !awaitingReplies(meal),
        'Review the latest meal before checking.')
      found = await lookup(liveMember(auth.token), meal, x.pid).finally(() => saveBilt())
    }
    return queued(x.mid, async () => {
      const mealSnap = await read(x.mid)
      const m = mealSnap?.data
      check(m && !m.demo, 'Meal unavailable or expired.')
      const key = dinerKey(account, m)
      if (x.action === 'attachTables') {
        check(m.host === hash(key),'Host only.')
        const row = account.sessions.find(s=>s.token===auth.token)
        if (stageTables(auth,row,m,x.ticket)) {
          await save(m.id,m,mealSnap.etag,'checkpoint')
          notify(m,false)
        }
        return getView(m,key)
      }
      if (x.action === 'read') {
        const view=getView(m,key,x.code)
        // Active meals can predate the parser, including branches where the
        // old parser found nothing. Recheck off the read and write queues.
        if (view.me && !view.me.declined && !m.reserving && process.env.STRING_API_KEY?.trim()) {
          const stale = m.places.filter(p => (!m.booked || p.id === m.booked.pid) && termsRefreshDue(p.termsData))
          if (stale.length) void refreshRules(m.id, stale).catch(() => {})
        }
        if(view.me && !view.me.declined) {
          announceMeal(m)
          settleInterrupted(m)
        }
        // A host reconnect can re-arm an unprocessed RSVP on a new server.
        if(view.host && auth && (view.autoCheck || view.recoverNeeded) && !m.booked && !m.reserving){
          const w=watchers.get(m.id)
          if((!w || w.until<=Date.now()) && account.sessions.find(s=>s.token===auth.token)?.bilt){
            await restoreBilt(auth,account)
            if(memberState(auth.token).tables) watch(m.id,auth)
          }
          if(!watchers.get(m.id)?.timer) recover(m)
        }
        return view
      }
      if (x.action.startsWith('bilt')) {
        check(!m.agreement,'Stop automatic confirmation before changing tables.')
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
          const place = m.places.find(p => p.id === found.pid)
          const checkTerms = process.env.STRING_API_KEY?.trim() && !currentTerms(place.termsData)
          if (checkTerms) place.termsPending = true
          await persist()
          if (checkTerms) void refreshRules(m.id, [place]).catch(()=>{})
        } else if (x.action === 'biltPreview') {
          const preview = await previewBooking(liveMember(auth.token),auth.token,m,x)
            .catch(async error => {
              if (error.message === m.checkError) await persist()
              throw error
            }).finally(() => saveBilt())
          return preview
        } else if (x.action === 'biltReserve') {
          let first = true
          await reserve(liveMember(auth.token),auth.token,m,x,async () => {
            // Consume the ticket using the account ETag before locking the meal.
            if (first) await saveBilt()
            first = false
            await persist()
          }).catch(async error => {
            if (first && error.message === m.checkError) await persist()
            throw error
          }).finally(() => saveBilt())
        } else if (['biltPrepare','biltCheckout','biltStatus'].includes(x.action)) {
          check(biltConfig.staging, 'Staging Checkout is available on the host laptop.')
          if (x.action !== 'biltStatus') {
            const bucket = 'cart:' + ip
            const n = rate.get(bucket) || 0
            check(n < 8, 'Wait a minute before opening another test cart.')
            rate.set(bucket, n + 1)
          }
          if(x.action!=='biltStatus') check((m.booked||match(m).open[0])?.pid==='gran',
            'Choose a current Gran Morsi table first.')
          const cart = await cartFor(m,x,async () => {
            await persist()
            await checkoutJobs.track(m)
          })
          return { meal:getView(m,key), cart }
        } else check(false,'Unknown action.')
        return getView(m,key)
      }
      if(x.action==='autoCheck' && x.enabled===true){
        await restoreBilt(auth,account)
        check(memberState(auth.token).tables,'Connect Bilt to check live tables.')
      }
      if (x.action === 'add' && x.backupRev != null) {
        check(m.host === hash(key), 'Host only.')
        checkBackup(m, x.backupRev)
      }
      const verified = x.action === 'add' ? await cities.resolve([x.place]) : undefined
      const rename=!guest && ['reply','join'].includes(x.action) && account.username.startsWith('guest~') &&
        account.profile.name==='Guest' && !x.declined && typeof x.name==='string' && x.name.trim()
      if(rename) updateProfile(account,{...account.profile,name:x.name})
      const previous=partyKey(m)
      const oldAgreement = m.agreement
      const oldGrant = m.autoGrant
      const extra = mutate(m, key, { ...x, name: account.profile.name }, verified)
      if (previous !== partyKey(m) || x.action === 'edit') applyDraftTables(m)
      if (x.action === 'add' && process.env.STRING_API_KEY?.trim()) m.places.at(-1).termsPending = true
      if (x.action==='autoCheck' && m.autoCheck) await enableChecks(m,auth,account,snap)
      finishWalkIn(m)
      const view = getView(m, key, x.code)
      if (rename && account.meals.includes(m.id)) await save(store,account,snap.etag)
      if (x.action === 'join') await remember(m.id)
      // Declining an invitation leaves the party unchanged. A member withdrawing
      // via "reply" still invalidates the host's review.
      const action = x.action === 'join' && view.me?.declined ? 'decline' : x.action
      await save(m.id, m, mealSnap.etag, action)
      if(guest) setSession(res,cloud,account,visitor.token)
      if (oldAgreement?.mode === 'reserve') {
        if (!m.agreement) await autoBookings.revoke(m.id).catch(()=>{})
        else if (allConfirmed(m) || m.agreement.until <= Date.now()) {
          try {
            if (cloud) await syncPolicies(getStore({name:'venue-policies-v1',consistency:'strong'}),true)
            await autoBookings.run(m.id)
          } catch { console.warn('Automatic reservation check interrupted.') }
          const latest = (await read(m.id)).data
          return { ...getView(latest,key,x.code), ...((guest||rename) && {guestAccount:publicProfile(account)}), ...extra }
        }
      }
      if(x.action==='autoCheck'){
        if (oldGrant && backgroundTables) await backgroundTables.revoke(oldGrant).catch(()=>{})
        if(m.autoCheck) { watch(m.id,auth); recover(m) }
        else watchers.delete(m.id)
      }
      if(previous!==partyKey(m)||['add','edit','proceed','reopen'].includes(x.action)) recover(m)
      if (x.action === 'add') {
        if (m.places.length === 1) menuFor.recordShortlist()
        void menuFor(m.places.at(-1))
        void refreshRules(m.id,[m.places.at(-1)]).catch(()=>{})
      }
      notify(m,!['message','link','decline','settings','autoCheck'].includes(action))
      return { ...view, ...((guest||rename) && {guestAccount:publicProfile(account)}), rev: m.rev, bookingRev: bookingRevision(m), ...extra }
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
    if (path === '/webhooks/bilt' && req.method === 'POST') {
      const key = process.env.BILT_WEBHOOK_PUBLIC_KEY
      if (!key || !biltConfig.staging) return res.writeHead(404).end()
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        if ((size += chunk.length) > 65536) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      let event
      try { event = signedCheckout(req.headers,Buffer.concat(chunks),key) } catch {}
      if (!event) return res.writeHead(400).end()
      try { await checkoutJobs.receive(event) } catch (error) {
        if (error.code === 'CHECKOUT_CONFLICT') return res.writeHead(409).end()
        throw error
      }
      return res.writeHead(204).end()
    }
    if (path === '/auth/bilt/callback' && req.method === 'GET') {
      const auth = session(req.headers.cookie)
      res.setHeader('Referrer-Policy','no-referrer')
      const dest = await queued(auth?.store, async () => {
        const snap = auth && await read(auth.store)
        if (!authenticated(snap?.data, auth)) return '/#bilt-error'
        await restoreBilt(auth, snap.data)
        let resume
        const result = await finishLogin(auth.token, url.searchParams,mid=>{resume=mid})
        sealBilt(auth, snap.data)
        snap.etag=await save(auth.store, snap.data, snap.etag)
        // Only the encrypted, state-validated login can carry an explicit
        // reconnect request. A return URL alone never enables a check.
        if (resume && memberState(auth.token).tables) await queued(resume,async()=>{
          const meal=await read(resume), m=meal?.data
          if (!m || m.booked || m.reserving) return
          const key=dinerKey(snap.data,m)
          if (hash(key)!==m.host || !getView(m,key).autoPaused) return
          const oldGrant=m.autoGrant
          mutate(m,key,{action:'autoCheck',enabled:true})
          await enableChecks(m,auth,snap.data,snap)
          await save(m.id,m,meal.etag,'autoCheck')
          if (oldGrant && backgroundTables) await backgroundTables.revoke(oldGrant).catch(()=>{})
          watch(m.id,auth)
          recover(m)
          notify(m,false)
        }).catch(()=>{}) // Keep the successful sign-in and offer manual enable on conflict.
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
    if (path === '/city-restaurants' && ['GET','POST'].includes(req.method)) {
      const id = url.searchParams.get('city')
      const bucket = 'city:' + (req.headers['x-nf-client-connection-ip'] || req.socket.remoteAddress)
      check(req.headers['sec-fetch-site'] !== 'cross-site', 'Choose a listed city.')
      let query = ''
      if (req.method === 'POST') {
        check(req.headers['content-type'] === 'text/plain')
        req.setEncoding('utf8')
        for await (const chunk of req) {
          query += chunk
          check(query.length <= 100)
        }
        check(/[\p{L}\d]/u.test(query) && !/[@:/\p{C}]/u.test(query), 'Enter a restaurant name.')
      }
      check(cities.known(id) || (id === null && query), 'Choose a listed city.')
      function count(key, limit) {
        const used = rate.get(key) || 0
        if (used >= limit) throw cityLimit
        rate.set(key, used + 1)
      }
      res.setHeader('Content-Type','application/x-ndjson')
      const send = row => {
        if (res.destroyed) return
        // Let the browser reuse a ready city after reload. Never cache a miss.
        if (!query && !res.headersSent && row.place) res.setHeader('Cache-Control','private, max-age=600')
        res.write(JSON.stringify(row)+'\n')
      }
      try {
        count('city', 60)
        count(bucket + ':requests', 30)
        const preview = url.searchParams.get('preview') === '1' ? token => send({photo:token}) : undefined
        await cities.stream(id, send, preview, () => count(bucket, 10), query)
        send({done:true})
      } catch (error) {
        if (error === cityLimit) {
          res.statusCode = 429
          res.setHeader('Retry-After', Math.max(1, Math.ceil((rateReset - Date.now()) / 1000)))
        }
        send({error:true})
      }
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
      const preview=x.action==='venueMenu' && x.preview===true
      const bucket=(preview?'preview:':x.action==='read'?'read:':'actions:')+ip
      const count=rate.get(bucket)||0
      check(count<(preview?180:x.action==='read'?900:450),'Please wait a minute.')
      rate.set(bucket,count+1)
      // Read shared policy evidence separately from the meal and account
      // queues. Only a policy or booking check ever waits on a live page.
      const publicSession = x.action === 'session' && !session(req.headers.cookie)
      if (cloud && !publicSession && !['locations','venueMenu'].includes(x.action)) {
        const booking = ['menu','confirm','biltPlan','biltPreview','biltReserve','biltPrepare','biltCheckout'].includes(x.action)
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
        return res.end(JSON.stringify({ ...policyStatus(policy), policyReview:cachedPolicy(p.id).policyReview }))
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
      // Production serves the same JSON with gzip encoding at this path.
      if (file === 'us-cities.bin') file = 'us-cities.json'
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
    if (e.retryAt > Date.now()) {
      const seconds = Math.max(1, Math.ceil((e.retryAt - Date.now()) / 1000))
      res.writeHead(429, {'Retry-After':seconds})
      return res.end(JSON.stringify({error:'Wait ' + seconds + ' seconds before checking Bilt again.'}))
    }
    if (e.message === 'Connect Bilt again.') {
      res.writeHead(400)
      return res.end(JSON.stringify({error:e.message}))
    }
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
setInterval(() => {
  rate.clear()
  rateReset = Date.now() + 60000
}, 60000).unref()
setInterval(() => {
  for (const c of sockets.clients) if (c.readyState === 1) c.ping()
}, 18000).unref()
server.listen(Number(process.env.PORT) || 4130, cloud ? undefined : '127.0.0.1')
