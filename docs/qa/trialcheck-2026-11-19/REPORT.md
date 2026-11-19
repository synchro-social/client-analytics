# Trial version card audit, 19 Nov 2026 (phase 1: audit only)

Session Trialcheck, started by the SyncView supervisor on the owner's request. No code was changed.

The page was `main` at `88790e4`, built locally. The whole life of a trial card was walked in real
headless Chromium and WebKit, at desktop (1440 wide) and phone (390 wide) width.

## Read this first: what the walk ran on

**Everything here ran offline, on fictional data.** The backend was answered from memory. The
`trial-reels` function was answered by its own rule files (`logic.mjs`, `v2.mjs`), the same way the
repo's trial suites do it, joined into one model so a card could be taken from switch on to switch off
(`scripts/lib.js`).

**The live backend was not used.** Signing in as real staff from this session was stopped by the
session's permission check, so nothing was read from or written to the test client, and there is
nothing to put back. What that leaves unchecked is listed at the end.

Each finding says how sure it is:

- **Seen and read in the code**: seen in the browser, and the cause was found in `src/index/` or the
  function. These do not depend on the mock.
- **Seen in the walk**: seen in the browser against the mocked backend; worth one look on the test
  client before fixing.

Severity: **broken** (does the wrong thing or loses work), **confusing** (works, but a non-technical
person would stumble), **cosmetic** (looks off).

Screenshots are in `shots/` (`ch` Chromium, `we` WebKit, then the width). The scripts that made them
are in `scripts/`; run one with `ENGINE=webkit W=390 node scripts/explore6.js`.

## What was walked, and what held up

| Surface | Done by hand | Result |
|---|---|---|
| Switch on | on a card with a link | Version A appears, tabs and + show, 1 write |
| Add a version by link | empty text, a YouTube link, Version A's own link, a good link | each refusal is one plain line under the field; the good link adds Version B |
| Add from a Frame.io folder | empty link, list, pick letters, add | works; see findings 6 and 7 |
| Tabs A / B / C | switch, type a caption and switch away, own thumbnail | caption and thumbnail save to that version only; see findings 1, 9, 10 |
| Part pills and menus | set one part Approved, the inherited ones, the gate's reason | work; the reason for a greyed Schedule is clear |
| Schedule, Start trial | from the strip's menu | work; see finding 4 |
| Pick the winner, Clear winner | menu, confirm, the swap | the swap runs in order, card takes the winner's link, caption and call to action, Clear puts Version A back; see findings 2, 3, 5 |
| Switch off | keeping Version A, keeping Version B, on a card with a winner | works; see finding 5 |
| Drop, bring back | from the Versions menu | work |
| Month and Week | dots, the hover grid, the phone preview | dots and grid work; see finding 12 |
| Production | list row, the video and thumbnail sub-issues' Trial block, New cut ready | work; see finding 14 |
| SMM's Review tab | each version, each step, approve, approve all | works; see findings 8 and 11 |
| Kasper's Review Session | open, approve one version | works |
| Client link | each version, approve, ask for a change, "Your team is updating Version C" | works on desktop and phone |
| Notes | opened on Version B | version switch and "Version B" topic are there |
| Staff not on the switch list | a normal card, a card already on | no switch shown; the trial card still works |

No page error and no sideways page scroll on any surface, in either engine, at either width. WebKit
matched Chromium everywhere it was compared.

## Findings

### Broken

**1. A call to action typed while Version B's tab is selected is saved to Version A. Broken.**
*Seen and read in the code.*
- Did: three versions, picked tab B, typed in the Call to action field, left the field.
- Saw: the card saved it as its own call to action (one card write, no trial write). Tab A then shows
  it, and so does tab C (`shots/14a-cta-typed-on-B-ch1440.png`, `shots/14b-cta-shows-on-A-ch1440.png`).
- Why it matters: the rule for this card is "what you type goes to the version on screen". The
  caption and the thumbnail follow it; the call to action does not, and nothing says so. A version
  has its own call to action in the data (the winner's is copied onto the card at the pick), but the
  card gives no way to set it. The "Alt caption" button on tab B is also the card's own.
- Cause: on another version's tab the card swaps only the caption box and the Thumbnail row
  (`189-trial-reels-card.js.part`, `_trlDress`; the CSS hides only `.cal-cap-wrap` and the thumbnail
  field).
- Fix: on another version's tab, show that version's call to action in the field and save it with
  `version_fields_set` (`cta`), as the caption does. Hide or relabel "Alt caption" there.

**2. After a reload, a card with a winner shows no "Version B won" line and no Clear winner. Broken.**
*Seen and read in the code.*
- Did: opened the Calendar on a card whose winner was already picked (a fresh page load).
- Saw: the card's own Posted pills and nothing else. The line "Trial · Version B won" and its Clear
  winner menu never appear, not after 8 seconds and not after the 30 second refresh
  (`shots/40b-winner-fresh-8s-ch1440.png`). Going to Month and back to Sheet makes them appear
  (`shots/40c-winner-after-view-switch-ch1440.png`).
- Why it matters: Clear winner is the only undo for a wrong pick. The person who picked sees it; the
  next person to open the page, or the same person after a refresh, does not.
- Cause: the card is drawn before the trial read lands. When it lands, `_trlRepaintStatus` only
  repaints the trial strip of a card without a winner; for a card with one it stops
  (`if (!has) return;`), so the winner line is never put in.
- Fix: in `_trlRepaintStatus`, when the card has a winner, redraw the status row (it includes
  `svTrialWinnerStripHtml`).

### Confusing

**3. On a card with a winner, the Video pencil says "Paste Version D's link" and opens the old versions list.**
*Seen and read in the code.*
- Did: on the won card, hovered and clicked the pencil in the Video row.
- Saw: the hint reads "Paste Version D's link", and the click opens the old list ("Version A",
  "Version B winner", "Thumbnail and caption: the card's own", "Version C") that was removed from the
  card on 18 Nov (`shots/41-winner-pencil-ch1440.png`).
- Why it matters: the card is finished; an offer to add Version D makes no sense, and the list is a
  screen nobody has been shown.
- Fix: with a winner, the pencil edits the card's own link (the winner's), with the normal hint
  (`_trlPencilWords`, `svTrialPencil`).

**4. Start trial starts at once, with no question and no way back.**
*Seen and read in the code.*
- Did: opened the strip's menu on a scheduled card and pressed Start trial.
- Saw: every version went On trial immediately (`shots/26-on-trial-ch1440.png`). Schedule, in the
  same menu one line above, asks first. Once running, the menu offers only "Pick the winner" and
  "End without a winner" (`shots/28-strip-trial-ch390.png`).
- Why it matters: a slip of the finger in a small menu starts the trial, and the only ways out end it.
- Fix: ask first, as Schedule does ("Start the trial now? Every version goes on trial."), in
  `svTrialStart`.

**5. A card with a winner can be switched off, and then cannot be switched back on.**
*Seen in the walk; the refusal is the function's own rule.*
- Did: on the won card, pressed the Trial reels switch, confirmed "Turn off", then pressed it again.
- Saw: off works ("The 3 versions are kept and come back if you turn it on again"). On again is
  refused: "Trial reels did not save. A winner is already picked." (`shots/46-winner-back-on-ch1440.png`).
  The switch still shows, so the card looks like it can be turned on.
- Why it matters: the first message promises the versions come back; they cannot. Clear winner is
  gone with them.
- Fix: on a card with a winner, hide the switch (or say "Clear the winner first"), and do not promise
  the versions come back.

**6. The folder import offers letters F and G, then refuses the whole import with a message that says G is fine.**
*Seen and read in the code.*
- Did: Add from a Frame.io folder, gave one video the letter G, pressed Add 3 versions.
- Saw: "The import did not save. Versions go from Video A to Video G." Nothing was added, the two
  good rows included (`shots/08b-import-picker-ch1440.png` shows the list).
- Why it matters: a v2 card stops at Version E. The picker offers F and G anyway, and the refusal
  repeats the wrong range, so the person cannot tell what to change.
- Fix: offer A to E on a v2 card (`_trlImpRender` uses `TRL_LETTERS`), and make the message say
  "A to E" there.

**7. The folder import preselects "B · replaces" for a file named like an existing version, and the button says "Add".**
*Seen in the walk.*
- Did: opened a folder holding "Hook B.mp4" on a card that already has Version B.
- Saw: the row starts on "B · replaces" and the button reads "Add 2 versions". Pressing it swaps
  Version B's video. It asks first only when B was already answered by someone.
- Why it matters: "Add" reads as harmless; one of the two is a replacement.
- Fix: word the button by what it does ("Add 1, replace 1"), or start a taken letter on Skip.

**8. On the SMM's Review tab, the Thumbnail and Caption steps do not say which version they show, and the version cannot be changed there.**
*Seen in the walk, in both engines and both widths.*
- Did: picked Version B on the Video step, went to step 2 (Thumbnail) and step 3 (Caption).
- Saw: the picture and "Approve thumbnail", with no version name on screen and no A / B / C switch
  (`shots/72-smm-B-thumb-ch1440.png`). Only a screen reader hears "Approve Version B's thumbnail". To
  see Version C's thumbnail you go back to Video, pick C, and come forward again.
- Why it matters: with three versions and three steps, a reviewer loses track of what they are
  approving.
- Fix: keep the version switch on every step, and name the version on the button ("Approve Version B's
  thumbnail").

**9. Giving a new version its first own caption or thumbnail says it "goes back to the SMM, then Kasper".**
*Seen in the walk.*
- Did: on Version B, still In Progress and never sent to anyone, typed a caption; later pasted a
  thumbnail link.
- Saw: both times a toast, "Version B goes back to the SMM, then Kasper"
  (`shots/13a-B-saved-ch1440.png`).
- Why it matters: nothing went anywhere; it reads as if a review was undone.
- Fix: show that toast only when the part had an approval to lose.

**10. Once a version has a caption, its Generate button is gone.**
*Seen and read in the code.*
- Did: on Version B's tab, with a caption saved, looked for Generate.
- Saw: none (`shots/13a-B-saved-ch1440.png`). It shows only while the box is empty. The card's own
  caption keeps its Generate and "Regenerate with a note".
- Why it matters: "Generate caption per version" works once; to try again you must first delete the
  text, and nothing says so. On the phone the button stays, so the two widths differ.
- Cause: the CSS hides it when the box is not empty (`.trl-cap-in:not(:placeholder-shown)`).
- Fix: keep a small regenerate control beside a filled version caption, as the card has.

**11. One Approve on the Video step approves the version's thumbnail and caption too.**
*Seen in the walk; the function's rule (an approve with no part takes every part that waits).*
- Did: SMM's Review tab, Version A, step 1 Video, pressed "Approve to Kasper".
- Saw: Version A's video, thumbnail and caption were all approved; steps 2 and 3 had not been opened
  (`shots/70-smm-board-A-ch1440.png`, then `shots/75-smm-A-approved-ch1440.png`). Kasper's and the
  client's buttons read "Approve Version A", which is clearer; the SMM's reads "Approve to Kasper"
  under a step named Video.
- Why it matters: steps 2 and 3 offer their own "Approve thumbnail" and "Approve caption", so step 1
  reads as the video only.
- Fix: decide which it is. Either step 1 approves the video only, or its button says "Approve all of
  Version A".

**12. On the phone, a trial card's Month and Week preview shows the card's hidden status and nothing about versions.**
*Seen in the walk.*
- Did: at 390 wide, tapped a four-version trial card in Month.
- Saw: "Video: In Progress, Thumbnail: In Progress, Caption: In Progress", "Open video", no word of
  a trial or of versions (`shots/63b-month-dots-tap-ch390.png`). On desktop, hovering the dots shows
  the grid of every version's parts (`shots/63-month-dots-hover-ch1440.png`).
- Why it matters: a trial card is meant to show no status of its own; these pills are the stored
  placement value, which can disagree with every version.
- Fix: in the phone preview of a trial card, show the same grid as the desktop hover.

**13. A pick that stops half way tells you to press buttons that are not there yet.**
*Seen and read in the code.*
- Did: picked the winner while the card's link save failed.
- Saw: "The winner was not finished. The card could not be changed (native_write_failed). Use Finish
  or Put back on the card." The card says "Version B is being made the card…" and its menu is empty
  (`shots/104-pick-half-ch1440.png`, `shots/105-pick-half-menu-ch1440.png`). Finish and Put back
  appear only once the attempt is two minutes old; until then every other action on the card is
  refused.
- Why it matters: the person is told to do something they cannot do, with a code in the sentence.
- Fix: when the page itself knows the step failed, offer Finish and Put back at once; drop the code
  from the sentence.

**14. Offline, and for about 40 rarer refusals, the message shows a raw code.**
*Seen and read in the code.*
- Did: pressed Schedule with the connection cut.
- Saw: "Schedule did not save. The server answered "Failed to fetch". Nothing was changed."
  (`shots/103-schedule-offline-ch1440.png`).
- Why it matters: 40 of the function's 94 refusal codes have no words in the page's table
  (`TRL_ERRORS`), for example `link_too_long`, `version_passed`, `value_changed`,
  `roster_actor_not_unique`, `card_unreadable`. Most are rare; "Failed to fetch" is not.
- Fix: one plain line for a lost connection ("No connection. Nothing was changed; try again."), and a
  generic plain line instead of quoting an unknown code.

### Cosmetic

**15. On the phone card, the part pills sit above the tabs that choose their version.**
*Seen in the walk.*
- Saw: "Trial · 3 versions", then Video / Thumbnail / Caption pills, then Notes, and only then the
  A B C tabs, above the Thumbnail and Video fields (`shots/11-tab-B-ch390.png`). The pills do not
  name the version, so on one screen you cannot tell whose status you are reading.
- Fix: put the tabs above the pills on the phone, or name the version in the strip
  ("Trial · Version B of 3").

**16. A bad thumbnail link closes the field and opens a pop-up; a bad video link says so under the field.**
*Seen in the walk.*
- Saw: typing a non-link as Version B's thumbnail gives a pop-up, "Version B's thumbnail did not
  save. Paste the thumbnail's https link.", and the typed text is gone. The video link field keeps the
  text and shows one line under it (`shots/05b-wrong-host-ch1440.png`).
- Fix: the same inline line for the thumbnail field.

**17. After adding Version B, the card stays on tab A.**
*Seen in the walk.*
- Saw: the new tab appears but is not selected (`shots/06-added-b-ch1440.png`), so the next thing
  typed (a caption, say) goes to Version A.
- Fix: select the version just added.

**18. In Production, Version A's link is listed twice.**
*Seen in the walk.*
- Saw: "Deliverable file · Open link" in Assets and "Version A · Open link" in the Trial block right
  under it, each with its own Edit (`shots/65-prod-video-block-ch1440.png`). "New cut ready" looks
  like plain text, not a button.
- Fix: on a trial card, label the Assets row "Deliverable file (Version A)" or fold it into the Trial
  block; give "New cut ready" the button look of Edit.

**19. The Month grid's short words are not explained.**
*Seen in the walk.*
- Saw: "OK ·A", "Thumb", "In prog." in the hover grid (`shots/63-month-dots-hover-ch1440.png`). "·A"
  means "uses Version A's".
- Fix: a one-line key under the grid ("·A: uses Version A's").

## Not checked, and why

- **Nothing was checked against the live backend.** In particular: the real Frame.io folder list, the
  real caption generator, Slack notices on a route change, the morning auto-start at 06:00 US Eastern,
  the placement push to the work items (the mock copies its rule, not its timing), and two people on
  one card at once.
- **Kasper's own refusals** (Schedule, Start and Clear are refused for Kasper's member id on the
  server): the page was not walked signed in as Kasper, only his Review Session.
- **Editors** (creative keys): only the Production Trial block was walked, as an admin.
- **Dark mode** was not looked at.
- **A card on the old rules** (switched on before v2): not walked; every card here was a v2 card.
- Findings 5, 7, 8, 9, 11, 12, 15 to 19 were seen against the mock only. They are about what the page
  draws, so they are likely the same live, but one look on the test client is worth it before fixing.
