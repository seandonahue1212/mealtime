// Netlify Server may have zero running instances after checkout handoff.
// Use the same order leases as active servers. Only verify existing orders.
import { getStore } from '@netlify/blobs'
import { checkoutRecovery } from '../server/checkout-recovery.mjs'
import { advanceRevision } from '../server/meal.mjs'

export const config = { schedule: '*/5 * * * *' }

export default async function reconcileCheckout() {
  if (!process.env.BILT_CLIENT_ID || !process.env.BILT_CLIENT_SECRET) return
  const store = getStore({ name:'meals', consistency:'strong' })
  const jobs = checkoutRecovery({
    cloud: true,
    read: key => store.getWithMetadata(key, { type:'json' }),
    async save(key, data, etag, action) {
      advanceRevision(data, action)
      data.seen = Date.now()
      const result = await store.setJSON(key, data, etag ? {onlyIfMatch:etag} : {onlyIfNew:true})
      if (!result.modified) throw Object.assign(Error('Concurrent update'), {code:'MEAL_CONFLICT'})
      return result.etag
    },
    queued: (_, run) => run(),
    // Polling clients observe the new revision. A scheduled function owns no sockets.
    notify() {},
  })
  await jobs.discover()
  await jobs.tick()
}
