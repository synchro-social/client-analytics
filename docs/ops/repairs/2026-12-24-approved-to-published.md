# One press is one post, and a cancelled post gives its card back

- **Why:** the owner asked for a post to be walked through every step from approved to published, on a private copy with a stand-in for
  Post For Me (the service that posts for us). Each fault below was made to happen there first, and the same steps were repeated after the fix.
- **Posted twice.** When Post For Me took a post but its answer got lost (a timeout, a 502), the post was marked Failed, and Retry in the
  TikTok queue sent a second one. Instagram could do the same when the check for an earlier attempt got no answer either. Now an unclear
  answer is followed by a question (every post carries our own id, and Post For Me lists posts by it). Retry asks too, and when nobody
  answers it sends nothing and says so. Rules in `_shared/pfm-once.mjs`.
- **"Didn't go out" on a post that went out.** Same cause. Such a row is now looked up again whenever a queue or a calendar is read, for three
  days, and heals by itself. One that Post For Me never got says so after 15 minutes, and can be sent again.
- **Instagram sent a second time by "Facebook didn't go out, Try again".** The server now refuses a card on a network where it already went
  out or is on its way (409 `card_already_out`), whatever page or person asks. The page shows when that was, and offers only the networks that
  are left, or "Post it again".
- **A cancelled post ended as Posted.** Posting moves the card's parts to Scheduled; cancelling left them there, and the evening job called the
  card Posted when its day ended. The post now remembers which parts it moved (`card_moved`), and a cancel puts those, and only those, back to
  Approved with their work items (`card_unscheduled`). If that could not be done, the evening job still leaves the card alone.
- **A TikTok whose result never arrived** kept its card at Scheduled until somebody opened the Post page. The calendar and the evening job now
  ask for it themselves (`_shared/tiktok-settle.mjs`, now the one place this is written).
- Messages name the networks the post was for. They said "Instagram" on the YouTube and LinkedIn sides too.
- **Known and left:** a post made without a card has nothing to compare with, so pressing twice with the same file is still two posts once the
  first is accepted, as before. A trial reel does not count as the card's post. A post that is changed on the card after it was scheduled still
  goes out as it was: that is a choice for the owner.
- Guards: `test/post-once.js` (the functions), `test/post-from-card-browser.js` section 13 (the page), `test/card-upload.js`,
  `test/tiktok-upload-source.js`. No database change. Undo: revert the merge.
