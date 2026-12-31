# Two changes made while offline: only the later one was saved

- **Why:** found on the practice copy by trying a status and then a date with the connection down. A status, date,
  order or link change that does not save is put back on the card and kept for Retry. The next one that failed
  replaced what the first had kept, so only the later change was sent when the connection returned (or on Retry),
  and the red line cleared.
- The kept changes are now added together for the same person; where both chose the same thing the later one wins,
  and the overall status is worked out from both.
- Guards: `test/calendar-two-offline-changes-browser.js` (25 checks). Undo: revert the merge.
- A kept change older than 6 hours is not brought back. A change the server refused is marked, and the automatic
  resend leaves such a card to Retry. While it is refused again, a waiting date stays said on the card; choosing
  another status and pressing Retry sends it.
