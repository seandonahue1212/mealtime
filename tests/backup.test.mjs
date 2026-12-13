import { beginCheck } from '../netlify/server/recovery.mjs'
import test from 'node:test'
import { termsVersion } from '../netlify/server/terms.mjs'
import assert from 'node:assert/strict'
import { create, mutate, id, bookingRevision } from '../netlify/server/meal.mjs'
import { findBackup, checkBackup } from '../netlify/server/backup.mjs'

function meal() {
  const host = id()
  const m = create({date:'2099-12-15', area:'Tribeca', time:1170, name:'Host', start:1160, end:1185,
    places:[{id:'gran'}], invite:true}, host)
  return { m, host }
}
const inventory = times => async (_, m, pid) => ({ pid, times, checked:Date.now(), plan:m.plan,
  date:m.date, count:1, restaurant:'private-reference', routes:{} })

test('backup only suggests a viable nearby branch, without adding it or exposing restaurant or diner secrets',async()=>{
  const { m } = meal()
  const before = structuredClone(m)
  const policy = async p => {
    assert.ok(!p.members)
    if (p.id === 'pep') return {version:termsVersion,checkedAt:Date.now(),rules:[{type:'max',value:0}]}
  }
  const found = await findBackup(m, ['bad','gran','odeon','pep'], undefined, {}, policy,
    async (...args) => args[2] === 'pep' ? { ...await inventory([1170])(...args), times:[] } : inventory([1080,1175])(...args))
  assert.equal(found.id, 'odeon')
  assert.equal(found.time, 1175)
  assert.deepEqual(m, before)
  assert.doesNotMatch(JSON.stringify(found), /private-reference|members|budget/)
  assert.deepEqual(await findBackup(m,['odeon'],undefined,{},policy,inventory([])),{})
  m.zone = { lat:40.71424, lon:-74.00764, radius:0.05 }
  assert.deepEqual(await findBackup(m,['odeon'],undefined,null,policy),{})
})
test('backup excludes conflicting rules and labels an unchecked seating without fabricating a time',async()=>{
  const { m, host } = meal()
  m.members[m.host].budget = 100
  const policy = async () => ({version:termsVersion,checkedAt:Date.now(), rules:[{ type:'each',value:190 }]})
  assert.deepEqual(await findBackup(m,['odeon'],undefined,null,policy),{})
  const found = await findBackup(m,['odeon'],undefined,null,async()=>{})
  assert.equal(found.id,'odeon')
  assert.equal(found.time,undefined)
  assert.equal(found.checked,undefined)
  const rev = bookingRevision(m)
  checkBackup(m,rev)
  assert.throws(()=>checkBackup(m,rev+1))
  mutate(m,host,{action:'slots',pid:'gran',date:m.date,count:1,times:[1170]})
  assert.throws(()=>checkBackup(m,rev))
})

test('a host-approved backup is checked even when five other branches have priority votes', () => {
  const { m, host } = meal()
  for (const id of ['bubby','pep','white','nobu'])
    mutate(m,host,{action:'add',place:{id}})
  m.autoCheck = true
  mutate(m,host,{action:'add',place:{id:'odeon'},backupRev:bookingRevision(m)})
  assert.equal(beginCheck(m,bookingRevision(m),null,true).ids[0], 'odeon')
})
