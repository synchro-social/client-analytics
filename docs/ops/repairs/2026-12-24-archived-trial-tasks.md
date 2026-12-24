# Trial reels: an archived card's tasks came back out of Backlog, and a restored one's went to In Progress

2026-12-24 UTC. Found on the test client by a tester who archived and restored cards with a trial on.

- **Seen (1):** a card whose trial has one version, archived before 23 Dec 23:14 UTC and restored after it, came back at Kasper Approval. 35 seconds later its video and thumbnail tasks were at In Progress.
- **Seen (2), worse:** a trial card archived after 23:14 had its tasks back at Tweaks Needed and Approved 32 seconds later, so they stood in the team's lists for a card that is gone.
- **Cause:** `trial-reels` keeps a card's tasks at the word its versions say, and never asked whether the card is archived. (1) An older page parks the tasks in Backlog as status moves; the function read that as a person's move to In Progress and wrote it into the only version, which then won after the restore. (2) Since migration 20261224040000 the database parks them on lines the function does not judge, on purpose, so it saw a task out of place and pushed it back.
- **Fix:** an archived card is left alone (`reconcileOnce`, `settleAfterEnd`), also when it is archived between the read of the card and of its tasks. A move to Backlog from the Calendar, and the move back out of it, are never read as a decision about a version (`route.mjs` `withoutParking`). The Calendar's own status menu has no Backlog: all 593 such moves since 15 Oct were archives.
- **On real clients:** none hit. No real client has an archived card on the current trial rules, and the one real trial card ever restored was not touched. On the test client, versions that took In Progress from an archive before this keep it until somebody sets them.
- **Proof:** `test/trial-reels-function-deno.ts` cards p7v to p7y (the real function: 4 checks fail without the fix), p7z (a person's own move still stands), and 5 checks in `test/trial-route-logic.js`.
- **Way back:** revert the PR; the function deploys itself. No migration, no switch.
