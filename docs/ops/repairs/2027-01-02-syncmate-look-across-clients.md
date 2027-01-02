# SyncMate: trial reels and card search answer without a client name

- **Why:** the daily check found the same two refusals two days running: listing trial reels, and searching cards by title, without naming a client.
- Trial reels "list" with no client shows every client's unfinished versions (newest 100, test client left out).
- Finding work items accepts a title search (3 letters or more) on its own, across every client. The database does the match.
- **Known and left:** nothing else changes; listing with neither a client, a person, a status nor a search is still refused.
- Guards: `test/higgsfield-trial-reels.js`, `test/higgsfield-card-edit.js`. Undo: revert the merge.
