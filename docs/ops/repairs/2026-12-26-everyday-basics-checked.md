# The everyday basics are checked on every main page

- **Why:** the owner, 26 Dec: a speed change stopped the mouse wheel from sliding the calendar's cards, and no check noticed. The
  checks looked at special cases; none of them simply opened every page and used it.
- `test/everyday-basics-browser.js` opens 29 pages and views with made-up data (the calendar's views, Today, Post, SyncLinear, Workload,
  Submit, Kasper's tab, Messages, Time Off, the CRM, the smaller staff pages, a client's link) at 1920x1080, 1440x900, 1366x768 and
  1366x650. On each: no page error; not wider than the window; every control can be reached, is not under another one and shows its whole
  words; a real turn of the wheel moves what is under the pointer. Then the top bar's tabs, Back, Forward, a refresh on every tab, and
  seven tabs pressed in a hurry.
- It fails on the version before #297 (the wheel fault). It takes about two minutes and runs with the other browser checks.
- Opera uses Chromium's engine, so this covers it. Its sidebar makes the page narrower (about 1870 on a 1920 screen), which
  `test/calendar-sheet-return-browser.js` measures too. Not covered: Opera's own mouse gestures and its ad blocker.
- **Known and left:** in a window under about 850 high the Sheet's cards cannot fit at the middle size, and the wheel scrolls the page
  (since 31 Oct). Undo: take the line out of `calendar-unit-tests.yml`.
