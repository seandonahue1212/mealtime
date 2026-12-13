import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { getStore } from '@netlify/blobs'

const hashKey = id => createHash('sha256').update(id).digest('hex')
const menuBucket = 'venue-menus-v1'
const waits = [80, 180, 360, 650, 950]

// The Blob SDK can retry independently of a menu request's deadline. If a
// timed-out conditional write lands later, it still has to match its ETag.
async function bounded(operation, ms) {
  let timer
  try {
    return await Promise.race([
      operation,
      new Promise(resolve => { timer = setTimeout(() => resolve(undefined), ms) }),
    ])
  } finally { clearTimeout(timer) }
}

// Keep the previous menu and the lease in one object. Its ETag fences late
// writers even if a frozen worker wakes up after another instance took over.
export function sharedMenus(open, { wait = sleep, leaseMs = 20000, budgetMs = 2500 } = {}) {
  return {
    async acquire(id, preview, now, useSaved) {
      const store = open(), key = hashKey(id)
      const started = performance.now()
      const remaining = () => budgetMs - (performance.now() - started)
      for (let i = 0; i <= waits.length && remaining() > 0; i++) {
        const snapshot = await bounded(store.getWithMetadata(key, { type:'json' }), remaining())
        if (snapshot === undefined) return // The SDK returns null for a missing key.
        // Existing cache records were stored as plain menus.
        const record = snapshot?.data
        const menu = record?.sections ? record : record?.menu
        const time = now()
        if (useSaved(menu)) return
        if ((preview || !record?.previewOnly) && record?.retryAt > time && record.retryAt <= time + 1800000) return
        const active = record?.until > time && record.until <= time + leaseMs
        if (!active) {
          const until = time + leaseMs
          const condition = snapshot ? { onlyIfMatch:snapshot.etag } : { onlyIfNew:true }
          const claim = await bounded(store.setJSON(key, { menu, owner:randomUUID(), until }, condition), remaining())
          if (!claim) return
          if (claim.modified && claim.etag) {
            return async (value, retryAt, previewOnly) => {
              if (now() >= until) return false
              const data = { menu:value ?? menu, retryAt, previewOnly }
              const result = await bounded(store.setJSON(key, data, { onlyIfMatch:claim.etag }), 1200)
              return !!result?.modified
            }
          }
        }
        // Speculation never queues behind another owner. A tap can follow
        // the active check for a bounded interval, then use a stale menu.
        if (preview || i === waits.length) return
        await wait(Math.min(waits[i], remaining()))
      }
    },
  }
}

// Separate from account and meal records. Keys are hashes, and values contain
// public listing or menu fields, source URLs and timestamps. Failed writes keep the old file.
export function menuStore(cloud, directory = '.data/menus', name = menuBucket) {
  if (cloud && name === menuBucket) return sharedMenus(() => getStore({ name, consistency:'strong' }))
  return {
    async read(id) {
      if (cloud) return getStore(name).get(hashKey(id), { type: 'json' })
      return JSON.parse(await readFile(directory + '/' + hashKey(id), 'utf8'))
    },
    async write(id, menu) {
      if (cloud) return getStore(name).setJSON(hashKey(id), menu)
      await mkdir(directory, { recursive: true })
      const file = directory + '/' + hashKey(id)
      const temp = file + '.' + randomUUID()
      await writeFile(temp, JSON.stringify(menu))
      await rename(temp, file)
    },
  }
}
