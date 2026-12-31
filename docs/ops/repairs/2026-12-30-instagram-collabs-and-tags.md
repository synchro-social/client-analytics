# Collabs and Tag people on an Instagram post

- **Why:** an account manager asked for it, and the owner said yes (30 Dec 2026).
- Two optional boxes on the Post page's Instagram side, behind `post_people_v1` (the owner first). Post for Me takes them as
  `collaborators` (usernames, in Instagram's settings) and `tags` (on the first media item, with a place on a picture and none on a
  video). A post with both boxes empty is sent exactly as before.
- **One wrong or private name makes Instagram refuse the whole post, at the hour it goes out** ("Invalid user id"). So the names are
  looked up when the button is pressed, before the upload (`check_people` in instagram-upload, one ScrapeCreators call per name). A
  clear "no such account" or "private" stops the press and names the account. No answer from the look-up never holds a post back.
- Instagram calls that refusal an "OAuthException", which read here as "this Instagram is signed out" and would have stopped the
  client's next posts. It is now told apart, and the failed post says what to fix.
- Limits, read 30 Dec 2026: 3 collabs on Meta's publishing page (another Meta page says 5; the lower one is used), 20 tags, no
  collabs on a trial reel.
- **Known and left:** nobody has made a real post with these yet, so the first one is watched. An account can also refuse tags or
  invites in its own settings, which no look-up can see: that post then shows as failed, with the reason. "Try again" on a failed post does not
  fill the two boxes in again; the queue shows the names. Tags on a carousel go on the first item only.
- **31 Dec 2026, a pasted post link became a username** (found by a test before the team had it): `instagram.com/reel/...` turned into
  "@reel", which could have tagged a stranger. Instagram's own page addresses (reel, reels, p, tv, stories, explore, share, direct,
  accounts) are now refused on the page and in the function, and a link to another site is refused whole.
- Guards: `test/instagram-people.js`, `test/instagram-people-browser.js`. Undo: set the switch to `{"staff": []}`, or revert the merge.
