# A post that failed could go unnoticed

- **Found 26 Dec:** a TikTok sent from a file on 21 Dec never went out. Post For Me took it and gave no result, by its webhook or when asked
  (last asked 26 Dec). The row stayed at "processing". Why it stopped inside Post For Me is not known: it gives no reason.
- **Who was told: nobody.** Only the Post page's own queue said "No result from Post For Me", to somebody who opened Failed. Three gaps:
  1. a post nobody answered for never counts as failed, so Today and the card did not say it;
  2. a post made from a file belongs to no card, and Today and the Calendar only knew cards. None of the nine posts that did not go out in the last 30 days
     had a card on record (posts remember their card since 23 Dec);
  3. Instagram's answer was only asked for when somebody opened the Post page, so an Instagram that failed was not known until then
     (answers came up to almost three days late).
- **The records, 30 days:** one post without an answer, this one. All 159 TikToks marked posted have their public link.
- **Now** (`_shared/posts-told.mjs`): three hours without an answer is told as not gone out, saying that it is not known and to look at the
  account first. Today's "Didn't go out" also lists posts made from a file, with "See it" (the Post page, that network, Failed) and "Done"
  (`post_seen` of `instagram-upload`, kept on the post, so it is off everybody's Today). A row ends by itself when the same words went out
  there later, or after five days. Today asks for the posts that are due, at most five a queue and each every ten minutes.
- An Instagram post without an answer stands under Failed on the Post page too, not under Upcoming.
- **Nothing old comes back:** only posts due from 27 Dec 00:00 UTC on (`TOLD_FROM`).
- The row in the table is never changed by this rule, so a late answer still settles it.
- **Not done:** no Slack message; failed posts have never been told there.
- Guards: `test/posts-told.js`, `test/posts-told-browser.js`, `test/today-render.js`. No database change. Undo: revert the merge.
