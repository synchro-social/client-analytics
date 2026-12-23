# Kasper's review: what was not sent yet when he left goes out from any SyncView page

2026-12-23 UTC. Found by the click-everything tester while it repeated the fix in `2026-12-23-kasper-approvals-in-a-row.md` (test client). Nothing was lost.

- **Seen:** three parts approved within a second, then Today opened by its address. What had not been sent yet stayed at Kasper Approval until his review page was opened again in that browser. A client could get a card a day late.
- **Cause:** every press is written down in the browser before it is sent (part 306). Only the first list of his review page took up what a page that is gone had left.
- **Fix (330 `_kasperPressesElsewhere`):** a staff page has his board's code a few seconds after it opens. It now looks for what a closed page left, 1 second after that and then every 15 seconds. Each press is judged on its card, read for it, by the same rules as after a reload: already there, still as he saw it and sent, or changed since and he is told. A page that has read his list before reads it again instead.
- **What stays as it was:** a page still open keeps its own presses (a browser lock tells), a press goes only under the name of who made it, and a client link never does this. If he closes every SyncView page, they wait for the next one he opens in that browser.
- **Told on the page he is on:** a refused press shows a message there, and the alert is also kept for his board (305 `_kasperPersistCache`).
- **Back on his board while it still saves:** the list keeps the card that save belongs to (306 `_kasperPressCards`).
- **Alfred's board and the graphics and video review boards:** not covered. Their presses are kept under names of their own and are still taken up only by those boards. Open.
- **Proof:** `test/review-stage-kasper-press-kept-browser.js`, cases 15 to 17.
- **Way back:** revert the PR. Nothing in the database changes.
