// One anonymous counter increment per provider response. Netlify adds the
// timestamp. No URLs, queries, headers, meal details or account identifiers.
export const categories = ['search','request_standard','request_premium','browser_standard',
  'browser_premium','browserContent','browserSession','unclassified','shortlist']

export function classify(endpoint,response) {
  if(endpoint === 'content') return 'browserContent'
  if(endpoint === 'search') return response.ok ? 'search' : 'unclassified'
  const type = response.headers.get('x-billed-request-type')
  return categories.slice(0,5).includes(type) ? type : 'unclassified'
}

export function countString(type) {
  if (process.env.MEAL_REVISION && !process.env.MEAL_LOCAL && categories.includes(type))
    console.info('string-count', type)
}
