# The Calendar menu only offers what the signed-in role may do

- **Why:** found in a full test of the content calendar. Editors and designers were offered "Client credentials" and "Share with client"; both refused when pressed.
- The menu rows marked `hidden` now stay hidden, and the client link row is marked for admins and account managers only, as on phones.
- Guards: `test/calendar-menu-roles-browser.js`. Undo: revert the merge.
