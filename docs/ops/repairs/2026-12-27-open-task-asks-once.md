# A SyncLinear task opened from a link asks for its files and description once

- **Why:** the owner asked for SyncLinear to open faster. Timed in the real page on the owner's computer, 27 Dec 2026:
  - The list itself: 0.65 to 0.85 s, from the copy kept on the computer. The 15 list reads run behind that copy, so making
    them faster changes nothing on screen. Without a copy (a computer's first opening) it is 1.6 to 1.8 s.
  - A task opened from a link: about 2 s until the last grey box was gone. This, first openings and our own release checks are
    what the usage log's "SyncLinear 2.0 s" mixes together: it does not say which address was opened.
- The task is drawn before the list is here, and asks for its files and description then. The first live list threw both
  answers away and the page asked again. Now a read on its way at a page's FIRST live list goes on (`_prodReadsUnderWay`), and
  is refused if the task is gone, moved to another client or team, or it or its batch changed since (`_prodDropMovedReads`).
  Every later load and the Refresh button throw reads away as before.
- Same page, same data, old and new in turn, 14 tasks, until no grey box is left (middle, without the page's own download):
  1.7 s before (19 openings), 1.3 s after (23). Requests to the saving function: 5 before, mostly 3 after. The list: the same
  984 rows both ways.
- **Tried and left:** starting the finished items after the open ones. A first opening then shows open items about 0.2 s
  sooner, but the full list 0.5 s later.
- **Known and left:** the check of the file links takes 0.5 to 1.5 s on the server, now and then more than 3 s. The page waits
  0.25 to 0.3 s for the sign-in check first, on purpose.
- Guards: `test/prod-open-task-reads-go-on.js`. Undo: revert the merge.
