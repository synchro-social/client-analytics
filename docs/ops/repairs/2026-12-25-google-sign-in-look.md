# The Google sign-in card and the Emergency codes window, redrawn

- **Why:** the owner's first real use (25 Dec 2026). In dark, Google's button was a grey bar with a white square in it; in Emergency codes the
  list of people was cut off by the window, and the window scrolled down to blank space.
- Google's button is now its white one in both themes, with our corners. Google draws it, so only its own choices are open to us. Its
  "Sign in with Google Button" tip is gone.
- Emergency codes is one list of the team: who has a code first, a button on every person, a new code in that person's row. Only the list
  scrolls. The cut-off picker is gone; the cause of the blank space was the closed picker's hidden menu, which still took room.
- On a phone the name picker on the sign-in card now ends inside the card.
- Guard: `google-sign-in-browser.js`, part J (a long team on desktop and phone). Undo: revert the merge.
