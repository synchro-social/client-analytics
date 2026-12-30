# A change that arrived while the "Remove" box was open was cleared without asking

- **Why:** found while chasing a test that failed now and then. Removing a YouTube title (or a second caption)
  asks first, and the two-people check took its "what this person was looking at" value at the answer, not at
  the press. A live refresh that landed while the box was open made a colleague's new status or words count as
  seen, and the removal cleared them with no conflict notice.
- The value is now noted at the press. The second caption's box is looked up again at the answer, so a redraw
  during the question no longer makes Remove do nothing.
- **Known and left:** "Set all to" and Approve also note their base at the answer (read in the code, not tested).
- Guards: `test/yt-title-add-browser.js`. Undo: revert the merge.
