# "Nobody yet" bars are filled again

- **Why:** the owner did not like the outline that a status bar got while nobody had the part (added 24 December, see
  `2026-12-24-who-has-it.md`). On 25 December the owner picked, from pictures, bars filled as always with the words "Nobody yet".
- **What it does:** a "Nobody yet" bar has the full colour of its status: yellow for In Progress and also for To do, orange for Tweaks
  Needed. A To do that somebody has stays paler, as before. Words, height and what is stored do not change.
- **Undo:** revert the merge. Styling only.
- Guard: `test/who-has-it-browser.js` (W1).
