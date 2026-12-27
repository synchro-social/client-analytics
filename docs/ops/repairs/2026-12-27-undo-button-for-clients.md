# A client's Undo button on the phone

2026-12-27. Status: built behind the switch `phone_ui_v1` (nobody has it yet). The server part is live since PR 307.

- **Now:** after an approval the message has "Undo", and for ten minutes it stands beside the word "Approved" on the part itself. The part then waits for the client again.
- **Where:** `src/index/465-phone-undo.js.part` (when it is offered, the one request, the card afterwards) and small hooks in 470. A video or thumbnail goes through `production-write`, a caption or title through `calendar-card-write` with `take_back`.
- **Careful on purpose:** the screen changes only after the server's yes. Nothing is kept to be sent later, since a late undo would land on a post that has moved on. A refusal says "Too late to undo. Ask for a change instead".
- **Tried on the live server** with the test client, 27 Dec 19:02 UTC: a video and a caption taken back, the same request sent twice (one undo), a second new one refused, extra words in the request refused.
- **Trials** are left out: their approval belongs to a version, not to the part.
- **Test:** `test/phone-client-undo-browser.js`.
