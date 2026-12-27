# A save that failed keeps its place, and Undo never goes over the client's answer

- **Why:** the last rare cases from the big test of 26 Dec in which somebody's work could still be lost. Each was reproduced on the
  live version first, on a copy with made-up answers.
- **Calendar, a status being saved again:** when the card's half of a status save failed, the page tries it again after 2, 8 and 30
  seconds. A newer pick made just before a try was followed by the older one, which won. The older one now waits, and goes only if the
  running save did not bring it along.
- **Calendar and Samples, A then B then A:** while such a save was open, every status went out with the time of the first one. The third
  pick got the first pick's request number, the server took it for the same request, and B stayed. Each pick now has its own time.
- **Calendar, words or a status that did not save:** any change by a teammate on the same card, not only on the same field, took the
  words out of the box at the next read, together with "Save failed · Retry". They stay now. Retry sends only what failed (it used to send
  a whole old copy of the card) and asks "Keep mine or Use theirs" when that same field was changed meanwhile.
- **Kasper's Undo:** it now looks at the card as the server has it and refuses when a part is no longer where his approval put it. Before,
  a video or thumbnail the client had answered went back to his review with no word. The same on Samples when his page had already heard
  the answer.
- **Known and left:** the check before an Undo and the Undo itself are two requests, so an answer landing between them is not caught;
  that needs the server. Two tabs with the Instagram, YouTube or LinkedIn form for the same client share one kept form.
- **Also known and left:** a later save that goes through clears "Save failed" even when words from an earlier refused save are still
  unsaved, so the next read can still take those. And when the answer to a status is lost, the repeat is a new request, not the same one.
- **Found in review:** within 90 seconds of another save on the card, the page compared the unsaved words with its own copy, took them
  for saved, and Retry then sent the whole card. It compares with the server's row now (case 7 of the new test). The other caption and its network now count as one: theirs is never replaced without asking (cases 8 and 9).
- Page only: no server function and no database change. It touches how cards are saved.
- Guards: `test/failed-save-stays-in-order-browser.js` (new), case 23 in `test/review-stage-kasper-press-kept-browser.js`, a new part in
  `test/kasper-never-lose-decision.js`. All three fail on the version before. Undo: revert the merge.
