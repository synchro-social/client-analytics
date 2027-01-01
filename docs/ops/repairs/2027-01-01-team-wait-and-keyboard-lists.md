# Team page waits with grey bars, and the Client Credentials lists work from the keyboard

- **Why:** the owner's non-stop testing ask; the word "Loading" is not allowed, and the lists could not be chosen from without a mouse.
- /team shows grey bars while the key is checked.
- The client and platform lists in Client Credentials: Enter opens them on the chosen line, arrows walk them, Enter picks.
- Guards: `test/team-page-browser.js`, `test/credentials-notes-hidden-browser.js`. Undo: revert the merge.
