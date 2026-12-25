# Two people changing a post's day, links or platforms no longer overwrite each other

- **Why:** the second of the owner's safer saves (24 December: "each save lands whole or not at all"). The check that holds a save when somebody else changed the same thing first covered texts and statuses, not the day, the video link, the thumbnail link and the platforms. A page open since the morning could put an old day or link back over a colleague's, without a word to either.
- **Now** those four are read fresh right before they are saved, like the rest.
  - **Day and links, on the Sheet:** the card shows both, with Keep mine and Use theirs. Until the answer it shows what is saved, and nothing is sent. Picking another day while it asks is an answer too. When the day picked was in another month, the Sheet goes back to the month the card is in, so the question is in view.
  - **Day, in Month and Week:** there is no room for a question on the small card, so a message at the bottom says somebody else changed the day at the same time, with one button for your own. Several posts moved at once (Select) give one message.
  - **Platforms:** no question. What each person added or took off counts.
- Only another person's change asks. Your own quick moves, Undo, a link typed over several saves and a save that landed after a refresh do not, and a day written with a time behind it is the same day.
- **Known and left:** the card's color still goes to whoever picked last, on purpose: nothing is lost by it. The check is made in the page, a moment before the save, so two saves in the same second can still both go through; the later one stays and the card's history has both. Samples keep their older way of saving: the team uses that save about once a day, and no half finished one was found.
- **Guards:** `docs/syncview-design/tests/lost-work-conflict-browser.js` (T7), `test/lost-work-conflict-gate.js`. **Undo:** revert the merge.
