# The client list no longer waits for the hidden Analytics numbers, and client edits survive a refresh

- **Why:** found by pressing through the staff pages on the live site in the owner's testing round of 26 Dec 2026.
- **Every staff page load read numbers nobody sees.** Analytics is hidden, but each load still read all the numbers from the database, saw they were old, downloaded the 3.1 MB Metrics Sheet, and only then applied the client list that Today, Templates and the pickers wait for. Measured live on one load: 818 ms plus 626 ms. The saved copy was also refused for being too big. While the `analytics_hidden` switch was really read as hidden, the page now asks `analytics-read` for the list alone (`metrics: false`) and never opens the Sheet. Shown, unreadable, and client links load exactly as before. An older server ignores the new word and the page still skips the Sheet.
- **Kasper > Clients: typed changes were lost on a refresh,** without a word (known since 22 Dec). They are kept in this browser per client and person for 7 days, come back open with "Restored your unsaved text" and Discard, and leave when saved. A field somebody else changed meanwhile is named and marked.
- **Templates opened by the client's id** (`/templates/<id>`) kept the bare id as the title: the list's arrival corrected the name in memory but nothing drew it. It draws now.
- **Small:** Post on YouTube said "Instagram picks the first frame"; two Templates buttons used another font, and one was a pill; "Recently opened" on Clients sat at the far left of a centred page.
- Guards: `test/hidden-numbers-and-kept-edits-browser.js` (five of its checks fail on the old page), `test/analytics-essentials-http.js`. Undo: revert the merge.
- **Hub:** Back left the Hub instead of going to the page before, and an address of another Hub page opened in the same tab did nothing. Each page is now a step. Guard: `test/ads-hub-page-browser.js`.

2026-12-26, later: on the hiring page, an application picked far down the list opened with its name above the screen; only its last lines and the invite button showed. Its top now comes into view and the list stays beside it, scrolling by itself. Proven by `test/kasper-hiring-reload-browser.js` (last of 40 applications).

2026-12-26, live check: a browser that had opened the Hub before kept the old Hub files for up to 4 hours after a release, so the Back fix was not there. The built site now names the Hub and Start page files by their content, as it already did for /team. Proven by `test/pages-site-allowlist.js`.
