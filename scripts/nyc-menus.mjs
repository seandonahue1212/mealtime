// Warm the same persistent cache used by the local server. One public branch
// at a time, honouring String's pause and the server's per-minute budget.
import rows from '../web/nyc.json' with { type: 'json' }
import { nycPlace } from '../web/nyc.js'
import { menuService, stringPausedUntil } from '../netlify/server/string.mjs'
import { menuStore } from '../netlify/server/menu-cache.mjs'
import { nycMenu } from '../netlify/server/nyc-menus.mjs'
import { setTimeout as wait } from 'node:timers/promises'

const limit = Number(process.argv[2] || 10)
if (!Number.isInteger(limit) || limit < 1 || limit > rows.length) throw Error('Pass a branch limit')
const store = menuStore(false)
const load = menuService(undefined, Date.now, store)
const queue = new Map()
for (const row of rows) {
  const p = nycPlace(row)
  if (!p.lat || !row[2] || !p.area || nycMenu(p)) continue
  if (!queue.has(row[3])) queue.set(row[3], [])
  queue.get(row[3]).push(p)
}
let attempts = 0,
  saved = 0
outer: for (let i = 0; i < rows.length; i++) {
  for (const places of queue.values()) {
    const p = places[i]
    if (!p) continue
    const previous = await store.read(p.id).catch(() => null)
    if (previous?.updatedAt > Date.now() - 12 * 3600000) continue
    if (attempts) await wait(5100)
    attempts++
    const result = await load(p)
    if (stringPausedUntil() > Date.now()) {
      console.log('String paused until', new Date(stringPausedUntil()).toISOString())
      break outer
    }
    if (result.updatedAt && result.updatedAt !== previous?.updatedAt) {
      console.log(p.name, p.area, result.sections.length, 'sections')
      saved++
    }
    if (attempts >= limit) break outer
  }
}
console.log({ attempts, saved })
