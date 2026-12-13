import assert from 'node:assert/strict'
import test from 'node:test'
import { termsVersion } from '../netlify/server/terms.mjs'
import { create, hash, getView, match, mutate, people, bookingRevision } from '../netlify/server/meal.mjs'
import { recoveryPolicy, beginCheck, checkpoint, finishCheck, gather, retryWrite, settleLostCheck } from '../netlify/server/recovery.mjs'
import { alerts, notices } from '../netlify/server/alerts.mjs'
import { previewBooking } from '../netlify/server/bilt.mjs'

const date = '2099-01-17'
function dinner(ids = ['gran', 'pep']) {
  const m = create({ places: ids.map(id => ({ id })), date, time: 960, area: 'Tribeca',
    invite: true, start: 930, end: 1050, name: 'Host' }, 'h')
  m.autoCheck = true
  return m
}
function join(m, key = 'g') {
  const { code } = mutate(m, 'h', { action: 'link' })
  mutate(m, key, { action: 'join', code, name: 'Diner', start: 930, end: 1050 })
}
const inventory = (m, pid, times = [1005]) => ({ pid, plan: 1, count: people(m).length,
  date, times, restaurant: pid + '-provider', routes: {}, checked: Date.now() })
test('automatic checks keep a later service but skip a full-window party exclusion', () => {
  const m = dinner(['bubby', 'odeon'])
  for (let i = 0; i < 6; i++) join(m, 'guest-' + i)
  const job = beginCheck(m, m.rev, undefined, true)
  assert.deepEqual(job.ids, ['bubby'])
  finishCheck(m, job, [{ pid: 'bubby', data: inventory(m, 'bubby', [960, 1005]), policyDone: true }])
  assert.deepEqual(match(m).open.map(s => s.time), [1005])
})
test('two slow rules do not block other inventory, pending seats cannot reach a booking tool', async () => {
  const m = dinner(['gran','pep','odeon'])
  const job = beginCheck(m, m.rev)
  job.until = Date.now() + 1080
  const results = await gather(job, m, {}, async (_, m, pid) => inventory(m, pid), () => new Promise(() => {}))
  assert.equal(results.filter(r => r.data).length, 3)
  assert(finishCheck(m, job, results))
  const view = getView(m, 'h')
  assert.equal(view.open.length, 3)
  assert.equal(view.progress.pending, 3)
  assert(view.places.every(p => p.termsPending && p.termsUnclear))
  await assert.rejects(previewBooking({}, 'h', m, { ...view.open[0], rev: bookingRevision(m) }), /terms/)
})
test('5 of 8 checked, remaining venues are isolated, failure is distinct from sold out', () => {
  const m = dinner(['gran','pep','odeon','bubby','nobu','white','tamarind','nyc-50179899'])
  const job = beginCheck(m, m.rev, null, true)
  assert.equal(job.ids.length, 5)
  finishCheck(m, job, job.ids.map(pid => ({ pid, data: inventory(m,pid,[]), policyDone:true })))
  const view = getView(m, 'h')
  assert.equal(view.progress.checked, 5)
  assert.equal(view.progress.total, 8)
  const rest = beginCheck(m, m.rev, null, false, { remaining: true })
  assert.equal(rest.ids.length, view.progress.remaining)
  assert.equal(view.progress.remaining, 3)
  assert(rest.ids.length >= 2 && rest.ids.every(pid => !job.ids.includes(pid)))
  finishCheck(m, rest, [])
  const after = getView(m, 'h')
  assert.equal(after.statuses.gran, 'sold')
  assert.equal(after.progress.failed, rest.ids.length)
  assert(after.places.filter(p => p.checkFailed).every(p => after.statuses[p.id] !== 'sold'))
})
test('two instances racing to reclaim one dead worker preserve checkpoints and publish one revision', async () => {
  const initial = dinner()
  join(initial)
  const lost = beginCheck(initial, initial.rev, null, true, { owner: 'lost' })
  assert(checkpoint(initial, lost, { pid:'gran', data: inventory(initial,'gran') }))
  initial.rechecking.until = Date.now() - 1
  let shared = JSON.stringify(initial), etag = 0
  assert(getView(initial, 'h').recoverNeeded)
  assert(!getView(initial, 'g').recoverNeeded)
  const claim = owner => retryWrite(async () => {
    const tag = etag, m = JSON.parse(shared)
    const job = beginCheck(m, m.rev, null, true, { resume: lost.id, owner })
    await Promise.resolve()
    if (tag !== etag) throw Object.assign(Error('write conflict'), { code: 'MEAL_CONFLICT' })
    etag++
    shared = JSON.stringify(m)
    return job
  })
  const jobs = await Promise.allSettled([claim('a'), claim('b')])
  assert.equal(jobs.filter(j => j.status === 'fulfilled').length, 1)
  const job = jobs.find(j => j.status === 'fulfilled').value
  const m = JSON.parse(shared), lookedUp = []
  assert(!finishCheck(m, lost, []))
  const results = await gather(job, m, {}, async (_, m, pid) => {
    lookedUp.push(pid)
    return inventory(m, pid)
  }, async () => ({ version:termsVersion, checkedAt: Date.now(), rules: [] }))
  assert.deepEqual(lookedUp, ['pep'])
  assert(finishCheck(m, job, results))
  assert(!finishCheck(m, job, results))
  assert.equal(m.checkResult.retries, 1)
  assert.equal(m.checkResult.status, 'complete')
  assert.deepEqual(getView(m, 'h').proposal, getView(m, 'g').proposal)
  assert(!JSON.stringify(getView(m, 'g')).includes('-provider'))
})
test('recovery stops on a second loss, party change or reservation lock', () => {
  const m = dinner()
  const first = beginCheck(m, m.rev)
  m.rechecking.until = 0
  const job = beginCheck(m, m.rev, null, false, { resume: first.id })
  m.rechecking.until = 0
  assert.equal(getView(m, 'h').recoverNeeded, false)
  assert.match(getView(m, 'h').checkError, /interrupted/)
  assert.throws(() => beginCheck(m, m.rev, null, false, { resume: job.id }))
  assert(!settleLostCheck(m, first.id))
  assert(settleLostCheck(m, job.id))
  assert.equal(m.checkResult.status,'interrupted')
  assert(!m.rechecking)
  assert.match(getView(m, 'h').checkError, /interrupted/)
  const fresh = beginCheck(m, m.rev)
  join(m)
  assert(!checkpoint(m, fresh, { pid: 'pep', data: inventory(m,'pep') }))
  m.reserving = { pid: 'pep', count:2, time:1005, at:Date.now() }
  assert.throws(() => beginCheck(m, m.rev))
})
test('delivery retries only the failed endpoint, caps TTL and revalidates open questions', async t => {
  t.mock.timers.enable({ apis:['Date'], now: Date.now() })
  const m = dinner(['gran'])
  join(m)
  mutate(m, 'h', { action:'slots', pid:'gran', date, count:2, times:[1065] })
  m.places[0].checked -= 890000
  const key = hash('g'), event = notices(m).get(key)
  assert.match(event,/^ask-/)
  const store = new Map([[m.id,m],['account',{ sessions:['a','b'].map(token=>({ token, until: Date.now()+90000 })) }]])
  const sends=[], timers=[]
  const options = {
    read: async k => ({ data: structuredClone(store.get(k)) }), save: async (k,v) => store.set(k,v),
    queued: (_,run) => run(), schedule: (fn,ms) => timers.push({fn,ms}),
    send: async (sub,body,{ TTL }) => {
      const name = sub.endpoint.at(-1)
      sends.push([name, TTL])
      if (name === 'a') throw Object.assign(Error('offline'),{statusCode:503})
    },
  }
  const first = alerts(options)
  for (const token of ['a','b']) await first.subscribe(key,{ token, store:'account' },{
    endpoint:'https://fcm.googleapis.com/fcm/send/'+token, keys:{ auth:'a'.repeat(22),p256dh:'x'.repeat(87) } })
  await first.deliver(key, m.id, event)
  assert.deepEqual(sends,[['a',10],['b',10]])
  assert.equal(timers[0].ms, 2000)
  t.mock.timers.tick(2000)
  await alerts(options).deliver(key, m.id, event)
  await timers[0].fn()
  assert.deepEqual(sends,[['a',10],['b',10],['a',8]])
  t.mock.timers.tick(10000)
  await timers[1].fn()
  assert.equal(sends.length,3)
})

test('a delayed restart refreshes stale checkpoints and honors a provider cooldown', async () => {
  const m = dinner(['gran'])
  const old = beginCheck(m, m.rev)
  checkpoint(m, old, { pid:'gran', data: { ...inventory(m, 'gran'), checked: Date.now()-121000 } })
  m.rechecking.until = 0
  const job = beginCheck(m, m.rev, null, false, { resume: old.id })
  let calls = 0
  const find = async () => { calls++; return inventory(m, 'gran') }
  const policy = async () => ({ version:termsVersion, rules: [], checkedAt: Date.now() })
  const paused = await gather(job, m, { retryAt: Date.now()+10000 }, find, policy)
  assert.equal(calls, 0)
  assert(!paused[0].data)
  const fresh = await gather(job, m, {}, find, policy)
  assert.equal(calls, 1)
  assert(finishCheck(m, job, fresh))
  assert.equal(m.checkResult.status, 'complete')
})

test('a completed dedicated check can resolve empty discovery, never overwrite previously extracted terms',async t=>{
  const key = process.env.STRING_API_KEY
  process.env.STRING_API_KEY = 'test'
  t.after(()=>{ if (key == null) delete process.env.STRING_API_KEY; else process.env.STRING_API_KEY = key })
  const p = dinner().places[0]
  const empty = async()=>undefined
  const verified = async()=>({status:'verified', checkedAt:Date.now(), mode:'browser'})
  assert.equal((await recoveryPolicy(p,empty,verified)).dedicated,true)
  assert.equal(await recoveryPolicy(p,empty,async()=>({status:'changed'})),undefined)
  assert.equal(await recoveryPolicy({...p,termsData:{rules:[{type:'fee',value:21}]}},empty,verified),undefined)
})

test('a resumed check reuses inventory but refreshes rules from a superseded parser', async () => {
  const m = dinner(['gran'])
  const first = beginCheck(m,m.rev,null,true)
  const old = { checkedAt:Date.now(), rules:[{type:'max',value:0}] }
  checkpoint(m,first,{ pid:'gran', data:inventory(m,'gran'), terms:old, policyDone:true })
  m.rechecking.until=0
  const resumed = beginCheck(m,m.rev,null,true,{resume:first.id})
  let calls = 0
  const results = await gather(resumed,m,{},async()=>{throw Error('unexpected inventory lookup')},
    async()=>{calls++; return {version:termsVersion, checkedAt:Date.now(), rules:[]}})
  assert.equal(calls,1)
  assert(finishCheck(m,resumed,results))
  assert.equal(getView(m,'h').open.length,1)
  assert.equal(m.places[0].termsData.version,termsVersion)
})

test('failed pushes survive restart without a grant, leaking the question, or repeating a successful device',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const m=dinner(['gran'])
  m.autoCheck=false
  join(m)
  mutate(m,'h',{action:'slots',pid:'gran',date,count:2,times:[1065]})
  const key=hash('g'), event=notices(m).get(key)
  const attempts=[], store=new Map()
  const io={
    read:async k=>structuredClone(store.get(k)),
    save:async(k,data,etag)=>{
      if(store.get(k)?.etag!==etag) throw Object.assign(Error('conflict'),{code:'MEAL_CONFLICT'})
      store.set(k,{data:structuredClone(data),etag:(etag||0)+1})
    },
    queued:(_,run)=>run(), schedule:()=>{}, // No timers survive the original worker.
    list:async prefix=>[...store.keys()].filter(k=>k.startsWith(prefix)),
    remove:async k=>store.delete(k),
    send:async(sub,body)=>{
      assert.deepEqual(JSON.parse(body),{mid:m.id,question:true})
      attempts.push(sub.endpoint.at(-1))
      if(attempts.length===1 || attempts.length===4) throw Object.assign(Error('offline'),{statusCode:503})
    },
  }
  await io.save(m.id,m)
  const first=alerts(io)
  await io.save('account',{sessions:['a','b'].map(token=>({token,until:Date.now()+900000}))})
  for(const token of ['a','b']) await first.subscribe(key,{token,store:'account'},{
    endpoint:'https://fcm.googleapis.com/fcm/send/'+token,keys:{auth:'a'.repeat(22),p256dh:'x'.repeat(87)}})
  await first.deliver(key,m.id,event)
  assert.deepEqual(attempts,['a','b'])
  const markers=()=>io.list('push-retry-')
  const [k]=await markers()
  assert.match(k,/^push-retry-v1-[a-f0-9]{64}$/)
  assert.deepEqual(Object.keys(store.get(k).data).sort(),['expires','mid','rev'])
  assert(!JSON.stringify([k,store.get(k)]).includes(key))
  await alerts(io).retry()
  assert.deepEqual(attempts,['a','b'])
  t.mock.timers.tick(60000)
  await Promise.all([alerts(io).retry(),alerts(io).retry()])
  await alerts(io).retry()
  assert.deepEqual(attempts,['a','b','a'])
  assert.deepEqual(await markers(),[])
  const returning=getView((await io.read(m.id)).data,'g')
  assert.equal(returning.ask.key,getView(m,'g').ask.key)
  mutate(m,'h',{action:'slots',pid:'gran',date,count:2,times:[1070]})
  await io.save(m.id,m,1)
  await alerts(io).deliver(key,m.id,notices(m).get(key))
  assert.equal((await markers()).length,1)
  mutate(m,'g',{action:'respond',keyReply:getView(m,'g').ask.key,yes:false})
  await io.save(m.id,m,2)
  t.mock.timers.tick(60000)
  await alerts(io).retry()
  assert.deepEqual(attempts,['a','b','a','a','b'])
  assert.deepEqual(await markers(),[])
})
