# The list behind SyncLinear, Workload and Today answers faster

- **Why:** each time a page asked `production_deliverables_browser_v1` for 1,000 items, the database unpacked and sorted all of them (9,811 on 27 Dec) first. Found in the big test's speed pass; the owner said yes on 27 Dec 2026.
- The view is written so that the sort is inside it and each row is unpacked once, when it is handed over. Same columns, rows and access.
- Measured before, on a copy with 9,805 made-up items: 0.66 s to 0.07 s for 1,000 items. On the live data, read only, 27 Dec: both ways of writing it gave the same 9,811 rows, compared by a fingerprint of every row.
- **State:** the owner pastes `migrations/2026-12-27-faster-list-view.sql`. Not applied when this was written. A dated line below says when it is, with the live timing.
- Undo: paste `migrations/2026-12-27-faster-list-view.ROLLBACK.sql`, the view exactly as it stood on 27 Dec.
- **27 Dec 2026, 16:50 UTC: APPLIED by the owner and checked live.** Same 9,823 rows as the old way of writing it (fingerprint of every row), same columns and access. In the database, old and new, best of four: 1,000 items with no filter 1,698 to 186 ms; finished items, first 1,000: 1,214 to 198 ms; finished items from 4,000 on: 1,219 to 794 ms.
- **The pages themselves hardly change.** Since 24 Dec SyncLinear asks in small id ranges, which were already quick (104 to 87, 172 to 147, 118 to 98 ms), and its 15 reads took 426 to 1,042 ms on a real computer, against 431 to 966 before. Today's open items 179 to 142 ms, Workload's archive read 218 to 232 ms. The "0.66 to 0.07 s" above was measured on a question no page asks at opening any more. Lesson: time the page's own requests before proposing a database change.
