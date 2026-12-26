# Answers given on a bad connection are no longer refused by mistake or dropped without a word

- **Why:** the phone redesign session found four saving faults and said they also happen on the computer. Each was tried on an
  offline copy of the live version first. Three were real; the fourth cannot be reached there.
- **Kasper's later press was refused because of his own earlier one.** He asked for a change on the video and approved the
  thumbnail, with no internet for more than a minute. The approval took the waiting video along, and the check before sending
  refused it: "the video changed after you pressed". Three approvals in a row all landed, but the page said one had not. Now an
  approval, Undo, change, message, Finish or Close carries only the parts of its own press (305, 330). A part answered with another
  press goes with that press, with the words of a change: those are not on the card if that change is refused.
- **A client's refused answer was said where nobody looked.** An approval or change that waited for a connection, or was answered
  slowly, and was then refused, was said only on that part of that post. A client who had gone on to another post saw nothing,
  and the first post quietly asked again. Now a message names the post, with the words of a change in it, and one message names
  all when several are refused (185, 195). With the post open its part says it, as before. A rewritten caption whose
  words go to the team as a note gets no such message: that says so itself.
- **An urgent message to Kasper was lost when another client was opened at that moment**, on the Calendar and on Samples: the
  card was looked up only after the switch had been read. Now the card and its client are taken at the press, and
  the question before sending names them when they are no longer on screen (140, 270).
- **Not real on the computer:** a change asked right after approving the same part, refused as somebody else's. The page offers no
  change there while the approval is on its way, and Undo first works. That repair belongs with the redesign.
- **Known and left:** the urgent button is not greyed while its message is being sent.
- Guards: `test/kasper-never-lose-decision.js`, `test/review-stage-kasper-press-kept-browser.js` (19),
  `test/client-review-queue-behavior.js` (3c2), `test/review-client-never-lost-browser.js` (elsewhere),
  `test/assurance-cycle2-remaining.js` (1). Each new case fails on the version before. Undo: revert the merge.
