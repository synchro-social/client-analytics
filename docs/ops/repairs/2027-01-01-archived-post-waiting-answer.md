# A client's waiting answer no longer brings an archived post back

- **Why:** practice testing across several windows: a client approved (or asked for a change) with no connection, the team archived the post, and when the signal returned the answer was sent and the post was back on the calendar.
- The client's send queue now reads the post first; an archived one is not written, and the client is told the team took it off, with any words they typed.
- Also in this change: a pasted Instagram highlight link (instagram.com/s/...) is no longer read as a username in Collabs and Tag people.
- **Known and left:** the card save function has no rule of its own for archived posts, so a page that missed the archive and is not waiting in this queue can still write a status over it. Staff get "Keep mine / Use theirs" first.
- Guards: `test/client-review-queue-behavior.js`, `test/instagram-people.js`, `test/instagram-people-browser.js`. Undo: revert the merge.
