# 30 Dec 2026: trials can have no thumbnail, and a Trial only card can ask the client

**Why.** An account manager reported two things. A trial with no thumbnail kept a thumbnail status nobody could clear, because
the versions' menu had no N/A. And picking the client's approval on a Trial only card did nothing: the pick was put back or
skipped, so videos the client had never seen looked sent and were not on their Review list (eight cards of one active client).
Sidney decided the client is skipped by default and asked when the account manager says so.

**What changed.**
- **N/A on the thumbnail.** The card's own `graphic_status` is the one place that says it, as on an ordinary card.
  `v2.mjs skipUnusedThumbnail` reads it: the thumbnail then counts as approved for every rule, on the card's version and on
  each version that shows its thumbnail. A write to the version saves the part with the mark `na` (nobody
  approved it), so once the card leaves N/A the part reads In Progress and is never pushed to Approved. Pages get `unused: ['thumbnail']` and show N/A.
  A version with a thumbnail of its own keeps its own approval. N/A stays until somebody picks another word, also when a picture is
  added later, as on an ordinary card.
- **Asked by hand.** Picking the client's approval on a Trial only card marks that part `client_asked` in
  `studio_trial_versions.parts`. `skipClientStep` and `feedPatchV2` leave a marked part on the client's route, also after a new
  cut. Approved or N/A takes the mark away. It works from a version's menu, from Set all, and from the card's own pill on a card with one
  version. Pages get `asked: [parts]`; `svTrialSkipsClient` (189) is the one question the client's pages ask.

**Known and left.** The mark is not removed when somebody moves the part back to an earlier reviewer: the client is still asked
at the end, as they were promised. No rule forces an account manager to ask the client about a new video; it is guidance.

**Guards.** `test/trial-v2-logic.js`, `test/trial-reels-function-deno.ts` (5b, and p7a2 for the card's own pill),
`test/trial-one-menu-browser.js` (the menus), `test/client-trial-answers-browser.js` ("asked by hand", 1440 and 390).

**Undo.** Revert the merge. A leftover `client_asked` mark is ignored by the older code, and a card at N/A stays an ordinary N/A.
