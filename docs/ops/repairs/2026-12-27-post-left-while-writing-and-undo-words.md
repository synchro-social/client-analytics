# A post that left the list while the client was writing, and the words after a refused Undo

- **Why:** the third pass of the big test ("the owner", 27 Dec 2026), walked on the live site with the test client in two windows.

1. **Client's Review page.** The team archived (or took back) the post on screen while the client was writing a change on
   it. The page's name, the steps and the list moved on to the next post, while the old picture and the change box stayed,
   with nothing said. Nothing was ever sent to the wrong post. Now nothing moves while they type: the name, the picture, the
   list and the box change together once they stop or press Send, with the notice, and the words are kept.
   Cause: while someone types only the header, the list and the heading are drawn, and that already picks the next post.
   `_rsRenderStage` (part 195) leaves them alone when the post being written on is gone. (Drawing the whole page at once
   was tried first and dropped: it lost the letters typed after it, `review-stage-elsewhere-browser.js` case 5.)
2. **Kasper's Undo.** When the client had already answered, the server rightly refused the Undo, but the message read
   "Undo failed. Could not write the revert to the sheet (Not saved: ...)". Now: "Undo not possible. Someone changed this
   card after you approved it, so your approval was not undone. The card now shows the current version." (part 330).

- Guards: `review-stage-gauntlet2-browser.js` case 1c, `review-stage-kasper-press-kept-browser.js` case 22.

- Undo: revert the merge. Page only, no server or database change.
