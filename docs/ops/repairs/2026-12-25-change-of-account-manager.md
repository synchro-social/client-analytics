# When a client changes account manager, every open page follows, and the old manager's notes stay

- **Why:** the owner asked for the week an account manager leaves to be walked as each person in it, before a real last day.
- The list of who runs which client was read once per page load. After a move, the admin's own client search still named the old
  manager, the old manager's open page kept the client, and the new manager's open page did not show it. The page that makes the
  move now reads the list again at once; every other open page reads it again when it is five minutes old and the menu, Today or
  a task is opened. A read that fails keeps the list on screen.
- The reviewer's Messages counted only active people as account managers, so every open question of someone who left dropped out
  of the list the moment they were switched off on the team list. They stay now, until answered or the post is closed.
- The client's history (Clients tab) wrote a former manager's code instead of the name. The server now sends the names.
- **Hand over all clients on one screen** (the owner's pick, 25 Dec 2026). Clients tab, "Hand over clients", or the link in a client's
  manager list: whose clients, who gets each one, and from which day. All of them move or none do. A chosen day waits in
  `smm_planned_moves`; a timer in the database (`smm-planned-moves-hourly`) makes the moves on that day, Costa Rica's date. It can be
  cancelled until then. A client that changed hands, was archived, or whose new manager left before the day is skipped, and the
  Clients tab says so for two weeks.
- Someone already switched off who still has clients can hand them over too, and a waiting plan of theirs shows and can be cancelled (found in review).
- **The migration** `2026-12-26-hand-over-clients.sql` is applied by hand. Until then the button stays hidden and everything else works.
  Applied live 25 Dec 2026 (23:59 UTC), read back: functions equal to the file, timer on, table empty.
- **Known and left:** an open Today that nobody touches does not redraw by itself; it follows when it is next opened. Inviting
  the new manager to the client's Slack channels is still done by hand (`NEW_STAFF_ONBOARDING.md`, section 6).
- Guards: `test/time-off-cover-browser.js` (the last block), `docs/syncview-design/tests/clients-admin-browser.js`,
  `test/messages-inbox-scope.js`, `test/client-profile-edit.js`, `test/hand-over-clients-postgres.js` (needs a throwaway PostgreSQL). Undo: revert the merge.
