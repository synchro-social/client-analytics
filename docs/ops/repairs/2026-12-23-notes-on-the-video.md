# What was asked on a video in Frame.io stays in view, and Kasper writes timed notes on SyncView's own player

- **Why:** Frame.io keeps a note on the version it was written on, and the share link plays the newest. So with each new cut the notes
  that asked for it left SyncView, and Kasper, the account manager and the editor had to remember them or open Frame.io and go back a
  version. Kasper wrote timed notes in Frame.io in another tab. The owner picked both ideas on 23 December.
- **What was asked last time** (`src/index/188-frame-notes.js.part`): the review page's conversation opens with the notes of the version
  before, and of this one, each with its second. A press on one goes to that second. The SyncLinear video task has the same list under
  Assets, "What to change in the video", where the editor presses **Done**, or **Can't do it** and says why. Everybody sees the ticks.
- **Kasper's notes on the video** (`195-review-stage`, `187-frame-viewer`): Change on a video that plays from Frame.io opens a box that
  knows the second. The video waits while he types, Enter adds the note and it plays on. **Send 3 changes** saves one change request
  with a line for each note, and writes each note on Frame.io at its frame, on the exact version he watched. Before the video plays,
  a note is about the whole video. Notes not sent stay on the card in that browser for 14 days, and Approve asks before it drops them.
- **New Edge Function `frame-notes`**, staff keys only, with three actions: `asked`, `tick` and `post`. It reads Frame.io through
  `frameio-view/logic.mjs`, which stays read only. Frame.io's API has no replies and lets only its author change a note, so the ticks are
  ours: table `frame_note_ticks` (migration `20261224000000`). The function copes without it: the notes show, without ticks.
- **Nothing is lost:** the change request is saved first, by the path it always used. The copy for Frame.io waits in the browser and is
  tried again for three days. The same words at the same frame are never written twice. A tick shows at once and is tried again.
- **All notes on Frame.io come from one account,** Kasper's, because SyncView has one sign-in there. A note from anybody else starts with
  their name in brackets, and the list shows that name as its author.
- **Changed for whoever presses Change for Kasper, his helper included:** on these videos Enter only adds the note. **Send** sends it. The box then closes. Without
  a connection the part says "Waiting for your connection".
- **Known and left:** a new cut uploaded as a separate link, not stacked on the old one, has no version before it, so the list is empty.
  Trial cards, samples, Alfred's boards and "Approve after tweaks" keep the plain box. Clients see none of this.
- Guards: `test/frame-notes.js`, `test/review-stage-frame-notes-browser.js`, `docs/syncview-design/tests/frame-notes-task-browser.js`,
  `test/review-stage-kit-browser.js`, `test/kasper-tweak-stall-recovery-browser.js`.
- Undo: revert the merge. The table may stay; its drop is at the top of the migration.
