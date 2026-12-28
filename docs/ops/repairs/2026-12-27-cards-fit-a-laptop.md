# Whole calendar cards fit a laptop window

- **Why:** in a laptop's window the default card was taller than the page, so the statuses were cut off at the bottom and the
  mouse wheel moved the page instead of the cards. Sidney said yes to a smaller picture (27 Dec 2026).
- On the team's own Sheet, at the small and default sizes, the picture may now shrink to 118 px (it stopped at 132 and 178). When
  the cards still miss by a few pixels, the closed captions show four lines instead of five, but only when that makes them fit.
- **Below that** (about 720 px of window with the fixture's cards, a little more with real ones) nothing helps enough: five lines
  again, the smallest picture, and the wheel scrolls the page as before. The smallest size (minus button) fits there.
- With a picture under 150 px the Download button lay on the Files button. It stands beside Archive then, as at the smallest
  size, and the full screen button of a wide picture keeps to its left.
- Unchanged: the client link, the smallest and the large size, and every window where the cards already fitted.
- Guards: `laptopCases` in `test/calendar-sheet-fit-window-browser.js` (both sizes, seven windows, a real wheel, no button on
  another). `calendar-press-after-caption-browser.js` checks its few empty pixels at the large size now, because the default
  size fits there. Undo: revert the merge.
- **27 Dec, later:** the look with real cards found two overlaps on a short picture, both corrected: with four or more networks the
  last icon lay on the color dot, and Play lay on the missing link warning. The same guard watches them.
- **27 Dec, later still:** with six or more networks the last icons still lay under Play or on the warning (found in review; no card
  has more than five chosen). All eight have room now, and the guard looks at five and at eight.
- **28 Dec:** in Safari's engine, at the small card size, the missing link warning took four lines instead of three, so Play and the network
  icons lay on it (red on main, seen after the merge because the Safari run was skipped there). The words "No media linked" did the same in
  every browser. On that size the warning's words are smaller and its sign is gone, so it keeps to three lines.
  On a short picture at the default size the words are smaller too. The guard now also
  looks with wider letters (in Chromium only, Safari has its own) and at a card with both links missing, so Chromium sees this fault too.
- The placeholders test failed on Monday 28 December: one of its two days lay in last week. Its page clock stands mid month now.
