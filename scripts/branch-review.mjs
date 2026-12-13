// Replay public HTML saved as <id>.html, or request the current pages with
// --live. Inputs are labeled before testing. No account or catalog defaults.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import defaults from '../tests/fixtures/branch-policy.json' with {type:'json'}
import { termsFromHtml } from '../netlify/server/string.mjs'
import { evaluate, termsVersion } from '../netlify/server/terms.mjs'
import { match } from '../netlify/server/meal.mjs'

const [dir, labels] = process.argv.slice(2)
if (!dir) throw Error('Pass the branch snapshot directory or --live.')
const rows = labels ? JSON.parse(await readFile(labels, 'utf8')) : defaults
async function load({id, url}) {
  if (dir !== '--live') return readFile(join(dir, id + '.html'), 'utf8')
  const page = await fetch(url, { signal:AbortSignal.timeout(15000) })
  if (!page.ok) throw Error(id + ' responded with ' + page.status)
  return page.text()
}

const results = { correct:0, unknown:0, miss:0, falseExclusion:0 }
for (const {id, url, input, expected} of rows) {
  let html
  try { html = await load({id, url}) }
  catch (e) { console.log(id, 'unknown', e.message); results.unknown++; continue }
  const rules = termsFromHtml(html, url)
  const [h, min] = input.time.split(':').map(Number)
  const {partySize:n, budgetPerPerson:budget, date} = input
  const time = h * 60 + min
  const place = { id:'unseen', termsData:{version:termsVersion, checkedAt:Date.now(), rules} }
  const members = Array.from({length:n}, (_,i) => ({ id:String(i), budget, start:time, end:time }))
  // Test the actual pre-inventory group matcher without assuming a bookable seat.
  const status = match({members, date, time, places:[place]}).statuses.unseen
  const t = evaluate(place, date, time, n)
  const facts = { max:t.max, minPrice:t.each, gratuityPct:t.fee, contactFrom:t.contactFrom,
    privateFrom:t.privateFrom, bottleCap:t.bottleCap }
  const decision = ['terms','review'].includes(status) ? 'exclude' :
    status === 'contact' || t.uncertain ? 'clarify' : 'keep'
  const {type, value} = expected.fact
  const result = decision === 'exclude' && expected.decision !== 'exclude' ? 'falseExclusion' :
    decision === expected.decision && facts[type] === value ? 'correct' :
    facts[type] == null && decision !== 'exclude' ? 'unknown' : 'miss'
  results[result]++
  console.log(id, result, decision, type, value, JSON.stringify(facts), t.problem || '')
}
console.log(results)
if (!rows.length || results.falseExclusion || results.correct < rows.length * .8) process.exitCode = 1
