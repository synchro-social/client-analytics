# Four saves that went wrong only on a bad line, on the computer too

- **Why:** found while testing the new phone interface without internet and on a slow line (asked by the owner). The faults are in
  shared code, so they were there with the new interface off as well.
- **An approval by Kasper behind another answer of his.** He asked for a change on the video while the connection was gone, then
  approved the thumbnail of the same post. The approval took the video along, and was refused as "the video changed after you
  pressed". Now an answer that is still on its way goes only with its own save (305, 330). On the computer it was seen after more
  than a minute without internet, not with short gaps.
- **A change he asked for right after approving the same part.** When that approval landed late, his own change was refused as
  somebody else's. Now it counts, as long as the part still shows what he read (305, 306).
- **A client's approval that waited for internet and was then refused by the server.** After opening the link again the part simply
  waited once more, without a word. Now a message names the post and asks to approve it again (185). A change request was
  already kept and said.
- **The urgent message to Kasper on a slow line.** Opening another client in the same moment could take the message off its own
  post. Post and client are now fixed at the press (140).
- **Known and left:** a teammate's change in the few tenths of a second between the check and the save can still be written over.
- Guards: `test/kasper-never-lose-decision.js`, `test/kasper-press-memory.js`, `test/client-review-queue-behavior.js`,
  `test/phone-new-browser.js`. Undo: revert the merge.
