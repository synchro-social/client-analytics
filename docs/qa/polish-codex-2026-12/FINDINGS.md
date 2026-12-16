# SyncView polish, December 2026

This log covers the staff Calendar, the admin review queue, client review, SyncLinear and Workload. Repeated observations use the same steps at least twice. A single observation is marked **seen once**. The lab uses fictional data and intercepts network traffic. The live and preview sites share one database.

| Page | What I tried | What happened | Expected | Impact | Status |
| --- | --- | --- | --- | --- | --- |
| All pages | Leave a clean tab hidden on the current build. Start without a version header and let the host send one on the next check. | The tab reloaded even though the app had not changed. | Compare version tags, dates and build names with their own kind. | High, unexpected reload | Fixed. Chromium switches between all three sources and still detects a real update. |
| Calendar | Scroll several screens and immediately switch to Month and back, or pick another client. | The previous saved position won. A delayed write read from the discarded Sheet. | Remember the last position for that client even on a quick switch. | Medium | Fixed. Covered by the Sheet navigation walk. |
| Calendar | Change card sizes repeatedly halfway along the Sheet. | The middle of the window moved several cards, especially on zoom in. | Keep the same card in view and stay at the start if already there. | Medium | Fixed. Covered by the Sheet navigation walk. |
| Calendar | Open a status with Enter, use arrows and then Tab. | The arrows left focus on the opener and Tab went behind the open menu. | Navigate available choices and return to the card. | Medium | Fixed. Covered by the Sheet navigation walk. |
| Calendar | Open a status from a card partly off the right edge. | The list extended 75 px past a 1280 px window. | Fit the final width of the menu. | Medium | Fixed |
| Calendar | Scroll down the status list on a short desktop window. | The list closed on its own scroll. | Scroll to the last choice without closing. | High, choices unreachable | Fixed |

## Where to repeat the checks

Run `npm run build:index` first. The browser walks use Playwright and local test data.

`node test/calendar-sheet-navigation-browser.js` checks the Sheet position across view and size changes, keyboard use and scrolling in status menus, including short windows.

`node qa/calendar-scroll-perf/actions.js` times real keyboard and pointer input, status replies and history navigation on a fictional 164-card Sheet. It reports medians for five runs at normal and four times slower processor speed. The network is mocked by `qa/calendar-scroll-perf/measure.js`.
