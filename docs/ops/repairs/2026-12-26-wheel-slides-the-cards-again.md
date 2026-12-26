# The mouse wheel slides the Sheet's cards sideways again

- **Why:** the owner, 26 Dec: turning the wheel on the Calendar's Sheet moved the page up and down and no longer the cards.
- Cause: #291 (25 Dec) measures one card of each kind and gives the others its caption height. A card with caption tabs (a YouTube
  title) and one without are equally tall, so they counted as one kind, but the first one's caption is 24px shorter. Given the
  other's height, a card off the screen grew past the window. The page was then 23px too tall, and the wheel scrolls the page
  whenever the page has something to scroll.
- Fix: the captions' own heights are part of what makes a kind (`_calSheetGrowLayout`, 160).
- **Known and left:** when the cards cannot fit the window at the chosen size (short laptop windows at the middle and large sizes),
  the wheel still scrolls the page up and down, as since 31 Oct.
- Guards: `test/calendar-sheet-return-browser.js` (part 7, mixed cards at five window sizes with a real wheel). It passes on the
  version before #291 and fails on #291. Undo: revert the merge.
