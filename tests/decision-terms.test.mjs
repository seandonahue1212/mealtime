import assert from 'node:assert/strict'
import test from 'node:test'
import { create, getView, match, mutate } from '../netlify/server/meal.mjs'
import { beginCheck, finishCheck, gather, recordTermsCheck, termsRefreshDue } from '../netlify/server/recovery.mjs'
import { termsVersion, pages, extractTerms } from '../netlify/server/terms.mjs'
import { findBackup } from '../netlify/server/backup.mjs'
import { previewBooking, cartFor, lookup, applyLookup } from '../netlify/server/bilt.mjs'
import { purpose } from '../netlify/server/member.mjs'
import { termsAdvice, policyChanged } from '../web/party-terms.js'

const dinner = (...ids) => create({ date:'2099-12-19', area:'Tribeca', time:1170,
  start:1140, end:1200, name:'Host', invite:true, places:ids.map(id => ({id})) }, 'host')
const inventory = async (_, m, pid) => ({ pid, times:[1170], checked:Date.now(),
  plan:m.plan, date:m.date, count:1, restaurant:'private-branch', routes:{} })
const facts = (rules=[], age=0) => ({ version:termsVersion, checkedAt:Date.now()-age, rules,
  sources:[{url:'https://example.test/private-source', text:'private passage'}] })

test('completed failure keeps inventory separate from terms, preserves host reporting and pauses payment',async () => {
  const m = dinner('gran')
  const job = beginCheck(m,m.rev)
  const results = await gather(job,m,{},inventory,async()=>undefined)
  // A checkpoint created by an older worker may have this flag and no evidence.
  results[0].policyDone = true
  assert.ok(finishCheck(m,job,results))
  const view = getView(m,'host')
  const seat = {...view.open[0],rev:m.rev}
  assert.equal(view.places[0].termsState,'unresolved')
  assert.equal(view.progress.checked,1)
  assert.equal(view.progress.pending,1)
  assert.equal(m.checkResult.status,'partial')
  assert.equal(view.menuQuote.unavailable,true)
  await assert.rejects(previewBooking({},'test',m,seat),/terms/)
  assert.throws(()=>mutate(m,'host',{action:'menu',ok:true}),/current menu/)
  mutate(m,'host',{...seat,action:'confirm',confirmed:true,count:1})
  assert.equal(getView(m,'host').booked.source,'Host')
  await assert.rejects(cartFor(m,{action:'biltPrepare',rev:m.rev,count:1},async()=>{},{}),/terms/)
  assert.ok(recordTermsCheck(m.places[0],facts()))
  assert.equal(getView(m,'host').menuQuote.unavailable,false)
})

test('verified page with no applicable terms outranks a failed check without claiming budget proof',async () => {
  const m = dinner('nobu','tamarind')
  const job = beginCheck(m,m.rev)
  const rows = await gather(job,m,{},inventory,async p=>{
    if (p.id === 'nobu') throw Error('offline')
    return facts([{type:'each',from:8,value:150}])
  })
  assert.ok(finishCheck(m,job,rows))
  const view = getView(m,'host')
  assert.deepEqual(view.open.map(s=>s.pid),['tamarind','nobu'])
  assert.equal(view.places[0].termsState,'unresolved')
  assert.equal(view.places[1].termsState,'none')
  assert.equal(view.places[1].termsUnclear,false)
  assert.equal(termsAdvice(view.places[1].termsState), 'No matching group pricing found.')
  assert.doesNotMatch(JSON.stringify(view), /private-source|private passage|private-branch/)
  assert.equal(recordTermsCheck(m.places[1],undefined),false)
  mutate(m,'host',{action:'propose',rev:m.rev,pid:'nobu',time:1170})
  assert.equal(match(m).open[0].pid,'nobu')
  await assert.rejects(previewBooking({},'test',m,{...view.open[1],rev:m.rev}),/terms/)
})

test('time-specific ambiguity, conflict and expiry retain the seat and can clear on a verified read',async () => {
  const m = dinner('nobu'), p = m.places[0]
  mutate(m,'host',{action:'slots',pid:p.id,date:m.date,count:1,times:[1170,1180]})
  Object.assign(p,{source:'Bilt',biltId:'private-branch'})
  p.termsData = facts([{type:'unresolved',window:[1160,1175]}],500)
  const view = getView(m,'host')
  assert.equal(view.open[0].time,1180)
  assert.deepEqual(view.places[0].slotStates,{1170:'unresolved',1180:'none'})
  const seat = {...view.open[1],rev:m.rev}
  await assert.rejects(previewBooking({},'test',m,seat),/terms/)
  p.termsData = facts([{type:'each',value:135},{type:'each',value:85}],200)
  const conflict = getView(m,'host').places[0]
  assert.equal(conflict.termsState,'conflict')
  assert.equal(match(m).open.length,2)
  p.termsData = facts([{type:'each',value:135}],13*3600000)
  recordTermsCheck(p,undefined)
  const expired = getView(m,'host').places[0]
  assert.equal(expired.termsState,'expired')
  assert.ok(policyChanged(conflict,expired))
  assert.equal(match(m).open.length,2)
  await assert.rejects(previewBooking({},'test',m,seat),/terms/)
  m.members[m.host].budget = 110
  assert.ok(recordTermsCheck(p,facts([{type:'each',value:135}])))
  assert.equal(getView(m,'host').places[0].termsState,'confirmed')
  assert.equal(match(m).statuses.nobu,'review')
})

test('an alternative with live seats and failed policy lookup is labeled and ranked below a checked option',async () => {
  const m = dinner('gran')
  const policy = async p => p.id === 'tamarind' ? facts() : undefined
  const fallback = await findBackup(m,['odeon'],undefined,{},policy,inventory)
  assert.equal(fallback.time,1170)
  assert.equal(fallback.termsState,'unresolved')
  assert.equal(fallback.known,false)
  const pick = await findBackup(m,['odeon','tamarind'],undefined,{},policy,inventory)
  assert.equal(pick.id,'tamarind')
  assert.equal(pick.termsState,'none')
  assert.equal(pick.known,false)
})

test('a complete retry can clear a partial check without erasing fresh pricing or other constraints', () => {
  const m = dinner('nobu'), p = m.places[0]
  const partial = facts([{type:'unresolved'}],610000)
  assert.ok(recordTermsCheck(p,partial))
  assert.ok(termsRefreshDue(p.termsData))
  assert.equal(getView(m,'host').progress.pending,1)
  assert.ok(recordTermsCheck(p,facts([],500)))
  assert.equal(termsRefreshDue(p.termsData),false)
  assert.equal(getView(m,'host').places[0].termsState,'none')
  assert.equal(recordTermsCheck(p,partial),false)
  m.members[m.host].budget = 110
  assert.ok(recordTermsCheck(p,facts([{type:'each',value:150}],200)))
  assert.equal(recordTermsCheck(p,facts()),false)
  assert.equal(match(m).statuses.nobu,'review')
})

function discovered(count = 2, limit = 85, rules = [{type:'cancel',value:24}]) {
  const m = dinner('nobu'), p = m.places[0]
  const {code} = mutate(m,'host',{action:'link'})
  for(let i=1;i<count;i++) mutate(m,'guest'+i,{action:'join',code,start:1140,end:1200,
    budget:i===1 ? limit : 0, cuisine:'private taste', name:'Guest'})
  p.termsData = facts(rules)
  mutate(m,'host',{action:'slots',pid:p.id,date:m.date,count,times:[1170,1180]})
  const report = (cents=0) => ({action:'confirmTerms',pid:p.id,time:1170,checked:p.checked,
    count,date:m.date,rev:m.rev,confirmed:true,cents})
  return {m,p,report}
}

test('a cancellation rule cannot establish spend, and the host prompt does not disclose a private limit',()=>{
  const {m,p,report} = discovered()
  const before = getView(m,'host')
  const without = discovered(2,0)
  const noLimit = getView(without.m,'host')
  assert.equal(before.places[0].termsState,'incomplete')
  assert.equal(before.places[0].terms,noLimit.places[0].terms)
  assert.deepEqual(before.places[0].slotStates,noLimit.places[0].slotStates)
  assert.throws(()=>mutate(m,'guest1',report()),/Host only/)
  for(const edit of [{date:'2099-12-20'},{count:3},{rev:0},{checked:0},{time:1175},{confirmed:false},{cents:-1},{cents:0.1}])
    assert.throws(()=>mutate(m,'host',{...report(),...edit}))
  mutate(m,'host',report(8501))
  const after = getView(m,'host')
  assert.deepEqual(after.open.map(s=>s.time),[1180])
  assert.doesNotMatch(JSON.stringify(after),/private taste|directTerms|private-source|private passage|"budget":85\b/)
  assert.doesNotMatch(JSON.stringify(getView(m,'guest1')),/directTerms|private-source/)
  assert.throws(()=>mutate(m,'host',report(5000)))
  p.times=[1170]
  assert.equal(getView(m,'host').statuses.nobu,'terms')
})

test('the confirmed minimum covers a published group floor and cannot override an exclusion or dispute',()=>{
  const {m,p,report} = discovered(7,200,[{type:'minimum',value:1000}])
  assert.equal(getView(m,'host').places[0].termsState,'incomplete')
  for(const amount of [0,14285]) assert.throws(()=>mutate(m,'host',report(amount)),/published/)
  mutate(m,'host',report(14286))
  const terms = getView(m,'host').places[0].slotTerms[1170]
  assert.match(terms,/142.86 minimum/)
  assert.doesNotMatch(terms,/no minimum/)
  for(const rules of [[{type:'max',value:6}], [{type:'each',value:90},{type:'each',value:95}],
    [{type:'unresolved'}],[{type:'contactFrom',value:7}]]) {
    p.termsData=facts(rules)
    assert.throws(()=>mutate(m,'host',report()))
  }
})

test('only a current report for the selected service and party can release the Bilt review',async()=>{
  const {m,p,report} = discovered()
  const tool = (name,...keys) => ({name,purpose:purpose(name),inputSchema:{
    properties:Object.fromEntries(keys.map(k=>[k,{}])),required:keys}})
  const member = {
    tools:[tool('search_restaurants','query'),tool('get_restaurant_availability','restaurant_id','date','party_size')],
    booking:tool('make_reservation','slot_id'),
    async read(name,args) {
      assert.doesNotMatch(JSON.stringify(args),/private taste|budget|directTerms/)
      if(name==='search_restaurants') return {restaurants:[{id:'branch',name:p.name,address:p.address}]}
      return {slots:[{time:'7:30 pm',slot_id:'slot1'},{time:'7:40 pm',slot_id:'slot2'}]}
    },
  }
  applyLookup(m,await lookup(member,m,p.id))
  const preview = (time=1170)=>previewBooking(member,'test',m,{...report(),time})
  await assert.rejects(preview(),/terms/)
  mutate(m,'host',report())
  assert.match(getView(m,'guest1').places[0].terms,/no minimum/)
  assert.ok((await preview()).ticket)
  await assert.rejects(preview(1180),/terms/)
  p.checked -= 600000
  assert.throws(()=>mutate(m,'host',report()))
  await assert.rejects(preview(),/latest table/)
  p.checked = Date.now()-1000
  await assert.rejects(preview(),/terms/)
  mutate(m,'host',report())
  m.roster++
  await assert.rejects(preview(),/terms/)
})

test('the dedicated Nobu policy distinguishes a two-person booking from card-required parties',()=>{
  const rules = extractTerms('A credit card is required to secure reservations for parties of five or more. Same-day cancellations or no-shows will incur a charge of $25 per person.',pages.nobu)
  for(const count of [2,5]){
    const {m,p} = discovered(count,0,rules)
    p.termsData.sources[0].url = pages.nobu
    const place = getView(m,'host').places[0]
    assert.match(place.terms,/\$25 per person/)
    assert.equal(place.termsUnclear,count===5)
    assert.equal(!!place.cardRequiredAt?.includes(1170),count===5)
    if(count===5) assert.match(place.terms,/credit card/)
  }
})
