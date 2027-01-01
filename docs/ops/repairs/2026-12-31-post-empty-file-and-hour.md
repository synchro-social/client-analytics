# Post: empty files are refused

- **Why:** found in the owner's round of testing posting. A 0 byte file (a broken export) could be posted.
- An empty file says so and is not attached, on every side. A video with no file type is taken by its name.
- Guards: `test/post-tab-browser.js`. Undo: revert the merge.
