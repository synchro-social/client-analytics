# An edited note stood in the list twice (26 Dec 2026)

- **Seen:** on the test client, a note on a calendar card was edited. The list then held the new words and, under them, the old ones as a second note. It stayed after a refresh, counted as an open note on the card, and stayed open after the edited note was marked done.
- **Cause:** a card keeps the page's own copy of a note beside the server's. The pair is found by the words and the instant it was written; after an edit the words no longer match. A deleted note was already found by the instant alone, an edited one was not.
- **Fixed:** a note the server marks as edited also takes the page's copy written at the same instant, one copy at most. The same rule holds in the check that nothing would be lost. Cards that already show such a pair show one note again; no stored data is changed.
- Also: "(edited)" no longer touches the last word.
- **Test:** `test/canonical-coverage-stale-twin.js`, the lines about an edited note.
