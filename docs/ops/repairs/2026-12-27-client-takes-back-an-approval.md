# A client can take back their own approval for ten minutes (server side only)

- **Why:** a client's wrong tap on Approve could not be undone: their link may only answer "approved" or "tweak". The owner said yes to a ten minute undo on 27 Dec 2026.
- Video and thumbnail: `production-write` lets a client's link put its own approval back to `client_approval` when the newest entry in the item's history is that approval, ten minutes old at most by the server's clock. A note, or the same approval sent twice, does not close it. Any other change does.
- Caption and title: `calendar-upsert` does the same for a request that says `take_back: "caption"` or `"title"`. The request may hold only the undo, and it is written only if the part is still Approved at that moment.
- Refused with 409 `take_back_refused` and a reason once the post is scheduled, posted or archived, once the team touched the part, for samples, and for an approval the team made.
- No page uses it yet. The new phone version will. Saves that do not ask for it go exactly as before. No database step.
- After taking back a video or thumbnail the page clears `client_<part>_approved_at` with its ordinary calendar save, as every status change does today.
- **Known and left:** nobody is told of an approval, so nobody is told when it is taken back.
- Guards: `test/client-take-back.js`. Undo: revert the merge.
