# The list behind SyncLinear, Workload and Today answers faster

- **Why:** each time a page asked `production_deliverables_browser_v1` for 1,000 items, the database unpacked and sorted all of them (9,811 on 27 Dec) first. Found in the big test's speed pass; the owner said yes on 27 Dec 2026.
- The view is written so that the sort is inside it and each row is unpacked once, when it is handed over. Same columns, rows and access.
- Measured before, on a copy with 9,805 made-up items: 0.66 s to 0.07 s for 1,000 items. On the live data, read only, 27 Dec: both ways of writing it gave the same 9,811 rows, compared by a fingerprint of every row.
- **State:** the owner pastes `migrations/2026-12-27-faster-list-view.sql`. Not applied when this was written. A dated line below says when it is, with the live timing.
- Undo: paste `migrations/2026-12-27-faster-list-view.ROLLBACK.sql`, the view exactly as it stood on 27 Dec.
