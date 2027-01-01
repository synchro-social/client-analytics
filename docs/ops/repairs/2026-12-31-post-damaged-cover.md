# Post: a damaged image is no longer taken as an Instagram cover

- **Why:** found in the owner's round of testing posting. A file with an image type but nothing readable inside was
  attached and uploaded as the cover, which Instagram refuses only when the post goes out.
- It now says the image could not be read. Guards: `test/instagram-cover-browser.js`. Undo: revert the merge.
