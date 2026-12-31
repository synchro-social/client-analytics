# A change that arrived while the "Remove" box was open was cleared without asking

- **Why:** found while chasing a test that failed now and then. Removing a YouTube title (or a second caption)
  asks first, and the two-people check took its "what this person was looking at" value at the answer, not at
  the press. A live refresh that landed while the box was open made a colleague's new status or words count as
  seen, and the removal cleared them with no conflict notice.
- The value is now noted at the press. The second caption's box is looked up again at the answer, so a redraw
  during the question no longer makes Remove do nothing.
- "Post it" (Mark as Posted) had the same gap and now asks the same way. A part whose own earlier pick is
  still unsaved keeps its older comparison value, so it is not reported as somebody else's change.
- **Known and left:** "Set all to" was tried the same way and already asks. The review page's "Approve without
  your note?" checks again that the part is still waiting (read in the code). The Sheet's "Approve this post?"
  is not reachable: its button is switched off.
- Guards: `test/yt-title-add-browser.js`. Undo: revert the merge.
