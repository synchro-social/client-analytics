# The Google sign-in card and the Emergency codes window, redrawn

- **Why:** the owner's first real use (25 Dec 2026). In dark, Google's button was a grey bar with a white square in it; in Emergency codes the
  list of people was cut off by the window, and the window scrolled down to blank space.
- Google's button is now its white one in both themes, with our corners. Google draws it, so only its own choices are open to us. Its
  "Sign in with Google Button" tip is gone.
- Emergency codes is one list of the team: who has a code first, a button on every person, a new code in that person's row. Only the list
  scrolls. The cut-off picker is gone; the cause of the blank space was the closed picker's hidden menu, which still took room.
- On a phone the name picker on the sign-in card now ends inside the card.
- Before the robots get their own passes: a robot is on the team list under a name that ends in "Robot" (`svIsRobotName`), and the lists of
  people leave it out: sign-in card, Emergency codes, Time Off (balances, who covers), SyncLinear's search. Lists of editors and designers
  come from the server by team, and a robot has none.
- The morning check clicked its own name on the sign-in card, and the card takes a pass only when it is an emergency code. With a pass it now
  starts signed in instead (`qa/dawn/pass-sign-in.js`); with a role key it signs in on the card as before.
- A code cancelled right after it was made is no longer left in its row with a Copy button.
- Guards: `google-sign-in-browser.js` (A and G: no robot in the lists; J: a long team), `time-off-cover-browser.js`. Undo: revert the merge.
