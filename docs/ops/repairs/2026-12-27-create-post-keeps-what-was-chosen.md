# Create Post brings back what was chosen, and two tabs no longer undo each other

- **Why:** the owner asked for a fourth round of testing: Create Post from start to finish, and a designer's day. Four faults, found in a
  full copy of the system with made-up people.
- **"Thumbnail only" was forgotten.** Closed or refreshed before Create, the window came back with the names but with "Video + Thumbnail"
  and "Start a new batch". One press then made a video nobody asked for, with an editor on it, in a new batch. What it makes and the
  earlier batch are now kept with the names. A batch that is gone by then falls back to a new one, as before. While the batches are still
  being read, a press on another choice no longer loses the batch either.
- **Two tabs, one client.** Pressing Create in one tab threw away the names, and the new batch's description, being typed in the other. A
  window now drops only what it kept itself.
- **A box with dead buttons.** "A post is saved in this browser and was not sent yet" stayed in the second tab after the first had finished
  or discarded that post, and its buttons did nothing. The box now leaves by itself, in Create Post and in Submit.
- **A red error on an ordinary step.** A designer who opens the video beside their thumbnail was told "not available to your exact team or
  client scope", with a second line under it. Now one grey line says who can see those comments. What the server allows is unchanged.
- **Known and left:** both tabs still keep under one name, so a refresh of the tab that typed first shows the words of the one that typed
  last. If the batches can't be read, the window still asks to be closed and opened again.
- Guards: `test/create-post-names-kept-browser.js` (C8, C9, C10) and `test/prod-batch-parent-comments-cold-browser.js`. Undo: revert the
  merge. Page only: no function, no database change.
