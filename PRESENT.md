# Mealtime • Solo presentation

[Present](https://mealtime-supper.netlify.app/show/) · [Play the three-minute film](https://mealtime-supper.netlify.app/show/#video) · [Start a clean rehearsal](https://mealtime-supper.netlify.app/#demo)

Open the deck on the laptop. Use the arrow keys to change slides and F for full screen. For a two-device demonstration, start a fresh sample dinner on the laptop and scan the invitation QR with the phone. Keep the first browser open. For a solo phone demonstration, use **Guest view** and **Host view** instead. The demo resets on each new visit to the rehearsal link.

## Three-minute talk

### 0:00 mealtime

Five friends agree on Saturday at 7:30. A sixth friend wants to come. How much of that plan still works? I built Mealtime to answer that question without reopening the whole group chat.

### 0:14 Saturday dinner starts with five

Mia is organizing Saturday dinner. She has already done the work of picking a neighborhood and three places. In this example, a friend invites Sam. Watch what happens when Sam joins.

### 0:35 A sixth diner changes the price

A group minimum and an optional menu have very different consequences for six friends. Tap Check with String to verify the saved rule. If the check fails, the app labels the saved policy and keeps the source link.

### 0:58 Only Sam gets the time request

The table times in this rehearsal are samples. In a real meal, the host enters times checked for the exact party size. A no skips that time. A yes changes the match and leaves the booking decision with Mia.

### 1:24 Bilt can help Mia break a tie

A host should not need to scan past statements and compare offers while friends wait. Group preferences come first. The laptop companion requests Bilt member access and discovers read-only tools. I’m showing sample data here. An authenticated member response still needs verification. I would ask Bilt for a shared restaurant ID across transactions, offers and table availability, plus an eligibility check for that exact location.

### 1:53 Six family-style menus come to $570

This is a test cart for the optional menu. No restaurant received an order or payment. Bilt’s event setup uses one staging merchant. A link between each reservation and its merchant would let friends pay their own shares.

### 2:14 One plan reaches the whole table

In a real meal, the host verifies the restaurant confirmation first. This rehearsal never sends a reservation. I tested this with isolated host and guest browsers. The group plan survives a reload through Netlify Blobs. A short hold on inventory while Sam answers would make this safer to use on busy nights.

### 2:43 Try dinner for six

I built Mealtime solo so one friend can join without making five other people plan dinner again. Each scan opens a fresh demo. No sign-in, charge or reservation.

## Live demonstration

1. Open the [rehearsal link](https://mealtime-supper.netlify.app/#demo). There are five people at 7:30. Show the table and the three options.
2. Open **Guest view → Count me in → Join dinner**. Keep Sam’s sample times. Tap **Yes, 7:45 works**, then **Host view**. For a two-device demonstration, use the other screen for the host.
3. Open **Map** for the comparison. Choose **Gran Morsi → Check with String**. Point out the published policy and source. A failed check shows the saved policy.
4. Return to the table and choose **Review table for 6 → Bilt dining options**. The public rehearsal uses an example offer. Return to review, tap **Review group menu** and show the $570 estimate.
5. Return to review and tap **Confirm demo reservation**. Show directions and calendar export. Nobody made a real booking.

## Questions from judges

**Why would a Bilt member care?** A host who pays for group dinners can compare places they return to and apply a relevant offer while everyone else just replies.

**What would unlock the next version?** A shared restaurant ID across spending, offers and availability. A short table hold while a guest decides. A reservation-linked merchant cart that lets friends pay separate shares.

**What worked live?** Two isolated sessions shared a meal through Netlify Server and Blobs. String Web Access verified menu terms. Bilt Checkout returned an open staging session. The staging checkout page required separate access. Member data in this example is illustrative. Live MCP retrieval needs member validation.

**What is simulated?** The diners, table times, example transactions, offer and confirmation in the rehearsal. For a real meal, the host enters checked availability and books directly with the restaurant.

**What if Wi-Fi fails?** Use the downloaded PDF or open output/index.html locally. The video has on-screen explanations and instrumental music. It can play muted while you talk.
