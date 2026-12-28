# The morning check follows samples to the calendar

- **Why:** the morning check of 28 Dec 2026 went red at "client approves a sample", step landing. The site was fine. The old Samples
  page was closed on 26 Dec, so a client's old Samples link opens their calendar, but the check still waited for the old page's cards.
  This was its first run since then. Measured on the live site the same day, test client only: a client can open and approve a sample
  through an old link on a computer, and through the calendar link at phone size, and both answers were saved and held.
- **What changed (the check only, no page change):** the team sends the sample's thumbnail from the Calendar sheet, the client opens an
  old Samples link, must land on the calendar's Review page, and presses the real Approve button. Then the same once more at phone size, on
  the new phone interface, which the check never tried before. It checks the save, and that it is still there 4 seconds later.
- The check needs a **standing sample** in the test client's calendar, with real work items: "Sample check, live". Do not archive it.
  With none, the check fails at "target"; it is not skipped. The thumbnail is put back where it was at the end.
- `sample-sync` (sample statuses against their work items) read only the old table, so it saw no sample made since 26 Dec. It reads both now.
- On localhost the page never opens again by itself, so a first visit there keeps the old phone look. The check starts as a phone that has
  been here before. The staff page leaves Today before the write guard starts, because Today reads other clients' trial versions by POST.
- `docs/ATLAS.md`: the Samples parts still described the old page as in use. Corrected.
- **Known and left:** phone size here is Chromium, not a real iPhone.
- Guards: `test/dawn-report-allowlist.js`, `test/sample-sync.js`, and the morning check itself. Undo: revert the merge.
