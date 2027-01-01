# Cancelling an Instagram, Facebook, YouTube or LinkedIn post twice said it was still going out

- **Why:** found in phone testing of the team's pages. A second tap, a teammate's cancel, or a lost answer left the same post to be cancelled again; the server answered "Only a scheduled post can be cancelled" and the app said the post "is still set to go out".
- The server now answers ok for a post that is cancelled already, as the TikTok cancel does.
- On the new phone interface, "Cancel the post" and "Skip" of a missed platform on Today now say that they are saving.
- Guards: `test/instagram-upload-source.js`, `test/phone-team-pages-browser.js`. Undo: revert the merge.
