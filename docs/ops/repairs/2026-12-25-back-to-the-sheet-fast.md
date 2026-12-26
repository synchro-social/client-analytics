# Back to the Calendar Sheet without the freeze, and a toolbar that stays put

2026-12-25. Asked for by the owner: go through the account managers' calendar and make it faster, safe to type in and tidy.

## Why

- Coming back to the Sheet from Month, Week or Trials worked out the card sizes from nothing each time. On a client with
  about 160 posts the page stood still for about half a second, two thirds of it in `_calSheetGrowLayout` (333 to 366 ms).
- The view buttons jumped 12px between the Sheet and the other views, under the pointer.
- An empty link box was 1 to 2px taller than a filled one, so the rows of two cards side by side did not line up.
- On a small laptop a Week card's part names were cut to "Th..." and "Ca...".
- The Promo mark lay under the corner buttons that show while the pointer is on a card.
- In Create Post, "Restored your unsaved text" touched the label below it.

Everything typed or pressed on the test client was saved or kept: no saving fault was found.

## What changed

- `160-calendar-organize-ui`: the answer for a client, card size, window and set of cards is remembered while the page is
  open (12 at most) and put back. If the page then ends lower than it did, the sizes are worked out again as before.
- The first time, only the tallest card of each kind takes part in the later steps, and the others get its caption height.
- `020-styles-surfaces`: the five small things above, on the staff page only. The loading shapes follow the link boxes.

In the lab, 118 cards on a slowed processor: the fit step on the way back went from about 1,300 ms to about 50 ms, and one
step of card size from about 1,470 ms to 700 to 1,170 ms. The old and new build gave the same sizes in every window and
card size compared (45 mixed cards, three windows, four sizes).

## What is left

- To measure on the real site once it is live.
- A first visit to a client's Sheet still works the sizes out once.

## Tests

`test/calendar-sheet-return-browser.js` (new; 11 of its 23 checks fail on the page before this change). Also run: the
calendar Sheet fit, full width, quick repaint, caption, loading shape, marks, Month and Week browser suites, and the unit suite.

## Undo

Revert the merge. Nothing was changed in the database.

## Added the same evening: two ideas the owner said yes to

- **The day picker on a card** (and "Set days" for several cards) starts its weeks on Monday, as Month does, and shows a dot
  for each other post already on a day, three at most, also said in words. The team only. Time Off and Workload keep theirs.
- **"Not sent yet" beside Notes** on a card with words left in the Notes box. The words were kept in that person's browser for
  seven days, but nothing on the card said so. Another person, or another computer, does not see the mark.
- Guard: `test/calendar-day-picker-and-unsent-note-browser.js`.
- `test/trial-post-it-browser.js` failed on main too in the last week of a month: it moved three cards to days from this
  month's last day on, and one card was already on its new day, so only two moved. It now picks the last day of next month.
