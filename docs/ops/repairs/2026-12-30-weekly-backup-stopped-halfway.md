# The weekly backup stopped halfway (30 Dec 2026)

- **What happened:** the run of Sunday 27 Dec stopped after part-0116 with "Memory limit exceeded" (07:21:30 UTC). No
  manifest, and nobody was told. The last whole copy before the fix was 20 Dec.
- **Why:** each read took 32 table pages. Big values are kept outside those pages, so one read of
  `card_change_journal` could bring 27 MB of text at once.
- **Fix:** the database measures the rows first and sends about 4 MB per read, at least one page.
- **Warning:** the daily off-site check now also looks at the newest weekly folder: age, manifest, every part.
