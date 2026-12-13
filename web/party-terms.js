// Show the same rule on the shortlist and the reservation page. Only the
// restaurant's minimum is binding. Rounding the split up keeps it covered.
export function partyPricing(place, count) {
  if (!count) return {}
  const { minimum, threshold, price } = place
  const dollars = value => '$' + value.toLocaleString('en-US')
  if (minimum) {
    const group = dollars(minimum) + ' group minimum'
    if (count < threshold) return { summary: group + ' from ' + threshold + ' diners' }
    const each = '$' + (Math.ceil(100 * minimum / count) / 100).toFixed(2)
    return {
      summary: group + ' · ' + each + ' each if split evenly',
      detail: each + ' each if split evenly among ' + count + ' diners.',
    }
  }
  if (place.id !== 'gran') return {}
  const rule = count >= threshold ? 'Required' : count >= (place.recommended ?? 6) ? 'Recommended' : 'Optional'
  return {
    summary: dollars(price) + ' each · ' + rule + ' family style',
    detail: rule + ' for ' + count + ' · ' + dollars(price * count) + (count>=threshold ? ' plus '+dollars(price*count/5)+' automatic gratuity · '+dollars(price*count*1.2)+' before tax ($114 each).' : ' before tax and tip.'),
  }
}

export function policyExpiry(result, now = Date.now()) {
  return result?.checkedAt ? result.checkedAt + (result.mode === 'restaurant' ? 30000 : 300000) : now + 15000
}

// Policy evidence is public and can change without a new meal revision.
export function policyChanged(previous, place) {
  return !!previous?.policyReview !== !!place.policyReview ||
    previous?.policy?.status !== place.policy?.status ||
    previous?.policy?.mode !== place.policy?.mode ||
    previous?.policy?.checkedAt !== place.policy?.checkedAt
}
