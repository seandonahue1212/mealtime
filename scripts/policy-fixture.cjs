// Successful rendered policy evidence for isolated booking reviews. Offline
// discovery must exercise the same commitment guard as a live Bilt check.
module.exports = function policyFixture(request) {
  const { url } = JSON.parse(request.body)
  const gran = new URL(url).hostname === 'www.granmorsi.com'
  const pep = new URL(url).hostname === 'www.pepolino.com'
  if (!gran && !pep) return new Response(null, {status:404})
  const text = gran ? [
    '$95 per person family-style menu',
    'Recommended for parties of 6 or more',
    'Required for parties of 12 or more',
    'For parties of 12 or more a 20% gratuity is added.',
  ] : ['Dinner Prix-Fixe','If one guest selects the prix-fixe menu, the entire table is required to do the same.']
  return new Response('<p>' + text.join('</p><p>') + '</p>', {
    headers:{'Content-Type':'text/html','string-page-status':'200','string-page-url':url},
  })
}
