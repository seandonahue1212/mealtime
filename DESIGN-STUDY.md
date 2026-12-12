# Mealtime design study

I reviewed 87 images from 29 official iPhone App Store galleries on December 12, 2026. I looked at the first three portrait images in each gallery, including the screens within promotional artwork. These observations concern visible design. They are not usability test results.

Six references cover invitations, travel and dining. The other 23 were winners or finalists in Apple’s design awards in [2022](https://developer.apple.com/design/awards/2022/), [2023](https://developer.apple.com/design/awards/2023/), [2024](https://developer.apple.com/design/awards/2024/) and [2025](https://developer.apple.com/design/awards/2025/). The links below open each app’s listing. Publishers may update the galleries.

## Button feedback

[Apple’s button guidance](https://developer.apple.com/design/human-interface-guidelines/buttons) calls for a visible press state and generally recommends a 44-point target. Primary buttons use a solid cherry red (#BF233B) and a faint neutral shadow. Secondary buttons use a matte gray. Contact changes contrast immediately. Only the face and label compress, leaving the tap area in place. The [haptic guidelines](https://developer.apple.com/design/human-interface-guidelines/playing-haptics) informed the choice of a light impact for primary navigation, a tick for selections and distinct feedback on confirmed actions.

The old scale animation could finish after a quick tap had already changed the screen. Following [web.dev’s responsiveness guidance](https://web.dev/articles/optimize-inp/), the new code shows contact before network work. A slow save changes the button label after 240 ms. That delay and the 55 ms press and 175 ms release are design choices for Mealtime.

Actions stay on native click to support keyboard operation and [pointer cancellation](https://www.w3.org/TR/WCAG22/#pointer-cancellation). [Reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion) keeps changes in color and depth while removing decorative movement. See the [project skill](skills/mobile-feedback/SKILL.md) for the review checklist.

## Decisions

- **Start with the date.** Tiimo and Flighty informed the week view and chronological meal list. The hand-drawn trattoria belongs on the empty page. Actual dinner plans take over once there is something to show.
- **Let the invitation do the work.** Apple Invites and Partiful gave the event and host priority. The white card, gingham and wine glasses carry Mealtime’s identity. The restaurant stays prominent and guests can reply directly.
- **Make the group legible.** Wavelength and Waterllama inspired a table with a place setting for each person. The center shows how many can attend. A guest sees their private time request apart from the shared view.
- **Show what a decision changes.** Sunlitt and Tide Guide informed the marked time scale. A diner can see the size and direction of a proposed shift before responding.
- **Keep place choices comparable.** Beli and Resy informed food imagery and short rows. Color and a check distinguish the selected restaurant. Only the host confirms a plan.
- **Keep the handoff concrete.** Copilot’s aligned numbers informed the menu estimate. The final screen keeps time, address, directions and calendar access together.

## Visual references

| App | Selection | What stood out |
| --- | --- | --- |
| [Airbnb](https://apps.apple.com/us/app/airbnb/id401626263) | Peer | The itinerary puts a map above a dated list of stays and activities. |
| [Apple Invites](https://apps.apple.com/us/app/apple-invites/id6472498645) | Peer | The event cover, time and RSVP controls sit together before host notes. |
| [Beli](https://apps.apple.com/us/app/beli/id1478375386) | Peer | Restaurant posts put the friend, venue and rating above food photography. |
| [OpenTable](https://apps.apple.com/us/app/opentable/id296581815) | Peer | Booking times repeat in red under nearly every venue. Mealtime reserves that emphasis for a group decision. |
| [Partiful](https://apps.apple.com/us/app/partiful-party-invite-maker/id1662982304) | Peer | A preview of the invite stays visible above sharing choices. |
| [Resy](https://apps.apple.com/us/app/resy/id866163372) | Peer | A restaurant page gives one dish photograph most of the width, then groups the venue name with booking times. |
| [Bears Gratitude](https://apps.apple.com/us/app/bears-gratitude/id6443609622) | Apple 2024 | A single illustration anchors the day’s entry. |
| [NYT Games](https://apps.apple.com/us/app/nyt-games-word-games-sudoku/id307569751) | Apple 2024 | The active grid sits between quiet tools at the top and large input targets near the thumb. |
| [Oko](https://apps.apple.com/us/app/oko-accessible-navigation/id1583614988) | Apple 2024 | The next pedestrian instruction has both an icon and text on a contrasting surface. |
| [Tiimo](https://apps.apple.com/us/app/tiimo-visual-daily-planner/id1480220328) | Apple 2024 | A slim seven-day strip connects a large date heading to a timed list. |
| [Copilot Money](https://apps.apple.com/us/app/copilot-track-budget-money/id1447330651) | Apple 2024 | Left-aligned categories and right-aligned amounts make it easy to compare a budget. |
| [SmartGym](https://apps.apple.com/us/app/smartgym-gym-home-workouts/id922744883) | Apple 2024 | A small exercise drawing identifies each row before its name or rep count. |
| [Wavelength](https://apps.apple.com/us/app/wavelength/id1512834505) | Apple 2024 | Player faces sit on a shared dial, making group progress visible. |
| [Crouton](https://apps.apple.com/us/app/crouton-recipe-manager/id1461650987) | Apple 2024 | Serving counts and timers appear directly alongside the recipe photograph. |
| [Arc Search](https://apps.apple.com/us/app/arc-search-find-it-faster/id6472513080) | Apple 2024 | The search field shows private mode where someone enters a search. |
| [Gentler Streak](https://apps.apple.com/us/app/gentler-streak-workout-tracker/id1576857102) | Apple 2024 | An expressive illustration leads to one plain-language summary above the detailed chart. |
| [How We Feel](https://apps.apple.com/us/app/how-we-feel/id1562706384) | Apple 2024 | Small marks on a calendar reveal activity without opening each date. |
| [Sunlitt](https://apps.apple.com/us/app/sunlitt-sun-position-path/id1628751457) | Apple 2024 | A time label stays beside the corresponding position along the sun’s path. |
| [Duolingo](https://apps.apple.com/us/app/duolingo-language-lessons/id570060128) | Apple 2023 | A progress line shows the remaining sequence above one choice at a time. |
| [Flighty](https://apps.apple.com/us/app/flighty-live-flight-tracker/id1358823008) | Apple 2023 | The trip list separates departures by date and aligns times with the route. |
| [Tide Guide](https://apps.apple.com/us/app/tide-guide-charts-tables/id1406371071) | Apple 2023 | Time labels follow changes along the curve, including its peaks. |
| [Headspace](https://apps.apple.com/us/app/headspace-mindful-meditation/id493145008) | Apple 2023 | A primary play button occupies the full row beneath the course details. |
| [Any Distance](https://apps.apple.com/us/app/any-distance-workout-tracker/id1545233932) | Apple 2023 | The active run gives a single pause button stronger weight than nearby controls. |
| [RISE](https://apps.apple.com/de/app/rise-energy-sleep-tracker/id1453884781) | Apple 2023 | Values attach to the curve at the exact moment they describe. |
| [(Not Boring) Habits](https://apps.apple.com/us/app/not-boring-habits/id1593891243) | Apple 2022 | A single large circle pairs a habit’s name with its progress. |
| [Waterllama](https://apps.apple.com/us/app/water-tracker-waterllama/id1454778585) | Apple 2022 | The fill level of a single illustration conveys progress alongside a quantity. |
| [Slopes](https://apps.apple.com/us/app/slopes-ski-snowboard/id643351983) | Apple 2022 | Map markers correspond to people listed by face and name in the sheet below. |
| [Lumy](https://apps.apple.com/us/app/lumy/id908905093) | Apple 2025 | A time and a short label remain readable even at widget size. |
| [Denim](https://apps.apple.com/us/app/denim-playlist-cover-maker/id1532250420) | Apple 2025 | The gallery keeps artwork large by giving navigation a small footprint. |
