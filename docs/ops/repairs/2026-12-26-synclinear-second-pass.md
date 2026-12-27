# SyncLinear second pass: four small faults on a task's page

26 Dec 2026, UTC, branch, part of the big test. Found on the real site with a test post.

- Files: a link with a tag such as "Expired" at the end of its row stood 14 px to the left of the others. The tag's
  column took its room from the first column. The first column is now a share of the whole row (part 020).
- Comments: marking a comment done, or reopening it, called it "(edited)". The page compared the dates of the row, and
  resolving moves the last one. A row that says itself whether its words changed (`edited_at`) is now taken at its
  word; the dates decide only for a row without that field (part 230, `_prodCommentNormalize`).
- A hover on a comment's time, on "Resolved ..." and on a checked file showed the stored stamp
  (2026-12-26T21:36:11.625Z). It now says "26 Dec 2026, 15:36" on the reader's own clock.
- Labels: the arrows and Enter did nothing, unlike in the status and due date menus. Typing now marks the first match,
  the arrows move the mark and Enter ticks it. Nothing is marked before a key is used, so Enter alone changes nothing.

Test: `docs/syncview-design/tests/synclinear-second-pass-browser.js`, fails on the older code in all four parts.
Undo: revert the commit. No database step.
