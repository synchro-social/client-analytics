# Submit asks before it makes a batch with nothing filled in

- **Why:** on the team's Submit page, one press with only a client picked made 12 videos and 12 thumbnails and put them on people's
  lists. The owner asked for an "are you sure?" in that case only.
- "Nothing filled in" means no main folder, no notes, and no link or note on any video. The client, the number of videos and the
  thumbnail switch do not count, because the page fills those in by itself or remembers them. It is the page's own rule for "typed"
  (`_linearFormTyped`).
- The question says how many videos and thumbnails and for which client. It comes before anything is saved for sending, so Cancel
  leaves nothing that another open page could send later. Any other press goes out as before, with no extra step.
- The client upload link asks nothing, as before.
- **Discard it** on the saved submission box now asks in SyncView's own box. It used the browser's built-in question, which some
  browsers never show, and then the button did nothing. If the saved work was sent before the discard got its turn, the page says so
  instead of "was discarded".
- **Known and left:** Discard it inside Create Post still uses the browser's built-in question.
- Guards: `docs/syncview-design/tests/upload-form-browser.js` (question, Cancel, second page, refresh, double click, each kind of filled
  form, the link) and `saved-submission-browser.js` (Discard it). Undo: revert the merge.
