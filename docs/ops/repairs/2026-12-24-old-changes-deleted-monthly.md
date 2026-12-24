# Old entries of the change journal are deleted by themselves, once a month

- **Why:** the owner agreed on 23 December to delete journal entries older than 90 days, and on 24 December to let that repeat by itself.
- **What it does:** a database timer, `card-change-journal-monthly`, runs the existing clean-up step (OPEN_REPAIRS 932) on the 1st of each
  month from 09:02 to 10:57 UTC, 5,000 rows every five minutes, up to 120,000. A month is about 50,000 rows. The rule is the same: only rows
  older than 90 days, and the lines a card's history needs are copied first.
- **Known and left:** deleted rows do not come back; the off-site backup of that night, made an hour earlier, still has them. Nobody is
  told if a run fails: the next month's run picks up what is left.
- Guard: `test/card-history-postgres.js`. Undo: `select cron.unschedule('card-change-journal-monthly');`
