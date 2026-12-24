# A quick approval could be lost while the line was down, and waiting words could go out under another person's name

2026-12-24 UTC. Both found by reading the code during the phone work, then reproduced on a stand-in page before anything was changed.

- **Seen (1), client link:** the line is down, a client approves the caption and then another part of the same post. The page says "Approved", but the caption's approval never arrives. 12 of 12 tries, in every order where the caption came before another part. With the line up, nothing was lost.
- **Cause:** a card had one failure mark (`_saveError`) for all its parts. The next save takes it off as it starts, before the first press has asked how its own save went, so that press read as saved and left the queue.
- **Fix:** a failed save is also written down per field (`_calNoteFailed`), and only a save of that field takes it off (`_calForgetFailed`). Each press asks about its own fields: `_calSaveFailure(post, keys)`. The same holds for a change request, a review comment and "Approve all".
- **Seen (2), staff calendar:** a caption and a status wait for the connection, that person signs out, somebody else signs in on the same page, and the connection comes back. Both went out by themselves under the second person's sign-in. With nobody signed in, a caption could go out with no name, and a status still on its way at sign-out was forgotten.
- **Fix:** what waits keeps who made it (`by`). The automatic resend skips it for anybody else, and sends it when that person signs in again on that page (`_calUnsentSignedIn`, called by both sign-in paths). Somebody else can still press Retry on the card themselves.
- **Known and left:** a caption save already past its checks at the moment of signing out can still land without a name. What waits is kept as before: words in this browser, a status on the open page. The Samples page has the same single failure mark (280) but no client queue behind it; not tested.
- **Guards:** `test/review-client-never-lost-browser.js` part `drop`; `docs/syncview-design/tests/cal-offline-resend-browser.js` part 4. Both fail on the code before this. The requests a client link sends were compared with the recorded ones: unchanged.
- **Undo:** revert the merge. No migration, no switch.
