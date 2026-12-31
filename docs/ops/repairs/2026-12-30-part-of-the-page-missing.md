# A page whose script is not there yet waits for it

- **Why:** the check of the real site after a publish was red four times (PRs 253, 327, 340, 345): one script answered 404 for some seconds
  and 200 later. An open page read itself again once, at once, and then stayed broken until the person reloaded. Likely the host spreading
  new files; not proven.
- **What changed:** missing a second time, the page is read once more without starting any script: its grey shape stays, all its files are asked
  for after 2, 5, 10 and 20 s, and it is read again only when they all answer. At most three such waits, then "This page could not be loaded."
  with a button. A file that is there and still does not run to its end is not waited for again: the page opens with what ran, as before. A tab's own file (040) is waited for in the same steps before the Retry message; no connection is still said at once.
- The new phone interface counted a 404 as "the file is here" and read the page again three times in a row. Now it waits too, and does
  not start half of the app meanwhile.
- `part_missing` in the error log says whom it happened to: `docs/ops/SITE_LOGGING.md`.
- `qa/live-look.js` looks a second time after 20 s instead of at once. Missing then is still red.
- Guard: `test/part-missing-browser.js`. Undo: revert the merge.
