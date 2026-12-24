# A new client's first month, walked in a test copy: seven faults fixed, two ideas built

- **Why:** the owner asked for more walks like the one that followed a post (`repairs/2026-12-24-post-handoffs`). This one followed an invented
  client from the onboarding form to a second change request, with a half filled form, a new account manager, a rename and a client who left.
- **A client could not send a second change request on a sample** while the page stayed open ("Write may not be saved"), and their earlier notes read
  "No comments yet". The page kept its first reading of the notes from before the change request. That reading is now dropped when the client writes,
  and a card nobody has read yet uses the notes it came with. The write log holds no such refusal from the last 60 days.
- **The Onboarding page failed for account managers and editors.** It always asked for the list with logins, which answers admins only. Everybody else
  now reads the list without logins. The access rules did not change. Its error message is in plain words.
- **A form with the same name typed in both fields** had an Onboarding button and then "No onboarding form on file". The page now finds it too.
- **Answers that never showed:** the B-roll choice, the link to their own footage, and who else to keep in the loop (the last one only
  where contact details show). Styling help and where they film read as words.
- **Samples opened from a link** for a client that browser had not seen had no Notify client, Select or Share with client until a reload. After
  changing client, the tip on Notify client named the one before.
- **A renamed client lost their account manager** with no warning, because the manager's list holds names. The rename steps in
  `docs/ops/NEW_CLIENT_ONBOARDING.md` now move it in the same go.
- Small: a profile that holds a whole Instagram address opens it from the calendar, and the manager picker no longer says a Sheet follows.
- **The client's calendar link says when a sample waits** (the owner's pick from pictures). With no post left to review it reads the count of samples
  waiting for that client, and the card leads to their Samples page. Before, it said "Nothing waiting on you".
- **Onboarding shows forms started and not sent** (the owner's pick too): who, how many questions, where they stopped and when. No answer
  leaves the server, only the names of the answered questions. Shown for 90 days, and not once a form with the same email arrived.
  `onboarding-list` and `onboarding-full` send them (`_shared/onboarding-drafts.mjs`); a page that gets none shows no section.
- **Known and left:** after a manager change, a page that is already open keeps the old list until it is reloaded. A client who is switched off but
  not archived still shows to the team: how a client leaves is the owner's open question.
- Guards: `test/client-first-month.js`, `test/production-client-comment-card-binding.js`. Undo: revert the merge.
