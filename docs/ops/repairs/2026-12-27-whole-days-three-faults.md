# Whole working days walked: an old caption in Post, tasks with an old name, tomorrow's date in SyncLinear

- **Why:** round three of the owner's big test followed real chains across pages on the test client, not page by page. Three
  faults that no single page shows.
- **Post kept an old caption.** Pick a card on the Post tab, fix its caption in the Calendar, come back: the first words were
  still in the box, nothing said so, and they would have gone out. An untouched caption now follows its card each time the form
  is drawn. If the change is found only at the press, the new words come in, the form says so and nothing is sent until the
  next press. Words changed on the Post tab stay, and a caption emptied in the Calendar does not empty the box.
- **Tasks could keep an old name for good.** A post renamed twice in its first minute: the first rename waits, the second is
  copied, then the first was copied over it. An older rename now stands down for a newer one that is already done, not only for
  one that still waits. One function changes, by one line.
- **SyncLinear said tomorrow in the evening.** The day of a note, a created or an updated time was cut from its UTC text, so
  from 6 PM on it was one day ahead. It is now the day in the app's own time zone. Due dates are plain days and stay as they are.
- To apply: `migrations/2026-12-27-rename-newest-name-wins.sql`, by the supervisor. The page and the functions work without it.
- **Known and left:** task names that are already wrong are not rewritten; the next rename of the post puts them right. A video
  replaced on the card after it was picked in Post is not copied again by itself: press Remove and pick the card again.
- Guards: `test/post-card-caption-follows-browser.js`, `test/production-evening-dates.js`, `test/rename-propagation-postgres.js`.
  Undo: revert the merge; for the database, run `rename_propagation_process` of `migrations/2026-12-24-rename-soon-after-create.sql` again.
