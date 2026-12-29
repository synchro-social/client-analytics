# The Post page finds a card by its name, also one that is already Posted

- **Why:** the owner marks a card Posted, then remembers it still has to go out on TikTok. The card list of the Post page only had cards at
  Approved or Scheduled from today on, and no search, so that card could not be picked at all.
- The card list ("From Content Calendar", every network) has a search box on top. The list itself is as it was. What is typed is looked for in
  the names of all the client's cards that are Approved, Scheduled or Posted, whatever their day, newest first. A posted one says Posted.
- **Nothing about the card changes.** Sending it only moves parts that stand at Approved to Scheduled (`planScheduled`), and a Posted card has
  none, so its status, day and links stay. A day that is over is not put in the schedule. A network that already has a post made from this card
  still asks first ("Post this card again?"); one posted by hand is not known here, as before.
- The hover words of the Post tab say "Post to social media" (they named TikTok and Instagram only).
- The search box is an option of the house list (`opts.search` of `_svSelectHtml`, 100), so other long lists can use it.
- **Known and left:** when the extra post of a Posted card fails later, the Post page lists it under Failed, but Today and the card do not say
  so: both skip a card that is Posted (`failedCards`), because it used to mean "went out some other way".
- Guards: `test/post-from-card-browser.js` section 15, `test/card-upload.js`. No database or server change. Undo: revert the merge.
