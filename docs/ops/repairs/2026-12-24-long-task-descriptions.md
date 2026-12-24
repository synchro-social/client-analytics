# A long task description shows its first lines, with "Show all"

- **Why:** since `repairs/2026-12-23-task-opens-on-the-work` the description comes first on every task, so a long one pushed the
  video and what to change far down the page. The owner said yes to shortening long ones (24 Dec).
- On a video or thumbnail task with a cut, a picture or changes under it, a description longer than about ten lines shows six and a
  "Show all" button; "Show less" folds it again. Short ones look as before. Clicking the text still edits it, whole, and it stays
  whole after that. A link reached with the Tab key, or a word found with the browser's search, opens the rest.
- A task with nothing under its description but the files, approved work and a post's parent show the whole text, as before.
- Only the look changes: what is saved is untouched. No migration, no server function.
- Guards: `docs/syncview-design/tests/task-opens-on-the-work-browser.js` (part H). Undo: revert the merge.
