# 31 Dec 2026: two things found while hunting slow and ugly moments

- `/client-credentials` drew half styled: the buttons broke into two left-leaning rows under a centred title. The page's
  look hangs on a mark that only Kasper's tab set. The standalone page now sets it too (321, `_svStaffPageRender`).
  Guard: part 5 of `test/credentials-notes-hidden-browser.js`.
- The usage log read SyncLinear as slower than it is: the small grey shape shown beside a file link while the link is
  checked counted as the page still loading (up to 6 s). It is left out now (042). Guard: `test/staff-usage-browser.js`.
  SyncLinear's times from before this are not comparable with those after it.
