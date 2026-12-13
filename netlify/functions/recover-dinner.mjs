import { automaticBooking } from '../server/automatic-booking.mjs'
// Scheduled functions do not depend on a running Netlify Server or any
// browser session. Table grants and failed pushes expire independently.
import { getStore } from '@netlify/blobs'
import { availabilityWorker } from '../server/availability-worker.mjs'
import { syncPolicies } from '../server/string.mjs'
import { advanceRevision } from '../server/meal.mjs'
import { alerts, notices } from '../server/alerts.mjs'

export const config = { schedule: '* * * * *' }

export default async function recoverDinner() {
  const store = getStore({ name:'meals', consistency:'strong' })
  const io = {
    read: key => store.getWithMetadata(key,{ type:'json' }),
    async save(key,data,etag,action) {
      advanceRevision(data,action)
      data.seen = Date.now()
      if (data.id === key && !data.rechecking && action !== 'checkpoint') data.noticeAt = data.seen
      const result = await store.setJSON(key,data,etag ? { onlyIfMatch:etag } : { onlyIfNew:true })
      if (!result.modified) throw Object.assign(Error('Concurrent update'),{ code:'MEAL_CONFLICT' })
      return result.etag
    },
    queued: (_,run) => run(),
    list: async prefix => (await store.list({prefix})).blobs.map(b=>b.key),
    remove: key => store.delete(key),
  }
  const push = alerts(io)
  const jobs = {
    ...io,
    enabled: () => process.env.BILT_MCP_ENABLED === 'true' &&
      Date.now() < Date.parse(process.env.BILT_MCP_UNTIL || '2026-12-14T00:00:00-05:00'),
    async list(prefix) {
      const { blobs } = await store.list({prefix})
      if (blobs.length) await syncPolicies(getStore({name:'venue-policies-v1', consistency:'strong'}),true)
      return blobs.map(b=>b.key)
    },
    async notify(m,announce) {
      if (!announce) return
      await Promise.allSettled([...notices(m)].map(([key,event]) => push.deliver(key,m.id,event)))
    },
  }
  await Promise.all([automaticBooking(jobs).tick(),availabilityWorker(jobs).tick(),push.retry().catch(()=>console.warn('Dinner notification queue unavailable.'))])
}
