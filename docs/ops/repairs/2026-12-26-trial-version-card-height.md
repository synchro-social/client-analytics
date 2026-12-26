# A trial card on Version B is as tall as on Version A

- **Found** in the big test of 26 Dec 2026, on the live page: with Version B picked on a trial card, a look at Month and back made the
  card 24px taller. At 1280x800 the page then had something to scroll, so the mouse wheel moved the page and not the cards.
- Cause: Version B's caption box got the height the card's own caption box had at the moment it was drawn, written down once. After a
  redraw that moment is before the captions are sized; and a later change of lines (a taller window) never reached it.
- Fix: on a computer the card's own caption box keeps its place unseen and the version's box lies over it (020 `.trl-cap-over`, 189
  `_trlDress`). Nothing is measured there any more. Phones are as they were.
- Also: in "Compare versions" the words "No thumbnail yet" stood behind the play button; they stand under it now.
- Guard: `test/trial-version-caption-browser.js` (last part, four window heights; 6 of its checks fail without the fix).
  Undo: revert the merge.
