# A refused answer on a phone shows its reason (client Review)

Found on the live site right after #233, with the test client.

- **What was wrong:** #233 put Ask for a change and Approve in a bar that is in reach from anywhere on the page. The reason a save was refused ("Not saved. ...", with Try again) stands under the steps, at the top. A client far down the page pressed Approve and saw nothing change.
- **Fix:** after a refusal the page goes up to the reason (`_rsRefusedTop`, 195), at 767 px and narrower, client link only, and never while words are being typed.
- **Test:** `test/client-phone-review-bar-browser.js`, part `refused`. The approval check fails without the fix.
- **Undo:** revert the merge.
