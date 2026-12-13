# Mealtime · EEG/HACK judging checklist

**Lead with the sixth diner.** In the demo, five friends have two options. A sixth RSVP triggers a $2,500 minimum at one restaurant. The other has a sample seating 15 minutes later. One private yes makes it work. Show that decision on two screens before spending time on more discovery features.

**Deadline** — Sunday, December 13, 2026 at **8:00 a.m. ET** on Devpost, including a three-minute video. Judges watch videos from 9–10 a.m., select 10–15 teams and visit tables from 10 a.m.–noon. Multiple tracks are allowed. [Rules](https://hack.nyueeg.org/rules/) · [Schedule](https://hack.nyueeg.org/schedule/) · [Track briefs](https://hack.nyueeg.org/tracks/)

**Recommended order** — Start the two human requests now. Prioritize the shared Grand Prize, Vert, String and Netlify demo, then Bilt proof and Whop. Reserve time for the final release and Devpost before attempting stretch work. EEG and a guest judge choose the best overall project. Only Whop publishes point weights. Check off each task only when you can show the result.

## Production baseline · December 12

| Checked | Finding |
| --- | --- |
| [App](https://mealtime-supper.netlify.app/) and [health](https://mealtime-supper.netlify.app/health) | Live revision `f3a3f7d` matched local HEAD. The live and local `web/app.js` hashes matched. Health reported Netlify Blobs and WebSockets. All 144 local tests passed. |
| Signed-out mobile browser | Explore → Create a table opens a draft before sign-in. Gran Morsi and One White Street both returned String Browser checks. The provider and time sit in the Source tooltip. |
| [Video](https://mealtime-supper.netlify.app/show/#video) and [brief](https://mealtime-supper.netlify.app/show/pdf/Mealtime.pdf) | Hosted MP4 and PDFs matched local files. The 180-second video predates the current RSVP and checkout behavior. [Public main](https://github.com/seandonahue1212/mealtime) served the earlier app at `fda0a83`. |
| Prior testing in [README](README.md) and [presentation notes](PRESENT.md) | Whop login, Bilt member availability and an open staging cart worked. Hosted checkout returned 401. Personalization and reservation submission have synthetic coverage. This audit did not repeat authenticated flows or verify a Devpost submission. |

## Start now · human dependencies

- [ ] **Presenter · interview one dinner-club lead.** Ask how their last group dinner broke down and have them try this flow.
  - **Pass** when you have a specific pain point, an observed result and permission to quote them. For [Peri](https://hack.nyueeg.org/tracks/#forward-deployed-challenge), include the organization, contact name and role, and a quote, screenshot, photo or video from a consultation during the hackathon. Show how their feedback shaped a usable end-to-end workflow. Skip Peri without evidence.
- [ ] **Presenter · request Bilt hosted staging access and test instructions.** API access already creates carts. Keep credentials and the private track guide out of the repo and recording.
  - **Pass** when the guest form opens with sponsor-approved test instructions. If it still returns 401, flag this as blocked and use the unpaid demo below.

## Implement and test first

Fix the recording scripts first if time is short. Keep the existing matching logic stable until you have a regression test for changed prices.

- [ ] **Demo · repair the recording and walkthrough scripts.** `scripts/film.cjs` expects six portions without six opt-ins and waits for `launchCart` even when access is protected. `scripts/walk.cjs` expects “Plan a meal” and immediate signup. Collect each sample diner’s menu choice and handle protected access. Never launch payment or submit a real reservation while filming.
  - **Pass** when the walk starts at “Create a table”, fills the draft before sign-in and completes on localhost. A local film run reaches the final scene with a verified OPEN cart. One opt-in gives $95 and six give $570.
- [ ] **Grand Prize + Vert · explain nearby times before RSVP.** In `web/app.js` → `rsvp()`, explain that only the diner sees their range and Mealtime may privately ask about a time up to 30 minutes outside it. Keep the removed toggle out.
  - **Pass** when a new guest can predict what saying yes does. For a 7:45 offer, “Keep 7:30” rules out 7:45 and a yes permits review only. If two people need to shift, both must agree. Test 30 vs. 31 minutes.
- [ ] **String · show why the sixth seat matters.** Keep “Reservation terms” clean. Make the existing Source evidence accessible on tap, with matched text and an official link. Use `fillTerms()`, `partyTerms()`, `netlify/server/string.mjs` and `netlify/server/menus.mjs`. Keep the provider and check time inside the source detail, without a status banner.
  - **Pass** when a phone user can verify [One White Street](https://onewhitestreetnyc.com/faqs) at $2,500 per group ($416.67 each for six) and [Gran Morsi](https://www.granmorsi.com/menu) at $95 each, recommended at six and required at twelve. Label direct-site fallback accurately.
- [ ] **String + Grand Prize · reconcile changed rules.** `netlify/server/meal.mjs` → `match()` uses catalog prices independently of live checks.
  - **Pass** when a changed rule suspends the affected price filter and prompts review. Verify this with a mocked change to the $2,500 minimum. An unavailable check never looks fresh, in-app Bilt booking stays blocked for unverified covered venues, and slow checks never block RSVP. Cover changed, unavailable and recovered responses in tests.

## Capture proof for judges

- [ ] **Netlify + Grand Prize · record a real two-device change.** Use [the release test](tests/release.test.mjs) as the fixture. Start with five including the host, one diner with a private $100 cap, both restaurants and a future 7:30 dinner. Sam joins by QR with a 7:30 latest start. Keep real diners’ data and invite tokens out of footage.
  - **Pass** when the host sees six without refreshing, old seating checks expire and One White Street exceeds budget. Use a checked 7:45 Gran Morsi seating or clearly label the example. Only Sam gets the request. Show a revision-only update on `/live` and a reload that restores the plan from Blobs.
- [ ] **Vert · run an uncoached phone test.** Give a new host and guest the invitation task.
  - **Pass** when they can create, join, respond, find the result and distinguish agreement from booking without help. Check narrow iPhone and Android widths, keyboard, swipe-back and reduced motion. Fix any blocked action. Record actual time to agreement and where they hesitated.
- [ ] **Bilt · show a member solving a real problem.** Show how a member finds a bookable table without asking friends to disclose budgets. The Dec 11 Bilt Hackathon Track Guide (p. 1) scores member need, end-to-end functionality and whether Bilt should ship it. Use live Member MCP and staging Checkout. Run `npm run host` on the laptop and reconnect just before capture.
  - **Pass** when footage shows exact venue, date, party size, returned inventory and rechecked reservation review. Stop before **Confirm real reservation**. If only two seats are available, label that clip separately from the six-person example.
- [ ] **Bilt · close the checkout loop.** Use `netlify/server/bilt.mjs` and `netlify/server/checkout.mjs`. For Bilt’s bonus, explain how a short inventory hold would protect a seat during private replies and a reservation-linked cart would enable individual shares.
  - **Pass** when a server read verifies the expected session, USD subtotal and payment ID, and retry creates no duplicate. Without access, show OPEN and unpaid, disclose the 401 and leave this unchecked.
- [ ] **Whop · demonstrate the existing integration.** [Scoring](https://hack.nyueeg.org/tracks/#best-use-of-whop) gives API use 8, execution 6, user problem 5, monetization 3 and demo 3.
  - **Pass** when a browser guest actually returns from Whop OAuth to the same invite, joins and reopens the meal. End by naming the organizer, the coordination problem and a proposed $5/month Whop membership for repeat dinners. The current film only shows the login button.
- [ ] **Whop stretch · build one membership benefit only if time remains.**
  - **Pass** when a sandbox membership unlocks a reusable guest list, revoked access removes that benefit and ordinary invitations still work. Otherwise describe memberships as proposed. OAuth already counts.

## Release and submit

- [ ] **Editor · update the three-minute cut and brief.** Lead with the private decision now at 1:55. Replace the obsolete firm-limit claim at 0:55, show live inventory at 1:25 and reconcile zero opt-ins at 2:25 with the cart at 2:35. Replace “one flexible guest” in the published brief, name String and Whop, and label unverified Bilt features. Regenerate the PDF from `scripts/brief.py` and align `PRESENT.md`.
  - **Pass** when the muted video is understandable, includes the two-device proof, labels staging and simulation, and matches the live UI. Keep the existing cut until its replacement plays through.
- [ ] **Agent · verify the release.** Use Node 24. Run `npm test`, start the app with `npm start` and run `URL=http://localhost:4130 node scripts/walk.cjs` with Playwright installed. The walk defaults to production and creates accounts. Follow [AGENTS.md](AGENTS.md) for product changes. Commit intended files first, run `npm run deploy:product`, then verify production.
  - **Pass** when `/health` matches the intended commit, the public source points to matching code, the MP4 and PDFs match the release and the QR opens on a second phone.
- [ ] **Presenter · submit and rehearse.**
  - **Pass** when Devpost shows a submitted entry before the deadline with selected tracks and a playable three-minute video. Test links signed out. Rehearse the private yes and no on separate runs. Keep the MP4 and PDF offline in case Wi-Fi or member access fails.
