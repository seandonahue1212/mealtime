# 50 more NYC restaurants for one

**Sunday, December 13, 2026 · 7:30 PM Eastern**

Six restaurants reached a live, signed-in booking review for the exact dinner. [Taishoken](https://www.opentable.com/r/taishoken-ny-ramen-and-dipping-ramen-bar-new-york) is the strongest demo choice. Both sources returned 7:30 and the review offered three seating choices. No live reservation was submitted or held.

| Restaurant | Address | Seating at live review | String also verified 7:30 |
|---|---|---|---|
| Taishoken | 92 Second Ave | Indoor, bar or counter | Yes |
| Momofuku Noodle Bar East Village | 171 First Ave | Indoor | Yes |
| Gnocco | 337 E 10th St | Indoor | Yes |
| Sappe | 240 W 14th St | Indoor | Yes |
| La Palapa | 77 St Marks Pl | Indoor | Unverified |
| Pylos | 128 E 7th St | Indoor | Unverified |

## What changed

Bilt matched 30 branches on the first pass and 40 after the fixes. Of the ten additional matches, Taishoken and La Palapa had exact in-app seats. Hanoi House and Sushi 456 required a Resy handoff at 7:30. Nakaji had other times. The remaining five had no Bilt times in the search window.

The generic menu URL filter blocked two long, legitimate OpenTable paths. The app now accepts an exact return to the reviewed booking page for [Momofuku](https://www.opentable.com/r/momofuku-noodle-bar-east-village-new-york-2) and Taishoken. The general filter stays in place. Bilt now handles Saint Marks and St Marks plus reviewed street variants at [Nakaji](https://www.nakajinyc.com/), [Lei](https://www.leiwine.nyc/contact) and [Hasaki](https://www.hasakinyc.com/reservation). The app still rejects conflicting addresses, including 2 Bank Street versus [Graciela’s published 81 Greenwich Avenue](https://www.gracielanyc.com/).

## Remaining limits

Bilt returned eight exact external-only routes, five restaurants with other times, 21 with no times and ten without a verified branch. String found five exact seats, including Brindle Room, where Bilt had no verified match. String also returned four explicit party-size rejections, seven off-network listings, 21 other unverified results, ten timeouts and three read errors. A failed lookup does not establish a sold-out service.

[Detailed results and sources](availability-50b-2026-12-13.csv) cover 50 different directory IDs from the [first 50](availability-50-2026-12-13.md). Fifty GPT-6.3 Astra agents on low effort checked the public listings. The app separately ran staggered Bilt reads, parallel String reads and targeted retests. Live reviews used temporary in-memory meals with no submission method. A blank String retest cell means the first observation still applies. Availability and account status can change before booking.
