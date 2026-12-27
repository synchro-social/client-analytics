# Browser tests can no longer reach the live site

- **Why:** on 26 Dec 2026 five made-up cards from test runs were found in the live calendar. No real client was touched.
- **Cause:** a browser test answers the page's saves itself, but only while its page is open. A save sent as the test reloads or
  closes the page (`keepalive`, which keeps a person's last words safe) went past those answers and out to the real server. Seen in
  five tests about words kept over a refresh.
- Every browser test now starts a browser that has no way out: `test/helpers/closed-browser.js`. What a test answers itself, this
  computer's own addresses and the public font and chart files still work.
- Two tests that were said to be offline were in fact reading the live Production list. They now have a made-up one
  (`test/helpers/production-list.js`).
- Ten checks of the Production page read the live site on purpose. They are named in that file, signed out or read only.
- **Known and left:** the scripts in `qa/` walk the live site on purpose and are not touched. The five cards are still there; they
  are removed as a job of their own.
- Guards: `test/closed-browser.js` (a new browser test that forgets the lock turns the checks red). Undo: revert the merge. Test files
  only, nothing on the site changes.
