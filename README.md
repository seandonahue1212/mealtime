# Mealtime

Pick a restaurant and a time that work for your group.

Mealtime is a mobile group meal planner. The host picks a time and an area. Restaurants can come later. Friends reply privately. If moving dinner by 15 minutes would make room for everyone, only the person who needs to shift gets asked.

[Open Mealtime](https://mealtime-supper.netlify.app/) · [Slides and three-minute demo](https://mealtime-supper.netlify.app/show/) · [Solo presentation guide](PRESENT.md)

See [ten screens from the live app](output/Mealtime-mobile.png) and the [design study](DESIGN-STUDY.md) behind the invitation, calendar and shared table. The study covers 29 iPhone apps.

<img src="output/screens/invitation.png" width="28%" alt="Gingham dinner invitation"> <img src="output/screens/shift.png" width="28%" alt="Private request for 7:45"> <img src="output/screens/done.png" width="28%" alt="Confirmed meal details">

## What works

- Start with a time and a location. Type an area or set a 0.05–1.50 mile radius on the map. Restaurants are optional. The circle filters built-in suggestions. Custom entries without coordinates remain available. Share a gingham invitation. Add a custom venue and booking link anywhere.
- Share by link, QR or the iOS share sheet. Enable guest invitations and restaurant suggestions independently. With invitations restricted, the host admits each new guest.
- Reply with a private time range, budget and preferences, suggest places, vote by swiping or tapping, undo votes and chat. The shortlist maps restaurants with known coordinates and links out for directions. Dietary notes are private reminders. Confirm any restrictions with the venue.
- Enter seating times checked directly with the restaurant. Mealtime matches those times against replies and known mandatory pricing. Checks last 15 minutes for the same party size and date. If one flexible guest is within 30 minutes, only that guest can accept the change. A refusal skips that time.
- Review the terms, book on the restaurant site and mark the plan confirmed. Share the details or save an iCalendar event. The app cannot hold inventory. The recording uses example seating times and a simulated confirmation.

## Sponsor integrations

| Track | What to try |
| --- | --- |
| Netlify | A deployed Node server in [netlify/server](netlify/server/index.mjs) manages HTTP, invite QR codes and WebSockets. Netlify Blobs stores meals with conditional writes. Clients receive a revision and fetch their own view. Polling catches missed events. |
| Vert UI/UX | Invite friends and collect suggestions. Compare the host’s table with the guest’s private time request. Open the itemized group menu. |
| String | On Gran Morsi, choose **Check with String**. Keyless String Web Access renders allowlisted restaurant pages with JavaScript. Matching text verifies saved rules. Cached or unavailable results are labeled. The separate authenticated String Browser endpoint is optional and is inactive on the public deployment. |
| Bilt | Group fit and votes come first. A host can privately compare tied places by matching restaurant charges and then a location-specific offer after checking eligibility. The laptop connector implements PKCE, MCP discovery and read-only calls. A signed-in member response has not been validated. |
| Bilt Checkout | The laptop creates a staging cart from the headcount and $95 menu price, then reads the session back. The staging test returned OPEN. The hosted staging form required separate access, so payment completion remains unverified. |

The mobile workflow is independent of Bilt. The app has no real payment or reservation action. Restaurant policies can change. [Gran Morsi](https://www.granmorsi.com/menu) and [One White Street](https://onewhitestreetnyc.com/faqs) are the sources for the price comparison.

## Run locally

Use Node 24. Run `npm ci`, `npm test` and `npm start`. Open [localhost:4130](http://localhost:4130). Local meals use the ignored .data directory. The public deployment uses the Netlify Server entry point and netlify.toml. Build the presentation files with `node scripts/pack.mjs` before a manual deploy.

For iPhone, open [the Xcode project](ios/Mealtime.xcodeproj), select your development team and run on a trusted device. The Swift client opens the production site in WKWebView with native sharing and calendar export. Change the production URL and bundle ID for another deployment.

For iOS launch checks, keep the generated scene manifest enabled. `MealScene` creates the window for each connected scene. Launch the Debug build on a device and wait for `Mealtime: first interactive screen visible` in the console. Then relaunch without the debugger and verify that **My meals** stays open. A process launch message alone does not verify startup.

### Personal restaurant suggestions

Run `npm run host` on the Mac. Open [the dining companion](http://localhost:45454/#picks), choose **Connect Bilt**, complete member consent, then select **Prepare my picks**. In Mealtime open **Profile → Bilt dining picks** and import the 16-character code within five minutes. If a tool needs additional fields, run that read in the companion before preparing a new code.

The companion discovers read-only tools for card transactions, offers and dining search. It requests up to 90 days where the tool supports a date range. It can look up three unfamiliar restaurant names through Bilt. A member sign-in and compatible structured data are required for personalized results. Without them, everyone can still browse rotating New York picks.

Home favors new places serving familiar cuisines. Repeat visits and expensive checks carry no extra weight. When choices allow, the first three include at most one familiar restaurant and one with a benefit. The two boosts never stack. Open a restaurant to see a private benefit only when the member is explicitly eligible and the merchant, address and dates match. Check the current terms in Bilt before paying.

The companion sends an AES-GCM encrypted summary to a temporary server relay. The single-use code stays off the server. The device keeps cuisines, recognized restaurant names, additional places and benefit details locally. Only the restaurant you add goes into the meal. Picks last up to 14 days and benefits expire here within 24 hours. Import a new code to refresh. Remove the summary in your profile.

### Optional laptop companion

Run `npm run host` on the host computer. Use the deployed app on that laptop, then **More → Bilt dining → Open host companion**. The companion listens only on loopback at [localhost:45454](http://localhost:45454). Connect with an eligible Bilt event account. Select a tool and review its request fields before running it. Tools depend on account access. The app matches exact merchant names in structured results. Inspect branch, eligibility and expiry before applying any offer. Make the final selection in Mealtime. The companion does not send financial records to Netlify.

Only staging Checkout needs BILT_CLIENT_ID and BILT_CLIENT_SECRET in a local, untracked .env. Use event-issued credentials. Keep them off the website. Member OAuth access is temporary and event access is scheduled to end after the hackathon. [Bilt MCP documentation](https://mcp.bilt.com/docs).

### Testing and presentation

- `npm test` covers permissions, private responses, consent, party changes, budget constraints, history and offer ranking.
- With Playwright installed, run `node scripts/dining-review.cjs` on localhost to check private picks, expiry, invitations with synthetic data.
- With Playwright, Chromium, WebKit and axe-core installed, start the local app and run `node scripts/mobile-review.cjs`. It saves screenshots at four viewport sizes and a layout report under output/playwright. The large phone run includes automated accessibility checks. Use AUDIT_ALL=1 to include the other sizes.
- With Playwright, Chromium and WebKit installed, run `node scripts/touch-review.cjs` against the local app. It tests contact, cancellation, double taps, keyboard retry, failure recovery, and reduced motion. Network writes and the feedback bridge are simulated for this check.
- `node scripts/area-review.cjs` checks location-only invitations and shared maps with Playwright and Chromium on localhost. Set `SEARCH=1` to include a live location search.
- With Playwright and Chromium installed, `node scripts/walk.cjs` exercises two isolated mobile browsers against production. Use URL to override the origin. It creates sample meals and checks a restaurant page.
- [Offline presentation](output/index.html) uses the adjacent slides, PDF and MP4. Download the whole repository to present offline. [PDF deck](output/Mealtime-pitch.pdf) · [Sponsor brief](output/pdf/Mealtime.pdf) · [Video](output/Mealtime-demo.mp4).
- The recording uses two independent browser sessions on a local server with timed captions, sample diners and an original instrumental score. Scripts film.cjs, score.cjs and encode.cjs capture, score and encode the demo. Set OUT to a writable recording directory, render the score there as score.f32, and make FFmpeg available on PATH.

## Privacy and scope

This is a solo hackathon build. Device-local random keys identify diners. Clearing site data loses access and a different browser has a separate identity. Keep invitation links private. Anyone with an invitation sees the selected area and pin. Map views request OpenFreeMap vector tiles and fonts and the Find button sends only the search text through Netlify Server to Photon. Results are cached in memory for up to 15 minutes. Typing a location directly needs neither service. Names and the plan are visible to invitees. The server stores replies and chat in the meal record and omits other diners’ individual limits and votes from client views. Aggregate outcomes can reveal preferences in small groups. No account recovery or automatic data deletion is provided. Use sample information for demonstrations.

Restaurant and profile photos are illustrative. See [credits](CREDITS.md).

## Explore

The app opens on a restaurant and bar feed. Tap the area heading to search or opt into device location. Tribeca is the fallback. The calendar opens Bon appetite. Invite links still open their meal directly.

The phone ranks venues by distance, time of day, cuisine and optional private dining preferences. Dayparts use New York time near NYC and device time elsewhere. They describe meal fit, not verified opening hours. Discovery requests use map grid cells. Precise device coordinates stay in memory. A manually selected search area is saved locally. The server caches public venue and street data for one hour.

On a cold build or first local start, `scripts/cache-photos.mjs` looks up the listed venue pages through String Web Access and creates optimized previews. When String is unavailable it uses reviewed photo URLs. Run `node scripts/cache-photos.mjs --refresh` to update the cache. The optional `STRING_API_KEY` is build-side only. Scrolling never calls String. Map-only listings use street previews.
