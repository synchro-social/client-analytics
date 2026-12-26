# Workload: notes shown twice, a chip that opened too many, and a moved day that could be lost

Found in the big test of 26 Dec (Workload and SyncLinear).

- **A moved day could be lost.** Dragging a client with many videos to another day saved them one after the other, about a second
  each. A refresh in that time left the rest on the old day without a word (12 videos, left after 0.35 s: the server got 2).
  Now six go at a time, what still waits is sent when the page is left, and the requests outlive the page (`keepalive`).
  The order one by one was on purpose until now (`workload-plan-failclosed.js`); every video is still sent once, and a refusal
  still puts that video back and is told in one notice.
- **Staff notes shown twice.** Since 10 Dec most notes stood twice in the tweaks window ("Name" and "Name from the card") and in
  SyncLinear's "From the original card", which pushed older notes out of sight. The card and the thread write the same author's
  name and role differently, and the reader compared them letter by letter. A note with the same id on both sides, with the
  same words, files, edits, round and time, is now one note (`sameNoteById`, `production-comments/feedback.mjs`). A note whose
  words differ still shows twice, on purpose.
- **A chip in the team table opened all of that client's batches** while it counts, and links to, one. "2" opened a list of 3.
- Guards: `docs/syncview-design/tests/workload-group-move-browser.js` (real second server, so what is sent while leaving counts),
  `test/component-feedback-read.js`, `test/workload-plan-failclosed.js`. Each fails without its fix. Undo: revert the merge.
- Known and left: a client with two batches reads as two chips with the same name in the team table.
