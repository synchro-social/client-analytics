# The client's preview page no longer moves a post that was scheduled, posted or removed

- **Why:** testing the preview phone page (`?phone=next`) with a page that had not heard of the team's change: asking for a change
  moved a scheduled or posted post back to Tweaks Needed, removing an archived post put it back, and a caption on a removed post was
  said to be saved.
- Approve, ask for a change, a caption rewrite and remove now ask the server first (also when a held answer is sent later). Nothing
  of the post moves. Words go to the team as a message, and the page says it in one plain sentence.
- A message on a removed post says the team may not see it.
- **Known and left:** today's client page is not changed here. A message held without internet for a post that was then deleted
  outright still reads "not sent yet". The server itself has no rule for a closed post.
- Guards: `test/phone-client-closed-post-browser.js`. Undo: revert the merge.
- 2027-01-01: also a caption changed from the calendar while there was no internet: it was written onto a post scheduled or removed
  meanwhile. It now goes to the team as a message, or is shown back to the client when the post is gone.
