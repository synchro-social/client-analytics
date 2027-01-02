# The upload link no longer takes an untouched form

- **Why:** found in the owner's round of testing submitting. On the public upload link, pressing "Create deliverables" with a
  client picked and nothing else filled made a dozen empty videos and thumbnails on the team's lists and said "Upload received".
  The team's own Submit page already asks first.
- The link now says there is nothing to send yet and asks for a link or a note. A folder link or a note alone is enough.
- Guards: `test/upload-link-client-search-browser.js`. Undo: revert the merge.
