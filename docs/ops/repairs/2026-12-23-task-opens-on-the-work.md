# A task in SyncLinear opens on the work: the cut, what to change, and one button that sends the new one

- **Why:** a task opened on raw links and a table of files. The video was a link to another site, what to change was at the bottom,
  and sending a new cut took a link in one place and a status in another. The owner picked the idea on 23 December, with one condition:
  the description stays on every sub-issue.
- **The work** (`src/index/246-production-task-work.js.part`): on a video or a thumbnail that is not approved yet, the cut plays on the
  page (187's player) or the picture shows, with what to change next to it. That is the list from Frame.io with Done and Can't do it,
  whose times now move the video, then what was asked in SyncView only. A round saved in both places is shown once.
- **Send the new cut** shows in Tweak Needed. It opens on the link the task has, saves it only when it changed, and then moves the task
  to For SMM Approval. Both go through the save line (235), so without the link the status does not go either.
- **The description** is whole and edited where it stands. It comes first, except when changes were asked: then they do, and the
  description follows. After sending, nothing moves while the task stays open.
- **The client's rules** are in the side column, or under the files where there is none: what they often ask, what to avoid and the music
  for an editor, the lines about pictures for a designer. They come from the client's brief on Templates. No brief, no card.
- **Files** is the new name of Assets. The finished file is first, and a word stands next to a link only when something is wrong with it.
- Seen on the live site after #234 and fixed here: a sideways scroll bar under "Your notes this round" on Kasper's review page.
- **Known and left:** a trial card's versions keep their own block. A thumbnail that is not a picture link or a Drive file has no picture.
  A batch, an approved task and everything after it look as before.
- Guards: `docs/syncview-design/tests/task-opens-on-the-work-browser.js`, `docs/syncview-design/tests/frame-notes-task-browser.js`.
- Undo: revert the merge. No database change.
