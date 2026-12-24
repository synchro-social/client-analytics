# Names, numbers and old batches when work is created

2026-12-24. Why: the owner asked for bug hunting. This walk covered the start of the work, from a filming plan to the first
person starting it, in a full local copy with every role. Each fault below was made to happen first.

What changed:

- **An imported batch takes new posts again.** Tasks imported from Linear have no sort key. The gateway counted that as 0,
  the database counted it as nothing, so every "Add to a previous batch" on such a batch was refused (3 refusals on 16 Dec;
  452 active batches). `planAppendIntakeItems` in `production-write/policy.mjs` now skips empty keys, as the database does.
- **A name given just after creating reaches the tasks in about a minute.** The database waited 15 minutes for a create to
  finish, then looked again every 5. In 30 days 57 of 295 copied names took over 2 minutes, half of those over 25. It now
  waits 1 minute and looks again after 15 seconds; 6 of 408 creates in 60 days were retried, the slowest within 4 seconds.
- **The number is not doubled.** "Video 1 — New words" typed on a card gave its task "Video 1 — Video 1 — New words". The
  name's own number is left out when it is the task's number (125, `_shared/title-name-rule.mjs`, `syncview_rename_title`).
- **A card keeps its number when a task is renamed** in SyncLinear, and a task title of only a number no longer empties the
  card's name.
- **Words.** Nothing says "mirrors to Linear" or "the Linear mirror is still draining" any more. The Create button says how
  many for typed posts too, and the Samples window says sample, not post.

Left: titles that were doubled before this are not rewritten (about 400 tasks). A cancelled task left its card at
In Progress; solved the same day in `2026-12-24-start-of-work-five-ideas.md`.

To apply: `migrations/2026-12-24-rename-soon-after-create.sql`, by the supervisor. The functions and the page work without
it: until then the last three naming faults stay as they were for copies made by the database.

Tests: `title-name-rule-drift`, `rename-propagation-postgres`, `production-intake-append`, `create-post-count-stepper`,
`create-post-plan-browser`, `samples-component-fill`, `calendar-archive-parks-sub-issues`.

Undo: revert the merge; the migration's ROLLBACK note says how to put the four functions back.
