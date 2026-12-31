# A client's link that could not load now tries again by itself

- **Why:** if the first read of a client's posts failed (a bad moment of internet), the page showed an error and stayed there, even after the connection came back.
- On a computer it now tries again when the connection returns, and after 5, 15, 30 and 60 seconds. "Try again" stays. The message no longer carries a long dash.
- Guards: `test/client-computer-pages-browser.js`. Undo: revert the merge.
