# Trial version card, second audit (Trialcheck2), 20 Nov 2026

Session Trialcheck2, started by the SyncView supervisor on the owner's request ("run it through passes until it gets
perfect"). The page was branch `trial-polish-release` at `32a7d5b` (the first audit's fixes, OPEN_REPAIRS 730, and the
Polish2 pass, 729), built locally. Fixes are on branch `trialcheck2` (OPEN_REPAIRS 732).

## What the walk ran on

**Offline, on fictional data**, like the first audit: the backend answered from memory and `trial-reels` answered by
its own rule files (`test/helpers/trialcheck-lib.js`). Real headless Chromium and WebKit, at 1440 and 390 wide.

**Live, read only:** the repo's own read-only walk (`scripts/trial-v4-review-live-walk.js`: this build served locally
against the live backend, the test client only, every write blocked in the browser) and two read-only database
questions about the test client's trial cards. Nothing was written to the live backend. The client link opened a
trial card and showed its three versions at both widths in both engines, every run, with no page error.

**Open from that live walk, cause not found, not from this change:** the SMM's Review tab at 1440 was not drawn within
the walk's wait in 4 of 9 runs of this build and in 1 of 5 runs of the build before it (at 390 it was drawn every
time), and Kasper's Review Session was drawn in few runs of either build. No page error was recorded in a miss. A copy
of the walk with a diagnostic added never missed, so what the page showed in a miss was not captured. The offline
suites do not show it. It may be the walk's own wait, or a slow read on the live page; it needs a look by someone
signed in.

## What was walked

| Area | Done | Result |
|---|---|---|
| Switch on, add Version B to E by link, a sixth | real clicks, both widths | works; the sixth is not offered by link |
| Tabs, caption, call to action, thumbnail per version | typed, saved, switched tabs | saves go to the version on screen |
| Generate caption per version | the box, a run, the result | lands on that version only, never on the card |
| Frame.io folder | empty link, list, add | works (finding 7 of the first audit still stands) |
| Lost connection during a save | caption, call to action, new link | **words were lost: finding 1** |
| Someone else's change arriving while typing | card change, trial change | typing and focus are kept |
| A slow save, a second add while the first is on its way | 1.5 s delay | both land once, in order |
| Two tabs on one card | drop, add, caption, start, pick in one; act in the other | refusals are in plain words; **the refused tab kept its old picture: finding 4** |
| Part pills, Schedule, Start trial, Pick, Clear, with a reload after each | whole life | each step survives a reload; see "needs a live look" |
| SMM's Review tab, Kasper's Review Session, the client link | approve a part, approve a version, ask for a change, Not this one, Approve all, a reload after each | **client's unsent words moved to another version: finding 2**; **phone box overflow: finding 6** |
| Month, Week, their preview, the phone | five versions, mixed states | dots, grid and preview are right |
| Production's Trial block | video and thumbnail sub-issues, both widths | right; see decision 6 |

No page error on any surface, in either engine, at either width.

## Findings, all fixed on `trialcheck2`

**1. Words typed for a version were wiped when their save did not land. Broken (work lost).**
A caption or a call to action typed on Version B's tab, or a link pasted for a new version, with the connection lost
(or refused, for example because the version was dropped meanwhile): the pop-up said "did not save" and the box was
empty again. Now the words stay in their box, marked "Not saved. Try again", through a look at another tab; Try again
(or Enter in the link field) saves them; Escape puts the box back. Leaving the box again is not a second try, so
there is no second pop-up.

**2. On the client's link, a change typed for Version B and not sent came back after a reload aimed at Version A. Broken.**
The page keeps a client's unsent words for 7 days, but only the words and the part. After a reload it opened on the
first waiting version and the box read "Version A", so "Ask for a change" asked the change on a version the client
never wrote about. The words now keep their version: the page comes back on Version B with the box naming it, and the
change lands on B. If that version was taken out meanwhile the words are still kept, for the version on screen, which
the box names.

**3. The Video row's hover said "Open Version B, no link yet" for a version that has a link. Wrong words.**
It now says "in progress" for a version with a link that nobody reviewed yet, and "no link yet" only when there is none.

**4. A tab told "A winner is already picked" or "This version was dropped" went on showing the old card. Confusing.**
Only one refusal ("this changed a moment ago") made the page read the card again. Every refusal the function gives now
does, so the tab shows the winner or loses the dropped version's tab. (Live, the page also hears changes by itself;
this is for when that message is missed.)

**5. In every change box of the review pages, the "Version B" label sat on the box's edge with its first letter cut. Cosmetic.**
SMM's Review tab, Kasper's Review Session and the client link, both widths. It stands inside the box now.

**6. On a phone, the SMM's change box pushed its "Ask for change" button 30px off the screen, and the page scrolled sideways. Broken on the phone.**
On any card, not only a trial. The two buttons take their own line when the row is full.

**7. On the phone, with five versions the tab row was wider than the card: the + (or Version A) was cut off, with no sign the row scrolls. Cosmetic.**
Five versions and the + now fit.

## Needs a live look before a decision

**A card with its winner: the Caption pill.** The function moves the video and thumbnail work items to Posted at the
pick; nothing moves the card's own caption status, which a trial card never showed while the versions were up. So a
won card very likely reads "Trial · Version B won · Posted" over pills Video Posted, Thumbnail Posted, **Caption In
Progress**. No v2 card on the test client has a winner yet (read from the database, 20 Nov), so this was not seen
live, and a pick was not made live from this session (it posts to the work items). Worth one pick on a throwaway
card; if seen, decide whether the pick also marks the caption Posted and Clear puts it back.

## Decisions for Sidney (nothing changed)

1. **One Approve on the Video step approves that version's thumbnail and caption too** (first audit, finding 11): left as it is, as asked.
2. **Client link, while a change is being written for one version:** every version's Approve / Ask for a change / Not this one row is replaced by "Writing a change to the video in the conversation" until the words are sent or cancelled, as on a normal card. It could apply to that one version only.
3. **The folder box** says "2 versions added" when one of the two replaced an existing version, and its button says "Add" (first audit, finding 7).
4. **With five versions** the + still shows and offers only "Every video in a Frame.io folder: adds one version for each video", though the card is full and it can only replace. Hide it, or say "Replace versions from a Frame.io folder".
5. **A reload opens on Version A's tab**, whichever tab was open. It could remember the tab.
6. **Production:** a dropped version keeps its Edit on the video sub-issue and has none on the thumbnail one.
7. **Two people typing a caption for the same version:** the last one saved wins, with no warning (as on a normal card's caption).
8. Still open from the first audit and left alone because they move an approved layout: the phone's part pills above the tabs (15), Version A's link listed twice in Production (18).

## Not checked

- The fixes themselves in live use: nothing was written to the test client, and this branch is not deployed.
- A live pick, Clear, Schedule or Start (see above), the morning auto-start, Slack notices, the real caption generator
  and the real Frame.io folder list.
- Signed in as Kasper or as an editor (their refusals are the function's own).
- Kasper's second layout (the three parts side by side) was not walked by hand in this pass; its own suites ran and pass.
- Dark mode, and a card on the old rules.

## Test runs on the branch (the final build)

- New: `test/trialcheck2-card-browser.js` 37 of 37 (27 failed before the fixes) and `test/trialcheck2-review-browser.js`
  32 of 32 (12 failed before), in Chromium and in WebKit.
- All 54 trial browser suites and `prod-write-gateway-browser` pass in Chromium; the first audit's two suites,
  `trial-minimal-card-browser` and `trial-step4-production-browser` also in WebKit.
- 35 review-page browser suites: 32 pass; `review-stage-gauntlet3-browser` passes its 1,014 Chromium and WebKit checks
  and stops for want of Firefox here; `review-stage-client-layout-browser` (2) and `review-stage-staff-layout-browser`
  (4) fail the same way on the branch before this change (the view toggle's place in Month).
- `npm test`: 830 of 832 in the run; `truth-sync` failed only because the clone was shallow (540 of 540 with the full
  history), and `write-refusal-browser-codes` was red before this change.
