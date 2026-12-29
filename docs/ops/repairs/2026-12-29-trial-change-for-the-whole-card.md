# One change for the whole trial card, in Kasper's review

- **Why:** Kasper gave the changes for two trial reels in a video message and asked the team to take the cards off his list. Only
  Version A's video was marked, so both cards kept waiting on him: a trial card stays on his list while any part of any version
  does. "All versions" (repairs/2026-12-28-trial-change-for-all-versions) covers one part at a time. The owner said yes to the
  picture of a "Whole card" choice.
- The change box offers **Whole card** beside All versions. One press asks the change on every part of every live version, with
  the same words, each where it belongs (a shared thumbnail once, on the version it follows). What he approved stays approved,
  and the box says so. The part buttons are gone while it is picked.
- It is the same machinery as All versions: one entry per part in his browser, one `answer` request per version and part, each
  with its own id. No server change.
- The words are saved once on the video's work item and once on the thumbnail's, as "Whole card: ...", not once per version and
  part, because each note is also a Slack message for the team. Each version's own change carries them too. The Notes view shows
  such a note under every version, and his page shows the two as one message.
- **Known and left:** deleting that note does not take the changes back (a note under one version's name does). The SMM's and the
  client's review do not offer the choice; the SMM has "Set all versions to..." on the calendar card.
- Guards: `test/trial-kasper-answers-browser.js`, case 21. No migration. Undo: revert the merge.
