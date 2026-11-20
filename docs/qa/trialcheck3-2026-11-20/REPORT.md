# Trial version card, third audit (Trialcheck3), 20 Nov 2026

Session Trialcheck3, started by the SyncView supervisor on the owner's request ("passes until a pass finds nothing
worth fixing"). The page was `main` at `da9945f` (rounds 1 and 2 merged, OPEN_REPAIRS 730 and 732), built locally.
Fixes are on branch `trialcheck3` (OPEN_REPAIRS 734).

**This pass did not come back empty.** It found 26 things worth fixing, in the places rounds 1 and 2 had not been:
a card with its winner, the card changing in another window, the keyboard, the dark theme, Month and Week, cards on
the old rules, and Kasper's second layout. All 26 are fixed, each with a browser check that fails on `main`.

## What the walk ran on

**Offline, on fictional data**, as before: the backend answered from memory and `trial-reels` answered by its own
rule files (`test/helpers/trialcheck-lib.js`). Real headless **Chromium only**: WebKit is not installed in this
container, so nothing here was seen in Safari's engine. Widths 1440 and 390, plus 768, 820, 844x390 and 667x375
where a finding is about them.

**Live, read only:** one database question about the test client's trial cards (statuses of the cards with a
winner, and which have work items). Nothing was written to the live backend, and no pick was made live: this session
cannot sign in as staff, and a pick on an unlinked throwaway card would show nothing (the function moves only work
items, and such a card has none).

## The open question from round 2: after a pick, does the Caption pill stay "In Progress"?

**Yes.** Proved three ways:

- **In the code:** at the pick the function pushes Posted to the card's video and thumbnail work items and nothing
  else (`trial-reels/index.ts`, `reconcileOnce`; `route.mjs`, `COMPONENTS`). The page's own steps save the winner's
  link, thumbnail, caption and call to action, never a status. The plan's step "the caption part, which has no work
  item, is a card save" (3.3) was not built.
- **Offline, in the browser:** `test/trialcheck3-winner-browser.js`, with the model moving only what the function
  moves: after the pick the card reads "Trial · Version B won · Posted" over "Caption: In Progress", and its overall
  status stays In Progress (so Month, filters and Today do not see a posted card).
- **Live, read only:** the test client has no v2 card with a winner yet. Of its four old-rules cards with a winner,
  two have a Posted video, and both read Caption: In Progress.

**Fixed for the caption** (finding 1). **Not fixed for a thumbnail that has no work item** (see "Open, needs a
function change").

## Findings, all fixed on `trialcheck3`

### The card with its winner

**1. A won card read "Posted" over "Caption: In Progress", and was never Posted overall. Broken.**
The caption's status is now saved with the winner's fields in the same card save: Posted at the pick, For SMM
Approval at Clear winner (as every version goes back to the SMM), and at Put back the word the version going back
on the card has. A caption that is N/A stays N/A.

### The staff card (Sheet view)

**2. Words typed for Version B were dropped in silence when the card changed in another window. Broken (work lost, rare).**
Someone turns Trial reels off, or drops Version A so that B becomes the card, while a caption or call to action is
being typed on B's tab: the save sent nothing and said nothing, and the old tabs stayed up. Now: if B became the
card the words are saved as the card's; if the trial is off or B is gone they are kept on the page (they return in
B's box, marked "Not saved", if B comes back) and a notice says why; the card is drawn as it now is.

**3. A note typed in Notes for Version B was sent as "Version A: …" if B was dropped before sending. Broken (wrong version, rare).**
Notes now goes to Whole post when its version disappears, never to another version.

**4. A caption refused because the winner was picked elsewhere said "This version is out on trial". Wrong words.**
It says "A winner is already picked."

**5. With the keyboard, nothing inside a menu could be chosen. Broken for keyboard users, on every card.**
A menu opened with Enter (the Trial line, a part pill, Versions, a normal card's status) kept the focus on its
button; Arrow down did nothing and Tab left. Arrow down and up now move into and through the menu; Tab closes it.

**6. A confirm box (Schedule, Start, Pick, Drop) left the focus on the card behind it. Confusing.**
Tab walked the card first and Enter pressed the opener again. The box takes the focus and keeps Tab inside it.
Someone typing in a text box is never interrupted by a notice.

**7. Smaller, keyboard:** choosing a version's tab with Enter dropped the focus to the page; a focused part pill
and the Trial switch showed no focus ring. All three fixed.

### Month, Week, old-rules cards, Production

**8. In the dark theme, trial words were black on dark. Broken (unreadable).**
The hover grid's "OK" and "Tweaks" (Month, Week, the phone preview), the Trial line's warning on the card, and
Production's "Trial" label and "Tweaks" word. Contrast measured 1.0 to 1.2. They use the theme's text colour now.

**9. Month and Week did not follow a change someone else made. Broken.**
The dots kept their old colour (the hover grid, computed fresh, disagreed with them) until the view was changed,
and with Month open the page never re-read the trial at all. Both fixed.

**10. A card on the old rules, with the new switch on for its client: Version B's call to action could never save. Broken.**
This matters for the rollout: every trial card a real client has running today is an old-rules card. The old rules
have no call to action per version, so the card's own field now stays on every tab there.

**11. The same card on trial no longer showed its hours left. Confusing.**
The 17 Nov polish took the small words off every card with tabs; an old-rules card has no part pills, so "20 h
left" was gone from the card. Old-rules cards keep them.

**12. After "End without a winner", tabs and Month dots lost their words. Confusing.**
A tab's name read "Version A, " and Month said "Version A undefined" with grey dots. They show the version's
least-advanced part again.

**13. In Production, after a winner, versions not chosen still offered Edit. Confusing.**
The save was then refused. No Edit there now (as on the thumbnail sub-issue).

**14. Smaller:** the Month pop-up cut "In prog.·A" to "In prog…" (it is wider now); Enter on a focused Month card
opened the preview with the pop-up still on top of it.

### The review pages (SMM's Review tab, Kasper's Review Session, the client link)

**15. Approving one part of Version B jumped the page to Version A. Broken.**
The next "Approve caption" was then Version A's. A part approve now keeps its version on screen while that
version still waits.

**16. The Thumbnail and Caption change boxes named no version. Confusing.**
In Kasper's second layout the box stayed open under another version's caption and the words went to the first.
The box names its version ("Version B"), as the video's box does.

**17. On the client link, a version the client approved vanished from the switch. Confusing.**
No tick, no way to look at it again; the same after "Not this one". Answered versions stay, marked. Versions still
with the team stay hidden, as before.

**18. "With the team: the SMM looks at Version C first", shown to the SMM who had just approved it. Confusing.**
Seen on a version that uses Version A's thumbnail and caption. It reads approved now.

**19. A change sent for a version that was dropped meanwhile was refused in silence. Confusing.**
The page went on saying "Change asked on Version B". Every such refusal (dropped, trial off, trial moved on) now
says one plain line, says the words reached the team, and reads the card again.

**20. Between about 600 and 900 pixels wide the previous / next arrows hung off both edges and the page scrolled sideways. Broken layout (tablets, a phone held sideways).**
The arrows show only where they fit; the version tabs remain.

**21. Kasper's second layout, by hand (round 2 had not walked it):** at 1440 and 1680 "Approve A's thumbnail" and
"Approve A's caption" were three lines of text spilling out of a small button; at 1440 the change box's "Ask for
change" ran 28px past the card's edge (any card). Both fit now. Otherwise the layout held: switching versions swaps
all three panes; Approve, Approve all, Drop and a reload after each work; five versions wrap cleanly.

**22. Smaller:** choosing a version with Enter dropped the keyboard focus on all three pages.

(26 counts each separately listed item: 1, 2, 3, 4, 5, 6, three in 7, 8, 9, 10, 11, 12, 13, two in 14, 15 to 20,
two in 21, and 22.)

## Open, needs a function change (not built)

**A thumbnail with no work item keeps its old status after a pick.** The page's card save refuses a status for a
video or thumbnail that has no work item, so this cannot be done from the page like the caption. The function would
have to save it, as the Posted robot does for an ordinary card. Most of the test client's trial cards have no
thumbnail work item, so Sidney may see "Thumbnail: In Progress" on a won card there; a card made the normal way has
one. Worth doing before the rollout if real cards can lack it.

## Decisions for Sidney (nothing changed)

Round 2's list of eight stands. New:

1. **With a slow save, a new version's tab is selected only when the save lands**; words typed meanwhile go to
   Version A (correctly), then the card jumps to the new tab.
2. **Month and Week show a scheduled trial card with its dots only**; an ordinary card shows a Scheduled chip.
3. **An editor is offered Schedule, Start trial, Drop and the Trial switch**, walks through the question, and is
   then told "Your key cannot do this. Ask the SMM." They could be hidden for editors.
4. **An old-rules card on trial** still shows Version B's caption box, then refuses in plain words. It could be
   read only.
5. **After a change is asked on Version B's video** while its own thumbnail and caption still wait, B's tab still
   reads "waiting for you" and Approve all still counts it (the function's rule).
6. **Kasper's second layout:** a version that uses Version A's thumbnail and caption shows them with no "uses
   Version A's" word.
7. **The client link does not follow the browser's dark setting** (it has its own switch); not only a trial.
8. **Folder list on a phone held sideways:** a letter picker opens under the footer and needs a scroll.

## Walked and held up

- **Dark theme** on the staff card, the three review pages, Month, Week and Production, at 1440 and 390: apart from
  finding 8, readable; no trial text under 4.5 to 1.
- **Very long text:** a 2,200 character caption with line breaks and emoji, a 300 character unbroken string as
  caption, call to action, link and change note, a 200 character card name: no overflow, no sideways scroll, saved
  text comes back exact, buttons stay reachable, on every surface.
- **Many versions with slow saves (1.5 to 4 s):** captions typed on B then C land once each on the right version;
  back-to-back adds land once, in order; a double press sends one write; drop or switch-off during a save, and
  Schedule then Start, run in order. On the review pages a double Approve sends once and each answer lands on its
  own version.
- **A version removed while another window is open:** while idle, with a menu open, with the Pick question open,
  restored elsewhere: correct after the page's refresh (apart from findings 2, 3 and 19).
- **Month and Week on a busy month** (69 cards, 9 trial cards, a six-week month, three trial cards on one day, a
  200 character name): dots and names right, each pop-up on screen at the last column and row and showing its own
  card; the phone's tap preview right; no sideways scroll.
- **Old-rules cards** (scheduled, on trial, time up, winner) on the card, Month and Week, with the new switch on and
  off: nothing of the new card leaks in half-drawn; no "undefined" (apart from findings 10 and 11).
- **Signed in as an editor:** part pills are not clickable; every refusal is in plain words; nothing is left
  half-changed (see decision 3).
- **Phone held sideways (844x390, 667x375):** the card, menus, sheets, the confirm box, the folder list and the
  review pages fit or scroll (apart from finding 20).
- **Production's Trial block:** five versions, a 290 character link, a dropped version and a winner, light and
  dark, three sizes: clean.

## Not checked

- **WebKit** (not installed here) and Firefox. Round 2 ran both of its suites in WebKit; this round's four new
  suites have not run there.
- **Live use.** Nothing was written to the test client. A live pick, Clear, Schedule or Start; Slack notices; the
  real caption generator and Frame.io folder list.
- **An old-rules card on the SMM's Review tab, Kasper's board and the client link with the new switch on.** The
  existing old-rules review suites run with the switch off.
- **Signed in as Kasper** on the Calendar card (his refusals take the same path as the editor's, which was walked),
  and Production's Trial block as an editor.
- A screen reader, and a real on-screen keyboard.
- On the SMM tab a part change raised a "Write not saved" notice in two offline runs; whether that is the test's
  own card-save answer or the page was not traced.

## Test runs on the branch (the final build)

- New, Chromium: `test/trialcheck3-winner-browser.js` 29 of 29 (8 fail on main's page), `test/trialcheck3-card-browser.js` 16 of 16 (14 fail), `test/trialcheck3-views-browser.js` 21 of 21 (20 fail), `test/trialcheck3-review-browser.js` 36 of 36 (29 fail).
- All 57 trial browser suites pass in Chromium (rounds 1 and 2's four included), with `prod-write-gateway-browser`, `popup-behaviour-browser` (377 checks), `staff-calendar-expanded-browser`, `kasper-admin-expanded-browser`, `client-links-expanded-browser` and the two caption suites.
- Of the 55 review and Kasper browser suites, all pass but five: `review-stage-client-layout-browser` (2) and `review-stage-staff-layout-browser` (4) fail as they do on main (the view toggle's place in Month); `review-stage-gauntlet3-browser` passes its 1,014 checks and stops for want of Firefox; `review-stage-phone-browser` and `polish2-review-browser` stop for want of WebKit.
- One older suite caught two things during the work, both put right before the final run: `trial-version-card-tabs-browser` (the old-rules row words, now shown only while on trial) and `trial-reels-review-browser` (it counts a word in the page's own root, and found it in a style comment).
- `npm test`: 832 of 833; `write-refusal-browser-codes` fails the same way on main (two page codes the refusal log does not list).
