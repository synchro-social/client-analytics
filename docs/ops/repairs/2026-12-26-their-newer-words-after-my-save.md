# The page kept showing its own older caption after somebody wrote over it

**Status:** FIXED, 26 Dec 2026 (found in the big test, two tabs on the test client).

- **What happened.** For 90 seconds after a save the page keeps the words it just saved, because an answer on its way can
  still be the old one. When somebody else wrote the same caption over within that time, their words were refused, and
  nothing read the card again afterwards. The page showed the older caption until the next change or a return to the window.
- **Nothing was lost.** Editing that caption still asked "Someone else changed this while you were editing".
- **Repair.** When a read finds that difference, the page reads once more when the 90 seconds are over
  (`_calReadAgainLater`, fragment 150). At most one extra read, and only for a card where the two differ.
- **Test.** `docs/syncview-design/tests/lost-work-conflict-browser.js`, T8.
