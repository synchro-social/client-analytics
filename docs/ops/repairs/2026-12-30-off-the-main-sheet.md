# SyncView no longer uses the main Google Sheet

- **Why:** the owner approved moving the last automations off the old main Sheet. Market research was closed long ago.
- Analytics numbers, videos, summaries and the client list come from the database only (`analytics-read`). One retry, then the page says it could not read them. Before this, numbers older than three days made the page read the Sheet instead. Collecting is paused since October, so with Analytics shown to staff it would have been reading the Sheet every time, not only as a spare.
- Old numbers from the database are now shown whatever their age. The page still says the date they are from.
- Removed: the Brief tab, the Generate summary button, the Hook Library reads, the transcript window that went with them, and the Sheet fallback for caption prompts. A summary already saved still shows. The old briefs stay in the database.
- An upload request is no longer written to the Sheet log. Two copies remain: the person's browser saves it before it is sent, and `production-write` keeps it as received.
- `analytics_mirror_read_enabled` is no longer read by the page, but `analytics-read` still needs it **on**. Do not remove or switch off that row.
- A client list or numbers read that fails is no longer also reported as an unhandled page error (`fetchAll`, 040): each page still
  gets the failure and shows its own message.
- The client search in the top bar searches again by itself when the client list arrives after somebody already typed a name. Before, it kept saying "No clients match".
- **Known and left:** the old log was written before the gateway was called, so it also held requests refused at the door (over 50 items, too many in an hour, an inactive client) or that never arrived. For those the only copy is now the one in the person's browser. When this was made, every submission id in the Sheet was also in the database, so no case so far had depended on it.
- **Known and left:** the n8n workflows that only the page called (video production, market research, caption prompts get) stay on for two working days after this is live, then are switched off. Three client ideas workflows went off on 30 December (`N8N_EDIT_LOG.md`). The scripts that compare the database with the Sheet still name it, in `scripts/main-sheet-id.js` only.
- Guards: `test/analytics-essentials-http.js`, `test/analytics-content-summary-click-only.js`, `test/linear-intake-submission-cap.js`, `docs/syncview-design/tests/analytics-mirror-read-browser.js`, `docs/syncview-design/tests/prod-write-gateway-browser.js`, `qa/boot/client-entry-sequence.js`. Undo: revert the merge (and, once they are off, publish the three workflows again).

30 Dec 2026, found before release: with one source left, a client list that could not be read put "Could not load data. Make sure the Google Sheet is shared" over a Calendar the person had already opened (22 of 144 openings with slow answers). `init` now leaves a page the person moved to alone, and the card no longer names the Sheet. Guard: `refusedClientListCheck` in popup-behaviour-browser.js.
