// Pipe both Netlify Server and scheduled function logs for one window through
// stdin. Optional argument is matched, project-only String usage in USD.
// Starter rates per 1,000 at https://docs.usestring.ai/get-started/pricing
// Browser sessions and unclassified responses require actual usage records.
import { createInterface } from 'node:readline'
import { categories } from '../netlify/server/string-usage.mjs'
const counts = Object.fromEntries(categories.map(k=>[k,0]))
for await (const line of createInterface({input:process.stdin})) {
  const type = line.match(/\bstring-count\s+([a-z_]+)\b/i)?.[1]
  if (Object.hasOwn(counts,type)) counts[type]++
}
const rates = {search:1.2, request_standard:0.25, request_premium:2.4, browser_standard:1.2, browser_premium:4.8}
const starterWebEstimate = Object.entries(rates).reduce((n,[k,v])=>n+counts[k]*v,0)/1000
const usage = process.argv[2]
if (usage !== undefined && !/^\d+(?:\.\d+)?$/.test(usage)) throw Error('Supply matched usage in USD.')
console.log(JSON.stringify({counts, starterWebEstimate, usageUSD:usage===undefined?null:Number(usage),
  usagePerShortlistUSD:counts.shortlist && usage!==undefined ? Number(usage)/counts.shortlist : null},null,2))
