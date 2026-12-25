# The review boards' layout guard waits for the page instead of a fixed time

- **Why:** the guard (`test/review-layout-guard-browser.js`) went red in WebKit on two pull requests that had not touched the page
  (24 and 25 Dec 2026, #259 and #264). Both runs had the same two complaints in the same order, so it was not chance.
- **First complaint, measured too early:** Kasper's board at 1366 with 150% zoom, "2 Thumbnail" under "Open in Frame.io". The board gives
  the player its new height one drawn frame after the window changes. The guard waited 450 ms; on a busy runner that frame came later, so
  it measured the old height. Two equal readings in a row would not have helped: both can come from before that frame.
- **Second complaint, a false alarm:** the client's Month, day numbers "5" and "6" under "Review" and "Month". Late in a month, Month
  opens scrolled down to today's week, and the first week goes out of sight behind the solid bar at the top. The page is right. The guard
  compared boxes and did not know that one was hidden. It depended on the date and on how fast the runner was.
- **What changed:** before every scan the guard waits until nothing on the page has moved for eight drawn frames, no animation that ends is
  running, and no part is being swapped. A page that does not settle within 15 seconds is a failure of its own. In
  `test/fixtures/layout-guard.js`, something is out of sight only when the page is scrolled, a sticky or fixed bar that is not its own
  paints over the whole spot in a solid color, and a press there reaches the bar. It holds both ways round: a number behind a button of
  the bar, and a post behind the weekday names. Every other overlap still counts.
- **Checked more than before:** Month opened in a laptop's window, and scrolled a little, at each zoom (the state behind the false alarm, now
  on any date). The guard first checks itself on small pages with planted faults: a see-through bar, a number painted over the bar, a page
  that is not scrolled, a bar that scrolls along, a late move, a page that never stands still.
- **Tried:** on GitHub in WebKit with four extra programs using up the processor, the old guard gave 4 and 6 complaints that had nothing to
  do with the page, in 2 runs. The new one was clean in 14 of 14, 10 of them on the same kind of busy machine. Month, Week, Sheet and Review were also scanned at every 9th pixel of scrolling, at three widths and three zooms: clean.
- **Quicker:** Kasper's boards and the client link run side by side. Chromium went from 232 to 152 seconds on the same machine. Both engines take about 5 and a half minutes on GitHub when
  nothing else runs beside them.
- **Known and left:** the short fixed waits after a press stay. They only give the press time to start; the scan then waits for the page.
- Guards: with the player's height stuck on purpose the guard still fails, at 1366 and 1440. Undo: revert the merge.
