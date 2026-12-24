# Faults found by clicking through the calendar and the client link

- **Why:** the owner asked for threads that click everything. One of them found these on the test client, each repeated.
- **Client's unsent caption.** Words written in the caption box and not sent were hidden after looking at another post or part, and Approve
  took the old caption. The box now opens on them again (`_rsKeepEditing`, 195), with no Approve beside them until they are sent or cancelled.
- **Archive or restore, then refresh.** The browser archived the card and then moved its tasks one by one, so a refresh within about 3 seconds
  left them open. A database trigger, `card_archive_moves_tasks` (migration `20261224040000`), now moves them in the card's own save, with
  history lines `card_archived` and `card_restored`. The page looks afterwards and moves only what is left, so it also works before the migration is applied.
- **The Sheet slid sideways while typing** in the right part of the screen: `scroll-padding-right` on the strip made each letter scroll it. Gone.
- **Create Post offered the same names again** after a refresh while it was creating, and forgot "Not assigned". The kept draft now carries who
  does the work, and leaves out names that the saved job already holds.
- **Typed caption words were hidden while a status saved** after a fast refresh. Only the box being typed in hides them now.
- Small: the address lets go of an archived card's link, the window in Samples is called Create Sample, the saved line counts the posts, a name that
  reaches 160 letters says so, archiving a sample names it, and a drag in Month no longer selects the day numbers.
- **Known and left:** trial reels sending an unread caption to the client (the owner's decision). The part buttons in Kasper's note box (being rebuilt
  elsewhere). Notes on a sample signed with the team's name, "See the versions" on a caption with none, and the three faults seen only once.
- Guards: `archive-moves-tasks-postgres`, `create-post-names-kept-browser`, `typed-words-survive-refresh-browser` (T10),
  `calendar-sheet-caption-wheel-browser`, `review-stage-gauntlet3-browser` ("caption editor survives post switch"), `card-links-browser`, and the two archive
  suites. Undo: revert the merge, then run the rollback in the migration's header.
- **23 Dec, later.** The click test repeated on the real site: all six pass, and the small ones. It found one more: a card restored within a minute of its
  archive, with a refresh before the answer, stayed hidden although it was back. The browser's own note of archived cards is now taken away before the
  restore is sent (186 `_arxSaveCard`), not after the answer. Guard: `archived-restore-browser`, "refresh at once", Calendar and Samples.
