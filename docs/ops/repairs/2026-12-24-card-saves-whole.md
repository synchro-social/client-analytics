# A calendar card's save lands whole or not at all

- **Why:** the 23 December review of how data is saved; the owner said yes on 24 December ("each save lands whole or not at all"). First of four steps.
- **What was wrong.** `calendar-card-write` saved a card in three separate steps: the notes, then the other fields, then, after the page had its answer, the history lines. A failure in between left a note without the status it came with, or a change without its history. It also decided what to write from a copy of the card read a moment earlier and never looked whether that was still the card. And a save on a card that had just been deleted answered "saved" while nothing was written.
- **Now** one database function, `calendar_card_save_v1` (migration `20261225000000`), does the whole save in one transaction:
  - It locks the card and compares it with the copy the decision was made on. When somebody else saved in between, it writes nothing, and `calendar-card-write` reads the card again and decides again, up to four times. After that the answer is 503 `card_busy` and the page shows its usual "Save failed" with Retry.
  - Notes are joined with the ones on the card by the same rule as before, in the same change of the row, so an open page hears of one change instead of two.
  - The history lines are written with it. They never stop a save: if they cannot be written, the card is saved and the function's log says so.
- What the page sends and gets back did not change, and neither did any rule about links, statuses or urgent marks. Every trigger on the card runs as before. The log line of the function now says how many tries a save took (`tries`).
- **Order:** apply the migration first (it only adds a function nobody calls yet), then merge. The merge lane holds `calendar-card-write` until the function is there, because without it no card can be saved.
- **Known and left:** two people changing the same field are still told apart in the page only (170, `_calConflictGate`), and not for the date, the links and the platforms: step 2. A status saved on a task and its card in two steps (`production-write`): step 3. Samples: step 4. Clients' own saves still go through `calendar-upsert`, which is frozen.
- **Guards:** `test/card-saves-whole-postgres.js` (the real function on a real database: refused halfway, changed, made or deleted in between, three saves at once), `test/calendar-card-write-parity.js`.
- **Undo:** revert the merge; the old function does not use `calendar_card_save_v1`. Only after that, if wanted, `20261225000000_card_saves_whole.ROLLBACK.sql`.
