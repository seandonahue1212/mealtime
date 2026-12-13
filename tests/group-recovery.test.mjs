// Offline release rehearsal. No credentials, real provider requests or reservation submissions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { dashboard } from '../netlify/server/accounts.mjs'
import { alerts, notices } from '../netlify/server/alerts.mjs'
import { availabilityWorker } from '../netlify/server/availability-worker.mjs'
import { applyLookup, lookup, previewBooking } from '../netlify/server/bilt.mjs'
import { advanceRevision, bookingRevision, create, getView, hash, id, mutate, people } from '../netlify/server/meal.mjs'
import { purpose, resumeMember } from '../netlify/server/member.mjs'
import { applyTerms, beginCheck, finishCheck, gather } from '../netlify/server/recovery.mjs'
import { extractTerms, termsVersion } from '../netlify/server/terms.mjs'

const tool = (name, ...required) => ({ name, purpose:purpose(name),
  inputSchema:{ required, properties:Object.fromEntries(required.map(k => [k,{}])) } })
const tools = [tool('search_restaurants','query'), tool('get_restaurant_availability','restaurant_id','date','party_size')]
const branches = ['first','price','backup'].map((id,i) => ({
  id, name:['Alder Room','Birch Cafe','Cedar Kitchen'][i], address:(21 + i) + ' Test Street, New York',
}))
const cases = [
  { label:'A', affected:1, shift:15, limit:91, offline:'disabled', returnSeconds:30 },
  { label:'B', affected:3, shift:-15, limit:103, offline:'retry', returnSeconds:60 },
  { label:'C', affected:5, shift:20, limit:110, offline:'replay', returnSeconds:250, unavailable:true },
]

for (const scenario of cases) test('combined six-diner recovery ' + scenario.label, async t => {
  const { affected, shift, limit, offline, unavailable } = scenario
  const start = performance.now()
  let clock = Date.now(), stage = 'five'
  t.mock.method(Date, 'now', () => clock)
  const until = clock + 900000
  const keys = Array.from({length:6}, () => id())
  const identities = keys.map(key => ({ key, token:id(), store:'account-' + id() }))
  const preference = i => ({
    name:'Diner ' + i, diet:'hidden-diet-' + i, cuisine:'hidden-choice-' + i, shareAllergies:false,
    budget:i === 2 ? limit : 150 + i,
    start:i === affected && shift < 0 ? 1170 : 1110, end:i === affected && shift > 0 ? 1170 : 1230,
  })
  const date = '2099-06-10'
  const meal = create({ ...preference(0), date, time:1170, area:'Tribeca', invite:true,
    places:[{id:'white'}, ...branches] }, keys[0], new Map(branches.map(p => [p.id,p])))
  const token = identities[0].token
  const member = await resumeMember({ access_token:'mock-bearer', session:'mock-handle', until,
    tools, booking:tool('make_reservation','slot_id') })
  member.connection = id()
  const calls = [], deliveries = [], failures = [], actions = []
  let failedPush = 0, completed = 0, rejected = 0, policyReads = 0

  // Never let a swallowed provider exception mask an unexpected call or leak.
  const guarded = fn => async (...args) => {
    try { return await fn(...args) }
    catch (error) { failures.push(error); throw error }
  }
  const replacement = 1170 - Math.sign(shift) * 20
  function supply(pid) {
    if (stage === 'five') return pid === 'white' ? [1170] : []
    if (pid === 'first') {
      if (stage === 'question') return [1170 + shift]
      if (stage === 'fit') return [1170]
      // A smaller change in the refused direction must not trigger a new ask.
      return [1170 + Math.sign(shift) * 5]
    }
    if (['price','changed'].includes(stage)) {
      if (pid === 'price') return [1170]
      if (pid === 'backup' && (stage === 'changed' || !unavailable)) return [replacement]
    }
    return []
  }
  t.mock.method(globalThis, 'fetch', guarded(async (url, {body}) => {
    assert.equal(url, 'https://mcp.bilt.com/mcp')
    const {method,params} = JSON.parse(body)
    assert.equal(method,'tools/call')
    const {name,arguments:args} = params
    calls.push({ stage, name })
    let structuredContent
    if (name === 'search_restaurants') {
      const branch = meal.places.find(p => p.name === args.query)
      assert.deepEqual(args,{query:branch.name})
      structuredContent = {restaurants:[{ id:'mock-' + branch.id, name:branch.name, address:branch.address }]}
    } else {
      assert.equal(name,'get_restaurant_availability')
      const branch = meal.places.find(p => 'mock-' + p.id === args.restaurant_id)
      assert.deepEqual(args, {restaurant_id:'mock-' + branch.id, date, party_size:stage === 'five' ? 5 : 6})
      if (unavailable && branch.id === 'backup' && stage === 'changed') return new Response('', {status:503})
      structuredContent = {slots:supply(branch.id).map(time => ({
        time:Math.floor(time / 60) + ':' + String(time % 60).padStart(2,'0'), slot_id:'opaque-' + time,
      }))}
    }
    return Response.json({result:{structuredContent}})
  }))
  const policy = async p => {
    policyReads++
    const price = p.id === 'price' ? stage === 'changed' ? 129 : 84 : 70
    const url = 'https://example.org/' + p.id
    const text = p.id === 'white' ? 'For parties of 6 or more a $2,500 minimum spend is required.' :
      'For parties of 6 or more a set menu is required at $' + price + ' per person.'
    return { version:termsVersion, checkedAt:Date.now(), rules:extractTerms(text,url), url }
  }

  // The foreground app and each cold worker share only serialized records.
  const records = new Map()
  const io = {
    key:randomBytes(32).toString('hex'), policy,
    read:async k => structuredClone(records.get(k)),
    list:async prefix => [...records.keys()].filter(k => k.startsWith(prefix)),
    remove:async k => records.delete(k), queued:(_,run) => run(),
    async save(k, data, etag, action) {
      if (records.get(k)?.etag !== etag) throw Object.assign(Error('conflict'), {code:'MEAL_CONFLICT'})
      advanceRevision(data,action)
      records.set(k, { data:JSON.parse(JSON.stringify(data)), etag:id() })
      if (k === meal.id && stage === 'question' && data.checkResult && !data.rechecking) completed++
    },
    schedule:() => {}, // A lost process cannot run its own retry timer.
    send:async (device, body, {TTL}) => {
      const i = Number(device.endpoint.split('/').at(-1))
      const event = notices(current()).get(hash(keys[i]))
      const payload = JSON.parse(body)
      if (offline === 'retry' && i === affected && !failedPush) {
        try { assert.deepEqual(payload,{mid:meal.id,question:true}) }
        catch { failures.push('unsafe retry') }
        failedPush++
        throw Object.assign(Error('offline'),{ statusCode:503 })
      }
      deliveries.push({ i, event, body:payload, TTL })
    },
    async notify(m, announce) {
      if (!announce) return
      for (const [key,event] of notices(m)) {
        const dispatch = () => alerts(io).deliver(key,m.id,event)
        await Promise.all([dispatch(),dispatch()])
      }
    },
  }
  const current = () => structuredClone(records.get(meal.id).data)
  const view = (i = 0) => getView(current(),keys[i])
  const persist = (m, action) => io.save(meal.id,m,records.get(meal.id)?.etag,action)
  async function act(i, action, params) {
    const m = current()
    const answer = mutate(m,keys[i],{action, rev:bookingRevision(m), ...params})
    actions.push({i,action})
    await persist(m,action)
    return answer
  }
  await persist(meal)
  for (const [i, auth] of identities.entries()) {
    await io.save(auth.store, { key:auth.key, profile:{}, meals:[meal.id], sessions:[{
      token:auth.token, until:until + 60000,
      ...(i === 0 && { bilt:'simulated', biltConnection:member.connection, biltTablesUntil:until }),
    }] })
    if (offline === 'disabled' && i === affected) continue
    await alerts(io).subscribe(hash(auth.key),auth,{
      endpoint:'https://fcm.googleapis.com/fcm/send/' + i,
      keys:{ auth:'a'.repeat(22), p256dh:'x'.repeat(87) },
    })
  }
  const { code } = await act(0,'link')
  const join = i => act(i,'join',{...preference(i), code, replyTime:1170})
  for (let i=1; i<5; i++) await join(i)
  const five = current()
  const oldData = await lookup(member,five,'white')
  applyLookup(five,oldData)
  applyTerms(five.places[0], await policy(five.places[0]))
  await persist(five)
  assert.deepEqual(view().proposal,{pid:'white',time:1170})
  await act(0,'propose',view().proposal)
  await act(0,'autoCheck',{enabled:true})
  const enabled = current(), owner = identities[0]
  await availabilityWorker(io).issue(enabled,owner,records.get(owner.store).data,member)
  await persist(enabled)
  const staleFive = { ...view().proposal, rev:view().bookingRev }
  const sinceJoin = Date.now()
  await join(5)
  const afterJoin = actions.length
  const original = people(current()).map(u => structuredClone(u))
  function devices(pid, time) {
    const host = view()
    assert.deepEqual(host.proposal,pid ? {pid,time} : undefined)
    for (const [i,key] of keys.entries()) {
      const v = getView(current(),key)
      assert.equal(v.id,meal.id)
      assert.equal(v.guests.length,6)
      assert.equal(new Set(v.guests.map(g => g.id)).size,6)
      assert.deepEqual(v.proposal,host.proposal)
      assert.deepEqual(v.timing,host.timing)
      assert(!v.booked && !v.reserving)
      const {me, ...publicView} = v
      assert.equal(me.id,original[i].id)
      assert.equal(me.budget,original[i].budget)
      assert.equal(me.diet,original[i].diet)
      assert.doesNotMatch(JSON.stringify(publicView),/hidden-|"(?:diet|budget|cuisine|shareAllergies|termsData|autoGrant|start|end)"|mock-|opaque-/)
      if (i !== affected) assert.equal(v.ask,null)
    }
  }
  devices()
  assert.equal(view().statuses.white,'review')
  assert.equal(view().timing.checkedAt,null)
  assert.throws(() => applyLookup(current(),oldData), /changed/)
  await assert.rejects(previewBooking(member,token,current(),staleFive), /latest table/)
  rejected += 2

  stage = 'question'
  const pending = current()
  const lost = beginCheck(pending, bookingRevision(pending), null, true)
  await persist(pending)
  // The first worker exits after its claim. Two fresh workers race on the
  // next simulated scheduled run while both host and recipient are offline.
  clock += 60000
  const twins = () => Promise.all([availabilityWorker(io).tick(),availabilityWorker(io).tick()])
  await twins()
  const recoveredIn = Date.now() - sinceJoin
  assert.equal(completed,1)
  assert.equal(current().checkResult.retries,1)
  assert.equal(calls.filter(c=>c.stage==='question' && c.name===tools[1].name).length,3)
  assert.equal(finishCheck(current(),lost,[]),false)
  rejected++
  assert.deepEqual([...notices(current()).keys()],[hash(keys[affected])])
  assert.equal(view().timing.state,'waiting')
  devices()
  clock += scenario.returnSeconds * 1000
  if (offline === 'retry') {
    assert.equal(deliveries.length,0)
    assert.equal((await io.list('push-retry-v1-')).length,1)
    await alerts(io).retry()
    assert.equal(deliveries.length,1)
    assert.equal((await io.list('push-retry-v1-')).length,0)
  }
  await twins()
  assert.equal(completed,1)
  const account = records.get(identities[affected].store).data
  const inbox = (await dashboard(account,io.read)).meals[0]
  const ask = view(affected).ask
  assert.equal(inbox.ask,1170 + shift)
  assert.equal(ask.time,inbox.ask)
  assert.equal(inbox.timing.expiresAt - Date.now(), (300 - scenario.returnSeconds) * 1000)
  assert.equal(deliveries.length,offline === 'disabled' ? 0 : 1)
  assert.equal(failedPush,offline === 'retry' ? 1 : 0)
  const response = { keyReply:ask.key, yes:false }
  await act(affected,'respond',response)
  assert.throws(() => mutate(current(), keys[affected], {action:'respond',...response,yes:true}), /proposal has changed/)
  rejected++
  assert(!view().waiting)
  devices()

  async function check(next) {
    actions.push({i:0,action:'check'})
    stage = next
    clock += 1000
    const m = current()
    const job = beginCheck(m,bookingRevision(m))
    const results = await gather(job,m,member,lookup,policy)
    assert(finishCheck(m,job,results))
    await persist(m)
    await io.notify(m,true)
    assert(!view().waiting)
  }
  await check('fit')
  devices('first',1170)
  const vanished = current()
  stage = 'vanished'
  actions.push({i:0,action:'review'})
  const seat = { ...view().proposal, rev:view().bookingRev }
  await assert.rejects(previewBooking(member,token,vanished,seat),/no longer available/)
  await persist(vanished)
  devices()
  assert.match(view().checkError,/no longer available/)
  await assert.rejects(previewBooking(member,token,current(),seat),/latest table/)
  rejected++
  await check('price')
  devices('price',1170)
  assert.match(view().places.find(p => p.id === 'price').terms,/\$84 per person required/)
  const cheap = { ...view().proposal, rev:view().bookingRev }
  // Keep the provider's seat and party identical. Only the new menu price
  // should move this choice out of the feasible set.
  await check('changed')
  assert.equal(view().statuses.price,'review')
  const changed = view().places.find(p => p.id === 'price')
  assert.match(changed.terms,/\$129 per person required/)
  assert.equal(changed.termsState,'confirmed')
  assert.deepEqual(changed.times,[1170])
  for (const rev of [cheap.rev, view().bookingRev])
    await assert.rejects(previewBooking(member,token,current(),{...cheap,rev}), /latest table/)
  rejected += 2
  if (unavailable) {
    devices()
    assert.equal(view().progress.failed,1)
    assert.equal(view().places.find(p => p.id === 'backup').checkFailed,true)
    assert.notEqual(view().statuses.backup,'sold')
    assert.match(view().checkError,/direct check/)
  } else {
    devices('backup',replacement)
    const option = view().places.find(p => p.id === 'backup')
    assert(!option.termsPending && !option.termsUnclear)
    assert.equal(option.termsState,'confirmed')
    assert.match(option.terms,/\$70 per person required/)
    assert(original.every(u => u.start <= replacement && u.end >= replacement && u.budget >= 70))
    assert.equal(view().timing.expiresAt,Date.now() + 300000)
    actions.push({i:0,action:'review'})
    const preview = await previewBooking(member,token,current(),{...view().proposal,rev:view().bookingRev})
    assert.equal(preview.time,replacement)
    assert.equal(preview.count,6)
  }
  await io.notify(current(),true)
  assert.deepEqual(failures,[])
  assert.deepEqual(people(current()),original)
  const followup = actions.slice(afterJoin)
  const guests = followup.filter(a => a.i !== 0)
  assert.deepEqual(guests,[{i:affected,action:'respond'}])
  const repeated = followup.filter(a => a.action === 'reply').length
  assert.equal(repeated,0)
  const unique = new Set()
  for (const {i,event,body,TTL} of deliveries) {
    assert(event)
    assert.equal(i,event.startsWith('ask-') ? affected : 0)
    assert.deepEqual(body,{mid:meal.id,question:event.startsWith('ask-')})
    assert(TTL > 0 && TTL <= (body.question ? 240 : 300))
    unique.add(i + ':' + event)
  }
  assert.equal(deliveries.length,unique.size)
  assert.equal(deliveries.length,(offline === 'disabled' ? 0 : 1) + (unavailable ? 2 : 3))
  const inventory = calls.filter(c => c.name === tools[1].name).length
  t.diagnostic(JSON.stringify({ group:scenario.label, outcome:unavailable ? 'direct check' : 'reviewable',
    privateActions:guests.length, hostChecks:followup.filter(a => a.action === 'check').length,
    hostReviews:followup.filter(a => a.action === 'review').length, repeatedReplies:repeated,
    capturedPushes:deliveries.length, failedPushAttempts:failedPush,
    duplicates:deliveries.length-unique.size, rejectedStale:rejected, searches:calls.length-inventory,
    inventory, policyReads,
    simulatedRecoveryMs:recoveredIn, simulatedResolutionMs:Date.now()-sinceJoin,
    localExecutionMs:Math.round(performance.now()-start) }))
})
