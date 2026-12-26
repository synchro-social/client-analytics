# Kasper's ping link opens the card, whatever section was open last

- **Why:** found in the testing round of 26 Dec. The link in a ping (and `/kasper/review`) opened the section used last on that
  computer (Messages, Clients, Client Credentials and so on) instead of the card to review.
- Cause: the address is read once at the start, then tidied to `/kasper`. The part of the page that picks the section can load after
  that, finds no section in the address and goes back to the saved one. The section read from the address is now kept for it.
- A plain `/kasper` still opens the section used last.
- Also: on the Clients section the clients opened last sit in the middle under their label, like everything else on that screen,
  and the All clients list opens in the middle too (it opened far to the left of its button).
- Guards: `test/kasper-deep-link-split-race-browser.js` (two new addresses, each with another section saved),
  `docs/syncview-design/tests/clients-admin-browser.js` (the row and the list are centred). Undo: revert the merge.
