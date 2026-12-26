# 2026-12-26: a walk through the clients and payments at /crm

All kept payments were compared with Stripe and Commas and match. What was wrong was around them, and is fixed:

- After a scroll under a still pointer, the words beside it were still about the client who had been there.
- "Today" was the UTC day, so from 6 in the evening the page was in tomorrow: a new week showed no videos, and on the last evening of a month the money would have read $0.
- Six past clients had a guessed leaving day before a payment or video of theirs. A guess now never comes before the last thing on record.
- One client's page: a signing before the start and a payment after the end could be off screen; the total did not say it misses the time before payments were recorded; a new client's videos said "Not on record" instead of "None yet".
- Dates ran into each other on short stretches, and years went missing on a phone. Payments of the last days were cut in half at the right edge. Between 820 and 1000 pixels wide the last account managers were out of reach.
- A page left open asked for new payments only the first time.
- A won lead without a link to their client now finds the client with the same name.

Tests: `test/crm-hub.js`, `docs/syncview-design/tests/crm-hub-browser.js`.
