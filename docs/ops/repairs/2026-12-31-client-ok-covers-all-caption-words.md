# A client's caption approval did not check the call to action or second caption

- **Why:** found on the practice copy. The caption's part also shows the call to action and the second caption. If
  the team changed either while a client was reading, Approve saved with the old words still on screen.
- The check before a client's approval now reads both, shows the new words and asks for one more press. An approval
  still waiting for internet is compared with both too.
- Guards: `test/phone-client-review-browser.js` (both fields, and the waiting case). Undo: revert the merge.
