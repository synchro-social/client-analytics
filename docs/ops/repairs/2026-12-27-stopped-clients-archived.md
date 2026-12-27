# Six stopped clients archived

- **Why:** nine clients were marked not active on 24 Nov, but their profile was still open, so their old open work counted on Today for an admin who sees every client. The owner said yes to archiving them on 27 Dec 2026.
- Archived with the usual function, `client_profile_archive`, recorded in `client_profile_edits` (request id `archive-stopped-2026-12-27`). No calendar card, work item or CRM person was touched, and none of the six had a post waiting to go out.
- Checked on the real site after: the calendar of two of them still opens with its cards, and they are gone from the list Today counts from.
- **Known and left:** three stay open. One has a sales call booked, one is still being decided by the owner and the strategist, and one is not in the starter list in `070-core-client-names.js.part`: once archived, the staff calendar would answer "a client this tab does not know yet".
- Undo, for one client: `client_profile_service_write` with the client's id and display name and no changes brings the profile back, active again and back on the four save lists. That is a little more than before: they were already marked not active.
