# The logbook is one small file per note, and there is one short start page

- **Why:** the owner asked for fewer clashes between threads and a short, true "start here" page. Replaying the last 100 merged pull
  requests (21 to 23 Dec): 164 times a branch had to take in main, 115 of those clashed, 84 of them in `OPEN_REPAIRS.md` and 54 in
  nothing else. Twelve note numbers had been used twice.
- **Notes:** each is its own file in `docs/ops/repairs/` (how: its `README.md`). `OPEN_REPAIRS.md` is kept whole and closed.
  `scripts/safety-checks.js` refuses a new entry there, and a note with a wrong file name or no title. `scripts/repair-notes.js`
  lists and searches both.
- **Start page:** `docs/START_HERE.md` is now what a new session reads first. It holds what stays true and how to check the rest, no
  status. `test/start-here.js` keeps it under 8,000 characters and its links and paths real.
- **Moved, word for word:** `docs/STATE_OF_THINGS.md` (182 KB, newest part 20 Nov) and `docs/truth/BRIEFING.md` (about half of it on
  the summer's Linear switch) are in `docs/archive/`. A short pointer stays at the first path because many documents name it. The old
  topic list of documents is `docs/DOCS_BY_TOPIC.md`.
- **Left out of the start page on purpose:** live switch values, function versions, open work and the owner's priority list. They went
  stale on the old pages; the page says where to read each one.
- `test/truth-sync.js` no longer checks the briefing's finding number. It still checks that every open P0 or P1 finding of the cutover
  register is in a control document.
- **Known and left:** the notes in the closed file still have twelve double numbers. Older documents that say "add it to
  OPEN_REPAIRS" are history and were not rewritten.
- Guards: `test/safety-checks.js`, `test/repair-notes.js`, `test/start-here.js`. Undo: revert the merge.
