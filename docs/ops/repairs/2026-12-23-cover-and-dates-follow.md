# Cover for someone away, and due dates that follow a moved post

- **Why.** Sidney picked both from the 23 Dec ideas round. When an account manager was away, nobody else's Today, client
  menu or Messages showed those clients. When a post was moved to another day, its thumbnail and video kept the old due date
  until someone changed them by hand in SyncLinear.
- **What changed: cover.** Approving time off of someone who runs clients asks "Who covers for ...?" on the Time Off page, and
  a "Who covers" list there can be changed until the leave is over. The choice is kept on the time off request itself, so it
  starts, ends and is cancelled with it. On those days the person who covers also sees the clients: a group "Covering for ...
  until ..." in the client menu and on Today, their work in Today's lists, and their notes in Messages. Searching a client
  in the menu says who runs it and who covers. Ownership never changes; the roster is not touched.
- **What changed: due dates.** After a post moved (Month drag, the card's date box, Set days on several cards) and the save
  went through, the message says what is still due before the old day and offers one press to move it by the same number of
  days, never before today. Only parts still being made (backlog, to do, in progress, tweaks), only for account managers and admins.
  Ignored, nothing is written. It uses the ordinary `due` write of `production-write`, with its version check.
- **Deploy order.** `supabase/migrations/20261224010000_time_off_cover.sql` adds three columns to `pto_requests`. The functions
  work without it (nothing is asked, nobody covers), so they are not held.
- **Known and left.** Messages counts the day in the team's time zone, the page in the reader's own. A cover chosen while
  someone's page is open shows for them after a reload or the next day. Notifications are not redirected: a Slack ping
  for the away person still goes to them. Two leaves of the same person are asked one by one.
- **Guards.** `test/time-off-cover.js`, `test/time-off-cover-browser.js`, the `set_cover` part of `test/pto-admin-log-deno.ts`,
  `test/dates-follow-browser.js`.
- **Undo.** Revert the merge. The columns can stay; to remove them, `20261224010000_time_off_cover.ROLLBACK.sql` by hand.
