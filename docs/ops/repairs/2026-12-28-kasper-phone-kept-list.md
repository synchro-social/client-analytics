# Kasper's review on a phone no longer opens on a post that is not waiting

- **Why:** found on 28 Dec 2026 on the live site, at phone size. Coming to Kasper's review, it opened by itself on the list kept from the last visit, before the fresh one was read. That list can hold posts answered since, and trial cards this opening cannot yet tell from plain ones, so the first screen could say "This post is not waiting for you any more".
- The first post now opens once this page has read the list itself, trial versions included. Grey blocks stand meanwhile. With no internet, or when the read fails, the kept list is used as before.
- **Known and left:** opening takes as long as that read, a second or two.
- Guards: `test/phone-client-review-browser.js` (the "kept list" part). Undo: revert the merge.
