# A tab left open over a holiday still showed the day it was opened (25 Dec 2026)

Found by walking SyncView as somebody back after a week or more off, with every tab left open, on a private copy.

- **Why:** each page worked out "today" once, when it was opened. Seen on 4 January in tabs opened on 15 December:
  - Today kept the client list and the covers of the day it was opened. A client given to somebody meanwhile, or a cover
    that had started, was missing until a reload.
  - Calendar's Month and Week, and Workload, stayed on the old month and week.
  - Time Off kept saying who was away on the old day.
  - On a client link one press on a Month arrow was kept for good, so the next visit, weeks later, opened that old month.
- **Fixed:** when the tab is looked at again on a later day, a page standing on the then current month or week moves to
  the new one. A month or week somebody had gone to stays. Today reads the client list and covers again when they are
  older than 10 minutes, and keeps the old answer if that read fails. Time Off reads again on a later day. A client's
  month and week are now kept for the visit only: a refresh keeps them, the next visit starts on the current month.
- **New, "Day went by" on Today (Sidney's yes, 25 Dec):** a post whose day passed and that never went out was on no list.
  It now has the first ring: the last 30 days (35 posts on the day it was built; older ones were let go of long ago),
  longest ago first, with who has each one and the same button as Going out. Not there when there is nothing to show.
  Scheduled posts are left out: when one fails, "Didn't go out" says so. If its read fails, the rest of Today still shows.
- **Guards:** `test/back-after-days-browser.js` (9 checks fail without the fixes; its "Day went by" part is new).
- **Undo:** revert the merge. Nothing on the server changed.
