# Booking dinner for one in Mealtime

**Sunday, December 13, 2026 · 7:30 PM New York time · 50 NYC restaurants**

Five restaurants reached live in-app booking review for the exact dinner, up from two with a usable route on the first pass. [The venue data](availability-50-2026-12-13.csv) includes the original selection, branch, reason, provider outcomes and source for every restaurant. No table was held or reserved.

## Best options for a demo

| Restaurant | Address | Live in-app seating at 7:30 PM |
|---|---|---|
| [Ribalta](https://www.opentable.com/r/ribalta-new-york) | 48 E 12th St | Indoor or bar |
| [Boqueria SoHo](https://boqueriarestaurant.com/location/nyc/soho/) | 171 Spring St | Indoor or outdoor |
| [The Crosby Bar](https://www.firmdalehotels.com/hotels/crosby-street-hotel/restaurant-bar) | 79 Crosby St | Indoor |
| [Senza Gluten](https://senzaglutennyc.com/booking-a-reservation-at-senza-gluten/) | 206 Sullivan St | Indoor |
| [Denino’s Greenwich Village](https://www.opentable.com/r/deninos-greenwich-village-new-york) | 93 MacDougal St | Indoor after one policy retry |

Start with Ribalta. Both providers independently returned the exact time. The signed-in booking review offered two seating choices. Reconnect Bilt shortly before presenting. The app caps each session at 15 minutes, and seats can change before submission.

[Fonda Tribeca](https://www.opentable.com/r/fonda-tribeca-new-york-2) and [Antique Garage SoHo](https://www.opentable.com/r/antique-garage-soho-new-york) from the [earlier 15-venue audit](availability-2026-12-13.md) also passed live booking review twice. Fonda offered indoor or bar and Antique Garage offered indoor. They are separate from the 50 above.

## What happened at Bobo

The saved dinner at 181 W 10th St had no verified inventory. Bilt and [OpenTable](https://www.opentable.com/r/bobo-restaurant-new-york) use **Bobo Restaurant**. [Resy](https://resy.com/cities/new-york-ny/venues/bobo-nyc?date=2026-12-13&seats=1) uses **Bobo NYC**. After matching the address, Bilt returned 6:30, 8:30 and 8:45 PM. All three required a Resy handoff. Resy also showed 5 PM, outside the app’s two-hour search window. OpenTable showed no solo times around 7:30 PM.

The saved shortlist now says “No times bookable in Mealtime.” Neither provider established a 7:30 seat. A solo guest was selectable. The separate unresolved policy read could not explain the absence of inventory.

## Bilt results

| Outcome | First pass | After fixes |
|---|---:|---:|
| Exact time with in-app route | 2 | 5 |
| Exact time with Resy handoff only | 3 | 7 |
| Different times only | 5 | 7 |
| Matched branch, no times in the search window | 13 | 20 |
| Unmatched branch | 27 | 11 |
| **Total** | **50** | **50** |

Bobo’s alias was already in place on the first pass. The subsequent changes recovered 16 of 27 missed branches. Providers added branch names such as “Greenwich Village” or wrote “12th St” where the directory had “12 Street.” Of the remaining 11 misses, eight first searches returned no merchants and three returned other addresses. Mealtime still rejects those addresses. Empty inventory alone cannot establish a minimum party size or a closure.

The two providers run in parallel. A public offer can appear first, but booking requires an authenticated, unambiguous in-app route for the same venue, date, time and guest count. The restaurant’s own rules, spending limits and payment checks still apply. At Boqueria a recommendation for six or more diners had obscured solo eligibility. Denino’s first review lacked verified terms. A fresh check succeeded after allowing the booking form the same time as the public inventory lookup. The original failure was intermittent.

## String results

String verified 7:30 for one at Ribalta, Denino’s and [Nami Nori West Village](https://www.opentable.com/r/nami-nori-west-village-new-york). Bilt returned other branches for Nami Nori, so the app could not complete that seating. Piccola Cucina Estiatorio had nearby times. Blue Haven, Song E Napule and Golden Steer explicitly rejected a party of one on OpenTable. That restriction is specific to the provider.

The first test of a second listing on a mismatch produced 41 timeouts and four read errors. Many second listings were unrelated. The updated code uses reviewed booking pages when available, skips unrelated follow-ups and stops on an explicit off-network result for the correct branch. After targeted retests, nine timeouts and two read errors remained. Six listings were off-network and 26 had no verified offer. A blank widget or an unrelated listing cannot establish that a restaurant is sold out.

The CSV retains the latest targeted retest per provider. A blank retest cell means the first result still applies. The Bilt comparison predates the last two String party-size aliases. These are observations from one morning. A different inventory snapshot or service latency can change the results.

## How we checked

Fifty GPT-6.3 Astra agents on low effort reviewed one public restaurant each. Separately, Mealtime queried Bilt using one signed-in account with staggered requests and ran String with three workers. Only enabled date- and party-specific controls counted as public offers. The comparison retains the first result wherever no retest was needed. Public hours alone do not count as seats.

The final live checks used temporary in-memory meals and a read-only provider client. The checks stopped when the app returned a review ticket with seating options. The final submission step ran separately with provider doubles. The tests also cover changing payment terms, wrong streets, ambiguous catalog IDs and redirect-only results.
