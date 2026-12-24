# A task in SyncLinear opens on the work: the description, the cut, and what to change next to it

- **Why:** a task opened on raw links and a table of files. The video was a link to another site, and what to change was at the bottom.
  The owner picked the idea on 23 December, with one condition: the description stays on every sub-issue.
- **The work** (`src/index/246-production-task-work.js.part`): on a video or a thumbnail that is not approved yet, the cut plays on the
  page (187's player) or the picture shows, with what to change next to it. That is the list from Frame.io with Done and Can't do it,
  whose times now move the video, then what was asked in SyncView only. A round saved in both places is shown once.
- **The description** comes first on every task, whole and edited where it stands.
- **No "Send the new cut" button.** It was built and taken out before the merge, after the owner saw the pictures: a new cut is stacked
  on the old one in Frame.io, so there is never a new link. The status and the file's link are changed where they always were.
- **The client's rules** are in the side column, or under the files where there is none: what they often ask, what to avoid and the music
  for an editor, the lines about pictures for a designer. They come from the client's brief on Templates. No brief, no card.
- **Files** is the new name of Assets. The finished file is first, and a word stands next to a link only when something is wrong with it.
- Seen on the live site after #234 and fixed here: a sideways scroll bar under "Your notes this round" on Kasper's review page.
- **Known and left:** a trial card's versions keep their own block. A thumbnail that is not a picture link or a Drive file has no picture.
  A batch, an approved task and everything after it look as before.
- Guards: `docs/syncview-design/tests/task-opens-on-the-work-browser.js`, `docs/syncview-design/tests/frame-notes-task-browser.js`.
- Undo: revert the merge. No database change.
