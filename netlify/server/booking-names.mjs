import { directoryVenue } from './nyc.mjs'

// Cross-checked against the December 13 provider listings in docs/.
// Never strip neighborhood or brand words from arbitrary restaurant names.
const aliases = new Map([
  ['nyc-50128675', ['Nom Wah Tea Parlor']],
  ['nyc-41293936', ['Momofuku Noodle Bar - East Village']],
  ['nyc-40384528', ['Veselka East Village']],
  ['nyc-50099434', ['Nowon East Village']],
  ['nyc-50112523', ['Taishoken NY - Ramen and Dipping Ramen Bar']],
  ['nyc-40624607', ['Frank Restaurant']],
  ['nyc-40862111', ["Lil' Frankie's"]],
  ['nyc-50144859', ['SAPPEISAN']],
  ['nyc-50113114', ['456 Sushi']],
  ['nyc-50115418', ['Bird Dog NYC']],
  ['nyc-50105686', ['The Lavaux Swiss Wine and Fondue Bar']],
  ['featured-bobo', ['Bobo Restaurant', 'Bobo NYC']],
  ['nyc-50177568', ['La Mercerie at The Guild']],
  ['nyc-50157491', ['Manuela NYC']],
  ['nyc-50059594', ['Piccola Cucina Estiatorio']],
  ['nyc-50134981', ['Song E Napule - West Village NYC']],
  ['nyc-50179335', ['Golden Steer Steakhouse NYC']],
  ['nyc-50191954', ["Straker's NYC"]],
  ['nyc-41383548', ['Boqueria Soho']],
  ['nyc-50035244', ['MAMO Restaurant']],
  ['nyc-50092593', ['12 Chairs']],
  ['nyc-50102706', ['Top Thai Vintage']],
  ['nyc-50176258', ['Babbo Ristorante']],
  ['nyc-50059464', ['American Bar - New York']],
  ['nyc-50094566', ["Denino's Greenwich Village"]],
  ['nyc-50096047', ['Nami Nori West Village']],
  ['nyc-50011908', ['Original Buddha Bodai']],
  ['nyc-50000641', ['American Cut Steakhouse']],
  ['nyc-50052956', ['City Vineyard & Wine Garden at Pier 26']],
  ['nyc-41180080', ["Wolfgang's Steakhouse - Tribeca"]],
  ['nyc-41476127', ['Terroir']],
  ['nyc-50121315', ['Casa Carmen - Tribeca']],
  ['nyc-50119865', ['Fonda Tribeca']],
  ['nyc-50174240', ['Nonna Dora Tribeca', "Nonna Dora's Tribeca"]],
  ['nyc-41001192', ['Antique Garage Soho']],
  ['nyc-50044208', ['Altro Paradiso']],
])

// Public listing paths only. Search sometimes ranks a different branch first
// and omits older listings that predate OpenTable's /r/ path.
const listings = new Map([
  ['nyc-41293936', 'r/momofuku-noodle-bar-east-village-new-york-2'],
  ['nyc-50112523', 'r/taishoken-ny-ramen-and-dipping-ramen-bar-new-york'],
  ['nyc-50126955', 'r/brindle-room-new-york'],
  ['nyc-40763881', 'r/gnocco-new-york'],
  ['nyc-40799384', 'la-palapa'],
  ['nyc-41001677', 'pylos'],
  ['nyc-50144859', 'r/sappeisan-new-york'],
  ['nyc-40624607', 'r/frank-restaurant-new-york'],
  ['nyc-40862111', 'r/lil-frankies-new-york'],
  ['nyc-50119865','r/fonda-tribeca-new-york-2'],
  ['nyc-41001192','r/antique-garage-soho-new-york'],
  ['nyc-41436874','the-crosby-bar'],
  ['nyc-50018140','senza-gluten'],
  ['nyc-41383548','boqueria-soho'],
  ['nyc-41543885','the-dutch'],
  ['nyc-41277451','market-table'],
  ['nyc-40379149','montes-trattoria'],
  ['nyc-41452375','ofrenda'],
  ['nyc-41629811','strip-house-new-york'],
  ['nyc-50059594','r/piccola-cucina-estiatorio-newyork'],
  ['nyc-41651810','r/ribalta-new-york'],
  ['nyc-50094566','r/deninos-greenwich-village-new-york'],
  ['nyc-50096047','r/nami-nori-west-village-new-york'],
])

function reviewed(place, registry) {
  const value = registry.get(place.id)
  const branch = value && directoryVenue(place.id)
  if (branch && branch.name === place.name && branch.address === place.address) return value
}

// The restaurants publish these exact alternatives. Preserve unit letters,
// ranges and street numbers everywhere else.
const streets = new Map([
  ['nyc-50103692', '48 Bowery'],
  ['nyc-50169382', '15-17 Doyers St'],
  ['nyc-40379628', '210 E 9th St'],
])

export const bookingStreet = place => reviewed(place, streets)

const origin = 'https://www.opentable.com/'
const listingUrls = new Set([...listings.values()].map(path => origin + path))

// Long restaurant slugs can look like opaque IDs to the general menu URL
// filter. Only a known listing returning to its own URL is eligible.
export function sameBookingPage(requested, finalUrl) {
  const target = requested?.split(/[?#]/, 1)[0]
  return listingUrls.has(target) && finalUrl?.split(/[?#]/, 1)[0] === target
}

export function bookingPage(place) {
  const path = reviewed(place, listings)
  if (path) return origin + path
}

export function bookingNames(place) {
  if (place.id === 'nobu' && place.name === 'Nobu Downtown') return [place.name, 'Nobu']
  return [place.name, ...(reviewed(place, aliases) || [])]
}
