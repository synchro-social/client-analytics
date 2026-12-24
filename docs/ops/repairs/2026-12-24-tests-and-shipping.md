# Every save tested at bad moments, an undo button, and checks that are quicker and steadier

- **Why:** the 23 December review of how we test and ship; the owner asked for all of it.
- **Bad moments.** `bad-moments-browser.js` presses the everyday saves of Calendar, Samples and SyncLinear during a refresh, a lost answer, no internet, a refusal and a second change. A new save must name its test (`test/save-moments-coverage.js`); 47 older ones still have none, and that number may only go down. Faults it found, fixed:
  - a color tag or a platform icon set right before a refresh or without internet was lost;
  - a card showed its old value after a refresh until the waiting save had ended;
  - a second change request typed while the first was still being sent could be lost.
- **Crash reports from every page.** Page errors were reported from four places only. `_writeUiWatchErrors` (120) now reports them everywhere, at most once per kind and visit.
- **Morning check.** `scripts/morning-health.sql` also says how many approved posts a client link hides, how many posts are stuck, and which problems are new since the day before.
- **Undo.** `.github/workflows/syncview-undo.yml`, by hand and on main only, puts an earlier release of the page back within a minute (`scripts/site-undo.js`; "check" only says what it would do). It moves the page alone, never the database or a function. Rehearsed on a throwaway Cloudflare project, not yet on the real one.
- **A look after each release.** `qa/live-look.js` opens nine pages of the real site and the test client's own link, read only, at the end of every publish. A page that does not open turns the publish red.
- **Checks.** See `docs/ops/CI_CHECKS.md`, 24 Dec. `scripts/ci-lanes.js` also ended before its log was written out, so a long part lost its last lines.
- **Tests that often passed only on their second try**, each with its cause:
  - `carousel-flip`: a fault of the page. A picture of another shape moved the arrow away from under the mouse, so the next quick press opened full screen. That press now flips (`svCarouselPressAgain`, 191).
  - `trial-reels-review` (OPEN_REPAIRS 676): when the trial read answers before the first draw, the page opens on the Thumbnail. Both orders are tested now.
  - `typed-words-survive-refresh`: the test server sent clean addresses through the 404 page and so opened the app twice. It now follows `_redirects`, as the host does.
  - `calendar-boot-switches` counted a read of the page before the refresh; `month-window-same-as-sheet` looked one frame too early; `staff-phone-responsiveness` measures a slow press again, because three suites share a runner.
  - `archived-restore` holds on to facts, no longer to whole sentences.
- **Known and left:** the 47 saves without such a test (`node test/save-moments-coverage.js --list`).
- **Undo:** revert the merge. Nothing in the database changed.

24 Dec, later: with #244 in main, `calendar-thumb-folder-in-files-browser.js` failed on both tries, and also one time in four on main itself. A real fault on the page: on a phone card the open Files menu was redrawn whole when the filming plans answer arrived, so the row under the finger or the focus was gone. `_calFilesMenuRefresh` now replaces only a row whose link changed, as it already did on the desktop Sheet. The test holds the plans answer until the menu is open, so it checks this every time.
