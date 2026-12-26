# The CRM opens about a second and a half sooner

- **Why:** the owner's big test of 26 Dec 2026, "making it faster". The CRM took 2.5 to 3 s to open for everyone, the
  slowest page of the site. It had its own answer in half a second, but only asked after 1.3 to 1.5 s: at the start of
  the site, a page that is not on the quick list waits for the Analytics numbers and a Google Sheet, and the CRM uses neither.
- The CRM is on that quick list now (`hashIsFastTab` in 260), like SyncLinear, Workload and Today.
- Because it now starts sooner, the first empty shape is filled once every piece of the page has run (end of 328). Before,
  an early start could reach a piece of 329 that did not exist yet.
- The CRM's server function asked the database its questions one after the other. Questions that do not need each
  other's answer now go together. Same questions, same answers, compared byte by byte, also when one of them fails.
  With 35 ms per question: Today 540 to 171 ms, Clients 250 to 105, Automations 150 to 40, the top bar 156 to 120.
- `crm-leads`, `pto` and `onboarding-full` let the browser keep its permission answer for two hours, like the other
  functions, so a second call no longer makes an extra trip first.
- **Known and left:** every page still waits for the staff check before it reads staff data (0.3 to 0.7 s). That is on purpose.
- Guards: `test/leads-opens-at-once-browser.js` (Analytics and the Sheet never answer, the CRM must still draw),
  `test/cors-maxage-and-key-verify-reads.js`, and the CRM walks. Layout: six CRM tabs at four window sizes, old page
  against new page, every box in the same place. Undo: revert the merge.
