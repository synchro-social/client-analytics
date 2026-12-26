# "Sign in with Google" was missing from the phone's three dots menu

- **Why:** switched on for the whole team on 25 Dec 2026, but the phone menu is a list of its own, and it had neither "Sign in with Google" nor
  "Emergency codes". On a phone the only way was to sign out first.
- Both lines are there now, above Sign out, for the people who get them on a computer. The menu waits for the answer to who that is.
- Also: a window resized while the page is still opening threw "_isClientLink is not defined" (the left-over of the 24 Dec errors note).
  Five resize handlers now ask first whether their view is on the page: before that, there is nothing to redraw.
- Guards: `google-sign-in-browser.js`, K (the menu) and L (every resize handler called the moment it is set). Undo: revert the merge.
