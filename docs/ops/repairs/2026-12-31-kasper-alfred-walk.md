# Review boards walk, 31 Dec 2026: two small faults

Why: walking Kasper's review and Alfred's board on a computer and a phone.

What:
- A video that opens in a new tab draws its thumbnail behind the button. When that picture could not load,
  the browser's broken-picture mark sat in the corner. It now leaves the plain box.
- A long post name is cut with "…" in the heading. Pointing at the heading now shows the whole name.

Guards: test/alfred-board-browser.js (both checks fail without the change).

Undo: revert the commit.

Added later the same day: on Alfred's board (and the video and graphics boards) asking for a change on one part
hid the part picker and the message box until the post was left and reopened, so the other parts could not be
approved. The box for the asked part was held on to after the board had dropped that part. It is now let go.
Guard: test/alfred-board-change-browser.js (fails without the change).

Added 1 Jan (seen twice on the real site): on moving to the next post the side panel said "No messages on this post
yet" for 2 to 3 seconds before "What was asked last time" arrived, with the video already playing, so a post could
be approved without seeing the earlier requests. The panel now shows a skeleton until the answer is in, says so when
it could not be checked, and the next post's notes are read ahead. The client's page never asks for these notes.
Guard: test/review-stage-frame-notes-browser.js.

Also: a refused save on a card with no work item said "Reloading will not change that" and then "Reload the card and
decide again". The second sentence is no longer added for that one refusal. Guard: test/kasper-never-lose-decision.js.

Also: when Kasper's very first queue read failed, the old page's "Couldn't load the queue" stood above the Review
Session's own "Couldn't load every card", two messages and two Try again buttons. Only the Review Session's shows now.
Guard: test/kasper-page-shell-browser.js.
- Refused sign-in on a save said both 'Sign in again, then repeat the action' and 'Reload the card and decide again'. Now only the first. Test in kasper-never-lose-decision.js.
