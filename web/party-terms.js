// Availability alone does not establish a price or group requirement.
export function termsAdvice(state) {
  switch (state) {
    case 'none': return 'No matching rule found on the restaurant page. Confirm group pricing directly.'
    case 'unchecked': return 'Group pricing hasn’t been checked. Ask the restaurant.'
    case 'expired': return 'The policy check expired. Recheck or contact the restaurant.'
    case 'incomplete': return 'Check the party size and minimum spend with the restaurant.'
    case 'conflict': return 'Published requirements disagree. Confirm the terms directly.'
    case 'unresolved': return 'Group terms are unverified. Confirm costs and requirements directly.'
    default: return ''
  }
}

// Show the same rule on the shortlist and the reservation page. Only the
// restaurant's minimum is binding. Rounding the split up keeps it covered.
export function partyPricing(place, count, quote) {
  if (!count) return {}
  if (place.termsUnclear || place.policyReview) return {summary:'Confirm current terms with the restaurant'}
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
  if (place.termsUnclear || quote?.unavailable) return {summary:'Check current family-style pricing'}
  const required = count >= threshold
  const rule = required ? 'Required' : count >= (place.recommended ?? 6) ? 'Recommended' : 'Optional'
  const each = quote?.price ?? (required ? Math.round(price * 120) / 100 : price)
  const tip = Math.round((each-price)*count*100)/100
  return {
    summary: dollars(price) + ' each · ' + rule + ' family style' +
      (tip ? ' · ' + dollars(each) + ' with gratuity' : ''),
    detail: rule + ' for ' + count + ' · ' + dollars(price * count) +
      (tip ? ' plus '+dollars(tip)+' automatic gratuity · '+dollars(each*count)+' before tax ('+dollars(each)+' each).' : ' before tax and tip.'),
  }
}

export function policyExpiry(result, now = Date.now()) {
  return result?.checkedAt ? result.checkedAt + (result.mode === 'restaurant' ? 30000 : 300000) : now + 15000
}

// A policy may expire or be disputed without a new meal revision.
export function policyChanged(previous, place) {
  return previous?.termsState !== place.termsState ||
    !!previous?.termsUnclear !== !!place.termsUnclear ||
    !!previous?.policyReview !== !!place.policyReview ||
    previous?.policy?.status !== place.policy?.status ||
    previous?.policy?.mode !== place.policy?.mode ||
    previous?.policy?.checkedAt !== place.policy?.checkedAt
}
