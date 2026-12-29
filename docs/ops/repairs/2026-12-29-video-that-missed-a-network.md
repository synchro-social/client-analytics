# A video that went out while one of the client's networks was left out

- **Why:** one client's videos were scheduled for TikTok and never for LinkedIn, eleven in a row, and nobody saw it. A card says Posted
  without looking at each network. The owner agreed to two warnings (29 Dec): while scheduling, and on Today if it was still missed.
- **Post page:** the post in the list, and the last video beside the button, say "LinkedIn isn't scheduled for this video". **Add LinkedIn** opens
  that side with the card, the day and the hour filled in; **Skip** keeps that it was on purpose (or posted by hand). Never a box in the way: a
  whole batch is made for one network first, and then for the next.
- **Today** (computer and phone): "Missed a platform", from twelve hours after the video went out until it is there, skipped, or two weeks old.
- **Who is told** (`_shared/missed-networks.mjs`): a network counts when its account is connected and the client's videos do go there through
  SyncView: at least three in 45 days, and one in three since the first. So an account nobody uses, and an Instagram that is mostly posted on
  the phone, say nothing. Trial reels and photo posts are left out; one post to Instagram and Facebook counts for both; a failed try stays under
  "Didn't go out". Posts are one video when they share a card or their words.
- Nothing from before 30 Dec is brought up. The rule was replayed over November and December first.
- **Known and left:** a video posted by hand cannot be seen here, so it is told until somebody presses Skip. A client who stops using a network
  is told until those videos fall under one in three.
- Guards: `test/missed-networks.js`, `test/missed-networks-browser.js`. No database change: a skip is kept in the post's own options. Undo: revert the merge.
