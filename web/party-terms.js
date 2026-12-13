// Shared with the server’s verified restaurant rules. Times are local minutes.
export const partyCaps = {
  odeon: { type:'max', value:6 },
  bubby: { type:'max', value:12, window:[0,944] },
}

// The shortlist needs at least one option for the full party. The chosen
// restaurant is checked separately before requesting inventory.
const maxDiners = 20
export function dinerLimit(places, providerMax, time) {
  const limit = n => Number.isInteger(n) && n > 0 ? Math.min(n, maxDiners) : maxDiners
  const venueMax = places.length ? Math.max(...places.map(p => {
    const rule = partyCaps[p.id]
    const applies = rule && (!rule.window || (time >= rule.window[0] && time <= rule.window[1]))
    return Math.min(limit(p.maxDiners), applies ? rule.value : maxDiners)
  })) : maxDiners
  return Math.min(limit(providerMax), venueMax)
}

// Availability alone does not establish a price or group requirement.
export function termsAdvice(state) {
  switch (state) {
    case 'none': return 'No matching group pricing found.'
    case 'unchecked': return 'Group pricing hasn’t been checked.'
    case 'expired': return 'The policy check expired.'
    case 'incomplete': return 'Party size or minimum spend unverified.'
    case 'conflict': return 'Published requirements disagree.'
    case 'unresolved': return 'Group terms are unverified.'
    default: return ''
  }
}

// Round the per-diner estimate up to cover the restaurant's group minimum.
export function partyPricing(place, count, quote) {
  if (!count) return {}
  if (place.termsUnclear || place.policyReview) return {summary:termsAdvice('unresolved')}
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
  if (place.termsUnclear || quote?.unavailable) return {summary:'Family-style pricing unavailable'}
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
