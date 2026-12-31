# 31 Dec 2026: a page whose read fails says so and stops asking

- **Why:** found by making every read fail, page by page, on the practice copy.
- Filming plans (computer): a failed list made the page redraw itself and ask again, many times a second, for as long as it
  was open, with grey rows the whole time. It now asks once, says it did not open and offers Try again (060).
- Leads front page (computer): four of five tiles kept a grey block for good. Each says it could not load (328).
- Workload's Try again was a bare browser button outside the calm look. The calendar's "Couldn't refresh" mark was pill
  shaped. Two failure lines lost their dash.
- Guards: `test/failed-read-says-so-browser.js`. Undo: revert the merge.
