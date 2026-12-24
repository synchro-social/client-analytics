# The new phone interface, behind a switch that is off

- **Why:** the owner asked for a complete phone redesign ("simple, minimal, fast, never losing a save") and approved the look on 23 Dec 2026.
- What it is: its own layer (`#svp`) over the app on a phone. The app stays under it, mounted and out of sight, and keeps doing all reading and saving. `navTo` stays the only router. Parts: `002` the switch and the Back button, `02x-phone-*` the look, `400` to `480` the screens (one on-demand area named `phone`).
- **The switch:** off for everyone. One browser gets it with `?phone=new` (`?phone=old` goes back, `?phone=auto` forgets the choice). For named people or clients: a row `phone_ui_v1` in `syncview_runtime_flags`, `{ "staff": ["<member id or name>"], "clients": ["<slug>"] }` or `{ "all": true }`. No row means off. A computer never gets it.
- Hooks in the old parts: one line each, `window.svpTell?.('kind', data)`, where the Calendar draws, a save changes its line, notes, Today, Messages or the client list change. They do nothing while the switch is off. No save function was changed.
- Guards: `test/phone-new-browser.js` (off by itself, never on a computer, its saves, Back, a refused save, going back), `test/phone-new-css-scope.js` (its styles reach nothing else). Undo: take the row out, or revert the merge.
