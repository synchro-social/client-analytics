# Escape closes the client credentials window on the Calendar

- **Why:** found in a full test of the content calendar. The window stayed open on Escape; only the cross and a click beside it closed it.
- It now follows the one rule for pop-ups (041). With the add or history box on top, or a question open, Escape leaves the list where it is.
- Guards: `test/credentials-modal-client-switch-browser.js`. Undo: revert the merge.
