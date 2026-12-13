import { bookingProvider } from './reservations.js'
// Food inspection permits also cover private kitchens and concession stands.
// Never match a street or neighborhood.
const excluded = [
  // Schools and campus dining
  /\b(?:schools?|universit(?:y|ies)|univ|college(?! point)|academy|seminary|campus|dorm|student (?:center|union)|residence hall|art students league|butler library|fordham pod|upstein food court|faculty (?:club|house|kitchen|dining)|institute of technology|pratt institute|nyu|suny|cuny|fordham u|fordham pod express)\b/,
  // Institutional care and staff meals
  /\b(?:hospital|hospice|nursing home|medical center|health center|practice facility|corporate center|conference center|client center|boardroom kitchen|room service kitchen|suite pantry|members only|stock exchange executive services|day ?care|senior center|respite center|family shelter|food pantry|soup kitchen|correctional facility)\b/,
  /\b(?:employee|staff|executive|faculty|corporate) (?:only |s )?(?:cafe|caff|cafeteria|dining|kitchen|feeding|lounge|pantry|meals?|food service)\b/,
  /\b(?:dining (?:halls?|commons|services)|commissary|banquet (?:kitchen|hall)|ballroom|events kitchen|food education fund|javits center|catering hall|event space|prep kitchen only|food services?|restaurant associates|chartwells|sodexo|aramark|flik international|farmers? fridge)\b/,
  /\b(?:google|bloomberg|linkedin|morgan stanley|goldman sachs|ernst and young|davis polk|societe generale|wells fargo|bank of (?:america|new york|canada|nova scotia)|amazon (?:nyc|jfk\d+))\b/,
  // Ticketed attractions, concession permits and private clubs
  /\b(?:theatres?|theaters?|cinemas?|movie house|film center|museum|zoo|amusement park|bowling lanes|skating rink|concessions?|citi field|yankee stadium|barclays center|madison square garden|maimonides park|stand \d+[a-z]?|\d+(?:st|nd|rd|th|[a-z])? stand)\b/,
  /\b(?:fitness|gym|ymca|athletics complex|golf (?:course|links|center)|five iron golf|(?:yacht|athletic|swimming|tennis|country|golf|racquet|admirals|harvard|yale|cornell|penn|princeton) club|airlines|airport lounge|aer lingus lounge|ferry hawks|forest hills stadium|icahn stadium|amc staten island|regal (?:concourse|tangram)|pool and tennis center|delta sky club|flagship lounge)\b/,
  /^(?:n a|service bar [0-9]+|suite [0-9]+.*|the pantry on [0-9]+|floor [0-9]+|.*hospitality group (?:llc|inc)|.* golf(?: llc)?)$/,
  /\b(?:supermarkets?|convenience store|car wash|pharmacy|gas station|vending machine)\b/,
]
const publicDining =
  /\b(?:restaurants?|diner|cafe|bar|brasserie|bistro|grill|deli|pizzeria|bakery|tavern|taqueria|pub|public house|coffee|cocktail lounge|steakhouse|trattoria|rooftop|sweets)\b/
const nonDining =
  /\b(?:hotels?|hampton inn|residence inn|holiday inn|hilton garden inn|fairfield inn|comfort inn|la quinta|springhill suites|home2 suites|embassy suites|caterers?|catering|grocery)\b/

// Booking sites can label cannabis lounges as ordinary restaurants.
const cannabisVenue = /\b(?:dispensar(?:y|ies)|cannabis|marijuana|weed (?:shop|store|lounge)|sessions by the bay)\b/i
const cannabisDescription = /\b(?:cannabis|marijuana|weed)[ -]+(?:consumption[ -]+)?(?:lounge|dispensary|club|shop|store|cafe)\b/i

export function isDiningVenue(name, cuisine = '', description = '') {
  const label = name
    .toLowerCase()
    .replace(/[’'.]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
  if (!label || cannabisVenue.test(label) || cannabisVenue.test(cuisine) || cannabisDescription.test(description))
    return false
  // Some public businesses share a name with an institutional service.
  if (
    /^(?:bread ahead bakery and school|university delights|gym sportsbar|the commissary at metrograph|the yacht club|the museum bar)$/.test(
      label,
    )
  )
    return true
  if (/^old school /.test(label) && publicDining.test(label)) return true
  if (excluded.some((pattern) => pattern.test(label))) return false
  if (publicDining.test(label)) return true
  if (nonDining.test(label)) return false
  return (
    !/\bcafeteria\b/.test(label) || /^(?:cafeteria|la cafeteria|cafeteria maestro)$/.test(label)
  )
}

// Permit records alone cannot establish bookability. Never transfer a link
// when the business name, street address, borough or ZIP changes.
export function retainReservations(rows, approved) {
  const prior = new Map(approved.map(row => [row[0], row]))
  return rows.flatMap(row => {
    const old = prior.get(row[0])
    if (!bookingProvider(old?.[8]) || !old.slice(1, 5).every((v, i) => v === row[i + 1])) return []
    if (/\b(?:bakery|bakeries|bake shop|patisserie|desserts|ice cream|donuts?|doughnuts?|bagels?)\b/i.test(row[1] + ' ' + row[5])) return []
    return [[...row.slice(0, 8), old[8]]]
  })
}
