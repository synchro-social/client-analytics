# An admin who still edits sees their own edits on Today and in My issues

- **Why:** somebody moving from editing to admin has to do both for a while, and nothing may break for them (the owner, 30 Dec 2026).
  One row on the team list has one role, so they have two: an admin row they sign in with, and an editor row their videos are assigned
  to. The pages followed the signed-in row only, so their own edits were missing from Today and My issues.
- The page now knows the two rows belong together because both carry the same Slack account (one admin, one editor or designer). Today
  gets a first job, "Your edits", with the same list an editor sees; the new phone interface gets a "Your edits" part. In SyncLinear,
  My issues and "Assigned to me" include the work of the editor row.
- Only an admin's page asks, with one small read of the team list. An admin with one row, an account manager and an editor see what
  they saw. It lists work and grants nothing: the server's checks did not change.
- **Known and left:** Time Off. Balance and requests stand on the editor row, and the `pto` function answers and writes for the signed-in
  row only, so that is a function change. Until then an admin sees and logs those days in the admin part of Time Off.
- To set someone up: add the second row, put the same Slack id on both, point the Google sign-in at the admin row. When they stop editing,
  move the open work and switch the editor row off: the page goes back by itself within ten minutes, or at the next reload.
- Guards: `test/today-render.js` and `test/production-assignment-transition-policy.js`. Undo: revert the merge.
