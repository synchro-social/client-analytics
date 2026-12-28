# The new phone interface after its first days on a real phone

28 Dec 2026. Follows `2026-12-24-new-phone-interface.md`. The switch `phone_ui_v1` is on for the whole team and every client since 28 Dec 00:26 UTC (the onboarding form is not in it). The owner tried it on an iPhone (Safari 26, dark look) and sent a screenshot and a screen recording.

**White strips at the top and bottom**

- Cause: Safari 26 paints the room behind the clock and behind its address bar itself, in the background colour of the frontmost fixed thing at that edge. It looks only when such a thing comes or goes, and for one as big as the screen it keeps the first colour it saw. Our layer begins before the dark look is known, so the white stayed. Read in WebKit's own source (`LocalFrameView::fixedContainerEdges`).
- Now each edge has a piece of its own (`.svp-edge`, 025), which nobody sees and which takes no tap. It is put there anew whenever the colour changes: page, open menu, page darkened under a sheet, light or dark (`svpEdge`, 030; called by `_svpInert`, 410). The page's `theme-color` follows for Android and older iPhones.
- Safari's own strips cannot be seen in our test tool. The check follows WebKit's rule and compares with the colour the screen has there.

**The very first opening showed the page as it was**

- The browser learned only after the start that the switch names this person. It now opens again by itself, once, while nobody has touched the page, else when the person comes back to it. Never over typed words, an open window or a save on its way (`_svpReopen`, 400; `svWouldLoseWork`, 350).
- Safari's engine reported a size loop when the review opened by itself: the observer of the lower part (`lows`, 455) moved the frame that `fits` watches in the same round. It lets go of the frame meanwhile. The check now sees such a loop in Chromium too.
- Found in the review before the merge: with the new page's first file missing (404, as for a moment after a release) it would have opened again without end. An opening that knew already never begins again (`knew`, 002), and it happens once in a tab at most (`sv-phone-again`, 400). Each holds alone.
- `{ "all": true }` names every client whose link was checked, also one who comes later (188). Before, a client had to be on the list by name.

**What the owner asked for after trying it**

- The calendar button in the bottom bar fills in like the others (`svpCalDay`, 030).
- A post opens with its panel down. The cover has the place and size its video plays in, and gets smaller above the panel as that comes up; before, the panel lay over it (430, `.svp-mfit` in 027). Editors and designers, and a post without a picture, still open with the panel up.
- The client list has the menu's three dots for the client on show; the side menu is smaller (450, 028d).
- Week is a date at the left with its posts beside it, seven rows, no sentences; a tap on a free day adds something. Month says the day's name and has one button (425, 028a).
- Kasper's review opens on the first post at once and Back is the list. The app's bar stays under it, the next post no longer peeks out at the bottom, "1 of 7" is a button to it, and what stands over a playing video has a dark ground (455, 460, 028e).

Checks: `phone-first-opening-browser.js`, `phone-feedback-dec28-browser.js`, and `phone-new-browser.js` where a post now opens with its panel down.

Next, as a release of its own: one scale of sizes for the whole phone version.
