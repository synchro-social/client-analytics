# The Sheet crashed the Claude app's built-in browser

- **Why:** an account manager got "This page crashed" there on a client's Calendar (30 Dec). Pressing Sheet, or loading a page that remembers
  it, killed the tab 3 of 3 times on Windows with that client's 69 cards. Month was fine, and so were 17 cards on the test client.
- **Cause:** the desktop Sheet lets the browser skip drawing far cards (`content-visibility: auto`, 1px stand-in height, 020). With only that
  turned off, the same steps lived, and so did a calendar of 161 cards. The page used 22 MB of script memory, so it was not short of that.
- **What changed:** 188 marks the page `sv-skip-far-cards` beside `sv-sheet-fit`, except when the browser calls itself `Claude/`. The skip rule in
  020 now hangs on that mark. Every other browser is as before.
- **Known and left:** why the engine dies is not known (it is Chromium 156; the same calendar worked in Chrome 159). Large calendars take a little
  longer to draw in the Claude browser. A dead tab sends nothing, so SyncView's error reports never show this kind of crash.
- Guard: `claudeBrowserCase` in `test/calendar-sheet-fit-window-browser.js` (it checks the rule; the crash itself only shows in the real app). Undo: revert the merge.
