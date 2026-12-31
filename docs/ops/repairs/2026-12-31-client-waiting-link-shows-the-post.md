# The client link's "posts are waiting" line now shows the post

- **Why:** on a computer, pressing "N posts are waiting for you in <month>" opened that month at its first week, so on a laptop window the waiting posts were below the screen and the press looked like it did nothing.
- The month now scrolls just far enough to show the first waiting post, its date still under the day names. Phones are unchanged.
- Guards: `test/client-waiting-link-scrolls-browser.js`. Undo: revert the merge.
