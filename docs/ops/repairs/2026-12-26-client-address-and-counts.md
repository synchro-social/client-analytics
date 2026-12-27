# Clients: an address per profile, the list under its button, one count; Onboarding says its title once

- **Why:** four choices from the owner's testing round of 26 Dec 2026, shown with pictures; the owner said yes the same evening.
- **A client's profile has its own address** (`/kasper/clients/<client>`): a refresh keeps it open, it can be sent as a link, Back goes to the client before. An address nobody has shows the landing. Typed changes are kept as before.
- **"All clients" opens under its own button,** inside the page.
- **Clients and Post count today's clients** (the clients table: active, and not a test client). The ones who left stay in the list, last, under "Not current", and can still be searched and picked in Post, because a last post may still have to go out. If that table cannot be read, everyone counts, as before.
- **`/onboarding` says "Onboarding" once** on a computer. The phone is unchanged.
- Guard: `test/clients-address-and-counts-browser.js`. Undo: revert the merge.
