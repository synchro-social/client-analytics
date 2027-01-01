# A client's press on a post archived meanwhile no longer brings it back

- **Why:** random play on the practice copy: a client link still showed a post the team had just archived; Approve or Ask for a change saved a status over the archive.
- On a client link the card save, and the change request before it posts anything (through the target lock), now read the post first. An archived one is left alone and the client is told, with any words they typed.
- **Known and left:** the card save function itself still has no rule for archived posts.
- Guard: `test/client-review-queue-behavior.js`. Undo: revert the merge.
