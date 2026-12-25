# When a client changes account manager, every open page follows, and the old manager's notes stay

- **Why:** the owner asked for the week an account manager leaves to be walked as each person in it, before a real last day.
- The list of who runs which client was read once per page load. After a move, the admin's own client search still named the old
  manager, the old manager's open page kept the client, and the new manager's open page did not show it. The page that makes the
  move now reads the list again at once; every other open page reads it again when it is five minutes old and the menu, Today or
  a task is opened. A read that fails keeps the list on screen.
- The reviewer's Messages counted only active people as account managers, so every open question of someone who left dropped out
  of the list the moment they were switched off on the team list. They stay now, until answered or the post is closed.
- The client's history (Clients tab) wrote a former manager's code instead of the name. The server now sends the names.
- **Known and left:** an open Today that nobody touches does not redraw by itself; it follows when it is next opened. Inviting
  the new manager to the client's Slack channels is still done by hand (`NEW_STAFF_ONBOARDING.md`, section 6).
- Guards: `test/time-off-cover-browser.js` (the last block), `docs/syncview-design/tests/clients-admin-browser.js`,
  `test/messages-inbox-scope.js`, `test/client-profile-edit.js`. Undo: revert the merge.
