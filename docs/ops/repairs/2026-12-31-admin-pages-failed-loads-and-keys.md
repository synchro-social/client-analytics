# Leads and admin pages: failed loads, cut-off login buttons, Escape, and no "Loading" on the Hub

- **Why:** the owner asked for non-stop testing of every page.
- Filming Plans asked the server again and again when it could not load. It now asks once, says so and offers "Try again".
- A failed load on Leads, Client Credentials, the client list and Templates says so in plain words instead of endless grey boxes or a raw error.
- Client Credentials: an opened client's logins no longer lose their buttons off the side on laptop widths.
- Client Credentials: Escape closes the Add, History and Import boxes (a changed box asks first) and the keyboard starts inside them.
- Hub page: grey bars while the numbers are on their way, instead of the word "Loading".
- **Known and left:** on a computer, the browser Back button leaves an open Client Credentials box over the previous page. The client profile email box accepts words that are not an email.
- Guards: `test/failed-loads-stop-browser.js`, `test/credentials-notes-hidden-browser.js`, `test/credentials-modal-client-switch-browser.js`, `test/ads-hub-page-browser.js`. Undo: revert the merge.

2027-01-01: on Leads, a next step overdue since last year shows its year ("Overdue, Dec 30, 2026") and was wider than the Due column, so the list scrolled sideways. The column is wider now (156px, 150px in a half window). The Leads test caught it on New Year's Day.
