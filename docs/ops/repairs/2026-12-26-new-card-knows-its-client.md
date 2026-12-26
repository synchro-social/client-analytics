# A card just made keeps its two SyncLinear buttons

- **Why:** found while testing the whole calendar on the live site, 26 Dec 2026. After opening Notes on a post made a few minutes before, its Video and Thumbnail buttons (the way to SyncLinear) went away, also after a refresh, until somebody else changed the card.
- **Cause:** the browser that made the card kept its own copy without the card's client, and that copy wins when the server's is not newer. Opening Notes checks that the work belongs to the card's client; with no client that said no. Notes then also read the card's own list instead of the shared thread, so an answer from SyncLinear could be missing there. Nothing was lost: the notes themselves reached the thread.
- **What changed:** Create Post puts the client on the card (fragment 200), and a load gives it to cards already saved without one (fragment 150).
- Guards: `test/create-post-names-kept-browser.js` (C4). Undo: revert the merge.
