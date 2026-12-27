# A task shows its file links before it checks them (27 Dec 2026)

**Why.** The first opening of a task took about 2.9 seconds in the middle, and 3 of 12 took more than 5.5 (27 Dec, live). Its
grey boxes waited for Drive and Frame.io to say whether every link still opens, up to 8 seconds a link.

**What changed.**

- `asset_access_read` in `production-write` takes `links_first: true`. After the same checks as before (signed in, not a
  client, an active client, allowed to read) it answers at once: every link, the verdict where one from the last minutes
  is held or the link itself tells it (missing, invalid, expired), and `checking` for the rest. `checking` is never
  written down as a verdict.
- `_prodEnsureAssets` (210) sends it for a task nobody has read yet, shows the links, and asks again without it. The second
  answer sets the states, so a broken link is flagged as before. If that second question fails the link says Not checked.
- A task that shows its links already, and Check links again, read in one go as before.
- The first live list leaves a check that is on its way alone (250).
- Beside a link that is being checked there is a grey shape, not the word Checking (240).

An older function ignores the new field and answers in full, and an older page never sends it, so the order they go live in
does not matter. Sending a thumbnail for approval still opens the link itself first.

**Known and left.** A first opening costs one more request when a link was not checked in the last minutes.

**Guards.** `test/prod-links-before-check.js`, `test/asset-evidence-reuse.js`, part `links` of `docs/syncview-design/tests/task-opens-on-the-work-browser.js`.

**Undo.** Revert the merge.
