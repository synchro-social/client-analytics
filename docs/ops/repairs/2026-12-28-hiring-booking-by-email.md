# Interview bookings find their application by email

- **Why:** the owner asked for the hiring flow to be checked. No website application could ever be marked "Interview booked": the booking was matched on the booking tool's contact id, which a website application does not have, and only after an invite sent from SyncView.
- New database function `hiring_record_interview_booking_v2` matches on contact id or email within the same role. `hiring-automation` uses it when the caller sends `applicantEmail`; without it nothing changes. A rejected or withdrawn applicant is reported, not flipped.
- The booking automation is changed to send the email and to message the person running hiring on every interview booking.
- **Known and left:** someone who books with a different email still needs a manual look. A cancelled or moved interview is not followed.
- Guards: `test/hiring-booking-by-email-postgres.js`, `test/hiring-automation-contract.js`. Undo: revert the merge, then run the `.ROLLBACK.sql`.
