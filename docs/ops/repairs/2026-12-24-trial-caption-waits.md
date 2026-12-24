# Trial reels: turning them on sent an unread caption to the client

2026-12-24 UTC. Found by the click-everything tester (test client, 2 of 2). Owner's decision, 23 Dec: the caption waits for the account manager's approval first.

- **Seen:** a card with its video Approved and its caption at For SMM Approval. Trial reels is turned on, and a second later the caption reads Client Approval.
- **Cause (`trial-reels` v2.mjs `decideRules`):** Version A starts with the card's own statuses (`startParts`), which is right. The first read after that decides the card's rules, and read the VIDEO's status as "the whole card was sent on": it stamped the account manager's OK on all three parts and took Kasper off their route. The card's caption then followed its version (OPEN_REPAIRS 787). The thumbnail's part was stamped the same way; its work item stood still, so only the version showed it.
- **Fix:** a version that already has its parts keeps them. For versions made before the trial was on (they have none yet), the video's status speaks for the video only: a caption or thumbnail the card still has before the account manager's OK gets no stamp.
- **Not changed:** a person who sets a version, or all of them, to Client Approval still sends its caption along; that is their press. A Posted caption is left alone since PR 148 (`mayLeave`); now checked for this path too.
- **Captions a client can already see:** none moves (2 today, both on trials whose rules are already decided). A card's rules are decided once, so a trial from before keeps its stamps, and its caption stays with the client until they answer. A trial turned on while the caption is already with the client leaves it there too (p7t, p7u).
- **On real clients:** the history since 7 Dec shows no unread caption sent out this way. The 8 the tester counted were each a person's own press on the versions.
- **Proof:** `test/trial-v2-logic.js` (4 of 6 new checks fail on main) and `test/trial-reels-function-deno.ts`, card p7r (the real function: fails on main with Client Approval).
- **Way back:** revert the PR; the function deploys itself. No migration, no switch.
