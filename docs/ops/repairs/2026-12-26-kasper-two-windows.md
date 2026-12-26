# Kasper's review page open in two windows: typed words stay, sent words go, an approval never beats a change

- **Why:** the owner's testing round of 26 Dec 2026, second look at the review boards: two windows open, going fast, a bad line, refreshes.
- Words typed on a card in one window were taken out of the browser's store when the other window left the same card with an
  empty box, so a refresh lost them. Both windows open on the first card, so this is the ordinary case. A window now takes out
  only its own words (`draftMine` in `195-review-stage`). The same holds on the client link, which shares this code.
- Words sent from one window stayed in the other window's box, ready to be sent a second time. The other window now lets go of
  exactly those words; anything typed further stays.
- An approval of a video or thumbnail was sent without looking at the card for the first minute after the press. The list can be
  up to half a minute old while the reviewer works, so a part with a change asked in the other window (or taken back by the team)
  could go to the client. The status is now read just before the approval is sent (one small read, not waited for on screen); a
  part that has moved is not approved and the page says where it is. A status that cannot be read holds nothing up.
  In the 45 days before, the work log shows no real approval that did this.
- **Known and left:** two different texts typed on the same card in two windows: the last one typed is the one kept for after a
  refresh. A "NOT saved" note at the top of one window can be gone after a refresh when the other window saved its list in
  between; the words themselves are still in the card's box.
- Guards: `test/review-stage-kasper-press-kept-browser.js`, parts 20 and 21 (both fail without the fix). Undo: revert the merge.
