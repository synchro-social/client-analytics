# The first video starts sooner

- **Why:** the owner asked for faster videos on the client's review page. Measured on the live site on 24 December with the test client:
  1.0 to 2.7 s pass between the page asking for a video and its first frame. Most of that is our server, not the video file.
- **The cause:** every server that opens a video first asked Adobe for a new access token, and only one such request may run at a time, so
  people waited in line. 22 to 23 December: 713 requests in a day, one in three over 2 seconds. Kasper's review, the video window and the
  comments go through the same step, so they gain too.
- **What changed:**
  - `frameio-token` remembers the access token (good for an hour) and hands it out again until 20 minutes are left, only to a caller that
    says so (`x-broker-reuse: 1`). Scripts and long jobs still get a new one. A token Frame.io refused is never asked for again.
  - `frameio-view` reads the client's card in two steps instead of four, with the same checks and the same refusals in the same order;
    fetches the token meanwhile; remembers for ten minutes which Frame.io accounts we have; and asks for a share and its list together.
  - The page opens the connection to Frame.io's video address while our server is still looking.
- **The migration** `2026-12-24-frameio-saved-access-token.sql` adds two columns. The functions work without it, only without the saved token.
- **Undo:** revert the merge. The columns may stay.
- Guards: `test/frameio-token-source.js`, `test/frameio-view-source.js`.
