# SyncMate: asks the shared link for a first name up front, and stops refusing vault file names

- **Why:** the two refusals the team hit most in the activity log. The `who` setting said to leave it out unless asked, against
  the shared Team link's own instructions. A vault file name sent as `filename` or `file` was dropped and answered "bad name".
- On the Team link the `who` setting now says to ask once and always pass it. The vault accepts those spellings, cleans the
  characters and extra folders it refuses, and says the name it saved under.
- **Known and left:** the log does not record which argument was used, so the dropped name is the likely cause, not a proven one.
- Guards: `test/higgsfield-vault.js`, `test/higgsfield-team-who-required.js`. Undo: revert the merge.
