# Mealtime

Pick a restaurant and a time that work for your group.

Mealtime is a mobile group meal planner. The host picks a time and an area. Restaurants can come later. Friends reply privately. If moving dinner by 15 minutes would make room for everyone, only the person who needs to shift gets asked.

[Open Mealtime](https://mealtime-supper.netlify.app/) · [Slides and three-minute demo](https://mealtime-supper.netlify.app/show/) · [Solo presentation guide](PRESENT.md)

See [ten screens from the live app](output/Mealtime-mobile.png) and the [design study](DESIGN-STUDY.md) behind the invitation, calendar and shared table. The study covers 29 iPhone apps.

<img src="output/screens/invitation.png" width="28%" alt="Gingham dinner invitation"> <img src="output/screens/shift.png" width="28%" alt="Private request for 7:45"> <img src="output/screens/done.png" width="28%" alt="Confirmed meal details">

## What works

- Create a Mealtime account with a username, password and first name. Anyone with an invitation link can preview the meal and reply as a guest. **Profile** lets you save a budget, favorite cuisine and dietary needs. You can adjust those defaults for each reply.
- Start with a time and a location. Type an area or set a 0.05–1.50 mile radius on the map. Restaurants are optional. The circle filters built-in suggestions. Custom entries without coordinates remain available. Share a gingham invitation. Add a custom venue with its restaurant website or menu.
- Share by link, QR or the iOS share sheet. Enable guest invitations and restaurant suggestions independently. With invitations restricted, the host admits each new guest.
- Reply with a private time range, budget and preferences, suggest places, vote by swiping or tapping, undo votes and chat. The shortlist maps restaurants with known coordinates and links out for directions. Dietary preferences stay private. Hosts and guests can opt in per meal to share selected allergies and custom allergens without names. Profile edits apply to new meals. Update **My reply** to change an existing meal before booking. After booking, contact the restaurant directly.
- Check the shortlist through Bilt on the host laptop or enter seating times verified directly with the restaurant. Mealtime matches those times against replies and known mandatory pricing. Bilt checks last five minutes and manual checks last 15 minutes for the same party size and date. If no table fits, Mealtime automatically checks options up to 30 minutes outside each diner’s range. Each affected diner must approve the new time privately. A refusal skips that time.
- Review terms and confirm a supported seating through Bilt, or book directly and record the restaurant confirmation. Share the details or save an iCalendar event. The app cannot hold inventory. The recording uses example seating times and a simulated confirmation. After the provider confirms cancellation, the host can reopen planning from Meal details. This retires old invitations, inventory and menu approvals. The group, shortlist and private time answers stay together for the same date. With automatic checks enabled, a scheduled worker can resume after a server restart until the host’s authorization expires.

## Sponsor integrations

| Track | What to try |
| --- | --- |
| Netlify | A deployed Node server in [netlify/server](netlify/server/index.mjs) manages HTTP, invite QR codes and WebSockets. Netlify Blobs stores meals with conditional writes. Clients receive a revision and fetch their own view. Polling catches missed events. Signed-in guests see outstanding private time requests on Explore and Bon appetite. Hosts see pending approvals. Opt-in Web Push supplements in-app alerts. More also offers a link back to the meal and a host reminder. |
| Vert UI/UX | Invite friends and collect suggestions. Compare the host’s table with the guest’s private time request. Open the itemized group menu. |
| String | String Browser reads public branch policies and opens Pepolino’s dinner tab when the ordinary page read misses the whole-table requirement. The matcher distinguishes wine limits, dining capacity, direct-contact thresholds, service windows, private events and required prices. Conflicts require a direct check. When a rule changes, the old price stops excluding tables until verification succeeds again. Netlify Blobs shares the result. Web Access searches for menus. |
| Bilt | Check the group against live inventory. On December 12, 2026, the live December 15 Gran Morsi search returned nine times for six requiring a card or deposit. For two, the 7:30 p.m. OpenTable seating passed recheck through final reservation review. No reservation was submitted. |
| Bilt Checkout | Mealtime counts diners who choose the $95 family-style menu. With staging access, Bilt’s hosted guest checkout showed $95 for one diner and $570 for six. The six-person cart remained OPEN. The $95 single-diner guest order reached COMPLETED with a staging test card. A second server lookup matched the order, payment ID, amount and currency. No money moved. A provider-signed webhook remains unverified. |

**Confirm real reservation** can make a binding booking. Use simulated tests during a demo. Checkout uses Bilt staging only and never sends an order to a restaurant. Restaurant policies can change. [Gran Morsi](https://www.granmorsi.com/menu) and [One White Street](https://onewhitestreetnyc.com/faqs) are the sources for the price comparison.

## Run locally

Use Node 24. Run `npm ci`, `npm test` and `npm start`. Open [localhost:4130](http://localhost:4130). Local accounts and meals use the ignored .data directory. The public deployment uses the Netlify Server entry point and netlify.toml. For a production release, review and commit the product and presentation together. Run `npm ci`, `npm test`, then `npm run deploy:product` from the linked checkout with the required local environment. The deployment script takes the app and video from Git HEAD and passes provider credentials as server-only deployment secrets. Check the revision at /health and compare the hosted video to the committed file. Do not deploy an unconfigured build over the linked site.

For iPhone, open [the Xcode project](ios/Mealtime.xcodeproj), select your development team and run on a trusted device. The Swift client opens the production site in WKWebView with native sharing and calendar export. Change the production URL and bundle ID for another deployment.

For iOS launch checks, keep the generated scene manifest enabled. `MealScene` creates the window for each connected scene. Launch the Debug build on a device and wait for `Mealtime: first interactive screen visible` in the console. Then relaunch without the debugger and verify that **My meals** stays open. A process launch message alone does not verify startup.

### Keeping your meals

If you have an active session without a password, open **My profile → Create an account to keep my meals** before signing out or letting the session expire. Choose a new username and password to keep your meals, profile and favorites. Sign in again on other devices.

### Live Bilt workflow

1. For local development run `npm start` and `npm run host` on the same laptop. Open [Connect Bilt](http://localhost:4130/#connect-bilt) in the signed-in browser. For production, run the companion and open the same deployed meal on laptop and phone with the same account. The phone shows connection status. Only the authorized session can check or reserve with Bilt. That session can resume after a server restart for up to 15 minutes. A meal created on localhost is separate from the public app.
2. Choose **Find a table with Bilt** to check a date, time and party size. Choosing a time opens a draft. The guest count comes from actual replies. Open a meal as host and choose **Check tables → Check tables with Bilt**. The server matches the restaurant name, street and city, requests the date and party size, and checks seating times against private replies. Missing listings or unsupported responses stay unverified.
3. **Review reservation with Bilt** appears for an eligible in-app seating. For a provider handoff, choose **Review link with Bilt**. Mealtime only offers a Resy, OpenTable or SevenRooms link when a fresh Bilt check returns a trusted destination for the same seating. If a card or deposit is required, complete that step with the provider. Without a verified handoff, contact the restaurant using its own website or Maps. Only the final confirmation submits a real request. If the outcome is unknown, verify with Bilt or the restaurant before recording an outcome. A server-side lock prevents automatic retries.
4. Review the group allergy note. Mealtime only submits it automatically when the booking tool declares a compatible request field. For external handoffs, copy the note into special requests or relay it directly, then acknowledge the handoff. Confirm receipt with the restaurant. Neither a successful booking nor a menu match establishes allergen safety.
5. For Gran Morsi, open the menu estimate and choose **I’m in for family style**. At 12 or more, everyone must agree to $114 each with automatic gratuity, before tax. A host can record an external booking while approvals remain pending. Mealtime blocks in-app booking and checkout until everyone agrees. The staging product covers the $95 base only. As host, choose **Review Bilt checkout** and **Review with Bilt** to prepare the test cart. An open cart shows **Continue to Bilt**. With staging access, choose **Continue as guest** on Bilt’s phone prompt and compare the quantity and total. Stop before **Pay now**. Return to Mealtime and choose **Refresh payment status**. The server checks the saved session, order, USD subtotal and payment ID before showing success. A return URL alone cannot mark the cart paid.

If you already booked directly and the seating check expired, use **Already booked? Record it here** on the table. This updates the group only. The original venue, time, date and party must still fit everyone's replies.

### US city search

Editing the Explore heading selects the current city or neighborhood for replacement. If location is unavailable, it uses the last saved or detected area, then the most recent past reservation that included the diner. The browser remembers the detected area name without storing device coordinates.

Tap the Explore location, then **Search US cities** or type over the wheel. Pick a city and state to save it on this device. New York keeps its local directory. Other cities use String to discover branches from public OpenTable listings. Bilt handles live availability and reservations. Explore starts with the selected city and towns within 12 miles, including those across state lines. It checks the two closest eligible towns together, then one at a time. As you scroll or when the opening list is short, Explore widens the search in 6-mile steps up to 500 miles. It reuses eligible restaurants from earlier searches before requesting more towns and skips duplicates. The location picker stays within 70 miles. Search, Map and Add a place share the loaded results. Coverage varies.

The [city list](web/us-cities.json) contains 36,056 city and state pairs. Run `node scripts/build-cities.mjs` to rebuild from the Census Gazetteer. Only the city ID goes to the discovery endpoint. A settled match can start loading before selection unless Data Saver is on. String searches up to ten listings and checks up to five more when fewer than three qualify. The browser decodes each branch photo before displaying the card. Embedded menu items arrive with the listing. Missing menus use the existing String menu service. Successful searches are cached for up to 12 hours. New searches and menu reads can use String credits.

On reload, the saved city can start loading while Mealtime checks the session. A settled city on the wheel can also start a lookup unless Data Saver is on. While refreshing a city, the server can send up to two filtered branches from the previous snapshot for 12 hours after expiry. The browser can reuse up to two verified results from another search when their city and state match. Search and nearby feeds show usable results while other photos are still loading.

The meal form still permits custom locations. A listed city and state set the local time zone for scheduling and calendar export. Free-form areas without a city match keep New York time.

### NYC restaurant directory

Open **Map** on the feed to browse all five boroughs. Tap a group to zoom, then tap a pin or a restaurant in the list to open its menu. From **Add place** while creating a meal or suggesting a restaurant, search by name, address, ZIP code, borough or cuisine. The browser searches the directory locally. The area picker remains a geographic search.

The December 12 snapshot has 2,474 distinct branches, including 2,460 with reliable map coordinates and 222 with photos in Explore. Explore, Map, Search and Add a place share the same reviewed branches. Search shows the count after all filters. The snapshot omits bakeries, known walk-in-only businesses and unverified listings. It cannot establish current availability, party requirements or a reservation for a particular date. Manual suggestions and existing plans remain available.

Each row of `web/nyc.json` contains the permit, name, street, borough, ZIP, cuisine, latitude and longitude. Leave booking links out of the directory. Keep the [opening catalog](web/booking-links.js) in sync. Run `node scripts/nyc-directory.mjs` to refresh [NYC inspection](https://data.cityofnewyork.us/d/43nn-pn8j) and [AddressPoint](https://data.cityofnewyork.us/d/uf93-f8nk) data for approved locations, then `node scripts/build-explore.mjs` to rebuild the photo list. A new permit or a changed name or address requires review. Source credits are in [CREDITS.md](CREDITS.md).

### Menu refreshes

The opening catalog includes saved menu selections for 34 New York venues. The [menu snapshot](netlify/server/menu-seed.json) includes the restaurant source for each selection. The browser caches the catalog for one hour. During the first week after the snapshot date, the app can show these menus without a live lookup. Later visits show the selections immediately while the server checks for updates. Prices are for display only. Only reviewed group rules affect budget matching.

The [NYC menu selections](netlify/server/nyc-menus.mjs) cover 21 more locations at the snapshot date. Brand menus are shared across branches. Availability varies by location. A blank price means the selection has no verified price. The app shows a link to find the menu when no dishes are available.

Explore keeps up to 100 cards ready below the first visible restaurant. Cards appear in ranked order without waiting for menus. The browser prioritizes the first four photos and loads the rest as they approach the viewport. Embedded menus and cached selections appear immediately. For visible cards and the next screen, Explore requests up to four missing menus at a time. Data Saver skips these previews and limits the lookahead to two cards beyond the opening results.

Add a place preloads the first 25 matches after typing settles and each additional page on Show more. Background menu requests use public IDs, share the same cache as taps and pause when the list is covered or the tab is hidden. Uncached requests can consume String credits. Opening an invitation loads the guest profile and the current meal independently of the restaurant catalog. The rest of the agenda loads on return to My meals or Explore.

On Netlify, simultaneous menu lookups share a 20-second lease per cache key. A tap can wait up to 2.5 seconds for another worker. If a search stalls or comes up empty, you can enter a restaurant manually and keep the selected city. The server logs aggregate `menu-usage` counts without diner or venue identifiers. Divide total menu search and fetch attempts by total saved transitions to a nonempty shortlist over the same period. These counts exclude city discovery and policy reads. Short-lived workers can exit before reporting. Use String’s billing records for actual spend.

The server uses String Web Access for public menu pages and searches. Set `STRING_API_KEY` on the server for authenticated requests or use the limited keyless allowance. When String is offline, the server can also read HTML directly from fixed featured restaurant URLs. Custom links go through String with query parameters removed. Map previews use public venue and street data from a verified tile. Imported suggestions stay on-device until added. **View menu** appears below the dishes and above Directions. It opens the venue’s menu, branch page or website in a new tab. String searches for the official website if the initial menu search misses. Google Search is the last resort when no suitable venue link is available.

Run `node --env-file-if-exists=.env scripts/nyc-menus.mjs 10` to check up to ten additional branches using String and warm the local cache. The script stops on rate limits. Authenticated requests use the configured String account’s credits.

Menu search uses the same name and street normalization as directory search. Explore listings also supply a public domain and neighborhood by permit. A matching street, or a matching name and neighborhood in the registered site's menu result, can identify the branch. Unconfirmed brand links do not supply prices. The parser handles dish headings followed by individual prices as well as inline prices and tables.

String Web Access also reads tasting menus, prix fixe, omakase and clearly labeled food lists. Food links take priority over drinks when a menu page only contains links. Each lookup reads at most three pages under one deadline. For a verified branch whose menu omits the street, add the public menu URL to `branchMenus` in `web/menu-link.js`. String still retrieves the dishes. A per-person price appears once above the courses and stays out of item filters, entrée tiers and booking rules. Image-only or unreadable menus retain a direct link when available.

Opening a restaurant after an empty or link-only preview triggers one fresh lookup. Simultaneous requests share the same lookup. Another miss waits a minute before retrying. Menus with dishes are shared for 12 hours in memory and stored under `.data/menus` locally or in the `venue-menus-v1` Netlify Blobs store. Failed refreshes keep the last successful menu. The cache stores parsed public menu fields, public menu links and timestamps, without booking tokens, guest replies, or meal details.

The server encrypts the Bilt connection, pending authorization and short-lived booking review under the current Mealtime session. Expired entries are ignored on reads. Sign out or disconnect Bilt to clear the connection.

### Bilt access and recovery

The event OAuth callback requires `npm run host` on the laptop. The companion listens on [localhost:45454](http://localhost:45454). Production defaults to closing new member connections at the start of Monday, December 14, 2026 in New York. Set `BILT_MCP_UNTIL` to a sponsor-approved ISO timestamp to change that cutoff. The event guide specifies Monday without an exact time. Manual planning stays available. See [Member MCP](https://mcp.bilt.com/docs).

**Private dining preferences** is optional. It checks up to 90 days of posted dining activity and offers. Only matched preferences affect Explore. Opting in from a meal allows eligible branches to break ties for that meal. Stop using preferences or disconnect to remove the contribution. This workflow does not infer anyone’s budget. **Check once without saving** reports whether Bilt returned card activity and matched a restaurant. It does not enable ranking. The result clears on close or after one minute. A member without a Bilt Card can still use table search.

Each automatic job checks up to five places. In production, enabling **Recheck when attendance changes** stores a separately encrypted Bilt token for this meal for at most 15 minutes, capped by the original login expiry. The provider token has broader permissions. Mealtime limits the worker to restaurant search and availability. A scheduled function checks once a minute, even after all server instances exit. It rechecks consent and authorization before provider calls. Opt out, disconnect or sign out to stop checks. Hosts who enabled checks before this release can turn them off and back on to grant background access. Reconnect and opt in again after expiry. A host can check remaining places or approve a nearby backup. Suggestions stay within the pin radius or two miles of the first located restaurant. An unchecked suggestion never displays a live time.

For production, generate `MEAL_RECOVERY_KEY` once as 32 random bytes in hex and keep it in the ignored .env alongside `STRING_API_KEY`. Retain it across deployments. Rotation invalidates outstanding grants.

Use `BILT_CLIENT_ID` and `BILT_CLIENT_SECRET` from the event in an untracked .env for staging Checkout. Use guest mode only. The deployed server and a five-minute scheduled function reconcile existing orders through a shared lease. Neither job can initiate a payment or reservation. If Bilt provisions signed events, register `/webhooks/bilt` on the deployed origin, set `BILT_WEBHOOK_PUBLIC_KEY` to the supplied verification key and redeploy. With that key present, completion requires a matching signed event and server read. See [Checkout](https://developers.bilt.com/docs/specs/checkout-sdk.yml).

### Testing and presentation

- `node scripts/branch-review.mjs --live` compares current public restaurant pages with the first labeled sample. Pass a second argument such as `tests/fixtures/branch-policy-2.json` for another sample. Replace `--live` with a directory containing `<id>.html` snapshots for an offline replay. This checks extraction and group matching at known URLs. It does not test discovery, provider inventory or whether the restaurants have changed their policies.
- `npm test` covers permissions, private responses, consent, party changes, budget constraints and restaurant ordering.
- With Playwright installed, `node scripts/dining-review.cjs` checks the Explore feed, Bilt table access and reservation review with sample data. It starts an isolated local server.
- `node scripts/netlify-review.cjs` checks the QR destination, guest admission, private replies, revision-only WebSockets, reload, polling and reconnect. It uses localhost by default. `NETLIFY_REVIEW=1 URL=https://mealtime-supper.netlify.app node scripts/netlify-review.cjs` creates six disposable accounts and two meals on the deployed revision. No booking or payment is submitted.
- `STAGING_CART=1 node scripts/sponsor-review.cjs` uses the configured local site and a real, unpaid Bilt staging cart. It checks the published String Browser evidence, the restaurant website link and the server-verified subtotal. Set URL to the production origin to repeat on Netlify.
- With Playwright, Chromium, WebKit and axe-core installed, start the local app and run `node scripts/mobile-review.cjs`. It saves screenshots at four viewport sizes and a layout report under output/playwright. The large phone run includes automated accessibility checks. Use AUDIT_ALL=1 to include the other sizes.
- With Playwright, Chromium and WebKit installed, run `node scripts/touch-review.cjs` against the local app. It tests contact, cancellation, double taps, keyboard retry, failure recovery, and reduced motion. Network writes and the feedback bridge are simulated for this check.
- `node scripts/nyc-review.cjs` checks host and guest restaurant selection in local Chrome with Playwright. Set PORT to the running local server port (defaults to 4397).
- `node scripts/area-review.cjs` checks location-only invitations and shared maps with Playwright and Chromium on localhost. Set `SEARCH=1` to include a live location search.
- With Playwright and Chromium installed, `node scripts/walk.cjs` exercises two isolated mobile browsers against production. Use URL to override the origin. It creates sample meals and checks a restaurant page.
- [Offline presentation](output/index.html) uses the adjacent slides, PDF and MP4. Download the whole repository to present offline. [PDF deck](output/Mealtime-pitch.pdf) · [Sponsor brief](output/pdf/Mealtime.pdf) · [Video](output/Mealtime-demo.mp4).
- The recording uses two independent browser sessions on a local server with timed captions, sample diners and an original instrumental score. Scripts film.cjs, score.cjs and encode.cjs capture, score and encode the demo. Record only on localhost with six disposable accounts, a configured String key, browser sign-in enabled and Bilt staging credentials. Set URL to the local site, STAGING_CART=1 and OUT to a writable recording directory. Run node scripts/film.cjs, node scripts/score.cjs "$OUT/score.f32" and node scripts/encode.cjs with FFmpeg available. The script verifies an unpaid staging cart and blocks payment launch and live booking.

## Privacy and scope

This is a solo hackathon build. The server stores a salted password hash for password accounts, a profile and up to 60 recent meal IDs per account. Sign in on another device to reopen those meals. Sessions use an HttpOnly cookie and last up to 30 days. Creating an account on a device with existing meals imports that device’s saved meals. Keep invitation links private. Anyone with an invitation sees the selected area and pin. Map views request OpenFreeMap vector tiles and fonts and the Find button sends only the search text through Netlify Server to Photon. Results are cached in memory for up to 15 minutes. Typing a location directly needs neither service. Names and the plan are visible to invitees. The server stores replies and chat in the meal record and omits other diners’ individual limits and votes from client views. Aggregate outcomes can reveal preferences in small groups. No account recovery or automatic data deletion is provided. Use sample information for demonstrations.

Restaurant and profile photos are illustrative. See [credits](CREDITS.md).

## Explore

The app opens on a restaurant and bar feed. A manually saved area takes priority on reload. Otherwise, Explore starts a permitted location lookup while the app loads and accepts a position up to one minute old. Tap the heading to choose an area or request a fresh location. If location is unavailable, Explore falls back to the account’s usual neighborhood or Tribeca.

Explore identifies NYC neighborhoods on the device. In other US cities it prioritizes photos and menus within half-mile distance bands as listings arrive. Saved favorites and favorite cuisine help order nearby restaurants when the profile is available. The city request contains only a public city ID and a photo preview flag. Explore never waits on a Bilt MCP request or reads card history for preloading.

Explore shows the selected NYC neighborhood immediately, or the first eight cards for an unnamed area. It then fills the feed with nearby restaurants within 3.2 miles. Scrolling forward replenishes the buffer. Scrolling back keeps previous cards in place. Data Saver limits lookahead to two cards and skips background menu reads. Each card shows the restaurant’s neighborhood. Elsewhere it considers nearby restaurants with photos. Once all matches are shown, the feed ends without repeating restaurants or displaying a footer. The citywide map remains available separately. See [boundary credits](CREDITS.md#explore-feed).

The calendar opens Bon appetite. Invite links still open their meal directly.

The phone ranks venues by distance, time of day, cuisine and optional private dining preferences. Dayparts use New York time near NYC and device time elsewhere. They describe meal fit, not verified opening hours. Explore ranks only nearby restaurants with dedicated photos. The full directory remains available through Map and Add place. Precise device coordinates stay in memory. A manually selected search area is saved locally. The server caches public venue and street data for one hour.

Restaurant photos ship as 864 × 560 WebP previews with a maximum quality setting of 77 and a 150 KiB file limit. Browsers cache previews for seven days. Startup and builds reuse the files on disk. The additional directory previews use [permit IDs and photo sources](scripts/explore-sources.json). Run `node scripts/build-explore.mjs` after changing that list or refreshing the directory. The build verifies coverage before deployment. To update selected original previews from reviewed sources, run `node scripts/cache-photos.mjs --refresh --reviewed gran locanda`. Omit the venue keys for all photos, or omit `--reviewed` to check String first.
