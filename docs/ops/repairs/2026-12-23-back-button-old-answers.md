# No old answers after the Back button

- **What was wrong:** a page reached with Back is loaded again, and until its load event has ended the browser answers its reads from its own store, whatever their age. The REST answers carry no caching headers, so they are all in that store. About 30 reads could start from an old answer that way, the calendar's card list among them, until their next refresh. Measured on the live site, signed out: after Back, all 6 REST reads came from the store and none from the server.
- **When it happens:** Back, a restored browser, a duplicated tab, a closed tab opened again, and a sleeping tab that wakes. All five were tried in Chromium: each showed the old answer, and each reports the navigation type `back_forward`. An ordinary open and a refresh never do, and never reuse an answer.
- **What changed:** one place, the head (`005-head-boot.html.part`). On a `back_forward` page, a read of our own address that sets no cache mode is sent with `no-store` until the load event has ended. On every other page `fetch` is left alone. `window.__svReadCache` follows the same rule, so an ordinary open no longer asks the browser's permission question again for the first of the ten reads that use it (`2026-12-23-calls-ask-permission-once.md`).
- **Cost:** none on an ordinary open or a refresh. After Back, one permission question per read.
- **Same page after the change:** after Back, 6 of 6 reads went to the server; a refresh asked no permission question.
- **Not covered:** reads from other addresses (the old Google Sheet and n8n fallbacks), and a page the browser brings back whole without loading it (unchanged). Safari and Firefox: Back only, in the test.
- **Guard:** `test/calls-ask-once-browser.js`, three engines in CI: after Back every read shows the last save, with and without a cache mode of its own, the same read without the guard shows the old one, and an ordinary open leaves `fetch` alone.
- **Undo:** revert the merge.
