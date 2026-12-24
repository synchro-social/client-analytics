# To do until started, who is off, and three more at the start of the work

2026-12-24. Why: the walk in `2026-12-24-names-and-old-batches.md` ended in five ideas. The owner picked all five.

What changed:

- **A card part reads To do until its task is started.** The card's saved status stays In Progress, as before; only the words
  and the lighter bar change (`svWhoWaits`, `199-who-has-it.js.part`). On 24 Dec 276 parts read In Progress and 32 were
  really started. Picking In Progress on such a part, or Set all to In Progress, starts its task. No card save follows, so
  no repair row is kept (`taskOnly` in `_calPushStatusToLinear`): a kept one would send In Progress again on a later visit.
  Parking the tasks of an archived post or sample kept such a row too (made to happen, 2 rows); it no longer does.
- **Create Post says who is off** between today and the due date, in the editor list and under the choice, and suggests
  someone who is working (`199-who-is-off.js.part`). It reads the Time Off overview once; if that fails, nothing is said.
- **Archiving says who has already started what**, for one card and for several.
- **The Files button opens the card's own batch folders.** It opened the client's newest ones. If the card's batch has none,
  the menu names the other batch the folder belongs to. The browser may not read the batch folder links, so the `brain`
  function answers them for the card's tasks.
- **A cancelled task turns its part of the card to N/A**, and reopening the task puts the task's status back. An N/A that a
  person chose still wins.

To apply: `supabase/migrations/20261224230000_cancelled_task_shows_na.sql`, right before the merge, with the pull request green:
main's deploy preflight pins the old body, this branch pins the new one, and those deploys wait while the two differ.
Cards whose task was cancelled earlier are not rewritten (48, of which 46 already read N/A).

Tests: `who-has-it-browser`, `create-post-who-is-off-browser`, `calendar-frame-folder-button-browser`,
`native-calendar-status-bridge`, `native-calendar-status-bridge-postgres`, `files-menu-folder-origin`.

Undo: revert the merge; the migration's ROLLBACK note says how to put the function back.
