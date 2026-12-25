# An editor's Today shows what was asked, not only that something was

- **Why:** a row said "changes asked" and the editor had to open the task to learn what. Picked by the owner from a picture (25 Dec 2026).
- Under the client's name, in the list and in the deck: the first line of the newest open change request, and "and 2 more" when others are open.
- The words come from the card (`calendar_posts` or `sample_reviews`), the part that is the editor's own: video or thumbnail. Notes that are done, deleted
  or hidden, plain comments and answers are left out, by the same rule as the account manager's caption line (`_tdyAskWords`).
- One read per table, only for the rows with changes asked. If it fails the rows look as before.
- **Known and left:** a request written only on the task in SyncLinear shows no words. A trial's row names its versions, as before.
- Guards: `docs/syncview-design/tests/today-upload-dates-browser.js` (part 2c). Undo: revert the merge.
