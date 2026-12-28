# The new phone interface, behind a switch that is off

- **Why:** the owner asked for a complete phone redesign ("simple, minimal, fast, never losing a save") and approved the look on 23 Dec 2026.
- What it is: its own layer (`#svp`) over the app on a phone. The app stays under it, mounted and out of sight, and keeps doing all reading and saving. `navTo` stays the only router. Parts: `002` the switch and the Back button, `02x-phone-*` the look, `400` to `480` the screens (one on-demand area named `phone`).
- **The switch:** off for everyone when it was merged; on for the team and every client since 28 Dec 2026 (`2026-12-28-new-phone-interface-first-days.md`). One browser gets it with `?phone=new` (`?phone=old` goes back, `?phone=auto` forgets the choice). For named people or clients: a row `phone_ui_v1` in `syncview_runtime_flags`, `{ "staff": ["<member id or name>"], "clients": ["<slug>"] }` or `{ "all": true }`. No row means off. A computer never gets it.
- Hooks in the old parts: mostly one line each, `window.svpTell?.('kind', data)`, where the Calendar draws, a save changes its line, notes, Today, Messages or the client list change. They do nothing while the switch is off.
- **Changes on the saving or sending path** (each acts only with the switch on; the full list with lines is in the owner's project notes): `150` (own unsaved changes in the kept copy are not taken for the server's), `160` and `130` (Undo of a day or a colour also takes back what is not saved yet), `170` (`_calSendAgain`, `_calConflictGate`, `_calTextDraftView`, `_calRetryNetworkFailedSaves`), `180` (`_calArchiveSelected`, planned posts), `185`, `190` (an answer sent from the review), `198` (undo of several posts; when the "cancel the scheduled post" question comes), `290` (a note waiting on a sample) and `326` (`_msgSendAway`). The parts `413`, `415`, `426` and `432` keep what is not saved on the phone and send it again through the app's own save calls, after comparing with the server.
- Guards: `test/phone-new-browser.js` (off by itself, never on a computer, its saves, Back, a refused save, going back), `test/phone-new-css-scope.js` (its styles reach nothing else). Undo: take the row out, or revert the merge.
- **A change Kasper asks for right after approving the same part (2026-12-26).** When that approval landed late, his own change was
  refused as somebody else's. Today's page offers no change there, so only the new interface can do it, and only there it counts
  (305 `answered`, 306 `waits`). The other three saves found with it are on main (`2026-12-25-answers-behind-a-waiting-save.md`).
- **Joined with main and tested again (2026-12-27).** PR 301 to 305 came in: today's site keeps main's version everywhere. Two faults
  of the join, found by the tests and repaired: in Leads on a computer the line that the words are not saved yet was gone after a
  refresh (328), and Submit on the new phone put a form back that had already gone out (200, the tab's own copy stayed).
- **First opening on a slow phone.** (`index-split.js`, `005`, `188`, `440`, new interface only.) The review page's script is not
  fetched before a client's own buttons, Kasper's script comes with the others, and Today's four later reads start in the head.
  Measured with a processor four times slower and 1.6 Mbit: a client's buttons after 8.5 s instead of 9.7, Kasper's list 9.3 instead of 10,
  Today 9.3 instead of 9.7. `test/today-render.js` holds the early addresses.
- **Second round (2026-12-27).** On a client's review the arrow to the next post stood on the time bar of an opened video: it stands
  over it now. What a client wrote about a part they had already approved, and the button to ask, were gone after a refresh: they stay
  until the team moves that part (kept on that phone, two weeks at most). A post let go on a day that has passed says so.
- **A smaller page, for everyone.** (`index-split.js`, `squeezeStyles`.) The styles were served with their comments and indentation, a
  fifth of what the page weighs on the line (305 to 242 KB, and 71 to 61 KB for the new phone's first file). Only those are left
  out: Chromium reads the same 11,484 rules, in the same order and word for word, before and after. `"minify": false` brings them
  back. With it, and with everybody's first name read early on the new phone (097), Today's list stands after 8.5 s instead of 9.3.
- **Fourth round (2026-12-27).** On an editor's opened post, what did not save shared a line with the two days and was squeezed to a few
  pixels: it has a line of its own (027). A status that is not theirs to set says who can (480). In Workload a tweak or late work counts
  on today, so its row says "Work today" (080). A client's post opened from the calendar leads to the part that still waits before it
  offers a message (455). A refused undo of a caption or a title is in the failed-saves log like every other save (465).
- **Fifth round (2026-12-27).** A caption a client wrote and did not send is said on the part, and Approve asks which one first (470).
  Done on the team's caption page saves words that were not saved before a refresh too; the arrow back leaves them (415). A status a
  person may not set is said once and given up, it no longer asks for another try on every page (413).

27 Dec 2026, sixth round (nothing serious) and the tests of the normal site:

- The onboarding form for the phone was fetched in the background on every staff page (040), although only its switch may ask for it. `split-load-browser.js` found it; the form is now one of its areas.
- Today's site: a save waited one step before it asked the server what is on the post, also without the switch (170, `_calSampleWaits`). Leaving the calendar in that very moment put the words aside until its list was read again. It asks at once again. `month-window-same-as-sheet-browser.js` found it.
- The link of a trial's version has Done, and what is typed there or in a version's caption when the page is refreshed is kept, and the post says "not saved".
- A trial opened from Today goes to SyncLinear in the place of the Calendar, and both the phone's Back and the arrow on top are Today.
- After an approval of a version the client need not see, the message says Approved. A post that went out before its day says "Already posted" to a client.

27 Dec 2026, seventh round (nothing serious, the second in a row, so the test rounds end here):

- Repaired: a second version's link that was not saved is also said on a post with one version (430); "Video approved, Undo" names its post when the next one is on show already (470); an editor's trial in Today says "Changes on B", which fits (440).
- Known and left: on a line that is "on" but lets nothing through, a status can stay "Not saved" until it is tried again by hand (the card says so in red). An editor's Undo in the same quarter second as a manager's send to Kasper wins, and neither is told.
- Not tried by anyone: a real iPhone, real scheduling, and the real send of the onboarding form.

27 Dec 2026, the independent review:

- What follows a client's undo of a video or thumbnail (its approval mark and the card's status, 465 `svpUndoTidy`) reads the card first and sends that row's time along, so an approval or a planned post from another phone in between is never written over. Before, it went without a time and would have won.
- `phone-form-browser.js` compared the drafts that save themselves by the clock too, and was red now and then for it. The two safe copies of a sent form are compared strictly, and must both be there.
- `phone-new-browser.js` had grown past the 25 minutes a job may take. The checks run it in four parts side by side (`node test/phone-new-browser.js 2/4`), each on its own page; without a part it still runs whole. No check was taken out.
