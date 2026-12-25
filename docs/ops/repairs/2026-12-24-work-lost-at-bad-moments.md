# Work lost at a bad moment: Samples, the side review boards and the rarer saves

- **Why:** the owner asked for another bug hunt (24 Dec 2026). This part: what is lost when the page is refreshed or closed, the line drops, or two things are pressed quickly, in places no test covered. Every fault below was first made to happen in a browser test, and that test fails on the page as it was.
- **Samples, account managers:** approvals, "hidden from the client", finished change requests and card changes are kept in the browser until the server has them, as on the Calendar. What the line cut off goes again by itself when it is back or after signing in again, and only under the same person's name. Before, each sample waited for somebody to press Retry, and a refresh lost it.
- **Samples, Kasper's tab:** every answer is written down first and sent again after a refresh (new part `291-core-kasper-sample-presses`). A second part answered while the first saves waits its turn instead of being refused with "Reload before another action". Before each new try the part is looked at again, so it never lands over somebody else's change. The other part is taken from that same look, so the overall status is right too.
- **Alfred's, graphics and video boards:** a press not yet sent when the page is left goes out from any SyncView page, through that board opened out of sight (`_kasperBoardsLeft` in `306`), once. This closes what `repairs/2026-12-23-kasper-presses-sent-from-any-page` left open.
- **Notify client:** a lost answer said "try again", and a second press after "send again" could send the client the same message twice. It now says it may have been sent, and the next press asks the server first. The weekly Slack update says to look in the channel first.
- **Promo and day labels:** saves go one at a time, in the order pressed (on and off again quickly could end up on). A failed day label keeps its words behind "Try again".
- **Emoji reactions:** the ones waiting for their turn go out when the page is left.
- **Known and left:** 44 rarer saves still have no test at a bad moment (`node test/save-moments-coverage.js --list`); all were read, and the ones not named here either tell the person or show the old state after a refresh. A card dragged to a new place right before a refresh goes back to its old place. Samples still check and save in two requests, so a change landing between them is not caught.
- Guards: `test/sample-kasper-quick-presses-browser.js`, `test/review-stage-kasper-press-kept-browser.js` (18), `docs/syncview-design/tests/bad-moments-browser.js` ("no internet, and it is back", Samples rows), `notify-client-browser.js`, `note-reactions-browser.js` (M), `test/calendar-marks-browser.js`. Undo: revert the merge. No database or function change.

**25 Dec 2026, from the automatic review of PR 265.** Two more, both made to happen first (cases `person` and `late` in
`test/sample-kasper-quick-presses-browser.js`): a sample answer waiting its turn went out under the name of whoever had
signed in meanwhile (it is now kept for who pressed it, as on a card), and a Close sent again after a refresh was saved
with the later time, so a message that came in between was hidden (it now keeps the time of the press).
Left: two opposite clicks on the same emoji within one request, and the page left at that instant, can arrive in either
order. Before this work the second click was always lost there; a real order needs the server.
