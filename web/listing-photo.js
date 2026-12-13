// Photo references also travel through meals and favorites. Only construct
// image URLs for known photo services, even for a saved or imported value.
export function listingPhoto(token) {
  if (typeof token !== 'string') return
  if (/^\d+-\d+$/.test(token))
    return 'https://resizer.otstatic.com/v4/photos/' + token + '?width=960&height=720'
  if (token.length > 500 || !/^https:\/\/(?:images\.squarespace-cdn\.com|static1\.squarespace\.com|images\.getbento\.com|static\.wixstatic\.com)\/[\w+%./~-]+\.(?:jpe?g|webp)$/i.test(token)) return
  if (/logo|icon|badge|placeholder|avatar|headshot|gift.?card|pixel|favicon|spacer|tracking/i.test(token)) return
  return token.startsWith('https://images.squarespace-cdn.com/') ? token + '?format=1000w' : token
}
