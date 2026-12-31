# Post: empty files are refused, and a date alone is no longer midnight on TikTok

- **Why:** found in the owner's round of testing posting. A 0 byte file (a broken export) could be posted. On the TikTok
  side, picking only a date filled in 12:00 AM, so the post was scheduled for midnight without anyone choosing it.
- An empty file says so and is not attached, on every side. A video with no file type is taken by its name.
- TikTok's Hour stays blank until chosen, as Instagram's already did.
- Guards: `test/post-tab-browser.js`. Undo: revert the merge.
