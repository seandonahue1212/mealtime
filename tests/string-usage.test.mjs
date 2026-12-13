import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {classify} from '../netlify/server/string-usage.mjs'

test('metering records recognized billing classes only, including billed fetch failures',()=>{
  const response = (v,status=200)=>new Response('',{status,headers:{'x-billed-request-type':v}})
  assert.equal(classify('fetch',response('request_premium',502)),'request_premium')
  assert.equal(classify('fetch',response('private-value')),'unclassified')
  assert.equal(classify('search',response('',429)),'unclassified')
  assert.equal(classify('search',response('')),'search')
  assert.equal(classify('content',response('')),'browserContent')
})
test('cost report keeps measured dollars separate from estimated web spend',()=>{
  const run=(input,...args)=>JSON.parse(execFileSync(process.execPath,['scripts/string-cost.mjs',...args],{input}))
  const log='string-count search\nstring-count request_standard\nstring-count browserSession\nstring-count private\n'
  const sample=run(log+'string-count shortlist\nstring-count shortlist\n','0.02')
  assert.equal(sample.counts.browserSession,1)
  assert.equal(sample.counts.private,undefined)
  assert.equal(sample.usagePerShortlistUSD,0.01)
  assert.equal(sample.starterWebEstimate,0.00145)
  assert.equal(run(log,'0.02').usagePerShortlistUSD,null)
  assert.equal(run(log+'string-count shortlist\n').usagePerShortlistUSD,null)
})
