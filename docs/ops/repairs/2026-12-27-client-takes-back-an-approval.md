# A client can take back their own approval for ten minutes (server side only)

- **Why:** a client's wrong tap on Approve could not be undone: their link may only answer "approved" or "tweak". The owner said yes to a ten minute undo on 27 Dec 2026.
- Video and thumbnail: `production-write` lets a client's link put its own approval back to `client_approval` when the newest entry in the item's history is that approval, ten minutes old at most by the server's clock. A note, or the same approval sent twice, does not close it. Any other change does.
- Caption and title have no work item, so `calendar-card-write` does it, for a request that says `take_back: "caption"` or `"title"`. That is the one thing a client's link may do there: the request can hold only the undo, and the database writes it only onto the card it was judged on. Who approved, and when, comes from the card's own history (`calendar_post_events`), and the card's own status is worked out on the server. Everything else a client sends there is still refused, and `calendar-upsert` (frozen, its live copy differs from this repository) is not touched.
- Refused with 409 `take_back_refused` and a reason once the post is scheduled, posted or archived, once the team touched the part, for samples of the old Samples page, and for an approval the team made.
- No page uses it yet. The new phone version will. Every other save goes exactly as before. No database step.
- After taking back a video or thumbnail the page clears `client_<part>_approved_at` with its ordinary calendar save, as every status change does today.
- **Known and left:** for a video or thumbnail the card is read just before the write, not inside it: a team save that plans only another part in that same instant is not seen. The part itself is checked inside the write.
- Nobody is told of an approval, so nobody is told when it is taken back.
- Guards: `test/client-take-back.js`. Undo: revert the merge.
