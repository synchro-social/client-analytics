# A page that the browser kills is reported the next time it opens

- **Why:** the Sheet crashed the Claude app's browser (`2026-12-30-claude-browser-sheet-crash.md`) and no log had it: a killed page runs
  nothing, so its error report never leaves. The owner asked whether such crashes can be known for anyone.
- **What changed:** an open page in view keeps a small note in the tab's own store (page, view, last button's function, times), renewed
  every 5 s and on each press, and takes it away when it is left normally. A note still there when the tab opens again is sent as
  `<page>_tab_died` through the same capped report as page errors: staff pages and client links. No names of clients or cards, no typed words.
- A copied tab copies the note, so each page holds a browser lock that is freed when the page dies; a note whose lock is held is ignored.
- **Known and left:** see `docs/ops/SITE_LOGGING.md`, "Did the page itself crash?".
- Guard: case 7 of `test/calendar-reports-browser.js`. A real kill (Chromium's own crash command) was also reported once by hand. Undo: revert the merge.
