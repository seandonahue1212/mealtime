// Start a previously permitted location fix while the rest of the app loads.
// Keep the position in memory and consume it once, only on the Explore route.
function locate(maximumAge) {
  return new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { maximumAge, timeout: 8000 })
  }).catch(() => null)
}

let pending
try {
  if (!location.hash && !sessionStorage.pendingPlan && !localStorage.exploreArea &&
      navigator.geolocation && navigator.permissions && !document.hidden) {
    pending = navigator.permissions.query({ name: 'geolocation' })
      .then(permission => permission.state === 'granted' ? locate(60000) : undefined)
      .catch(() => undefined)
  }
} catch {
  // Storage or permission queries may be unavailable in an embedded browser.
}

export async function currentPosition(initial) {
  if (!initial) return locate(0)
  const request = pending
  pending = undefined
  const result = await request
  return result === undefined ? locate(60000) : result
}
