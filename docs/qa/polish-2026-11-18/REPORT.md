# Polish audit, 18 Nov 2026 (phase 1: audit only)

Session Polish, started by the SyncView supervisor on the owner's request. No code was changed.
Everything was done on the test client only, in real headless Chromium and WebKit, at desktop
(1440 wide) and phone (390 wide) width, signed in through the real staff sign-in card and through a
freshly issued test-client review link. The page was `main` at `e0cdeef`, built locally, talking to
the live backend.

Severity: **broken** (does the wrong thing or loses work), **confusing** (works, but a non-technical
person would stumble), **cosmetic** (looks off).

Screenshots are in `shots/`. Images of people are blurred and one file link is masked. Kasper's
board shows every client at once, so its screenshots were looked at but not committed; those
findings are described in words.

## What was used, and what held up

| Surface | Done by hand | Result |
|---|---|---|
| Production issue page | description edit, save, reload; comment post, reload, delete; due date change, reload, change back; every picker and menu; Escape; back/forward | saves all landed and survived reload, 0 page errors |
| Production list (test client's project) | filter, display options, row menu, search, open issue, back/forward | works, 0 page errors |
| Calendar card (Sheet) | caption edit, save, reload, restore; date picker; status pickers; notes; link edit; colour tag | saves landed and survived reload, 0 page errors |
| Calendar Month / Week / Review | switch views, open a tile's preview, reload | works; see findings 3, 4, 6, 7 |
| Client review link | open on desktop and phone (Chromium and WebKit), open "Ask for a change", approve the video on one test card, reload | approve landed, card status followed, put back afterwards |
| Kasper's board | opened in Chromium and WebKit, empty queue and one-card queue | looked only: a real client's card was first in the queue, so nothing was pressed |
| Dark mode | Production list and issue, status picker, Calendar Sheet / Month / Review | clean, nothing unreadable found |

No horizontal page scroll at phone width on any surface. WebKit matched Chromium everywhere it was compared.

## Findings

### Production tab

**1. Renaming an issue saves a half-typed name. Broken.**
- Did: opened a test issue, clicked the title to rename it, typed slowly.
- Saw: within 0.3 to 3 seconds the page refreshed itself in the background, the text box
  vanished, and whatever had been typed so far was saved as the new name. Typing "Slow typed
  name" produced an issue called "Video 1 — S" (`shots/prod-title-half-saved.png`). 3 of 3 tries.
  If the refresh lands before a key is pressed, the next Escape leaves the issue page instead.
- Why it matters: a rename silently saves the wrong name, and the card follows it.
- Cause, as read in `src/index/125-title-name-rule.js.part`: a re-render removes the input, the
  removal fires `blur`, and `blur` saves.
- Fix: do not re-render the title while its input exists (the description editor already
  survives the same refreshes), and never treat a blur caused by removal as a save.
- The test issue was renamed back and its description cleared.

**2. Right-clicking a comment opens the issue's menu, with a red Delete that means the issue. Confusing (risky).**
- Did: right-clicked the text of my own comment.
- Saw: the issue menu (Status, Assignee, Due date, Copy link, Move, Delete) right beside the
  comment's own Reply / Edit / Resolve / Delete row (`shots/prod-comment-rightclick.png`).
- Why: a person aiming to delete a comment is one click from deleting the issue. Not pressed, so
  whether it asks first is not known.
- Fix: no issue menu on a comment (or a comment menu there instead).

**3. Escape on an issue forgets where you came from. Confusing.**
- Did: opened the test client's project, opened an issue, pressed Escape.
- Saw: landed on the all-teams issue list, not back in the project. Browser Back does return to
  the project.
- Fix: Escape should do what Back does.

**4. Phone: issue names break in the middle of words. Cosmetic (very visible).**
- Saw: "Vid / eo 1", "Thu / mbna / il 1" on list cards, in Chromium and WebKit
  (`shots/prod-phone-list-webkit.png`). On desktop the same column cuts "Thumbnail 1" to
  "Thumbn…" while half the row is empty (`shots/prod-project-list.png`).
- Fix: give the name the free width; on phone put it on its own line.

**5. Phone: three rows of nearly empty controls above every Production page. Cosmetic.**
- Saw: the filter icon, the display icon, the "…" menu and "Open in Calendar" each sit on a row
  of their own (`shots/prod-phone-issue.png`, `shots/prod-phone-list-webkit.png`), so the issue
  starts a third of the way down the screen.
- Fix: one row.

**6. Words a non-technical person will not follow. Confusing.**
- The tab is called "Linear" in the top bar and on phone, "Production" inside the page.
- "Feedback from the linked card was checked. Earlier versions and resolution history are not
  included." is shown on every issue, also when there is no feedback at all.
- Comment tags "Internal" and "Native comment"; a deleted comment stays as "Comment deleted."
  still carrying both tags (`shots/prod-dark-issue.png`).
- "Refresh access" above the assets, "All teams project" above a client's name.
- Fix: one name for the tab; say "No feedback yet" when there is none; drop "Native comment";
  plainer labels.

**7. "Open in Calendar" touches the breadcrumb. Cosmetic.**
- Saw: the purple button sits flush against the last breadcrumb word (`shots/prod-issue.png`).

**8. Deleting a comment happens at once, with no "are you sure" and no undo. Confusing.**
- Kasper's Redo button arms first and sends on the second click; this one does not.

Not touched: the Production trial block (session Trialfix is changing it). Status and assignee
were opened but not changed, to avoid messaging anyone.

### Content calendar

**9. The toolbar re-orders itself after a view switch. Cosmetic (layout jump).**
- Did: opened Sheet, went to Month, came back to Sheet.
- Saw: fresh, the order is Organize, Notify client, Status. After the round trip it is Notify
  client, Status, Organize, so the purple Notify client button moves 130 px
  (`shots/cal-toolbar-fresh.png`, `shots/cal-toolbar-after-switch.png`). The toolbar also sits
  12 px lower in Month than in Sheet.
- Why: Notify client messages a client; it should never move under the pointer.
- Fix: fixed order and fixed height in every view.

**10. Month view opens with today off the screen. Confusing.**
- Saw: the unscheduled strip (12 cards) fills the first screen; the first visible calendar row
  is last month's tail and today's week starts 1278 px down on a 900 px screen
  (`shots/cal-month-first-screen.png`).
- Fix: cap the strip to one row with "show all", or scroll to today's week on open.

**11. The chosen view is forgotten on reload, and the address never changes. Confusing.**
- Did: chose Week, reloaded.
- Saw: back on Sheet. The address is the same for all four views, so a view cannot be linked or
  reached with Back.

**12. The Month preview. Confusing and cosmetic.**
- Did: clicked a tile in Month.
- Saw (`shots/cal-month-preview.png`): the upright thumbnail is cut to a wide strip through the
  middle (on the real image: chin and shoulders, no face, no title); the button says "Edit in
  Organizer" though the view is called "Sheet" everywhere else; the thumbnail is shown as a long
  raw web address; empty fields read "ASSET URL —" and "CTA —".
- Fix: show the whole thumbnail; "Open in Sheet"; a short "Open thumbnail" link; hide empty rows.
- The unscheduled tiles cut the same thumbnails too (the title on the image is sliced).

**13. Phone calendar differs from desktop in names and order. Confusing.**
- Saw: phone tabs are Sheet, Calendar, Review; desktop is Review, Sheet, Month, Week
  (`shots/cal-phone-sheet.png`). On phone the card's name and status are printed over the
  thumbnail's own lettering, and a card with no thumbnail shows a small grid icon near the top
  instead of a centred placeholder.

**14. Clients see a tab called "Sheet". Confusing.**
- The client link shows Review, Sheet, Month, Week. "Sheet" means nothing to a client.

Not exercised: dragging a card onto a day (my automated drag did not take; needs a hand check).
Not touched: the trial-version card and "Video 2 — TEST2".

### Review boards

**15. Kasper's board with an empty queue: the list is cut off at the top. Broken (layout).**
- Correction, phase 2: the "jumps side to side" part below was a misreading of two side-by-side screenshots. The list does not move; only the cut-off top is real.
- Did: opened Kasper's board while it said "0 cards to review". Chromium, desktop.
- Saw: a tall white list of recent cards is centred in a space a third of its height, so its top
  starts 526 px above the page and can never be scrolled into view; the first rows are simply
  missing. While the board said "Refreshing…" the list sat at the left in one capture and at the
  right in the next. Screenshots withheld (they show every client).
- Measured: the list is 2080 px tall inside a 744 px area that centres its content.
- Fix: align the list to the top and let it scroll; keep its place between refreshes.
- Later in the session one card was waiting and the board looked clean.

**16. Client link: two "Ask for a change" buttons on one screen. Confusing.**
- One under the video opens a box; another under the message field sends what is typed there.
  Same words, two behaviours.

**17. Client link: an empty white box for about a second after approving. Cosmetic.**
- After "Approve the video" the page moves to the thumbnail step and shows a blank 430 px area
  before the image arrives. On phone the upright video also sits in a wider black box.

**18. Kasper's action row: "Redo" next to "Ask for a change". Confusing.**
- Both send work back; nothing on the button says how they differ.

## Top 10, in order

1. Issue rename saves a half-typed name (1).
2. Kasper's empty board: list cut off at the top (15).
3. Right-click on a comment offers to delete the issue (2).
4. Notify client button moves after a view switch (9).
5. Month view opens with today off the screen (10).
6. Chosen calendar view forgotten on reload (11).
7. Month preview: thumbnail cut through the middle, "Edit in Organizer", raw address (12).
8. Phone Production: names broken mid-word, three rows of empty controls (4, 5).
9. Escape on an issue drops you in the all-teams list (3).
10. Jargon: "Linear" vs "Production", "Native comment", the feedback sentence, "Sheet" for clients (6, 14).

## What was left as found

The test issue's title, description and due date, the test card's caption, date and statuses were
all put back. One audit comment was posted and deleted; its "Comment deleted." line remains on
test issue VID-13366.

## Usage

About 75 minutes of wall-clock and roughly 80 tool calls on Fable 5.2 at medium effort. WebKit was
not in the container and was installed for this session (browser plus system libraries).

## Phase 2 (same day): what was fixed

The supervisor picked findings 1 to 6 (wording: the tab label, "Native comment", the feedback sentence), 9 to 12 and 15.
All are built on branch `polish-fixes` and described in `docs/ops/OPEN_REPAIRS.md` entry 727, with three browser tests
that fail on `main`. Left alone: the client link's "Sheet" tab name (14, Sidney decides), and 7, 8, 13, 16, 17, 18.

## Phase 3 (19 Nov, session Polish2): the rest

Built on branch `polish2`, described in `docs/ops/OPEN_REPAIRS.md` entry 729, with three browser tests (Chromium and WebKit).

- Fixed: 6 (the remaining words: a deleted comment's tags, "Internal", "Refresh access", "All teams project"), 7, 8, 17 (the empty box), 18 (tooltips), and the placeholder part of 13.
- Drag a card onto a day was exercised by hand-like mouse moves in both browsers, Month and Week: it works. The phase 1 scripted drag scrolled the page mid-drag, which is why it did not take.
- Left for Sidney, with reasons in entry 729: 16, the tab names and name-over-thumbnail parts of 13, the phone video box in 17, and 14.
