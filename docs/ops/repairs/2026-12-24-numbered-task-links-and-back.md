# Comment buttons work on a task opened by its number, and Back from Messages goes to the right page

- **Why:** found on 24 December when the click test's fixes (`repairs/2026-12-23-click-test-rest-of-site`) were checked on the real site. Both faults are older than those fixes.
- **SyncLinear comments (230).** On a task opened by its number (`/synclinear/VID-...`), Reply, Edit, Resolve and Delete under a comment did nothing and said nothing: the buttons carried the number, and the thread is kept under the row's own id. They now carry the id (`_prodOpenRowId`). The same mix-up is fixed for the sub-issues picked out on such a task (250) and for the description after a written title (255).
- **Back from Messages (092, 326).** Workload, Messages, Submit, then Back twice gave Submit again. Messages kept one page to return to, and coming back into it wrote over that with the page just left. It now keeps both, and the address says which one a press goes to.
- **Time Off (110).** A request brought back after a refresh says so, with Discard, like every other restored text.
- **Templates (060).** A saved copy of the brain's facts that is being refreshed is asked for once, not again on every redraw.
- **Guards:** `lost-work-drafts-browser.js` (P3), `messages-inbox-browser.js` (P), `pto-ui-polish.js` in `docs/syncview-design/tests/`, and `test/templates-brain-page.js`.
- **Undo:** revert the merge. No migration, no Edge Function.
