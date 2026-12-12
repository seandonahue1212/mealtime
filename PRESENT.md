# Presenting Mealtime

[Open the slides](https://mealtime-supper.netlify.app/show/) · [Play the recording](https://mealtime-supper.netlify.app/show/#video) · [Open Mealtime](https://mealtime-supper.netlify.app/)

Use the arrow keys to change slides and F for full screen. The last QR code opens the app. For a solo live walkthrough, use the laptop as the host and a phone as the guest.

## Three-minute talk

### 0:00 Mealtime

Have you ever volunteered to plan a meal and ended up scrolling through a group chat trying to remember who can make it? I built Mealtime to give the group one place to decide when and where to eat.

### 0:18 Start with an invitation

Mia wants to catch up with friends over pasta. She picks a time and a neighborhood, adds a restaurant she likes and sends one invitation. She decides whether people can invite friends or suggest places. Guests open a link and reply without creating an account.

### 0:40 Give everyone a say

Sam suggests Pepolino. Now the group can compare the restaurants and vote privately. Someone who needs to leave early can share a latest start time. Someone watching their spending can set a personal budget. Nobody needs to explain those limits in the chat.

### 1:02 Find a time that works

Mia enters the seating times she checked with the restaurants. Say there’s a table at 7:45, and Sam prefers 7:30. Sam opted into small changes, so Mealtime asks privately if that works. A no skips that option. A yes updates the shared plan. The host sees which times work without seeing everyone’s individual replies.

### 1:33 Choose between good options

If the group likes both options, a Bilt member can use past visits to help choose. When past visits tie, an eligible offer can break the tie. The host connects on a laptop. Guests never need Bilt. The connector and ranking logic are in place. I still need to validate a signed-in member response.

### 1:58 Check the menu together

String checks published restaurant terms. The group can see an optional menu estimate based on the actual guest list. I tested that calculation with Bilt Checkout in staging. The cart opened. No one paid or placed an order.

### 2:20 Keep one plan up to date

Mia rechecks the restaurant, books directly and marks the meal confirmed. Netlify Server sends updates to everyone’s devices. Friends can add the meal to their calendars and open directions. If someone forgets the address, it’s right there.

### 2:43 Plan your next meal

I built Mealtime solo. Think about the next meal you’re organizing. Scan the code, pick a time and place, and send the link to your group.

## Live walkthrough

1. On the laptop, choose **Plan a meal**. Set a date, time, area, first name and restaurant. Enable guest suggestions and invitations. Create the invitation.
2. Scan the invitation QR on your phone. Choose **Count me in**, add a name and time window, and join. Suggest a restaurant. Show the update on the laptop.
3. Open **Vote** on the phone. Swipe and undo. On the laptop, select a restaurant and show **Enter checked times**. For a real meal, use only times verified with the restaurant.
4. For a real booking, confirm the plan only after the restaurant confirms. Use the recording to show the entire flow with test times and a simulated confirmation.

## Questions

**What would improve Bilt support?** A shared restaurant ID across transactions, offers and availability, plus an eligibility check for each location. A reservation-linked merchant cart could let people pay their own shares.

**What works today?** Two independent browser sessions share updates through Netlify Server and Blobs. String has verified restaurant terms. The app labels saved information when a live check fails. Bilt Checkout returned an open staging session. Completing hosted checkout requires separate access.

**What if Wi-Fi fails?** Open the downloaded PDF or the local copy of output/index.html. The video has on-screen explanations and instrumental music. It can play muted while you talk.
