# SyncLinear's big lists are read side by side, saves leave at once, carousel covers are remembered

24 Dec 2026, thread "Make the slow pages fast", second part. The first part is
`2026-12-24-functions-run-beside-the-database.md`. Same question: what do the team's browsers wait for that nobody needs?

**1. The list came in blocks of 1,000, one after the other.** Each block waited for the one before it, a trip of about
0.17 s from Argentina plus the database's own work, which was done again for everything left at every block. Now the ids
are cut into stretches (`PROD_LIVE_CUTS`, `PROD_BATCH_CUTS`, `PROD_FINISHED_CUTS` in 210) and the stretches are read
together, the finished ones four at a time. The `<head>` starts the first block of each.
Measured with the real tables, middle of five, 150 ms added per request: open items 1.57 to 0.62 s, batches 0.74 to
0.29 s, finished items 4.7 to 1.3 s. Same rows, same order.

- The cuts only spread the work. An id of any shape falls in exactly one stretch, and a stretch of more than 1,000
  rows walks on by itself, so a table that grows is never cut short. When one stretch has grown to two blocks, add a cut.
- In July a burst of parallel OFFSET reads timed out. These are primary-key ranges. Four people opening at the same moment
  with everything: 7.4 to 8.5 s before, 3.7 to 4.0 s now, longest single answer the same, no failure.
- One stretch that fails fails the whole read, as before: never a list with a hole.

**2. A save by the team first asked for the authority switch.** Clients' and Kasper's saves already took the answer the page
has; now every save does (`_writeUiGatewayPost`), except the old queue. The answer is at most 30 minutes old and is asked
again every minute; the server reads the switch itself at every save. The link-slot seal still asks live.

**3. A calendar forgot its carousel covers at every opening** and asked for each again (up to 30, 0.6 s each from Argentina).
The covers that could be shown are kept on the computer (`syncview_carousel_covers_v1`, at most 300, cleared at sign-out),
drawn at once, and asked again behind that, so a changed folder still shows up at the next refresh.

**Tests:** `side-by-side-lists.js` (new), `write-ui-link-slot-seal.js` 4c, `carousel-preview-browser.js` ("the next opening").
**Undo:** revert the merge. Nothing is stored that an older page would trip over.
