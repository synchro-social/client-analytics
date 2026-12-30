# A client with several versions of a trial answers each part of each one by itself, also on a phone

- **Why:** the owner asked for a walk through the real site after `2026-12-30-trial-thumbnail-na-and-ask-client`. Since that change an account
  manager can send several versions of a Trial only card to the client, which clients had not met before. Three faults came up.
- **A caption approved unseen.** On the video step "Approve Version B" also approved that version's caption. For the client that press is now
  the video alone (`svTrialReviewVideoAlone`, 194) and says so ("Approve Version B's video") while something else of it waits; the caption comes
  next. The team's one Approve still covers the whole version, and "Approve all" still approves everything.
- **A version's own caption read as Version A's.** The client's read carries no version's own fields, so the page could not tell. `readShapeV2`
  now names them for the client: `own: [parts]`. A page that gets no `own` works as before.
- **Answers lost on the new phone interface.** It showed the card's own video only, and with several versions waiting an answer was saved on the
  card alone and put back later. It now asks about one version at a time, the card's own first, with "Version B" under the name
  (`svTrialClientTurn`, 194 client; 470 shows it; 455 starts afresh on the next one).
- **A change offered on a thumbnail the post does not have.** Left out of the choice when the version says `unused`.
- **Known and left:** on the new phone interface the client cannot rewrite the caption of a version that is not on the card, and has no "Not this one".
- Guards: `test/client-trial-answers-browser.js` ("several versions", 1440, 390 and the new phone interface), `test/trial-v2-logic.js`. Undo: revert the merge.
