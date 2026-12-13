import { notices } from '../netlify/server/alerts.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { create, getView, id, match, mutate } from '../netlify/server/meal.mjs'
import { dashboard } from '../netlify/server/accounts.mjs'

function dinner() {
  const keys = Array.from({length:7}, () => id())
  const plan = {date:'2099-12-19',time:1170,area:'Tribeca',invite:true,start:1110,end:1200}
  const meal = create({...plan, name:'Host',places:[{id:'gran'},{id:'white'}]},keys[0])
  const act = (i, action, data={}) => mutate(meal, keys[i], {action,...data})
  const {code} = act(0,'link')
  const join = i => act(i,'join',{code,name:'Diner '+i, start:1110,end:i===5?1170:1200,
    budget:i===1?100:0})
  const check = count => {
    for (const pid of ['gran','white']) act(0,'slots',{pid,times:[1185],count,date:meal.date})
  }
  for (let i=1;i<=4;i++) join(i)
  return {meal,keys,act,code,join,check}
}
test('sixth RSVP changes group pricing and only the recipient sees a time in their agenda', async () => {
  const {meal,keys,act,join,check}=dinner()
  check(5)
  assert.equal(match(meal).open.length,2)
  join(5)
  assert.equal(match(meal).open.length,0)
  check(6)
  assert.equal(match(meal).statuses.white,'review')
  for (const [i,key] of keys.slice(0,6).entries()) {
    const state = await dashboard({key,meals:[meal.id],profile:{}},async()=>({data:meal}))
    assert.equal(state.meals[0].ask,i===5?1185:undefined)
    assert(!JSON.stringify(state).includes('budget'))
  }
  const answer = {yes:true,keyReply:match(meal).ask.key}
  join(6)
  assert.throws(()=>act(5,'respond',answer))
  assert.equal(match(meal).open.length,0)
})
test('only a host can reopen a cancelled reservation and old inventory and invitations stay closed', () => {
  const {meal,keys,act,join,check,code} = dinner()
  join(5)
  check(6)
  act(5,'respond',{yes:true,keyReply:match(meal).ask.key})
  act(0,'menu',{ok:true})
  act(0,'confirm',{pid:'gran',time:1185,count:6,confirmed:true,rev:meal.rev})
  meal.autoCheck = true
  meal.confirmation = 'old-private-confirmation'
  const cancellation = {rev:meal.rev,cancelled:true}
  assert.throws(()=>act(1,'reopen',cancellation))
  assert.throws(()=>act(0,'reopen',{...cancellation,rev:-1}))
  assert.throws(()=>act(0,'reopen',{rev:meal.rev}))
  assert.ok(meal.booked)
  act(0,'reopen',cancellation)
  const view = getView(meal,keys[5])
  assert.equal(view.reopened.name,'Gran Morsi')
  assert.equal(view.guests.length,6)
  assert.equal(view.places.length,2)
  assert.equal(view.menuAgree,0)
  assert.equal(view.open.length,0)
  assert.equal(view.ask,null)
  assert.throws(()=>getView(meal,keys[6],code))
  assert.throws(()=>act(0,'reopen',cancellation))
  assert.equal(getView(meal,keys[0]).recoverNeeded, true)
  assert.equal(meal.lastCancelled.confirmation, 'old-private-confirmation')
  assert.ok(!JSON.stringify(view).includes('old-private-confirmation'))
  check(6)
  assert.equal(match(meal).ask, null)
  assert.equal(match(meal).open[0].time, 1185)
  // Even a fast automatic replacement must not swallow the cancellation.
  assert.equal([...notices(meal).values()].filter(e => e.startsWith('reopened-')).length,5)
})
test('host sees approval count, other guests never see a pending name or request', async () => {
  const {meal,keys,act,join}=dinner()
  act(0,'settings',{invite:false})
  join(5)
  const state = async key => (await dashboard({key,meals:[meal.id],profile:{}},async()=>({data:meal}))).meals[0]
  assert.equal((await state(keys[0])).approvals,1)
  const guest = await state(keys[1])
  assert.equal(guest.approvals,0)
  assert(!JSON.stringify(guest).includes('Diner 5'))
})
