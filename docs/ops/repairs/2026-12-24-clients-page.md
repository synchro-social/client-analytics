# Clients: how long each client's approved posts last

- **Why (the owner picked it on 23 Dec 2026):** nobody could see in one place which client runs out of posts. It took opening every calendar.
- **What it is:** a tab and page `/clients` (`src/index/097-clients-page.js.part`), and `/clients/<client>` behind each line. It reads `calendar_posts` with the public key, through Today's own reader, and writes nothing. No migration, no function.
- **Ready** is read from the parts the way the card's pills show them (`_calPillDisplayStatus`), not from the stored `status`: a part with no work item behind it does not hold a card back, but the video or the thumbnail must be there and ready. **The bar stops at the first gap longer than seven days**, so one far away post does not hide empty weeks. Approved posts with no date are counted in words and never guessed into the bar.
- **Whose clients:** `_tdyVisibleClients` (098), so Mine is always the same list as Today, with cover and "also sees".
- **Switch:** `clients_page_staff` (`{ "staff": [...] }` or `{ "all": true }`), read with the others in 188 and early in 005. The class `sv-clients-on` shows the tab. A browser that had it last time keeps it until the read answers, so the tab does not pop in.
- **Known and left:** with one more tab, an admin's bar drops to icons at about 1360 px. Templates and Filming move into the client's page next, which takes two tabs away.
- **Next, not here:** Filming plan and Templates inside each client, then views, post counts and follower targets.
- **Guards:** `docs/syncview-design/tests/clients-page-browser.js` (new, offline, made-up clients; `--shots=<dir>` saves pictures).
- **Undo:** remove the switch row, or revert the merge.
