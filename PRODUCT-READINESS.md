# Mealtime readiness · December 12, 2026

[Production](https://mealtime-supper.netlify.app/) includes changes from `df40dff` and `3b5b71f`. Checked the deployed assets and ran the six-person scenario at `0e10b20`. All 170 automated tests passed. The [mobile report](output/playwright/release-45879/report.json) covers 77 screens across four viewport sizes. No accessibility violations were reported by axe. The map provider attribution links still measure under 39 px.

## 1. Fix the meal flow

- [x] A private decline leaves the count unchanged and creates no approval request. A later yes follows the invitation rules.
- [x] Back and swipe-back return guests to the restaurant. Only the host gets booking review.
- [x] The receipt and checkout follow opt-ins and withdrawals. A full-table estimate stays separate from the opted-in subtotal.
- [x] Review links to the restaurant for direct booking. After times expire, the host can record an existing confirmation with fresh checks of the plan and consent. This does not submit another reservation.
- [x] A disputed price suspends budget matching until the terms are verified again. The dispute survives failed lookups.

## 2. Explain the decision on a phone

- [x] Before RSVP, explain the private range, the automatic 30-minute window and what a yes permits.
- [x] Show party size, the $2,500 minimum and $416.67 equal share at six for One White Street, and Gran Morsi’s $95 menu recommendation at six and requirement at twelve.
- [x] Show reservation terms and group pricing without a Source dropdown. String checks the published terms in the background.
- [x] Keep menu headings tappable and visible on keyboard focus at 320 × 568.

## 3. Verify sponsor integrations

- [x] **Netlify** — Two independent browser sessions, as requested. Open and approval-only QR invitations both reached six. Old times expired, only the affected guest saw the sample 7:45 question, and yes and no persisted in separate runs. Reconnection and polling recovered the subtotal. Two required approvals gated review. [Live test](scripts/netlify-review.cjs)
- [x] **String Browser** — Production verified One White Street, Gran Morsi and Pepolino against their public sources. Regression tests also exercise changes, outages and recovery.
- [x] **Whop** — Live sign-in returned to the invitation. The guest joined, reopened the meal from My meals and refreshed. Both sessions showed the same count.
- [x] **Bilt Reservations** — Live Gran Morsi inventory returned for two and six. A party of two reached the final review after a fresh check. Six required a card or deposit. No reservation was made.
- [x] **Bilt personalization** — With consent, checked eligible offers and recent history. No applicable offer matched. Bilt returned `CARD_NOT_FOUND`. Ranking with matched offers and transactions passed with sample data only.
- [x] **Bilt Checkout API** — Verified OPEN staging carts for $95 and $570, repeat requests and recovery by order. Both amounts are unpaid.
- [x] **Bilt hosted guest checkout** — In Chrome with staging access, the production meal opened Bilt’s $95 test cart. Six independent sample diners opted in on an isolated local server. Bilt showed quantity 6, a $570 subtotal and a $570 total. The partner API confirmed OPEN afterward. Reopening checkout prompted for phone verification again, so both reviews used **Continue as guest**. Signed-in checkout and payment completion remain unverified. No payment or reservation was submitted.

## Later presentation work

- [x] [film.cjs](scripts/film.cjs) ran through 18 scenes, including six explicit opt-ins for the $570 staging cart.
- [ ] Update the older [walk.cjs](scripts/walk.cjs) for draft creation and sign-in. Rehearse sharing and calendar export with a new user.
- [ ] Use the [judging handoff](JUDGING-HANDOFF.md) for evidence, recording, the brief and submission. Keep private links and account data out of recordings.
