# Why dinner for one disappeared

**Sunday, December 13, 2026 · 7:30 PM Eastern · one guest · 15 NYC restaurants**

**Follow-up** — After the local fixes, Fonda and Antique Garage each reached live in-app seating review twice. The [50-restaurant follow-up](availability-50-2026-12-13.md) covers the new results, including Bobo. The original observations below are preserved for comparison.

Public booking pages showed the exact time for **11 of 15** restaurants. Mealtime's first Bilt check exposed **zero** in-app options. Testing the providers' branch names exposed **two** in-app candidates, Fonda and Antique Garage. Both still had unresolved policy checks. No reservation was submitted or held.

[Download the venue data](availability-2026-12-13.csv) for the directory names, comparison names, street addresses, first listings, inventory counts, policy checks and public sources. This is a single early-morning sample of nearby venues, not a citywide success rate.

## Where the checks stopped

The first Bilt lookup rejected six names at the right street, got three empty restaurant searches, returned three external-only options, hit two provider errors and found no times at one venue. Trying verified branch names recovered eight of the nine missing restaurant matches. Only two of those eight had an in-app option at 7:30.

String verified the exact time at two venues. On six further listings we ran the same public page through the parser twice, changing only the expected name. That recovered four additional exact times, one party-size warning and two later times at one restaurant. For three venues, the first listing pointed to another location or an old address. Keeping the address check prevented a wrong booking.

| Result after retesting | Venues | What the live checks showed |
|---|---|---|
| Bilt in-app candidate · 2 | [Fonda](https://www.opentable.com/r/fonda-tribeca-new-york-2), [Antique Garage](https://www.opentable.com/r/antique-garage-soho-new-york) | Fonda Tribeca offered indoor or bar. Antique Garage Soho offered indoor alongside a Resy link. Neither passed the separate terms check. |
| External checkout only · 4 | [Terroir](https://resy.com/cities/new-york-ny/venues/terroir?date=2026-12-13&seats=1), [Paros](https://resy.com/cities/new-york-ny/venues/paros?date=2026-12-13&seats=1), [Beefbar](https://resy.com/cities/new-york-ny/venues/beefbar-new-york?date=2026-12-13&seats=1), [Forgione](https://resy.com/cities/new-york-ny/venues/marc-forgione?date=2026-12-13&seats=1) | Resy showed one guest and an enabled 7:30 time. Bilt returned only links for these seats. |
| Card and external checkout · 2 | [Casa Carmen](https://www.opentable.com/r/casa-carmen-tribeca-new-york), [Nonna Dora’s](https://www.opentable.com/r/nonna-doras-tribeca-new-york) | OpenTable listed 7:30 for one. Bilt marked those options as requiring a credit card and a redirect. |
| Bilt provider error · 2 | [Artesano](https://www.opentable.com/r/artesano-new-york), [Filé Gumbo Bar](https://www.opentable.com/r/file-gumbo-bar-new-york) | Both failed twice. Bilt returned `UPSTREAM_ERROR` on the repeat availability calls. String independently verified both times. The underlying provider cause remains unknown. |
| Empty Bilt search · 1 | [Bar Moga](https://resy.com/cities/new-york-ny/venues/bar-moga?date=2026-12-13&seats=1) | Resy showed bar counter, dining room and high top. Bilt's restaurant search returned no match twice. |
| Two-guest minimum on Resy · 2 | [City Vineyard](https://resy.com/cities/new-york-ny/venues/city-vineyard?date=2026-12-13&seats=1), [Wolfgang’s Tribeca](https://resy.com/cities/new-york-ny/venues/wolfgangs-steakhouse-tribeca?date=2026-12-13&seats=1) | Both one-person queries switched to two. Neither guest selector offered one. Both displayed 7:30 for two. Bilt returned no times for one after matching. This establishes a Resy limit only. |
| Closed and party too small · 1 | [American Cut](https://www.americancutsteakhouse.com/location/american-cut-tribeca/) | The restaurant lists Sunday as closed. Its OpenTable widget separately rejected one guest. Neither fact establishes availability for two that night. |
| Other times only · 1 | [Altro Paradiso](https://www.opentable.com/r/altro-paradiso) | Dropping “Cafe” from the directory name yielded four Bilt times, none at 7:30. OpenTable showed 8:45 and 9 PM in the search window. |

## What to fix first

1. **Verify branch aliases.** Start with Fonda Tribeca and Antique Garage Soho. Key aliases to the directory ID and exact street and city. Keep rejecting conflicting addresses. For String, try the next plausible listing when the first branch fails verification. The wrong results included Wolfgang’s on Broadway, Paros Grille in Great Neck and Forgione’s former Reade Street address.
2. **Separate group-policy gaps from real booking requirements.** Seven checks found no verified source, seven remained unresolved and only one returned confirmed terms. Rechecking Fonda and Antique Garage still left both unresolved. Capture whether a rule is missing, a page failed, or a published restriction applies. Preserve checks for payment, budget, group size and conflicting evidence.
3. **Explain the actual outcome.** Keep distinct statuses for no exact time, wrong branch, unsupported checkout, card requirement, provider error and confirmed party minimum. Always check the selected guest count after loading a booking page. Never substitute a two-person table.
4. **Report expiry separately.** [Mealtime’s sign-in code](../netlify/server/member.mjs#L78) caps Bilt at 900 seconds or the shorter provider lifetime. There is no token renewal. A successful call near expiry did not extend the session in a controlled test. A simulated one-hour token lasted 15 minutes and a five-minute token lasted five. The integration also treats HTTP 401, 403 and 404 as reconnect requests. The [table cache](../netlify/server/meal.mjs#L274) lasts five minutes and the [booking review](../netlify/server/bilt.mjs#L499) lasts up to 90 seconds. Neither timer alone means the user signed out. The live connection showed a 4:34:30 AM cutoff. We did not establish the lifetime Bilt would have offered without Mealtime’s cap.

## Macao Trading Company, checked separately

At [311 Church Street](https://www.macaonyc.com/), Bilt returned a Resy redirect and an in-app indoor option at the same time. The app had treated the pair as ambiguous. String’s first listing was Mapo at 728 Eighth Avenue, which failed the address check. Macao's own reservation form listed one person, but the app had also applied an unresolved group-policy check to this solo dinner.

The local change preserves the single usable in-app row beside an explicit redirect and recognizes one-person requests on a verified single-location form when the policy read is complete. The original meal reached **Indoor** and an enabled **Book for 1 · 7:30 PM**. No one pressed Book. Macao is excluded from all 15-venue counts.

## How to read the data

Fifteen parallel GPT-6.3 Astra agents at low effort reviewed one venue each. The local app checked Bilt through its signed-in read-only availability operation. Requests were submitted together and the server queued access to the shared account. Three parallel workers checked String listings and policies. The comparison pass used provider names and the same streets, date, time and guest count. We checked public listings separately, including the actual date and guest selector on Resy. Public pages can change after this snapshot.

In the CSV, `public_exact_for_one` means we observed an exact public offer. A negative means no exact solo offer was verified. Blank counts mean no usable inventory response. Bilt counts cover 5:30–9:30 PM and count distinct times. An API route identifies a candidate only. The app still has to verify the branch, policies, seating and account before submission.
