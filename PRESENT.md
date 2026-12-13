# Presenting Mealtime

[Open the slides](https://mealtime-supper.netlify.app/show/) · [Play the recording](https://mealtime-supper.netlify.app/show/#video) · [Open Mealtime](https://mealtime-supper.netlify.app/)

Use the arrow keys to change slides and F for full screen. The last QR code opens the app. For a solo live walkthrough, use the laptop as the host and a phone as the guest.

## Three-minute walkthrough

**0:00–0:30 · Picking a place**

Mia wants to get six friends together in Tribeca. One person is watching their spending and another prefers an early dinner. They should be able to say what works without explaining why to the entire group. Mia picks Gran Morsi and adds One White Street as an alternative.

**0:30–1:00 · Joining**

Friends see an invitation before they sign in. Sam can use Whop in a browser or a regular account. He prefers to start by 7:30. Only he sees his time range, and a later table needs his approval.

**1:00–1:30 · Why six matters**

One White Street has a $2,500 minimum at six. Gran Morsi recommends family style for six and requires it for twelve. String Browser checks these rules against the restaurants’ own pages. The group sees the price impact without seeing individual budgets.

Bilt found nine OpenTable seating times for two at Gran Morsi during live testing. For this six-person example we use an illustrative 7:45 seating. With consent, a Bilt member can also use dining history and eligible offers to break a tie. That part has synthetic test coverage.

**1:30–2:10 · The private decision**

Sam is browsing Explore when his request arrives. He could keep 7:30, which would rule out the seating. Instead he accepts. Both devices now show a plan everyone can make. On the public site, Netlify Server sends a change notice, each diner gets a private view and Netlify Blobs keeps the dinner available after reload.

**2:10–2:50 · Reservation and estimate**

The host reviews the time and party before making a reservation. A guest’s yes never books a table. All six diners chose family style in our test. Bilt’s hosted checkout showed six at $95 each, totaling $570. We stopped before payment. The final booking in the film is simulated.

**2:50–3:00 · Next dinner**

Friends save the plan to their calendars. Dinner clubs could pay $5 per month through Whop for recurring events and reusable guest lists. That is a proposed business model.

## Live walkthrough

1. On the laptop, choose **Create a table**. Sign in or create an account. Set a date, time, area and restaurant. Enable guest suggestions and invitations. Create the invitation.
2. Scan the invitation QR on your phone. Choose **Count me in**, sign in with a different account, set a time window and join. Suggest a restaurant. Show the update on the laptop.
3. Open **Vote** on the phone. Swipe and undo. On the laptop, select a restaurant and show **Enter checked times**. For a real meal, use only times verified with the restaurant.
4. With an eligible member signed in on the laptop, open **Check tables → Check tables with Bilt**. Show the matching options. Stop before **Confirm real reservation**. Use the recording for the simulated confirmation.
5. Open the Gran Morsi menu estimate and show how many diners opted in. As host, choose **Review Bilt checkout**. For a new cart, select **Review with Bilt**. In a browser with staging access, select **Continue to Bilt**, then **Continue as guest**. Compare the quantity and total. Stop before **Pay now**. If staging access is unavailable, show the Mealtime estimate and describe the prior test.

## Questions

**What would improve Bilt support?** A shared restaurant ID across transactions, offers and availability, plus an eligibility check for each location. A reservation-linked merchant cart could let people pay their own shares.

**What works today?** Two independent browser sessions share updates through Netlify Server and Blobs. Menus update automatically. Saved selections are labeled. Bilt’s hosted guest checkout showed $95 for one diner and $570 for six in staging. The partner API confirmed the six-person cart was still open and unpaid after review.

**What if Wi-Fi fails?** Open the downloaded PDF or the local copy of output/index.html. The video has on-screen explanations and instrumental music. It can play muted while you talk.
