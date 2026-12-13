// Evaluate immutable expectations. Discovery only receives public restaurant names
// and addresses. --live explicitly opts into provider usage. With no --live this
// script parses local snapshots only. Write results to a new file for each run.
import {readFileSync, writeFileSync, appendFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {termsFromHtml, discoverTerms} from '../netlify/server/string.mjs'
import {match, termsFor, seatTerms} from '../netlify/server/meal.mjs'
import {termsVersion} from '../netlify/server/terms.mjs'
import {classify} from '../netlify/server/string-usage.mjs'

const [file, folder, report, mode] = process.argv.slice(2)
const live = mode === '--live'
if (!report || (mode && !live)) throw Error('Use labels.json snapshots/ report.jsonl [--live]')
if (live && !process.env.STRING_API_KEY) throw Error('Live audit requires String')
const data = readFileSync(file)
const cases = JSON.parse(data)
assert(cases.length && new Set(cases.map(row=>row.id)).size===cases.length)
const hash = buffer => createHash('sha256').update(buffer).digest('hex')
const host = url=>new URL(url).hostname.replace(/^www\./,'')
const cleanUrl = url=>host(url)+new URL(url).pathname.replace(/\/$/,'')
const factNames = {max:'max',minPrice:'each',gratuityPct:'fee',contactFrom:'contactFrom',
  privateFrom:'privateFrom',bottleCap:'bottleCap'}
for (const row of cases) {
  assert(/^[a-z0-9_-]+$/i.test(row.id) && row.name && row.address && row.input.partySize<=32)
  assert(Object.hasOwn(factNames,row.expected.fact.type))
  assert(['exclude','clarify','keep'].includes(row.expected.decision))
  assert.equal(new URL(row.url).protocol,'https:')
  const snapshot = readFileSync(join(folder,row.id+'.html'))
  assert(snapshot.length>0)
  if(row.sha256) assert.equal(row.sha256,hash(snapshot))
}
writeFileSync(report,JSON.stringify({start:new Date().toISOString(),live,labels:hash(data),version:termsVersion})+'\n',{flag:'wx'})
const record = row=>appendFileSync(report,JSON.stringify(row)+'\n')
const summary = {}
const calls = {}
const increment = (map,key)=>map[key]=(map[key]||0)+1
const request=globalThis.fetch
let paused=false, outgoing=0
globalThis.fetch=async(url,options)=>{
  if(!live||paused||outgoing>=480||!/^https:\/\/(?:browser|request)\.usestring\.ai\/v1\/(search|content|fetch)$/.test(url))
    throw Error('Audit request blocked')
  outgoing++
  const response=await request(url,options)
  increment(calls,classify(url.split('/').pop(),response))
  if([401,402,403,429].includes(response.status)){
    paused=true
    console.log('Stopped for provider status',response.status)
  }
  return response
}
function score(row,termsData,online) {
  const {date,partySize:n,budgetPerPerson:budget}=row.input
  const [h,min]=row.input.time.split(':').map(Number)
  const time=60*h+min
  const p={id:'unknown',termsData,termsPending:!termsData}
  const members=Array.from({length:n},(_,i)=>({id:String(i),budget,start:time,end:time}))
  const status=match({members,date,time,places:[p]}).statuses.unknown
  const t=termsFor(p,date,time,n)
  // Score extraction using the unchanged criterion. Report separately
  // whether the booking guard would catch an omitted material condition.
  const guarded=seatTerms({members,date,time,places:[p]},p,time).uncertain
  const {fact,decision}=row.expected
  const actual=['terms','review'].includes(status)?'exclude':status==='contact'||t.uncertain?'clarify':'keep'
  // A correct party just below a minimum must remain eligible. Require
  // the published threshold even though it is inactive for this party.
  const below = fact.type==='contactFrom' && n<fact.value
  const value=below ? termsFor(p,date,time,fact.value).contactFrom : t[factNames[fact.type]]
  const urls=(termsData?.sources||[]).map(s=>s.url)
  const domain=urls.some(url=>host(url)===host(row.url))
  const page=urls.some(url=>cleanUrl(url)===cleanUrl(row.url))
  const exact=value===fact.value && (!online||domain)
  const result=actual==='exclude' && decision!=='exclude'?'falseExclusion':
    actual===decision && exact?'correct': value==null && actual!=='exclude'?'unknown':'miss'
  return {result,actual,value,state:t.state,
    unsafeKeep:decision==='exclude'&&actual==='keep',
    unguarded:decision==='exclude'&&actual==='keep'&&!guarded,
    ...(online && {domain,page,returned:!!termsData,urls:urls.map(cleanUrl)})}
}
async function evaluate(row) {
  const entry={id:row.id}
  const html=readFileSync(join(folder,row.id+'.html'),'utf8')
  entry.extraction=score(row,{version:termsVersion,checkedAt:Date.now(),rules:termsFromHtml(html,row.url)},false)
  if(live){
    const place={id:'blind-'+hash(row.name+row.address).slice(0,16),name:row.name,address:row.address}
    const found=paused?undefined:await discoverTerms(place)
    entry.discovery=score(row,found,true)
  }
  for(const step of ['extraction','discovery']){
    const s=entry[step]
    if(!s)continue
    const group=summary[step]??={}
    increment(group,s.result)
    for(const k of ['domain','page','returned','unsafeKeep','unguarded'])if(s[k])increment(group,k)
  }
  record(entry)
}
let done=0
const queue=cases.slice()
async function worker(){
  while(queue.length){
    const row=queue.shift()
    await evaluate(row)
    if(++done%10===0)console.log(done,'cases processed,',outgoing,'requests')
    if(live && !paused)await wait(330)
  }
}
await Promise.all(Array.from({length:live?4:1},worker))
const totals={summary, outgoing, calls, paused}
record(totals)
console.log(JSON.stringify(totals))
