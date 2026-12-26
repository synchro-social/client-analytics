# "Without a date" opened its row out of sight

**Status:** FIXED, 26 Dec 2026 (found in the big test, on the test client).

- **What happened.** In Month and Week the button "16 without a date" stays on screen with the month's name, but the row it
  opens is at the top of the page. Late in a month Month opens further down, so the row opened above the window and the
  press looked like it did nothing.
- **Repair.** Opening it takes the page to the row (`_calTrayInSight`, fragment 180). A row that is open but out of sight
  comes back into sight at a press instead of closing unseen. At the top of the page nothing moves.
- **Test.** `test/calendar-undated-drawer-in-sight-browser.js`.
