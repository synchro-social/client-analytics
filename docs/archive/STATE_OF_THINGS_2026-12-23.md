> **Archived 23 Dec 2026. History, not status.** Its newest part is from 20 Nov. Start with [START_HERE.md](../START_HERE.md).
> The text below is word for word as it was; only its links were adjusted for the new folder.

# State of things

Find any running piece and its owner in the [SyncView Atlas](../ATLAS.md).

**Read this first.** One short, true list of what is open, what is switched off on
purpose, and what is already done even though an older doc still calls it open.
Every line below was checked against the live system on **2026-09-26** (read-only
SQL on `syncview_runtime_flags`, tables and row counts; the live Edge Function
list; the n8n workflow list). Where a doc and the live system disagree, the live
system wins and this page says so. Counts only, no client names.
Lines marked **(measured 2026-10-09)** were re-checked that day by session Shipwright
(OPEN_REPAIRS 389); the owner's remaining steps are one ordered sitting in
[`docs/ops/OWNER_SHIP_LIST.md`](../ops/OWNER_SHIP_LIST.md), and `node scripts/repo-vs-live.js`
prints repo vs live for the whole shelf.

When you close or change something here, update its line in the same PR. If a
line is older than a week, re-check it before relying on it.

---

## Latest (session Fix-trialping, 2026-11-20): Ping Kasper is back on a trial card, fix built, MR open, one small migration not applied

- **What was wrong (OPEN_REPAIRS 738):** a trial card shows a version's pills in place of the card's own, and the Ping Kasper button only ever stood on the card's own pills, so a trial card had none. Its "sent" marker could not have been saved either: both card writers drop it unless the card's own status is Kasper Approval, which a trial card's often is not.
- **Built, MR open, not merged:** the button is on the pills of the version on screen that read Kasper Approval, as on a normal card; when another version is the one waiting, it stands at the end of the trial line. The message names the versions that wait. The marker is kept by `trial-reels` (new action `kasper_ping`), so Kasper's Urgent section holds the card until he has answered what the ping was for.
- **Needs applying:** `supabase/migrations/20261120180000_trial_kasper_ping.sql` (one nullable column). Until then the message still goes out and the page says the Sent state may not last; the card is in his list, not under Urgent.
- **Not checked live:** no real message was sent to Kasper (the Slack step was caught in the test) and no card was made on the test client. Chromium only; WebKit is not installed in the build container.

## Latest (session Fix-trialthumb, 2026-11-20): a trial version's thumbnail keeps its shape on the Calendar card, fix built, MR open

- **What was wrong (OPEN_REPAIRS 737):** on a trial card, picking Version B, C or D stretched that version's thumbnail over the whole picture box (a vertical picture cut to a wide strip; on the staff phone two pictures stacked). A click always opened the card's own picture full screen.
- **Built, MR open, not merged:** the version's picture is fitted like every card picture, and a click opens the picture on show. Page only. New browser test fails on main and passes on Chromium; WebKit not run (not installed in the build container).
- **Review boards and the client link** were checked and were already right.

## Held team updates (session Slackheld, 2026-11-20): cause fixed and live; closing the old backlog is built, its migration not applied

- **What was wrong (OPEN_REPAIRS 735):** status updates and comments for every client added since September were stored and never sent (280 held on 20 Nov, one client alone 191). The sender reads the creative channel from `clients`, the finalizer and the Clients tab write it to the profile, and nothing copied one to the other.
- **Live since 20 Nov:** `migrations/2026-11-20-creative-channel-notification-copy.sql` (merged and applied) makes the profile fill the other copy by itself and caught up the four clients missing it. New updates for those clients go out.
- **Built, not applied (OPEN_REPAIRS 736):** the supervisor decided the 280 held updates are not posted. `migrations/2026-11-20-notification-backlog-close.sql` closes them as finished so the health check shows a new block again.

## Latest (session Trialcheck2, 2026-11-20): trial version card, second audit, built on branch `trialcheck2`, no MR yet

- **Built (OPEN_REPAIRS 732), not merged, not checked live:** on top of MR 47. A caption, a call to action or a pasted link typed for a version stays in its box when its save fails ("Not saved. Try again"); before, it was wiped. On the client link, a change typed for Version B and not sent comes back on Version B after a reload; before, it came back aimed at Version A. A tab refused because the card changed elsewhere reads the card again. Smaller: the Video row's hover words, the version's name inside the change box, five tabs fitting the phone.
- **Not only a trial:** on a phone the SMM's change box no longer pushes its send button off the screen.
- **Needs a live look:** after a pick, the card's Caption pill very likely still reads In Progress beside "Posted" (the function moves only the video and thumbnail). No v2 card on the test client has a winner yet.
- **Left for Sidney:** the list in `docs/qa/trialcheck2-2026-11-20/REPORT.md` (the Approve row while a change is being written, the folder box's words, the + on a full card, the tab after a reload).

## Latest (session Fix-nativelink, 2026-11-20): a client's change request from Notes on a post with no video was refused once, fix built, not merged

- **What happened:** the error watcher's first `native_link_required` from a real client link. The card is a carousel (a thumbnail work item, no video). The Notes box started on "About the… Video" on every card, so the client's "Request a change" tried to move a video status that has no work item; the save was dropped and the client read "Note change not saved". The second try saved the notes and moved nothing.
- **Built, MR open (OPEN_REPAIRS 733):** the Notes picker offers only the parts a post has and starts on the first; an automatic status move is not started on a part with no work item; a refused status save now names its part in the refusal log. Page only, no function changed. Browser test fails on main, passes on Chromium; WebKit is not installed in the build container and was not run.
- **For the team:** the real card holds three client change requests under Video that no queue shows (card id in the ledger entry).

## Latest (session Captionfix, 2026-11-19): captions keep their lines and spaces up to the networks; TikTok photo posts lose them on TikTok's side

- **Measured (OPEN_REPAIRS 731):** from the Calendar card to the request we send, a caption is exact (paste with Windows line endings, "From Content Calendar", draft reload). Post for Me passes it on. TikTok keeps line breaks on videos (41 of 41; empty lines are held but its app feed often returns them closed up) and Instagram keeps lines and blank lines (18 of 18, 14 of 14). On a TikTok photo post the caption text TikTok serves has a space where each line break was.
- **Built, MR open:** Windows line endings never leave the two upload functions; a TikTok photo post with line breaks says under the caption box that TikTok can show one paragraph and that drafts keep the lines.
- **Open:** no live test was possible (the test client has no Post for Me account and no session holds a staff key). Sidney to decide the note's wording and whether such posts should default to drafts.

## Latest (session Polish2, 2026-11-19): polish audit second pass, built on branch `polish2`, no MR yet

- **Built (OPEN_REPAIRS 729), not merged, not checked live:** a Production comment's Delete asks first ("Delete?", second click within 4 seconds); a deleted comment carries no tags; "Team only" / "Client can see" and "Check links again" in Production; "Open in Calendar" stands clear of the breadcrumb; the client link's thumbnail step shows it is loading instead of an empty box; Kasper's Redo and Ask for a change tooltips say how they differ; the phone grid's placeholder is centred.
- **Drag a card onto a day works** in Month and Week, Chromium and WebKit (the audit's scripted drag was at fault). It now has a test.
- **Left for Sidney:** the client link's two "Ask for a change" buttons and its tab named "Sheet"; the phone Calendar's tab names and the name printed over a thumbnail; the phone's wide black video box. Reasons in entry 729.

## Latest (session Polish, 2026-11-18): polish audit of Production, Calendar and the review boards, nine fixes built, not merged

- **Audit:** `docs/qa/polish-2026-11-18/REPORT.md`, 18 findings from using the test client in real Chromium and WebKit, desktop and phone. Saves (description, comment, due date, caption, a client approve) all landed and survived a reload; dark mode was clean.
- **Built, MR open (OPEN_REPAIRS 727):** an issue rename no longer saves a half-typed name when the page redraws; Kasper's board with nothing to review shows its top and scrolls; a right-click on a comment no longer offers to delete the issue; Escape and Back on an issue return where it was opened from; issue names are whole on desktop and phone; the tab says "Production"; the Calendar toolbar keeps its order; Month opens on today's week; the chosen view survives a reload; the Month preview shows the whole thumbnail and says "Open in Sheet".
- **Left for Sidney:** the client link's tab named "Sheet". Not exercised: drag-to-schedule.
- **Calendar Sheet light cards, removed (OPEN_REPAIRS 780):** the owner dropped the idea; the switch row is gone and the idle code is out. The real scroll lag fix is OPEN_REPAIRS 757. Measure with `node qa/calendar-scroll-perf/measure.js`.

## Latest (SyncView supervisor, 2026-11-17): hiring forms fixed end to end, trial card made to feel like a normal card

- **Hiring:** the short Account Manager form was being refused by hiring-automation (it still demanded 10 answers) and applications with no video were dropped. MR 31 (OPEN_REPAIRS 726) fixed both, its migration is applied and the function is live (hand-deployed: the GitLab lane does not run the hiring contract check yet). The n8n gate change is published (N8N_EDIT_LOG, 17 Nov). One refused real application was replayed. The full +hirecheck test still has to be run.
- **Trial version card:** after Sidney's click-through, MRs 32 to 34 merged: the first link becomes Version A, a + by the A/B tabs, a compact trial menu instead of the box and grid, no layout shift between tabs, and the Trial reels switch shown only to staff listed in `trial_reels_switch_staff` (Sidney). MR 35 (new versions start like a new card) is next. Still on the test client only.
- **Sales:** a new client (quarterly) came in on 17 Nov; SMM to be named by Sidney.

## Latest (SyncView supervisor, 2026-11-16): everything on GitLab, both sites deploy themselves, two stuck fixes live, trial card step 4 under way

- **Home is GitLab** (group `synchro-social`) since GitHub suspended the account on 10 Nov. Everything changed for the move, and how to undo it, is in `docs/ops/GITHUB_RETURN_CHECKLIST.md`. GitLab CI runs only the deploy checks: sessions run the tests themselves (unit tests through `test/run-all.js` or with `NODE_OPTIONS=--require=test/helpers/single-file-index.js`).
- **Both sites deploy on merge to main:** SyncView to Cloudflare Pages on every push that touches the site (since 9 Dec; Netlify before) and synchrosocial.com to Netlify (since 16 Nov, its own GitLab project). Never hand-upload a `dist`: three 11 Nov hand-deployed website changes were in no repository and were restored from the live pages before the auto-deploy went on.
- **Live today:** OPEN_REPAIRS 723 (client-token-verify bounds every database call; deployed by hand as v85, deliberate-manual) and 724 (Kasper's change request during a backend stall reaches the Calendar card once). The full unit suite starts again (the Kasper carousel browser test is classified).
- **Review-board error logging (626, 685) is live** and the 3-hourly watcher reads it again; it had wrongly stopped at a "not live yet" step.
- **Trial version card:** step 3 parts 6 and 1b part 3 (carried over from GitHub) and step 4 parts 1 and 2 merged; migration `20261116160000_trial_v2_due_skip` applied (the Posted robot skips an open v2 trial); flags `trial_versions_v2_start` (test client) and `trial_reels_kasper_members` set. Still test client only; steps 4 part 3 to 9 in progress (session Trialbuild2). Sidney wants it on for everyone once built and walked.

## Latest (SyncView supervisor, 2026-11-10): trial version card steps 1b and 1c, held client changes safe, card saver back on for all

- **Live on every client's review link:** a trial change that could not be sent is kept with the version's revision and re-checked before any re-send; a version that moved or a scheduled post drops it with one line, and kept changes are per person (step 1c part 1, #2654; Pages deploy confirmed 10 Nov). Before, a change kept on a phone could undo an approval given meanwhile.
- **Trial version card (plan `docs/plans/2026-11-trial-version-card/plan.md`), behind `trial_versions_v2` (test client only):** the review-board queues and Today's lists follow a v2 card's versions (step 1b, #2636 and #2651); trial-reels' role-by-action matrix is pinned, `staffAllows` the only guard (#2652, trial-reels v30 live). Open: a client's lost version Approve kept in the page only (#2655), a v2 read's fields following Version A (#2656), then steps 2 to 9. Decided (supervisor, Sidney can overrule): from step 4, Clear, Schedule, Unschedule and Start are refused for Kasper's member id; no new secret.
- **Card saver:** rolled back at 21:35 UTC on 9 Nov after a backend-wide 5xx burst, then re-widened to all clients at 23:27 UTC on Sidney's word ("when we're not sure that this is actually impacting our client"). The watcher now rolls back only when the card saver itself is at fault or a change is lost; a backend-wide blip whose changes all landed is reported, not rolled back. Clean runs since: 4.
- **Since 10:30 UTC, 10 Nov:** a client's version Approve lost to the connection is kept in the page and re-sent only on a fresh read (all clients' links, not on v2 cards; #2655). A trial card with no link of its own plays a version that has one on the client link (#2659, frameio-view v20). On v2 cards (test client) the read's inherited fields and the Post tab's inherited thumbnail follow Version A (#2656 trial-reels v31, #2658 post-source v13). Open: the Post tab offers a v2 version only when all its parts are approved (#2660), the card's 1px trial-row height (#2662), editing another version's caption on the card (#2663), and a WebKit ResizeObserver diagnostic for repair-checkpoint (draft #2664).
- **Pages:** the published artifact keeps the full bundle only for the newest 10 builds (#2646), 409 MB to 90 MB; deploy-pages takes about 12 s.
- **OPEN_REPAIRS 676** (trial "client after the pick" miss): the first CI trace ruled out the switch; the trace now keeps the stage's body (#2653). Cause not found yet.
- **Hiring:** Account Manager and Community Manager ads went live on 9 Nov; a 3-hourly watcher runs until 23 Nov. No Account Manager application yet by 10 Nov 09:30 UTC.

## Latest (SyncView supervisor, 2026-11-04): client and trial change requests can always be sent again, CI timing races fixed, trial version tabs on the card

- **Live and checked on the test client:**
  - A client's change request after a reload keeps its words: a refused re-send shows a real Try again with the words, and lands once (697, #2598).
  - A refused change on a trial version (status kept) can be sent again and lands once (699, #2599); before, it was stuck as "still being confirmed".
  - The reload during a save lands with its words (691, #2583); a client deleting their own change request on a linked part deletes the Production copy too (690, #2584; cleanup of 4 orphan rows waits on the owner).
  - The thumbnail revision scan stays green with a non-image thumbnail row (695, #2589); CI checkouts take about 12 s instead of minutes (693, #2587).
- **Merged, not driven live:** a TikTok caption typed just before the page remounts is kept (700, #2600; the live bundle carries it since 12:56 UTC, the form needs a staff session). Two CPU-load timing races in browser-guards are fixed with bounded waits (698, #2597; runner headroom 87% memory free, load 5.7 on 4 CPUs).
- **Trial versions (688), behind `trial_versions_v2`:** all three parts merged: review boards (#2590), "Version A" naming elsewhere (#2592), and A/B/C tabs on the Calendar card with a dot per version in Month and Week (#2591).
- **Post tab:** pipeline-social's watch builds its video base64 natively (#2601), the suspect for the 502 bursts; no function 5xx in the 09:31 to 12:31 window.
- **Test-only:** 690's test waits for the card's own save (#2602, the cause of main's one red at 10:21); 699's test has a 4-minute watchdog and bounded waits (#2603).
- **Kasper's Redo (694, #2588):** merged. Each part on Kasper's review board has a Redo button: the first click arms it ("Send redo?"), a second within 4 s sends one fixed team-only note and sets Tweaks Needed. Not yet used live.
- **Still open on this track:** tooltips (686, #2579), then 685 (#2576).
- **Weekly analytics snapshot, step 1 (701, built, not yet merged or applied):** `analytics-weekly-followers` reads followers per client and platform every Monday UTC into `analytics_weekly_snapshot` (migration `2026-11-04-analytics-weekly-followers.sql`; run and read it as the migration header says). Step 2 (702, built, not yet merged or applied): `analytics-weekly-posts` stores each client's posts of the past 7 days and builds the weekly message (top post by views) into `analytics_weekly_messages`, Mondays 08:00 to 09:59 UTC after the followers; it posts nothing to Slack (migration `2026-11-04-analytics-weekly-posts.sql`, applied after step 1's). Step 3 (703, built, not yet merged or applied): `analytics-weekly-slack-post` posts each built message in the client's private Slack channel, tagging the client like the Notify client button; OFF by default (flag `analytics_weekly_slack_post`, modes off, allow_list, all; migration `2026-11-04-analytics-weekly-slack-post.sql`), Mondays 11:00 to 12:59 UTC, never twice for a week.

## Latest (SyncView supervisor, 2026-11-03 daytime): posting from a card, trial version import and fields, Post for Me accounts link themselves

- **Live and checked:**
  - Post for Me accounts link themselves to a client on an exact, unique handle match, hourly (L1 #2538, 667; pg_cron job at minute 41; the key lives only in Vault). Timer runs at 10:41, 11:41 and 12:41 UTC were all ok: 23 accounts, 19 already linked, 4 need a person (3 TikTok accounts match no client, 1 is not connected). The Post tab's no-account wording says so (#2563): TikTok and Instagram link themselves once connected; a Facebook Page has no handle and needs the owner to link it.
  - The Post tab's "From a card" on both sides (P1b #2555, 651), behind `post_sources_v1`, on for the test client only. Live check (D6) on one of the owner's own clients' Approved cards: Instagram and TikTok each copied Frame's original file plus the thumbnail, scheduled 8 days ahead, cancelled at once, read back "cancelled"; nothing published. Neither of the owner's two clients has an Approved or Scheduled card dated today or later, so the list is empty for them until a card gets a date.
  - Trial versions V2 (#2545, 658: import several versions' videos from one Frame folder in one write) is deployed. V3 (a version's own thumbnail and caption) passed its live check (#2568/#2569, 660). V2's import live check has not passed yet: the 660 test card's versions hold placeholder links (refused safely, 404, nothing written), and a real multi-video import needs a Frame folder link from the owner, added to a card through the page. The check never takes a link as a workflow input (the repo is public, so inputs and step env are readable).
- **Uncaught-error reports name the error and where it came from** (#2527, 645). A deleted note no longer stays in another tab's open Notes (#2562, 682; green on main in Gauntlet Three).
- **Test fixes:** the Kasper fast-boot check no longer compares two page loads' clocks (#2564, 683); the trial-reels journey prints TRV_TRACE when its client-review wait misses (#2565, 676, cause not found yet).
- **Still open on this track:** P2 #2566 (a dropped folder fills the Post tab form) and P3b #2567 (YouTube and LinkedIn ticks on the Instagram side, behind `post_networks_v1`) in CI; V4 building; P4 not started (ledger 684).

## Latest (SyncView supervisor, 2026-11-03 overnight): trial versions and posting, first pieces live; deploy lane and CI queue fixes

- **Live and checked on the test client:**
  - V1: a trial version's status is set with the card's own status picker (#2535, 656). Switch `trial_versions_v2` is on for the test client only. The live walk (#2549, 659) passed 5 of 5 steps, put the version back, and never wrote the card.
  - The "Open Post for Me" link beside every no-account message on the Post tab (#2531, 646), confirmed in the published bundle.
  - frameio-view lists a Frame folder (#2537, 670) and now fills each row's length from the file's metadata (#2552, 671). Checked with #2546's workflow. Every Frame share on the test client holds one video, so a multi-video folder is still unproven (it needs a real folder link from the owner).
  - post-source (F4 #2543, 649; P1a #2554, 650): a card's original Frame video and its Drive thumbnail are copied into Post for Me storage, never posted, size read from Frame's "Resolution - Width/Height".
  - YouTube and LinkedIn in instagram-upload's create (P3 server #2557, 652). It deploys, but nothing on the page offers it yet (the page half follows P1b #2555).
  - YouTube/LinkedIn Post for Me slots and the per-client made-for-kids key (F3 #2533, 666, migration applied).
- **Deploy lane:** F3's function was held for about 1 h 40 min because its unmarked `.ROLLBACK.sql` counted as a migration. Released by hand with `migrations_applied=true`; the planner fix is #2551 (678): a rollback file never holds a function. After every merge that changes a function, read that merge's "Deploy Edge Functions on merge" run.
- **CI queue:** main's Calendar unit runs stacked one full run per merge and starved every PR (14 waited at once on 2 to 3 Nov). The superseded runs still waiting were cancelled by hand; #2553 (679) makes pushes to main share one run group, so a newer merge replaces a waiting run and a started run always finishes. Build sessions no longer merge main in for a conflict that is only in OPEN_REPAIRS (each push re-queues their seat jobs); the supervisor resolves those at merge.
- **Found by test work:** a real Cancel bug on the TikTok upload (pressing Cancel mid-image showed "Could not prepare image 2" and logged a failed save), fixed in #2550 (677). Main's intermittent trial-reels "client after the pick" check gets on-miss diagnostics in #2548 (676; cause not yet found).

## Latest (SyncView supervisor, 2026-11-02 evening): review boards, Workload and Calendar report errors; trial versions and posting project started

- **Error reports from every review surface are live:** Kasper's board and the client link (#2485, OPEN_REPAIRS 626), Workload (#2514, 638) and the content Calendar (#2519, 639) send refused saves, dropped presses, reloads mid-save, uncaught errors and saves that landed after a failure to the server-side log. Watcher read (SQL as owner): `select * from public.production_write_refusal_review_signatures_v1(now() - interval '3 hours', now());`. Open: #2527 (645, uncaught errors say what kind and where), #2528 (643, Workload stored as its own surface; adds a migration that holds write-diagnostics until applied).
- **Merged today besides the logging:** a card just saved still takes other people's changes to its other fields (#2505, 636); SMM approve on the Review tab resolves change requests when the link was never looked up (#2512, 637); a note sent close to another no longer vanishes (#2499, 634); Kasper's tab no longer shows "All caught up" mid-load (#2502); trial reels read many clients' lists in one call (#2498, 631); review-stage watchers write on the next frame (#2495, 633; #2517, 640); the undated strip keeps its room in the skeleton (#2494, 632); deploy lanes pin the Supabase CLI to 2.109.0 (#2509); several test races fixed (#2510, #2511, #2515, #2518).
- **Live changes:** a new editor's account (team_members, video); two clients' Facebook Pages saved for cross-posting (client_profiles.extra.postforme_facebook_account_id, admin edit with history rows); a sick day logged through the admin time-off log.
- **Main is red on one check:** `review-stage-phones`, WebKit iPhone landscape, "frameio-view ... access control checks" right after the last caption approval. Not reproduced by people. #2513 (trace, test only) merges first; #2526 (642, re-ask guard) is a behaviour improvement, not the fix (its own CI disproved the first theory). Owned by session Trialchange.
- **Trial versions and posting project (owner's ask, 2 Nov):** planned in draft #2521, #2522, #2523, combined and cut in draft #2524 (16 PRs, about 2 to 2.5 weeks, three tracks, flags `trial_versions_v2`, `post_sources_v1`, `post_networks_v1`). Owner decisions D1-D7 are in #2524 section 0. Building: F0 #2525 (644, a Frame link that names a video plays that video or refuses), F2 #2530 (migration), F3 #2533 (YouTube/LinkedIn account slots, migration), V1 #2535 (656), N1 #2531 (646, Open Post for Me link), P0 #2532 (647, TikTok press key survives a reload), P2a #2534 (648). Held for the owner: posting a trial card's versions as trial reels (D3 to confirm), the Post for Me account pick list (D4). No automated check publishes a post.
- **Build sessions now load house copies of the Karpathy, TDD and front-end skills** from `.claude/skills/` (#2529): plugins on the owner's account do not reach cloud sessions.
- **Onboarding:** an hourly watcher starts a new client's onboarding from the database (no Slack needed) and reports stalled onboardings once a day.

## Latest (SyncView supervisor, 2026-11-02 morning): trial reels on for everyone, Ask for a change, admins log time off

- **Trial reels on for all clients** since 2026-11-02 00:49 UTC: `trial_reels_pages` = `{"all": true, "clients": [test client]}` (owner's go after the last round, #2486, OPEN_REPAIRS 627). Rollback: drop `"all"`. Reads now need a client link or a verified staff key (#2492, 630), so a signed-out page sends no trial-reels request. Kasper's queue still does one read per client until #2498 (631, batched `list_many` plus a 429 retry) merges; a real browser hit the platform rate limit once at 01:05 UTC on 2 Nov.
- **Sheet fit for everyone** (`sheet_fit_v1` all, #2477); Month days keep their height as posts land (#2487, 629).
- **Client link, Ask for a change always clickable** (#2482, 623): with no part picked it asks what should change inline (no dialog), and the comment box says a comment does not ask for a change. Checked live on the test client at 1440 and 390.
- **Admins log time off for someone else** (Kasper > Time Off > Log time off, #2488, 628): person, type, date, straight onto the team calendar as approved (`pto_requests.source = 'admin_log'`). Migration `pto_admin_log_source` applied and read back; `pto` v57 released by hand (the PTO lane rule holds `pto` on any PTO SQL change whatever the cope marker says, #2500). Add adjustment changes the balance only and never reaches the calendar.
- **Open:** #2485 (Kasper's second Approve during a save, review-board error logging), #2481 (thumbnail folder in the Files menu), #2494 (undated strip room), #2495 (633, review-stage ResizeObservers write on the next frame), #2496 and #2499 (634, a note sent close to another no longer vanishes), #2498 (631). A one-off red of `kasper-fast-boot-browser.js` on main d26242f is being root-caused by session Bootrace.

## Latest (session Reviewguard, 2026-11-01): Kasper's "approve twice", and a review-board error log a watcher can read

- **Workload logging (OPEN_REPAIRS 638, built, not merged):** the Workload calendar now sends the same reports as the
  review boards (board `workload`): refused saves, a second change dropped while saving, a reload mid-save, uncaught
  errors, and saves that landed after a failure. They appear in the same watcher's read. Migration `20261102130000`
  widens the board column.
- **Calendar logging (OPEN_REPAIRS 639, built, not merged; its server side came with 638, #2514):** the content Calendar sends the same
  reports (board `calendar`, `client` on a client link): refused saves and their later landing, a reload mid-save,
  dropped presses and uncaught errors, through the existing `_writeUiRecordFailure` path.

- **#2485 (OPEN_REPAIRS 626, built, not merged):** on Kasper's board a second Approve on the same card during the first
  one's save was never sent (the card came back waiting after a refresh); fixed. A reload mid-save now re-reads his cards.
  The client link and his board report failed, dropped and repeated actions, reloads mid-save and uncaught errors, with
  the store's fill, as signatures of fixed words. **Watcher's read** (SQL as owner, migration `20261101220000` applied):
  `select signature, traffic, test_client, reports, cards from public.production_write_refusal_review_signatures_v1(now() - interval '3 hours', now()) where traffic = 'person' and not test_client;`

## Latest (SyncView supervisor, 2026-10-31 evening): Sheet fit for everyone, client link polish, Facebook cross-post

- **Trial reels (#2470, OPEN_REPAIRS 619):** the client's Change my mind on an approved trial version reopens it as a
  change for the editor; the winner toast shows on the click; On trial shows about 1 s after Posted. Open owner
  question: a fully approved card cannot be reopened from the client link (production-write's client policy).
- **Calendar Sheet (#2471, 617; #2475, 621; #2477, 622):** a fourth, smaller card size and an edge-to-edge strip; then,
  behind `sheet_fit_v1`, the Sheet fits the window (no empty page scroll, tighter spacing, the thumbnail gives up height
  so the default size fits 1920x1000) and the wheel follows the gesture wherever the pointer is (a vertical wheel slides
  the cards only when nothing scrolls up or down; the owner was asked whether to keep that). `sheet_fit_v1` =
  `{"all": true, ...}` since 2026-10-31 ~22:45 UTC (owner's go), desktop only; rollback: drop `"all"`. #2477 fixed a
  main-red WebKit "ResizeObserver loop" in repair-checkpoint: the #calBody observer now exists only while the fit
  applies.
- **Client link polish (#2472, 618):** Enter is a new line on client touch screens (Send sends); "ready for your
  review" is violet, not red, on the client link; "You can still change your mind" only when something was reviewed;
  undated posts fold behind one "Not scheduled yet" row on phones; "tell your team"; new /start help poster. Live
  checked on the test client 21:55 UTC.
- **Facebook cross-post (#2473, 620):** Instagram uploads can also go to the client's Facebook Page through Post for Me
  (Kasper > Clients: Instagram and Facebook Page connection ids; "Also post to Facebook", off for trials, video
  carousels and clients with no Page). Migration `2026-10-31-client-facebook-page.sql` applied. Not yet proven live:
  no client has a Page connected.

## Latest (SyncView supervisor, 2026-10-31): n8n quota watchdog survives the clock change

- **#2468 (OPEN_REPAIRS 616, session Quota):** the n8n execution quota watchdog went red at 13:17 UTC with "Hourly data is
  not available with your current license". n8n decides hourly mode on its own server clock (America/New_York), not the
  timeZone sent; the current-day read was exactly 24 h ending at the US fall-back moment (2026-11-01T06:00Z), so n8n saw
  23 h. Every Insights read now spans at least two local days, with no double count; a live dry run on the branch counted
  October against real n8n. The 1 Nov 13:17 UTC run is the closing check.
- **Client review link polish:** its three-day watch ended clean on 31 Oct 06:32 UTC (no client refusals, no client-link
  5xx, about 90 client actions); `review_client_polish` stays on for all clients.

## Latest (SyncView supervisor, 2026-10-30 afternoon): a full browser store no longer refuses saves

- **Kasper's tweaks refused (#2466, OPEN_REPAIRS 615, live 14:30 UTC):** every tweak he sent was refused in his
  browser with `repair_storage_unavailable` ("This browser could not keep a recovery copy of your save"); the server
  had no errors. The recovery copy written before a save did not fit in a full browser store, and the page freed only
  the two calendar caches. It now also frees the other caches the server rebuilds (Kasper's per-client review
  calendars, Production, Today, Templates, Workload and others; never drafts, alerts, the journal or a cache carrying a
  repair) and retries, in the repair journal and in Kasper's review cache. A refusal of this kind never reaches the
  server-side refusal log, so only the person's next save proves it. Kasper had not saved again by 18:30 UTC.
- **Sheet backup:** the 30 Oct mirror parity found one Social Media Managers row without the manager's Slack id (set in
  the database on 29 Oct for that manager's new clients; only changed rows were copied). The row was queued in
  `roster_sheet_outbox` and goes out on the next roster request.

## Latest (SyncView supervisor, 2026-10-30 overnight): trial reels and the client link tested end to end

- **Trial reels (session Nightreel, #2463, OPEN_REPAIRS 613, live 05:05 UTC):** about 16 live walks on the test client
  (2 to 4 versions; SMM, Kasper in both layouts and the client; 1440 and 390; reload, two tabs, offline, slow line).
  Ten fixes, each re-checked live: a new cut in Tweaks Needed now reaches the SMM; a card left with nothing to press
  after a reload now offers "Every version is approved" with approve; no "Approve to client" menu on trial videos;
  the client no longer sees "Approved" over a version they just asked to change; Kasper's header and version tiles;
  the SMM's phone Review tab opens at the stage. Ready for the owner's own test; five behaviour questions are with the
  owner (supervisor history 2026-10-30). Slack change posts and the editor's Today row are covered offline only.
- **Client review link (session Nightclient, #2462 and #2464, OPEN_REPAIRS 612 and 614):** 81 throwaway cards on the
  test client at 1440, 1024, 820, 768, 430, 390 and 320, light and dark, every step type and action, reload,
  Back/Forward, two tabs, offline, keyboard. No data bugs; layout and wording fixed: the picked post sits wholly in the
  strip, phone tab counts stay in their pill, the step bar keeps the open step in view at 320, the Organize menu stays
  on screen at 768 and 820, no lone divider, offline saves name the connection, quoted captions keep their line
  breaks. The approve path is untouched. Seven wording and behaviour questions are with the owner.
- **CI:** `review-stage-phone-browser.js` now does one untimed load per engine before the measured cases (the cold
  first WebKit case was at its 10 s limit on main too); no wait or check changed.

## Latest (session Permafive, 2026-10-29): five staff features permanent, no switch

- **Permanent for every signed-in staff member, never the client link (OPEN_REPAIRS 611, owner's go 2026-10-29):** the
  unread badges with Notes and Messages, caption history, the Production thumbnail title buttons, the staff phone polish
  and Frame.io comments in a card's Notes. 188 no longer reads `unread_badges_v2`, `caption_history_staff`,
  `thumbnail_title_buttons_staff`, `phone_polish_staff` or `frame_comments_in_notes_staff`; a missing, malformed or
  switched-off row changes nothing (`svStaffSignedIn`, 188). The five rows can be deleted once the merge is live.
- **Thumbnail titles status 403s:** opening a Production post no longer asks `thumbnail-titles` for the run status
  unless the person is an admin or SMM (about 60 refused reads a day before).

## Latest (SyncView supervisor, 2026-10-29): trial reels per-version routing, two new clients, Instagram allow-list opened

- **Trial reels:** every overnight finding fixed (#2444 OPEN_REPAIRS 588 to 601, #2445 602, #2446 603); option (a) for a client's change (#2434, 587); **per-version routing** (#2452, 605, the owner's yes): each live version has its own place, a reviewer is done when none waits for them, approved versions move on while a changed one waits for its new cut, the card shows the furthest place still waiting, the client link shows only versions through the team. Live-checked on the test client (SMM to Kasper 4.0 s, Kasper to client 2.1 s). Follow-ups #2455 (606) and #2459 (609): Kasper's own approve never says "another window", no coloured left edge on the version list, a client's drop on one line. Still behind `trial_reels_pages` (test client only); the owner tests next.
- **Test races fixed, never retried:** #2443, #2447 (604), #2449 (a fixed trial date went stale), #2453, #2457 (608); #2460 (610, open) fixes a real Messages bug: a forced inbox re-read asked mid-read was dropped until the 60 s net.
- **Client link:** "Open the thumbnail" card fits its tile when the thumbnail lives in Frame.io (#2456, 607). A quiet afternoon (no real-client approvals 11:38 to 18:46 UTC) was checked live on real links: Approve and Ask for a change render; clients were looking. `review_client_polish` was off for real clients for 5 minutes as a precaution and is back on.
- **Instagram upload:** the owner set `INSTAGRAM_UPLOAD_ALLOWED_CLIENTS` to `*`; the account id on the client profile is now the only switch.
- **Clients:** two new clients created through Create client (SMM set; brain briefs, filming plan Docs, ideas pipelines and Sheets ready; waiting on their forms and the first filming plan entries); one returning client moved to another SMM. A direct `smm_assign_client` / `client_profile_service_write` RPC queues the Sheet copy but does not send it: send it with the next client-profile-write or roster-write request (CLAUDE.md).
- **Five staff features** (unread badges v2, phone polish, caption history, thumbnail title buttons, Frame comments in Notes): two clean days for all staff; making them permanent is #2454 (open).

## Latest (SyncView supervisor, 2026-10-28 evening): trial reels rounds 2 and 3, Instagram trial reels and carousels, a returning client

- **Trial reels round 2 (#2409, OPEN_REPAIRS 561 to 565; #2410, 566) and round 3 (#2412, 567 to 575):** the owner's feedback rounds. Round 3:
  - a client's answer reaches the staff card at once (a fixed broadcast channel carrying a hashed card id; measured 0.4 to 0.8 s);
  - "Approved" on each approved version, and "Client dropped" wording;
  - the 24 h trial starts by itself when the card goes Posted (no start link), and winner and Undo work on a Posted card;
  - "+ Add" instead of the paste row; pencil then Escape no longer draws the list twice;
  - a double click on Approve answers one version only; plain words for the client on an error.
  Migration `trial_reels_client_pass` (studio_trial_versions.client_pass_at) applied live. Follow-ups (#2418, 577): "Client approved" for the team on a version only the client approved; no paste placeholder on a dropped row. Action matrix (#2413, 576): about 1,267 checks over every action on every surface. All live-checked on the test client; still behind `trial_reels_pages` (test client only). Winner after a real 24 h trial: checked about 2026-10-29 09:00 UTC.
- **Instagram upload:**
  - live for real clients on the allow-list (the server secret `INSTAGRAM_UPLOAD_ALLOWED_CLIENTS`, edited by the owner in the Supabase dashboard);
  - "Trial reel" switch (#2417): Post For Me `trial_reel_type: "manual"` only, so a trial reaches followers only when someone shares it in the Instagram app; Instagram refuses accounts that cannot post trials;
  - Carousel (#2419): 2 to 10 images and videos as one feed post (placement `timeline`). That this makes one Instagram carousel is unproven until the first real post.
  - The account id is read from `client_profiles.extra.postforme_instagram_account_id`, not the Sheet; the page's old "put it in the Sheet" advice is being reworded.
- **A returning client** (signed in June, quiet since July, back 22 Oct) was created through Create client with its SMM and 27-step checklist; brain and ideas pipeline being set up. Contract and payment not proven in HubSpot.
- **Team handbook:** `docs/ATLAS.md` is being made the full "how SyncView works" map for the brain (session Atlas).

## Latest (SyncView supervisor, 2026-10-28 morning): trial reels all on main, client link polish for all clients, staff features for everyone

- **Trial reels, builds 1 to 7, all merged** (last: #2366 build 6, #2367 build 7, #2403 fixes; OPEN_REPAIRS 514 to 560 range). Still behind `trial_reels_pages` (test client only). Live-checked on the test client by session Trialtest: card, Production Assets, the three review pages, Notes, Kasper's second layout (version tiles), and the client player (every version plays in place; dropped or foreign links refused). Still to check live: picking the winner after a real 24 h trial (throwaway card, about 2026-10-29 09:00 UTC). The owner tests next.
- **Speed (#2391, OPEN_REPAIRS 554):** trial-reels reads about 170 ms, list about 230 ms, writes about 225 to 350 ms of server work.
- **Off-card read (#2399, OPEN_REPAIRS 557):** trial-reels answers a read of a card whose switch is off with 200 `{enabled:false}` instead of a 409; the Production review packet counts trial-reels reads as reads. The "Production polish gate (push)" lane was red after every merge from 12e8c87 (27 Oct 22:09 UTC) to this fix (28 Oct 06:3x UTC); green since.
- **Staff switches take `{"all": true}` (#2374, OPEN_REPAIRS 544): merged. (Since 2026-10-29 the five below have no switch at all; see the Permafive section above.)** The five staff features (unread_badges_v2, phone_polish_staff, caption_history_staff, thumbnail_title_buttons_staff, frame_comments_in_notes_staff) read `{"all": true, "staff": [14 ids]}` since 2026-10-28 04:0x UTC; the 3-hourly watcher checks them until 2026-10-29 15:30 UTC, then the supervisor proposes making them permanent.
- **Sheet fit for everyone:** `sheet_fit_v1` = `{"all": true, "staff": [the owner's two ids], "clients": [test client]}` since 2026-10-31 ~22:45 UTC (owner's go after trying it), desktop only (#2475, #2477). Rollback: remove `"all"` (or delete the row).
- **Client link polish for all clients:** `review_client_polish` = `{"all": true, "clients": [test client]}` since 2026-10-28 06:26:22 UTC, after live checks at 1440 and 390 and the Notes fixes (#2381, OPEN_REPAIRS 545). Watched 3 days (until 2026-10-31 06:30 UTC). Rollback: `{"clients": [test client]}`.
- **Client captions in Collaborative mode (#2370, OPEN_REPAIRS 540):** a client may type the caption on the Sheet again while Collaborative mode is on; read only when it is off. Live-checked.
- **Fewer "new version" prompts (#2389, OPEN_REPAIRS 552; #2402, 558):** a tab someone is working in is asked once, an hour after a newer version appears, never mid-draft; Dismiss holds; a signed-out tab follows the same rules unless a role key is typed. Live-checked.
- **Production comment 403s (#2376, OPEN_REPAIRS 543):** a cold link to a batch parent asks for no thread. Batch-parent denials since the publish: 0 (re-read after midday).
- **Test races fixed:** Leads No-show touch target (#2401), staff phone final pass and collections (#2400), refresh-skeleton address (#2404).

## Latest (SyncView stand-in, 2026-10-27 night): own test client on Today, CRM live, trial reels building

- **Own test client on Today (#2350, OPEN_REPAIRS 511):** live. A staff member's own roster row brings their test client onto their Today and "My clients"; nobody else sees it. Measured against the live database client list.
- **Leads CRM:** migration applied (owner, SQL editor), merge lane released `crm-leads` (run 40415271211), answers 401 without a key.
- **Trial reels:** `studio_trial_versions` applied live (connector). The studio follow-up (#2354) is merged. SyncView's build is a stack of unmerged PRs (#2356 function and migration, #2357 card, #2359 Production Assets, #2361 review page), behind `trial_reels_pages` for the test client. **The owner holds every trial reels merge.** Plan: #2352 (OPEN_REPAIRS 513).
- **Midnight test fix (#2360, OPEN_REPAIRS 517):** the unread-badges test is pinned to one clock. No user ever saw a wrong day line.
- **Client link unread badges (session Clientbadges, OPEN_REPAIRS 541, PR open, not merged):** the client link's Sheet and Notes get the team's round-8 badges and Notes, behind `review_client_polish` (test client only; no new switch). The kept differences are listed in 541.
- **Staff switches take `{"all": true}` (OPEN_REPAIRS 544, PR open, not merged):** every `{"staff": [...]}` switch read in 188 also takes `"all": true`, meaning every signed-in staff member and never the client link. After the merge the supervisor writes `{"all": true, "staff": [...]}` into the five switches the owner turned on for everybody.
- **Open, main red:** `test/frame-comments-in-notes-browser.js` phone check "no Frame.io request before the dialog has painted" failed once on main 577e593 after passing on its PR. Session Framenotes is root-causing it.
- **New client onboarding:** one standard-funnel client (form 26 Oct) is being onboarded through Create client and the 27-step checklist (session Onboard).

## Latest (SyncView stand-in, 2026-10-26 evening): card saver back on, Samples links fixed, Frame comments in Notes

- **Card saver re-widened** (owner's go, 19:37 UTC): `calendar_card_write_clients` = `{"all": true, ...}` again. Clean
  run 1 at 21:31 (228 saves, all 200, no 5xx, no Calendar refusals).
- **Samples links (#2345, OPEN_REPAIRS 509):** live 20:24. The live Tier 0 re-proof is 13 of 13 (#2348, OPEN_REPAIRS 510).
  The dawn check had missed it because it serves main from the runner; the repeat guard is
  `test/samples-client-link-review-stage-browser.js`.
- **Sheet parity (#2346):** skips test clients other than the main one (owner: the Sheet is a backup only). Green.
- **Frame.io comments in Notes (#2347, OPEN_REPAIRS 512):** merged, and `frame_comments_in_notes_staff` is created for
  the owner's two staff ids. Live read-only check: the comments read and the five-minute keep work. The rows themselves
  have not been seen live yet, because the test client's only Frame video has no comments.
- **One staff member's client grants:** the owner removed their seven `smm_also_sees` rows (the table is now empty). Their own test client
  on Today is #2350 (OPEN_REPAIRS 511), still being checked against the database client list.
- **Leads CRM (#2351):** merged. The `crm-leads` function is held until its migration is applied: the connector stalled,
  so the owner runs it in the SQL editor. Then the merge lane runs with `migrations_applied=true` for e493b2bf.
- **Studio trial reels (#2349):** merged by the studio lane. Its `studio_trial_versions` migration is not applied yet.
  SyncView's plan is #2352 (OPEN_REPAIRS 513, do not merge), in its round 3 of pictures. Nothing is built.

## Latest (2026-10-26): Leads CRM step 1 built, waiting on its migration (#2351 merged; migration not applied yet)

- New page `/leads` (Kasper > More > Pipeline & Admin > Leads), admin only: Pipeline by stage with drag to
  move, and a person panel with next step, notes and timeline. Today, Sequences and Systems say "coming next".
- Tables in `supabase/migrations/20261026120000_crm_leads.sql`, no browser grants; the `crm-leads` function is
  held by the merge lane until **Lighthouse applies that migration** (steps in
  [`docs/features/CRM_LEADS.md`](../features/CRM_LEADS.md)). No people are imported yet; `scripts/crm-import.js`
  is run by a person.

## Latest (2026-10-26): Frame.io comments in Notes without the player (session Framenotes, OPEN_REPAIRS 512, #2347 merged)

- Staff behind the new switch `frame_comments_in_notes_staff` (`{"staff": [...]}`, created 2026-10-26 21:35 for the owner's two staff ids) see a card's
  Frame.io comments in its Notes even without the player, read after Notes paints and kept five minutes; a failed read
  is one muted line. With the player it was already live since #2120 (Cinema); that path now keeps its read too.
  Never the client link. Comments on older versions of a Frame.io version stack are still not shown (function change).
  Test: `node test/frame-comments-in-notes-browser.js`.

## Latest (SyncView stand-in, 2026-10-26): card saver rolled back; morning robots green again

- **Card saver rolled back (15:33 UTC); re-widened 19:37 UTC on the owner's go (block above).** `calendar_card_write_clients` is
  `{"clients": [test client, the owner's two clients]}`; every other client's staff saves go to calendar-upsert.
  - Trigger: one staff status save on a real card got no answer within the page's 20 s at 15:25:27 (standing rule:
    any refused staff save rolls back).
  - Cause (session Hang, OPEN_REPAIRS 508): a one-off 130 s platform stall on the function-to-gateway hop. The gateway
    timed that request at 319 ms. 1 of 2,666 saves took over 10 s in 3 days. calendar-upsert has the same exposure.
    The intended change never landed.
  - #2343 (live 16:09, calendar-card-write v8): refuses with 503 too_late before writing after 15 s, so a stall
    before the write (like this one) can no longer write after the page said "not saved". A stall during the write
    itself (the PATCH or the comment-merge call) is still not covered (OPEN_REPAIRS 508).
- **Hidden red robots.** The schedule-fallback guard's stand-down copies showed green over red timer runs.
  - #2339 (OPEN_REPAIRS 505): the calendar nightly, 3 stale probes. Green again: 63 of 63.
  - #2340 (OPEN_REPAIRS 506): the dawn check, 4 stale checks. `mirror_timer_failure` is now on for 8 lanes.
  - #2341 (OPEN_REPAIRS 507): the seven other lanes, entry below.
  - No real users were affected by the stale probes.
- **Backup freshness (#2342):** the freshness step stops downloading snapshots that cannot win. 14 s instead of
  19 min; the job went from 21 to 2.7 min. It would have passed its 25-minute limit around 29 to 30 Oct.
- **Ledger counting (#2338, OPEN_REPAIRS 504):** `calendar_post_events` writes a card-level row plus one per component
  per save, by design. Count approvals by `approve_%` or distinct post_id, never raw rows.
- **Open for the owner:**
  - (done 19:37) re-widen the card saver;
  - (done, #2346) the second test client missing from the Sheet: parity now skips test clients other than the main one;
  - (done) Tier 0 re-proof (session Reproof, OPEN_REPAIRS 510): all three rows pass on the live site. Every client's
    Samples link had opened the Calendar since 18 Oct (OPEN_REPAIRS 509), fixed by #2345 and live 20:24 UTC;
  - try phone polish rounds 1 and 2.

## Latest (2026-10-26): the seven lanes that were red under green schedule rows (session Underneath, OPEN_REPAIRS 507, PR open)

Report: [`docs/audits/2026-10-26-hidden-red-lanes.md`](../audits/2026-10-26-hidden-red-lanes.md).

- **Backups are being taken.** There was a real 51-hour gap from 10 to 12 Oct (fixed by #2046,
  entry 409).
- **The backup job was about to hit its 25-minute limit.** Its freshness step downloads every
  snapshot in the folder and grew from 5.6 to 18.9 min in two weeks. Fixed in #2342: older
  snapshots that cannot win are no longer downloaded.
- **Card vs work item drift (70 reds) was real.** Four cards drifted from 13 to 17 Oct, including
  one client's change request missing from Production for about 20 h. Both causes were already
  fixed (#2114, #2140), and it has been green since 17 Oct 15:27.
- **The Sheet mirror is one test client behind.** It was seeded straight into the database on
  21 Oct, and nothing reads those tabs. Owner or Lighthouse: copy its two rows through
  `roster-write`, or archive the seed. Until then the lane stays red.
- **The rest were check, runner and host problems.** The Samples nightly unit cap is now 600 s;
  the ledger rows are restated; thumbnail scan 5xx blips recovered on the next run.

## Latest (SyncView stand-in, 2026-10-25 evening): phone polish rounds 1 and 2 live for the owner

- **Phone polish round 1 (#2332, session Grip, 19:46 UTC):** the same phone design, made smoother (the owner turned
  down the redesign mockups the same day and asked for the current design made better). Phone width only. Staff,
  behind the new switch `phone_polish_staff`, created 19:47 UTC for the owner's two ids (copied from
  `unread_badges_v2`, read back). Changes:
  - Notes moved under the statuses on an opened post, and the picture is shorter (180 px).
  - The note Delete is a quiet bin at the end of the row (still 44 px, still asks first).
  - The Messages list shows the last message on two lines.
  - Production rows keep the avatar on the title line.

  Client page, behind `review_client_polish` (test client only):
  - The video is shorter, so Approve and Ask for a change are on the first screen.
  - Waiting post names show on two lines.
  - The caption character count is gone.
  - The note cross is 44 px.

  Desktop is unchanged (computed styles identical). OPEN_REPAIRS 501. Test
  `docs/syncview-design/tests/phone-polish-browser.js`, run in CI in staff-phone-rules part 1. Rollback: delete the
  row or set `{"staff": []}`. Grip continues with round 2.
- **Phone polish round 2 (#2336, 21:58 UTC, same switch):** the Sheet's first post starts higher (all 9 posts fit at
  360 px), the empty band under each note's words is gone, and Messages' Close is a 44 px cross so the title shows
  whole at 360. OPEN_REPAIRS 503. Grip stopped after round 2. Left alone because they would change the design or
  wording: label wrapping in Messages, the full-width status bars, the two conversation headers, the always-shown
  "Finish reviewing". Next: the owner tries both rounds, then widen or adjust.
- **CI browser installs (#2333, #2335, OPEN_REPAIRS 502):** three jobs were cancelled at their timeout on 25 Oct
  because `playwright install --with-deps` fetched its system libraries from the apt mirror at about 96 kB/s. Every
  browser workflow now installs through `.github/actions/playwright-browsers`: the same libraries (playwright 1.56.1's
  own list), offline from a .deb cache keyed on the runner image version, with the browsers from an ms-playwright
  cache. Only a miss goes to the mirror. Installs went from up to 21 min to 15 to 40 s. The first scheduled runs
  (nightlies, dawn-check) are the last proof.

## Latest (SyncView stand-in, 2026-10-25 night): three merges

Behind switches that name only the owner's two staff logins, or only the test client, except #2323 (everyone).

- **A fresh tab opens what its address names (everyone, #2323, 01:25 UTC):** a card's "open in SyncLinear" button
  sometimes showed the Calendar. The runtime-switch read moved any page still reading its starting `'home'` to the
  Calendar while Analytics is hidden, before the boot router had routed (a slow staff key check lost the race). It now
  moves only a page that has routed. Any fresh tab was exposed (/workload, /kasper, the bare address). OPEN_REPAIRS 496.
- **Unread badges round 9 (`unread_badges_v2`, #2324, 01:57 UTC):** no Messages-button hover; the button counts new
  only; a Notes reply's mark clears when production-write commits (the card copy saves behind it, a failure still
  says so); a note sent while the notes load is taken and sent when they finish (10 s cap); a card last seen empty
  opens without the skeleton for 10 minutes. OPEN_REPAIRS 497.
- **Review round 3 (#2325, 02:29 UTC):** see the heading below. The client "still open" rule (a team message waits
  until the client answers) is the owner's call: keep it, a client-side "No reply needed", or count questions only.
- Live check (session Ninecheck): publish green, live bundle carries #2323 and #2324, no 5xx, refusals only from
  automation, the three new browser suites pass on built main.

## Latest (SyncView stand-in, 2026-10-24 evening): what went live during the day

All of this is behind switches that name only the owner's two staff logins, or only the test client, so nothing changed
for the team or for real clients unless it says "everyone".

- **Kasper's Messages inbox (everyone, #2311):** it answered 503 on every open since at least 2026-10-21, because one
  read sent 500 post ids in a single URL. Reads are now split (200 ids / about 6 kB). Live since 12:59 UTC, with no
  errors since. Confirmed on his own login on 2026-10-25: 14 inbox reads between 14:03 and 14:22 UTC, all allowed and
  200.
- **A random red staff-phone check (#2315):** the header Messages count rewrote unchanged values and woke the phone
  bar's page scan. It now writes only on change.
- **Unread badges rounds 6-8 (`unread_badges_v2`, owner's two ids; #2312, #2314, #2316, #2319, #2320):**
  - card badge: something new is the picture with a corner count; read but open is the plain number; the hover is
    sized to its content;
  - Notes and Messages: first names, quiet status words, actions as plain words on hover; no "Waiting for your
    answer", no "Needs you", no "Not done", no Mark unread; no Reply on a change request (owner's call, with 47 earlier
    team replies under change requests measured);
  - Messages: day lines, one "New" line, Reddit-like threads, attachments shown, a plain × close;
  - a spinner instead of "Sending..." / "Saving..." on every staff send or save path (shared `svBusyHtml` /
    `svBusyText`, ratchet `test/no-sending-words.js`).
- **Caption history polish (`caption_history_staff`, #2313):** no arrows and no Changes / Clean text toggle, icons on
  their line, no "Mostly rewritten", a quiet note.
- **Client review page (`review_client_polish` = the test client only, row written 17:53 UTC; #2317, #2318, #2321):**
  - Approve shows its check at the click and rolls back on a refusal, with no wait cursor;
  - a sent change keeps its box open, and queued changes survive a reload;
  - a spinner instead of "Sending"; a bare × with a confirm to delete;
  - notes as quiet rows with day lines;
  - client replies threaded under the team comment they answer (parent_id; no server change).
  Not yet seen live: a real client's threaded reply on a linked part. Widening the switch is the owner's call; that is
  also when the switch-off words come out and the ratchet baselines for 185, 190, 195 and 280 go down.

## Latest (SyncView stand-in, 2026-10-24): what went live overnight

Checked against main (5e86358), the deploy lanes and `syncview_runtime_flags` on 2026-10-24 07:40 UTC. Each change had a
read-only live test session after it went live; all passed. Counts only.

- **Truth docs**: `docs/truth/BRIEFING.md`'s stamp expired at midnight and failed unit (1) on every PR; it was re-read
  live and re-stamped (#2308). Next expiries: ENDPOINTS and LINEAR on 2026-11-06.
- **Notify client tags the client** (#2302): 29 of the 33 clients with a private channel have a linked Slack person
  (18 by email, 11 by channel membership); the owner's own end-to-end test on the test client passed.
- **Thumbnail title buttons** (#2303): live 02:10, migration applied, `thumbnail_title_buttons_staff` = the owner's two ids.
- **Messages badge from page load** (#2300): live 03:09 for all staff; `production-comments` serves the inbox list over
  `GET ?action=inbox`. First signed-in reads 200 at about 05:00.
- **Caption history** (#2304): live 05:12, migration applied (without its three no-op `drop trigger if exists` lines,
  which the database tool's approval prompt could not get past), `caption_history_staff` = the owner's two ids; the
  owner's first redo with a note was recorded correctly.
- **Create Post "Not assigned"** (#2301): Section 4 release green 04:51 (production-write v129, deliverable-write and
  batch-write v82); `editor_suggest_last` names the one outsourced editor.
- **Unread badges round 5** (#2309): live 05:02, `unread_badges_v2` = the owner's two ids, desktop only; Slack photos are
  fetched only on reads that ask for them.

## Latest (SyncView stand-in, 2026-10-23): what changed since the 2026-10-21 block below

Checked against main and `syncview_runtime_flags` on 2026-10-23 22:35 UTC. Counts only.

- **Card saver** went back to three clients on 2026-10-22 15:41 UTC after three staff saves were refused because the page's "is saving on" check timed out; #2281 (the check waits longer and tries more often) went live at 17:12 and `calendar_card_write_clients` is `{"all": true, ...}` again since 17:26. The 3-hourly watcher has counted 10 clean runs since.
- **Calm Workload**: a client row's deadline dot is green again when every video has 3+ working days of buffer (#2296, live 2026-10-23 21:31, checked on the live site: 52 desktop rows and 10 phone rows correct, light and dark).
- **Filming plan helpers**: `pipeline-google` reads company-wide files named in a setting (#2291); `pipeline-social` (ScrapeCreators: TikTok, YouTube, Reddit search, transcripts, account and channel lookups) is live (#2293, #2294, #2295).
- **Supervisor**: a stand-in session runs the SyncView lane until 2026-10-24 night; dated detail in `synchro-pipelines/supervisor/history/syncview/`.

## Latest (SyncView project, 2026-10-21): what is live since the 2026-10-17 block below

Checked against main and `syncview_runtime_flags` on 2026-10-21 04:30 UTC. Counts only.

- **Review page** is on for every client and for Kasper (`review_stage_client_pages` = all), since 2026-10-18. Kasper layout 2 is on for Sidney's two ids and Kasper (`review_stage_kasper_layout2`, #2261 and #2264, Undo about 6 s after Approve until Kasper has feedback).
- **Card saver** `calendar-card-write` is on for every client's staff saves (`calendar_card_write_clients` = `{"all": true, ...}`) since 2026-10-21 00:02 UTC, after 34 clean watcher runs. A 3-hourly watcher reads the logs and the write-refusal log; any refused or failed save rolls it back to the test client plus Sidney's two clients. Client review links still save through `calendar-upsert`.
- **Calm refresh, no switch:** a background refresh no longer moves, flickers or unfocuses the page on the review pages (#2270) and Workload and Production (#2271). Today and Calendar were measured and already behave. Not covered: Messages, Samples, Time off (OPEN_REPAIRS 474).
- **Kasper fast boot** (`kasper_fast_boot`, #2265, #2268, #2269): on for Sidney's two ids only; Kasper is added when Sidney says.
- **Today** shows captions sent back for tweaks (#2263). **Workload calm view** is on for staff (`workload_calm_staff`).
- Everything above is live; the supervisor lane is the SyncView project (Lighthouse stopped 2026-10-20 17:50 UTC). Dated detail: `synchro-pipelines/supervisor/history/syncview/`.

## Client review page polish, behind `review_client_polish` (session Porch, 2026-10-24): live since 2026-10-24 (#2317, #2318), switch row on the test client only

On the client review link: Approve morphs into a spinner and then a check, faster from press to check (about 700 ms
against about 850 ms offline under the same server times); a sent change request keeps its box open and empty for the
next one; no "Sending..." text, a spinner; a cross on hover to delete one's own note, with "Delete this note?". Switch
`syncview_runtime_flags.review_client_polish` `{ "clients": [...] }` or `{ "all": true }`, absent = off; meant for the
test client only until the owner widens it. OPEN_REPAIRS 490; test `node test/review-client-polish-browser.js`.
A second PR on the same switch shows the client's notes in the staff side's round-6 quiet design (rows, day lines, quiet
status words, Reply on hover on team comments): OPEN_REPAIRS 491, test `node test/review-client-notes-browser.js`.

## Client review page, round 2 behind `review_client_polish` (session Porch, 2026-10-24): live since 2026-10-24 20:44 UTC (#2321), test client only

The owner's feedback from the test client's link: a client's Reply sits under the team message it answers (no server
change; production-write already accepts a client's parent); Approve shows its check at the click and rolls back on a
refusal (press to check 1.8 s to 0.12 s offline with live server times); "Sent" at once; the delete cross is a bare
cross; a grouped follow-up does not repeat "Change request". OPEN_REPAIRS 495.

## Review round 3 (session Porch, 2026-10-25): live since 2026-10-25 02:29 UTC (#2325)

Kasper's Review Session gets the client page's polish (check at the click with a rollback, the change box stays open
with "Sent" at once, a spinner only after 1.2 s, threaded replies in the team's own threads) for the staff members on
`unread_badges_v2` only (gate `svRsKasperPolishOn`, 188). The client review page gets the staff round-8 notes badges
behind `review_client_polish`, read from this browser's own seen marks. OPEN_REPAIRS 498. Built, not merged
(OPEN_REPAIRS 500): the owner's rule that a read team comment waits for the client (the plain number) only when it asks
a question; an informational note never counts.

## "Notify client" tags the client (session Tagline, 2026-10-23): live since 2026-10-23 23:42 UTC (#2302), migration applied

The Slack alert starts with an at-mention of the client's linked Slack person (Kasper > Clients, new field "Slack
person to tag"), so they get a real notification; with nobody linked it posts untagged, exactly as before. The
confirm box says who is tagged. Needs `migrations/2026-10-23-client-slack-mention.sql`; the functions cope without
it (untagged). On 2026-10-23 no client had a linked person. OPEN_REPAIRS 477 has the safe live test (the owner-only
preview to his own DM, with the test client linked to his own id).
## Create Post: "Not assigned", and an editor suggested last (session Blank, 2026-10-23): live since 2026-10-24 04:51 UTC (#2301), setting row on

Calendar and Samples Create Post offer "Not assigned" (the post is created with no video editor and shows in Workload's
Needs assignment); `production-write` accepts `unassigned: true` on video items. The setting row
`syncview_runtime_flags.editor_suggest_last` `{ "staff": [...] }` puts the named editors last in the picker; no row, no change.
OPEN_REPAIRS 478; tests `node test/intake-not-assigned.js`, `node test/create-post-picker.js`.
## Caption history on Calendar cards, behind `caption_history_staff` (session Versions, 2026-10-23): live since 2026-10-24 05:12 UTC (#2304), on for the owner's two staff ids

Owner: after "Regenerate with a note" he could not see how the caption changed. Every real caption change is now kept in the
append-only `caption_versions` (migration `migrations/2026-10-23-caption-versions.sql`, applied by hand; its trigger never
blocks a save). A history icon under the regenerate icon opens the approved pop-up (option C): one step per version, the redo
note, words taken out and added, and "Put this version back" through the normal caption save, with Undo. Switch
`syncview_runtime_flags.caption_history_staff` `{ "staff": [...] }`, absent = off. Earlier changes since 2026-09-17:
`scripts/caption-versions-backfill.sql`, by hand. OPEN_REPAIRS 482. Tests: `test/caption-versions-postgres.js`,
`test/caption-history-logic.js`, `test/caption-history-browser.js`. Not measured on the live site yet.
## Thumbnail titles from the filming plan, buttons in Production (session Titlecard, 2026-10-23): live since 2026-10-24 02:10 UTC (#2303), on for the owner's two staff ids

"Thumbnail titles" on a post's Sub-issues header and "Write title" beside Edit on a thumbnail sub-issue, behind the
new switch `thumbnail_title_buttons_staff` (absent = off). The run lives on the server (one per post), picks the plan
tab by the approved rule, writes only into an empty description or the old robot "Needs info" line, and asks before
touching anything a person wrote. With it, the background writer stops writing "Needs info" lines, private plans are
read through the service account, and tokens are recorded per run. Needs `migrations/2026-10-23-thumbnail-title-buttons.sql`
applied after merge. OPEN_REPAIRS 481; plan and decisions in `docs/syncview-design/mockups/thumbnail-titles/PLAN.md`.

## Kasper's tab boots fast, behind `kasper_fast_boot` (session Quick, 2026-10-20): merged (#2265), switch on for Sidney's two ids only, Kasper next

Owner: the refresh pill shows too often and is not needed, the video player loads late (mostly after a hard refresh), and the
tab must boot fast. Behind the new switch `syncview_runtime_flags.kasper_fast_boot` `{ "staff": [...] }` (off until the row exists;
the row was inserted 2026-10-20 for Sidney's two ids, Kasper is added after Sidney times a normal and a hard refresh): no pill, the review page's code and the player's switch start at page start, the first
card's video is warmed while the list loads, and a second visit shows a loader instead of the old page first. Offline test:
`node test/kasper-fast-boot-browser.js`. Not measured on the live site (OPEN_REPAIRS 470). The calendar reads behind the list
(about 2.4 s) are the next lever and are untouched.

Follow-up (OPEN_REPAIRS 471, same switch): the list no longer shrinks and comes back while the client list arrives during the refresh, and the posts before and after the one on stage have their video warmed, so next and back play sooner.

## Manager's Review tab asks once (session Settle, 2026-10-18): PR open

Owner report: on a part with open change requests, picking "Approve to Kasper" or "Approve to client" opened a second
pop-up ("Tweaks resolved, where to next?", with a checklist and a plain Approve). Now the pick is the answer: every open
change request on the part is marked done in the same save, with a toast "N change requests marked done" and Undo
(OPEN_REPAIRS 447). The manager's Review tab never offers a plain Approve; the chooser now only opens for Notes "Mark done" on the
last open request, where a review pass restored its four options (Kasper approval / Client approval / Approve / Mark done) as on main. The Notes panel opens at the newest message and stays
there. Test: `node test/review-stage-one-question-browser.js`. Other places that ask twice are listed in the PR for the
owner to decide (the card's status pills still leave open requests open; the client Sheet "Approve this post?" confirm).

## Connector studio_action, first action review_notes (session Reel, 2026-10-19): PR #2244 open

Owner's decision: one general Synchro connector tool, `studio_action(action, args)`, for every studio feature. New studio
features are added as actions (`supabase/functions/higgsfield-mcp/studioaction.mjs`), never as new tools, so nobody has to
press "Refresh tool list" again. An unknown action answers with the list. The `hf_activity` summary starts with `[action]`.
First action `review_notes` (args client, videos?, batch?, frameio?), so a studio session can "do the tweaks for videos 7, 8
and 12" of a client straight from SyncView. Per video: batch, number, title, brief, status, every note (SyncView card and
SyncLinear, shown once; Frame.io with the time in the video), latest edit link, raw footage folder, filming plan Doc, card
links, and a Frame.io download link for the latest edit (through `frameio-view/logic.mjs`). Writes nothing. Test:
`node test/higgsfield-video-cards.js`. After deploy: "Refresh tool list" once (lessons rule 4) and one live call on the test
client. A `tweaks` row in `hf_guides` is suggested in the PR for the connector supervisor to insert.

## Client link loading screen, second pass (session Dawn, 2026-10-18): PR open

Owner: the loading screen "still looks horrible, even on mobile". Measured on the live site, then fixed (OPEN_REPAIRS 442): a first
visit draws one review-shaped screen in light instead of four different ones; placeholders can be seen in light and dark; a client
whose last page had nothing waiting gets that page's shape; the shape follows the phone (checked at six sizes); the page's code
downloads beside the link check. Test: `node test/client-link-dark-first-paint-browser.js`. Supersedes point (4) of the Dusk
section below for links with an explicit `v=calendar`. Not done: first paint on slow 4G waits for the 1.5 MB page (build change).

## Messages inbox: what counts as new, New/All switch, live badge (session Hush, 2026-10-18): PR open

Automatic records (a client's caption-change note, anything the system writes) never count as new, never raise the badge. Kasper's inbox counts only staff messages; the managers' inbox keeps counting what people write to them. One New/All switch (opens on New, "No new messages" when calm). The badge refreshes by itself: realtime on the cards, a ping from other tabs, and a 30 s safety net. Server side in `production-comments/inbox.mjs` (auto-deploys on merge, no migration). OPEN_REPAIRS 443; test `node docs/syncview-design/tests/messages-new-view-browser.js`.

## Review-save checkpoints (session Checkpoint, 2026-10-18): candidate PR #2233 (ledger 444); live audit has failures

The recovery journal could be consumed by background recovery or another tab while its original save still needed it,
then report `repair_checkpoint_missing` after a native commit. The candidate shares a per-card browser lease between
native attempts, recovery and cleanup, re-reads queued groups, and retains an acknowledged snapshot for companion
binding. Storage refusals remain visible and no diagnostic code is hidden. The all-engine mocked suite passes 69 cases
at 1440 and 390. The separate live pass completed in all three engines at both widths, on client, SMM and reviewer
pages. It confirmed lost unsent caption/staff-note drafts on reload, unresolved interrupted saves despite retained
browser copies, inconsistent staff deletion and elapsed times over three seconds. Bundled Chromium video playback
failed; Firefox, WebKit and an additional installed-Chrome check played the same media. This is not a live all-clear
or proof of this unmerged candidate. The disposable card is archived through the app, both native work items were
read back in Backlog, and the three original test cards are unchanged. Lighthouse owns review and merge.
Findings, limits and exact reruns: [Checkpoint report](../audits/2026-10-18-checkpoint-review.md).

## Approve and Ask for a change answer at once (session Swift, 2026-10-19): PR open

Owner request: nothing may slow the moment someone approves, sends on or asks for a change. Measured in the offline fixture
(live not measured: no test-client link or staff sign-in was handed to the session): the page already reacted in about 20 ms, but
the pressed button showed only a spinner on its old words until the server answered. Now it says its result at once
("Approved", "Approved to Kasper", "Change asked"); confirmation polls and pauses are shorter (50 ms, 400 ms, 40 ms); a note sent
while the same part is still saving used to be lost and is now queued and sent when that save ends. The two writes of a save (status
write, then card write) stay in their order. Test: `node test/review-stage-instant-browser.js` (fails on main). OPEN_REPAIRS 446.
Still to do: re-measure on the live site with the test client after merge.

## Client link in a dark browser (session Dusk, 2026-10-18): PR open

Owner report: with dark saved, opening the client review showed a white loading screen, not in the page's shape. Four
causes, all measured on the live site (test client) and in the fixture. (1) A browser that had not yet seen this link
switched on painted light until the switch read landed (about 1 s of white); the head script now also reads the other
list the app already keeps (`sv-rs-on-clients`, written by every switch read, staff pages too, keyed by slug so any
spelling of the link finds it) and paints dark and review-shaped when it names the client or says all. (2) A switch read
that failed or timed out (it gives up at 4 s) made the app FORGET the link, so the next visit was white: a read with no
answer now leaves the memory alone. (3) The loading screen lacked the page's "?" button (the live page shows it, which
moved the tabs 49 px and shrank them on a phone), had the step and answer buttons at the wrong size and place, and the
phone's step row 12 px off: all now within 6 px at 1440 and 390, light and dark. (4) Still true and left alone on
purpose: a browser that has never read the switch (no list names the link) shows light until the read, because a client
link stays light when the new page is not on for it; and the app does not follow the operating system's dark setting
anywhere (the sun/moon button is the only switch). Test (fails on main): `node test/client-link-dark-first-paint-browser.js`.

## Upload form never loses a send (session Keepsake, 2026-10-18): PR open

Audit of the upload link and the Submit tab against every failure path (`docs/audits/2026-10-18-upload-form-never-lost.md`,
OPEN_REPAIRS 436, `node docs/syncview-design/tests/upload-never-lost-browser.js`). Fixed: a full or refused browser store no longer stops
typing or sending, no cross-tab lock no longer blocks a send, plain "Not sent yet / received" words, a refused saved send puts the
form back before it is discarded. New: `production-write` stores the raw request first in `intake_raw_submissions` and lists it for staff
(`intake_raw_list`); **the migration must be applied by Lighthouse** (the gateway copes without it). Not done: Safari and Firefox passes, a staff
screen for the list, archiving one live test batch on the test client.

## Review reliability (session Gauntlet Three, 2026-10-18): candidate, not merged

The owner reports the new review page is live for every client as of 2026-10-18; the test-only switch history below
is the earlier rollout record. Offline browser reproductions found concurrent/stale caption edits, lost caption and
staff drafts, hidden refused change-request words, plain notes that looked sent after refusal, false Saved badges,
a refresh/click race, an unhandled recovery rejection, an approval toast covering Kasper's Next post button, and
a refused Notes deletion claiming a native save had succeeded. Overnight stress also reproduced hydration recovery
racing an active approval's checkpoint; source repair now waits for that foreground card save and observes its errors.
Candidate repairs and the action/engine/width matrix are in
[`2026-10-18-review-stage-gauntlet-three.md`](../audits/2026-10-18-review-stage-gauntlet-three.md), run by
`node test/review-stage-gauntlet3-browser.js`. Cached old code and the full action/error cross-product remain unproven;
this is not a universal or live-backend assurance claim. No live writes were used.

## Client review page finishing touches (session Rail, 2026-10-18): PR open

The six open notes of client gauntlet 2, done (`node test/review-stage-finish-polish-browser.js`): Finish reviewing stays
off with a "Saving…" hint while an answer is being sent; the not-saved box speaks plain words (no "Linear issue", no raw
code; the code stays in the server-side refusal report); the speed button stays on the review page's vertical player
at desktop widths (1024 and up; the clock gives way, a phone keeps Full screen and drops speed); the client link opens
on Review whenever it is opened fresh (Back and Forward between tabs inside a visit unchanged); on the client's Month
and Week a post's thumbnail opens the in-app viewer (nothing opens for a post with no video); unsent change-request
words (and their part) are kept in browser storage per client link (`syncview_rs_drafts_v1:<client>`), cleared when sent,
when the post leaves the list, and after 7 days, and the page works with storage blocked. Still not done: a real
video or thumbnail answer on a real card (needs a staff sign-in).

## Client review gauntlet 2 (session Gauntlet Client 2, 2026-10-18): PR open

Live walk of the client link on the test client (196 checks, report `docs/audits/2026-10-18-card-gauntlet-client-2.md`).
Five small bugs fixed with a test (`node test/review-stage-gauntlet2-browser.js`): a post that leaves the list while the
client types is now named in a notice (the words used to follow silently to another post); unsent words are kept per
post; a long caption scrolls inside its card; Escape closes the Notes box and the not-saved box from anywhere on the
client link; arrow keys work with nothing focused. Not done: a real video or thumbnail answer on a real card (needs a
staff sign-in to put it back), and keeping unsent words across a reload (a design question in the report).

## Public "start here" page at /start (session Foyer, 2026-10-18 about 01:05 UTC): PR open, live once merged

`syncview.synchrosocial.com/start` is the page Synchro Social's social media managers send to clients and
videographers instead of the Google Drive folder of guides. It is standalone (`start/index.html`, `start.css`,
`start.js`, images in `start/assets/`), not part of the app build: no login, no app scripts, no backend calls, no
analytics, the font self-hosted. Round 2 (session Foyer 2, 2026-10-18 about 01:58 UTC, Sidney's feedback) made it a
short static page: it opens on "Start here" with a switch, "Review content" (the review tutorial, 1:19, in a copy of
the review page's player, straight from the Wistia MP4, no Wistia script, never autoplays) and "Upload content" (where
to upload, the five folder rules and the drawn folder tree). Below that, four large cropped pictures (watch / approve
or ask for a change / talk to your team / see what is coming), then questions. No scroll effects (the eye lens and the
scroll tour are gone). The old upload tutorial is off the page on purpose (it showed a real client's details and the
retired Linear step); a new upload video goes in the marked place in `#panel-upload` of `start/index.html` when it is
made. `#upload` and `#review` open a side; the older `#videographer` and `#client` links still work. Screenshots are demo data only (client "Alex Morgan",
analytics, the font self-hosted. It says what SyncView is, shows the review page through an "eye" that opens as you
scroll, walks through watch / approve or ask for a change / talk to the team / see what is coming, then plays the two
tutorials (review 1:19, upload 1:18) in a copy of the review page's player, straight from the Wistia MP4 files (no
Wistia script, never autoplays), with the five folder rules beside a drawn folder tree. "I am a videographer" (or
`/start/#videographer`) hides the client-only review video. Screenshots are demo data only (client "Alex Morgan",
four demo posts). Published because `start` is in `PUBLISHED_DIRS` (`scripts/pages-site.js`). Test:
`node test/start-page-browser.js`. To change the wording or a video, edit `start/index.html`.

Round 3 (2026-11-06, Sidney's feedback): the "What SyncView does" link is gone; Start here, the switch and the video
keep their place when you switch client / videographer; the four small pictures are replaced by three full light
screenshots (Review, Sheet, Month) with handwritten notes, and a phone version of each under 700px
(`start/assets/shot-*.webp`). Demo data only: a made-up client ("Bright Days Studio") and made-up post pictures made
with GPT Image. The videographer side hides "What you can do in SyncView".

## Client Month and Week bring back undated posts, read only (session Ledge, 2026-10-18): PR open

Owner decision, 2026-10-18: on the client link's Month and Week, posts with no date show again under "Not scheduled yet (N)",
as a read-only list above the grid (same pills as the staff Unscheduled list, no drag, no drop, no date control, reachable
by keyboard, hidden when there are none). A post opens exactly as a dated one does. The Collaborative-mode-off rule is the
same as for dated posts: an unfinished undated post stays hidden. Staff Month and Week are unchanged. This refines the
Pane section below, which removed the list for clients. Test: `node test/client-calendar-read-only-browser.js`.

## Client link Calendar is read only, video door opens the viewer (session Pane, 2026-10-18): PR open

Owner's two decisions, 2026-10-18, for the client link only (staff pages unchanged). (1) On the client Sheet the caption,
call to action and date are read only, Collaborative mode on or off (a blank "suggest a post" card the client is writing
stays editable); Month and Week no longer drag posts and no longer offer the "Unscheduled ... drag onto a day" list;
Notes still work; the new review page's caption edit for a post waiting on the client is a separate path and is
unchanged. Sheet card reordering (drag by the grip) was a separate, earlier owner decision and was not changed.
(2) The Sheet's Video button opens the Notes view with the video on the left and the notes on the right, behind the
same `frame_viewer_clients` switch as the staff Calendar; with the switch off, or for a link the viewer cannot play, it
is the old Frame.io link. Test: `node test/client-calendar-read-only-browser.js`.

## New review page, layout C (session Marquee, 2026-10-17): merged; owner reports all-client rollout on 2026-10-18

**Rollout update, owner report 2026-10-18:** the new client review page is live for every client. The limited-switch
readback dated 2026-10-17 below records the initial rollout. Pocket's phone work uses mocked fixtures only and makes
no live switch changes. Its phone coverage and repairs are in [the phone report](../audits/2026-10-18-review-stage-phones/README.md).

The owner approved the client page (layout C, "Guided stage") and the SMM and Kasper versions of it on 2026-10-16.
It is a new view beside the old one (`src/index/188-review-stage-switch.js.part` reads the switches;
`src/index/195-review-stage.js.part` is the page, its own on-demand area `reviewstage`, downloaded only when a switch
says yes). Turning a switch off brings the old page back on the next load. Test: `node test/review-stage-browser.js`.

**The switches** (rows in `syncview_runtime_flags`, read once per page, fail closed: missing, unreadable or the wrong
shape is the old page; the lists live only in the database):
- `review_stage_client_pages` `{ "clients": [...] }` or `{ "all": true }`: the client's review link and the SMM's Calendar Review tab for those
  clients. (Not named `..._clients`: several browser tests answer every `_clients` key with "on".)
- `review_stage_kasper_staff` `{ "staff": [...] }`: Kasper's Review Session, only for the signed-in staff member whose
  roster id or full name is listed.
- `review_stage_kasper_layout2` `{ "staff": [...] }`: Kasper's Review Session in its second layout (session Easel, 2026-10-20: a list of
  waiting cards on the left, every part of the card on stage at once, Finish reviewing and Close card at the top right). Same
  listing rule as the switch above, and it needs that switch to list the same person (it only changes the layout of a page that
  switch already shows). Wide screens only (1360 px and up); narrower, or missing, unreadable or any other shape: today's page.
  Default off; the owner turns it on for himself.
- `review_help_video_url` `{ "url": "https://..." }`: the tutorial video behind the client page's "?". Empty or missing
  hides the button. The video is made later by another session.
- `analytics_hidden` `{ "hidden": false }` brings Analytics back for everyone (session Curtain Seven, 2026-10-17).
  Missing (today: no row, no migration), unreadable, `{ "hidden": true }` or any other shape hides it: no Analytics tab
  in the staff bar, no Analytics / Content Calendar toggle on a client link, and a client link's Analytics address
  opens the Content Calendar. Read at boot in the same request as the switches above. No Analytics code was removed.
The initial test rollout used the test client in the first list and the owner in the second; see the 2026-10-18 owner update above for the client rollout.
The 2026-10-17 trial used the test client in the first list and the owner in the second. A read-only live check on
2026-10-18 confirms `review_stage_client_pages` has `all: true`: every client's review page is now enabled. The staff
Review Session uses its separate staff switch. Historical trial timestamps below describe that earlier rollout.

**The owner's decisions, 2026-10-16:** yes to the SMM and Kasper mock-ups, and to the five open choices:
(1) the arrow on Approve is faint at rest and firm on hover; (2) SMM caption edits save at once, as today; (3) Kasper's
"With the editors" folds at the end of the strip, and a card there opens read only with Ping editor; (4) Kasper's
conversation is team only, with no Client can see switch; (5) the stage uses the Notes view player (#2120), not a copy,
so session Encore's speed buttons and "Open in Frame.io" message (#2130) come with it (both merged 2026-10-17).
His review of the mock-ups, on all three versions: the strip scrolls sideways with the ordinary mouse wheel (trackpad
swipes still work, no scrollbar); no "parts to look at" list on the left (the step bar shows each part's state: green
check approved, orange change asked); steps look clickable (hand cursor, a soft fill on hover, one gentle glow on the
next step the first time the page shows, never repeated); the date sits at the stage's top left ("Fri 23 Oct") and
Kasper's "Back after tweaks, round 2" line stays under the title; the freed width goes to the stage; a "?" beside the
theme button on the client page opens a tutorial video in an overlay.

**Decisions made in the build (every save is the old page's own; no new write path):**
- Client "Finish reviewing" saves nothing: each answer is already saved when given; it opens the next waiting post.
- A client's caption edit changes the caption itself (since Curtain Eight, below) and a plain note tells the team; a
  YouTube title edit is still sent as a change request carrying the new text (a client link never renames a card).
  A title edit never approves. A caption edit, once sent, IS the client's answer for the caption step: it is approved
  once and the stage moves on, as Approve does (session Onward, 2026-10-18; a failed save approves nothing).
- A client's "Change my mind" on an approved part sends a note to the team on that part (a client link cannot reopen
  an approved part); the SMM's and Kasper's reopen it as a change request, as their old pages do. Exception since
  2026-10-31 (OPEN_REPAIRS 619): on a trial card's version the client approved, while the video is at Client Approval
  or Tweaks Needed, it reopens that version as a change for the editor, the same as "Ask for a change" on it.
- A client's "Take it back" on a sent change request is not offered (nothing on the old page undoes one).
- A plain note goes on the part on stage (every note belongs to a part of a card). The SMM's "Client can see" note uses
  the same outbox and card save as the Review panel's note, with the audience the Notes dialog gives it.
- "Tweaks are on Frame" is Kasper's ordinary change request with that message. "Approve after tweaks" asks for his note
  first (the old function needs one).
- A client link stays light everywhere except where this page is on: there the sun/moon button works (and the rest of
  that client link follows the chosen theme).
- Samples in Kasper's list carry the "Sample" tag and open a "Watch the video" link instead of the player.
- The old page's own confirmations and refusals still show (for example "Approve to client" before Kasper has seen a
  part, or a Linear-linked part with no work item behind it).

**Switches set 2026-10-17 about 09:05 UTC (Lighthouse, after #2131 merged as 06a59fe9):** `review_stage_client_pages` lists the test client only; `review_stage_kasper_staff` lists the owner's two staff accounts (by roster id); `review_help_video_url` is unset, so the "?" stays hidden. Deleting either row brings the old page back on the next load.

**Owner feedback of 2026-10-17 (session Curtain Two):** on a switched-on client link the new header is now the page's
only header on Review, Sheet, Month and Week (the old Analytics / Content Calendar toggle and the old calendar bar are
gone there; Organize and the card size sit in the header on Sheet, Month and Week; the pill toggle and the sun/moon
button never move), the page has no frame and does not scroll at 1440x900 on Review, Sheet shows only the sheet, and
there is no Analytics route for that client (an Analytics address lands on the Content Calendar). The "Watch the
video with its notes" hover tooltip is gone from the player doors (staff Sheet and Kasper too). The video step already
used the Frame.io player wherever `frame_viewer_clients` allows the client (live for the test client). Test:
`node test/review-stage-client-layout-browser.js`.

**Owner feedback of 2026-10-17, second round (session Curtain Three):** on that client page, desktop only, the Sheet's
row of cards sits in the middle of the space under the header (both ways) when it fits, and starts at the top and
scrolls when zoomed in past it; Organize and the card size have the header's pill fill in light mode; the "waiting
for you" strip ends at the header's right margin and fades out when more posts are to the right; a bare link (no
`v=`) reads the switch beside the link check, so a switched-on client sees the neutral check screen and then the
Content Calendar, never the Analytics skeleton. Same test file.

**Staff Review tab under the staff bar (session Curtain Four, owner feedback 2026-10-17):** for a switched-on client the
SMM's Calendar Review tab keeps the Calendar's own bar (the Review | Sheet | Month | Week toggle on the left, Notify
client, the menu), so the toggle sits in exactly the same place on all four tabs, and the new page draws no
"<client> Content calendar" heading of its own (the client switcher already names the client). The client link and
Kasper's tab are unchanged; with the switch off the staff page is today's. Test:
`node test/review-stage-staff-layout-browser.js`.

**Owner feedback of 2026-10-17 18:10 UTC (session Curtain Five):** with the switch on, the Kasper tab has one header
(title, Review Session / Messages / Filming Plans, More) at the same place on every section, and Messages opens inside
the tab with no Close button (the header's own Messages button and everyone else still get the Messages page); no
review stage (Kasper, SMM, client) scrolls the page when it fits the window (the page's 80px bottom padding goes while
a stage shows); and the stage reads the app's own colour tokens (one page background, one surface for the stage card
and the notes panel, one border, radius and shadow) in light and dark. Switch off or unreadable: pixel-identical to
main. Test: `node test/review-stage-one-system-browser.js`.

**Owner feedback of 2026-10-17 23:00 UTC (session Curtain Six):** (1) the old Review list no longer flashes on the
first Sheet to Review switch. It was the staff Calendar only (the client link was already clean): the switch was first
read when Review was clicked, so that first paint drew the old list until the answer came back. The switch is now read
as soon as the Calendar paints any tab for a client, and for a switched-on client the new page's code is fetched while
on Sheet, so the first click draws the new page at once. The live read takes 1.5 to 3.7 s, so a Review click before it answers
shows the Calendar's loader instead of the old list whenever this browser last saw the client switched on (a hint kept
in the browser; it never shows the new page by itself, and a client it does not list keeps today's instant old list).
Left as is: the very first visit from a browser that never saw the switch answer (Lighthouse, review of #2167). (2) The conversation panel is the approved phone-style chat on all
three versions, light and dark: bubbles with no outline or side bar, the viewer's own on the right in a soft tint of the
app's accent, everyone else's on the left on the page's own background (the panel stays the stage's one surface from
Curtain Five), the part tag and "Change asked" in the bubble's top line, Team only / Client can see under the note,
"Done" on handled requests, line breaks kept, and a very long note (a whole caption pasted as a change) folds after
seven lines behind "Show all". Only the look changed: what is saved, who sees it and the Team only / Client can see
switch are untouched. (3) The "new version of SyncView" bar keeps its place at the bottom of the window; while it shows, the review stage
makes room for it (shorter on a desktop, extra room under the page on a phone), so it covers neither the stage's Approve
and Finish reviewing buttons nor the client page's header. Switch off: every page as on main. Test:
`node test/review-stage-chat-switch-browser.js`.
**Stuck "Saving..." fixed (session Curtain Nine, owner feedback 2026-10-17 23:40 UTC):** the owner's "Approve to Kasper"
on the SMM's Review tab saved (every card save in that window returned 200 in under 2 s; nothing in the refusal log) but
the stage read "Saving..." for good. An approval that answered the card's last waiting part took the old page's
"remove the card" branch, which found no old card and never told the new page to draw again. That branch now hands
over to the new page (shared code, but the change only acts while the new page is on), and the stage also watches each
save itself: it draws again the moment the save ends, says in words after 8 s that the server has not answered, and a
refused save shows its reason with Try again (and the stage no longer moves on past a refused part). Test:
`node test/review-stage-save-browser.js`.
No more "Saving..." words (same session, item 2): the pressed button shows a small spinner (a slow breathing dot with
reduced motion) and the other buttons wait; the step's "Saved" mark and the spoken confirmation come when the server
answers, not on the click; and on a switched-on client link the old "Sending..." toast no longer shows for a first send
(it still shows for a held re-send). Screenshots: `docs/audits/review-stage-curtain-nine/`.
Smooth switching (same session, item 3): changing the part (step bar, the next part after an answer) or the post (a
strip chip, Finish) fades only the media; the header, strip, title, step bar and conversation stay on screen. The
conversation no longer replays its entrance animation on every redraw (only a new message rises; another post's
messages cross-fade softly), and the strip keeps its decoded thumbnails instead of making them again. Test:
`node test/review-stage-smooth-browser.js` (records every frame).
Finish reviewing (same session, item 4): once every part is answered it carries a soft green ring that breathes slowly
three times and then stays still (a still ring with reduced motion; a redraw never restarts it). The client link's own
"Approved" / "Changes sent" toast no longer shows on the new page (it covered Finish on a phone; the step's "Saved"
says it). Test: `node test/review-stage-finish-browser.js`.

**Owner feedback of 2026-10-17 23:40 UTC (session Curtain Eight), client page only:** (1) A client's caption edit
changes the caption itself: the same card save as a caption edit on the Sheet, also with Collaborative mode off (that
switch still guards the Sheet's fields; `_calClientReviewCaptionEdit` in `170` is the one exception, caption only). A
plain client note on the caption ("Changed the caption to: ... It was: ...") tells the team, so every page that shows
notes reads it and the SMM has the old text to put back; the new page draws it as the new caption with the old one
folded and struck through. The caption is never approved or sent back by the edit: it waits for the client's Approve.
The YouTube title is the card's name, which a client link may not change, so a title edit is still a change request.
(2) The client's message box: no "Is this a change?" prompt; the parts are clickable chips at the box's top left
(picked one turns the box orange with "Your team will edit it", as before; picking it again clears it); at the bottom
right "Send comment" (a plain note on the chosen part, or the part on stage) and "Ask for a change" (needs a part). Enter
sends a change when a part is picked, a comment otherwise. The SMM's and Kasper's boxes are unchanged. (3) The caption
edit box and the message box use the conversation's thin scrollbar (a local style; the app-wide one is Curtain Nine's).
The stage's caption card keeps line breaks. Test: `node test/review-stage-client-composer-browser.js`.
**Owner feedback of 2026-10-17 23:20 UTC (session Curtain Seven):** with the switch on, Kasper's tab has no "Kasper"
title and no "Updated" line, and only Review Session and Messages as tabs (Filming Plans is in More, under "Content");
the strip opens with a small list button (the count as a badge) instead of "9 to review" and the section labels, and it
opens his sections as a list (Urgent, Waiting for your review, With the editors with Ping editor; a row opens that post,
Escape or a click elsewhere closes it); the post heading is one row, "Client · Title", with no initials badge, and the
round ("Back after tweaks, round 3", or "First review") sits beside the date; a double click on the stage's video goes
full screen (all three stages). On the SMM's Review tab Notify client sits on the right beside the menu (the card size
control, invisible on Review, no longer holds the space). For everyone: a video opened from a play button (Sheet,
Month and Week play icons, the Review tab's "Watch video" preview, Kasper's Watch here) starts playing at once, with
sound when the browser allows it and otherwise muted with a "Sound is off. Click for sound" button; opened from the
notes (Notes button, a note's link, Messages) it waits for play as before. Analytics is hidden for everyone behind
`analytics_hidden` (above). Switch off: Kasper and the SMM page are today's. Test:
`node test/review-stage-curtain-seven-browser.js`; the older browser tests that open Analytics now answer
`analytics_hidden` with `{ "hidden": false }` (`test/fixtures/analytics-shown.js`).
**First paint on that client link (session Lantern, 2026-10-18 01:13 UTC; owner report: a dark page refreshed through a
white page with a small white card):** the browser now remembers the client links it last saw with the new page
switched on (`syncview_rs_paint_v1` in its own storage, a paint hint that grants nothing), so a refresh paints the saved
theme from the first frame and draws the page's own shape (header, strip, stage, conversation, within 3 px of the real
page at 1440 and 390) instead of the white check card. That shape stays on top until the page has drawn under it, then
fades out in 0.18 s (none with reduced motion), so the old review list no longer shows while the switch is read. When
the switch reads off, the link is forgotten and the page goes back to light and the old page. A link never seen switched
on keeps today's light check card. Test (records every frame, fails on main): `node test/first-paint-theme-browser.js`.
Not yet done (Lantern's next pieces): the staff pages and Kasper frame walk on the live site, one shimmer and spinner
family across the app, and a fade from skeleton to content elsewhere.
**Notes flash fixed (session Curtain Nine, owner feedback 2026-10-17 23:40 UTC):** on a switched-on client link the
Sheet tab's Notes opened the old dialog for up to a few seconds and then turned into the player view: nothing on that
page had read the player's switch (`frame_viewer_clients`) yet, so the first Notes click did. The client page now reads
it as soon as it draws, and a Notes click that still beats the answer waits for it (at most 2.5 s) before painting.
The shared player also takes its portrait or landscape shape on its first frame from the same picture already decoded
on the page (for everyone with the player; before, it painted landscape and jumped a frame later). Test:
`node test/review-stage-notes-browser.js`.
**Review page skeleton (session Curtain Nine, owner feedback 2026-10-17):** while a switched-on client's Review cards
load, the new page draws its own placeholders (strip chips, title, date, step bar, the media at a video's shape, the
buttons, the conversation) where the real parts land, within a few pixels (exact on a phone), instead of its header
over the old calendar loader. Shimmer stops with reduced motion. Skeletons elsewhere are session Mould's. Test:
`node test/review-stage-skeleton-browser.js`.
**One scrollbar for the whole app (session Curtain Nine, owner feedback 2026-10-17, for everyone):** every scrollbar
(text boxes, lists, panels, dialogs, the page) now looks like the review conversation panel's: 6px, fully rounded, no
track, the theme's soft thumb (`--scrollbar-thumb` / `--scrollbar-thumb-hover`, light and dark), darker on hover. One
shared block at the end of `020-styles-surfaces.css.part` (and the same rule inside the review page's shadow root);
the 31 per-place scrollbar rules are gone. A place that hides its scrollbar still does. Firefox gets
`scrollbar-width: thin` and the same colour (only where `::-webkit-scrollbar` is unsupported, so Chromium keeps the
rounded thumb). Test: `node test/scrollbars-browser.js`.
**Staff pages, first paint (session Lantern, 2026-10-18 01:40 UTC):** a staff refresh no longer reshuffles the header:
the client picker, Samples, Kasper and the Messages button show from the first frame (the app script still re-checks
each), every tab looks the way it will once the sliding highlight is ready (no bordered chips, only the page's tab lit,
Today included), Kasper and Workload show their own grey shape instead of a bare "Loading…" while their code downloads,
and on a phone Today, Templates, Filming Plans and Submit draw the phone title bar from the first frame instead of the
desktop header. Test (fails on main, 17 failures): `node test/staff-first-paint-browser.js`. Still showing late: the tab
icons and logo (one or two frames, images), and Kasper's own phone heading.
**One loading family (session Lantern, 2026-10-18 02:10 UTC):** every spinner in the shared styles turns at one
speed (`--sv-spin-dur`, 0.75 s; it was six speeds from 0.7 to 1 s) and every grey placeholder shimmers at one speed
and easing (`--sv-sheen-dur` 1.35 s, ease-in-out; it was four). Reduced motion stops every shimmer, slows spinners to
1.5 s and drops fades. Wherever a grey placeholder inside the page is replaced by content, the content fades in over
0.18 s instead of appearing in one frame. Tests: `node test/loading-family.js` (no spinner or shimmer with its own
number) and `node test/loading-fade-browser.js` (both fail on main). Not covered: the review page and frame viewer's
own sealed styles (other sessions'), and the small "updating" pulse dots.

**Still to do:** run `/dawn-check` and
`/master-test` with them on (they need the live site) and a side-by-side `/human-audit` against the mock-ups. The phone
layout follows the desktop one and has not been polished on its own (as the handoff said).

## Card saves end after 20 s (session Tether, 2026-10-18)

The Calendar card save fetches (`_calUpsertPost`, the client link's `_calUpsertFetchClientLink` and the pinned repair resend) now give up after 20 seconds and fail like any network failure ("The server has not answered. Your change is kept; try again."), so the review page's waiting line ends with Try again and the offline resend treats it like a dropped connection. What is sent is unchanged. Test: case 5 of `node test/review-stage-save-browser.js`.

## Loading skeletons match what loads (session Mould, owner feedback 2026-10-17 23:40 UTC)

The owner: "Every skeleton should match the actual shape of what is loading." Each page fixed gets a browser test that
measures the skeleton's boxes against the loaded page's (fixture data, 1px tolerance) and fails on the old skeleton;
before and after screenshots live in `docs/audits/skeleton-shape/<page>/`.
- **Staff Calendar, Sheet:** done. While cards load, no second made-up toolbar any more; the cards sit exactly where the
  real cards land, row for row (title, date, two links, caption, call to action, notes, Set all, three status rows),
  at the view's card size; phone shows the posts bar and the three-column tile grid; the first paint (before the app
  starts) has the real toolbar's items at their sizes and the same cards. Test:
  `node test/calendar-sheet-skeleton-shape-browser.js`. Not yet matched: the phone first paint (the whole phone header
  is drawn by the app, so the first paint still shows the desktop shell there), a saved small or large card size on the
  first paint (it draws the default size), and the staff client profile's Calendar tab, which shares the first-paint copy.
- **Client link, Sheet (session Tether, 2026-10-18):** done. The client link's Sheet drew the staff Sheet's placeholder;
  it now draws the client card at the loaded card's boxes (thumbnail, title, date, one link row, caption, call to
  action, Notes, the status chips; on the phone one full-width column with the Caption and Call to action headings and
  no "Loading your calendar..." line). Test: `node test/client-sheet-skeleton-shape-browser.js`. The first paint on a
  client link (before the app starts) is not matched.
- **Staff Calendar, Month and Week (desktop):** done. While posts load, the view's own header, day labels and grid are
  drawn with no posts and shimmer (it was a narrow unlabelled grid for Month, other-sized pills for Week); a Month row
  that gets a post grows at most a few pixels. Test: `node test/calendar-month-week-skeleton-shape-browser.js`. The phone
  keeps its own timeline skeleton (not yet measured).
- **Staff Samples, Sheet and Review (desktop):** done. Both drew three small list cards in the middle; the Sheet now
  draws a strip of cards at the loaded sample cards' boxes, row for row, and Review the loaded list's wide cards
  (thumbnail, title, the "needs approval" line, chips, two buttons). The Review count badge no longer makes the toolbar
  3px taller when it arrives (Calendar too). Test: `node test/samples-sheet-skeleton-shape-browser.js`. Not yet
  matched: Samples on phone, and the Samples first paint (still the old small cards; it cannot tell which tab opens).
- **Not reached yet:** Calendar Review; Today, Samples, Templates, Filming, Post, Workload, Linear,
  Submit, Messages, the old client page. The review page and Kasper's tab belong to sessions Curtain Nine and Seven.

## Latest (Lighthouse, 2026-10-17)

Newest first. Checked against main and the live database on 2026-10-16. When an item here is finished or moved into
the sections below, delete it from this block in the same PR.

**Day 2026-10-17 (Lighthouse, after the owner's morning answers):**
- **Merged and live:** #2147 (Team-link brain saves need a first name; the guide finds "broll"), #2149 (voice_cleanup
  stops an Auphonic production over 5 minutes; status 13 and 10), #2151 (studio toolkit reads the studio/ folder, top
  of the bucket as fallback), #2152 (client_brain offers a named non-owner caller at most one open client question from
  the brain's questions.md, Kasper both kinds, others team only, never the same one twice in 7 days; brain_change takes
  question_id; the live hf_guides brain row has the new section), #2153 (client review page: one header on every tab,
  toggle fixed, Sheet shows only the sheet, no Analytics for clients, full screen; the Frame.io player was already on
  the video step), #2154 (its live screenshots).
- **Merged and live (afternoon and evening):** #2150 (studio_transcribe: ElevenLabs transcription priced and sent
  from our own stored copy; migration 20261017160000 applied, private buckets transcripts 50 MB and
  transcribe-sources 400 MB; live check passed), #2156 (WAV length read only for plain PCM or float, so a compressed
  WAV can no longer be priced short), #2157 (a client slug with "&" gets a store name), #2160 (the caption writer also
  reads a written "Banned openings" fact), #2163 (a paid-for GPT Image is stored with three tries before
  delivery_failed), #2158 (client review page round 2: Sheet cards centred, even margins, visible pills, strip margin,
  no Analytics skeleton on a bare link), #2162 (also carrying #2161: the staff Review tab sits under the Calendar's own
  bar so the toggle never moves; one Kasper header on Review Session, Messages and Filming Plans; no page scroll on a
  review stage that fits; one colour system), #2164 (unit tests get one runner seat per part, 14 seats, after #2148's
  single seat made every PR wait about an hour). Live read-only check of the test client's link after #2162: one
  header and a fixed toggle on all four tabs, no Analytics, no scroll on Review and Sheet.
- **Outside this repo:** n8n "Sales, Booked Call to Meta CAPI" now sends the real page per booking calendar and skips
  referral and outbound_dm bookings (owner's go; N8N_EDIT_LOG); synchrosocial #182 (pixel: fbc/fbp on first events,
  DoctorEmailEntered, event ids, no events for test, referral or outbound_dm traffic).
- **Connector:** after a new tool deploys, people click "Refresh tool list" in the connector settings (then a new
  chat); removing and re-adding is never needed (lessons rule 4).
- **In progress:** the client tutorial video for the review page's "?" button (session Premiere; the owner approves
  the script, then the video; then `review_help_video_url` is set).
- **Supervisors:** inboxes, a shared board and daily history in synchro-pipelines `supervisor/`, and an Overseer
  session that audits them (owner's decision).

**Night 2026-10-16 to 17 (Lighthouse; the owner asked for full autonomy until his 8am report, decisions noted):**
- **Merged and live:** #2129 (filming pipeline passes; migration applied), #2132 and #2133 (entry-links-boot was red on
  every PR since #2085: three phone tests opened on the new picture grid, and #2121's Post tab made the header tab row
  re-fit itself every frame forever, an idle CPU loop for staff; fixed with a guard), #2134 (captions skip not-written
  voice facts; title banner matches; caption-generate, thumbnail-title-prompts, thumbnail-titles deployed), #2137
  (Connector PR 2: filming plan limited to the people on `fp_settings.pipeline_users`, file store and notes over the
  pass, brain snapshot; migration `20261017090000` applied, assert passed; higgsfield-mcp and pipeline-google deployed),
  #2141 (phone visual guards judge the settled page; the "Phone title must wrap" failure hit three unrelated PRs),
  #2136 (Turbo: PR checks run only what a change can break and split the slow jobs; main still runs everything),
  #2135 (client_brain: the whole brain when it fits 60,000 characters, first paragraphs and a named left-out list
  when not, a topic or fact id for one fact in full; focus.md always first), #2140 (Echo: a client's Request changes on
  a linked part now always reaches its work item; OPEN_REPAIRS 429), #2131 (new review page, see its section above),
  #2130 (Encore: Watch here picture plays, 1x/1.5x/2x and skip, no "Syncing" line, faster notes, centred play button,
  "Open it in Frame.io" on a playback error).
- **Merged later the same morning:** #2142 (Twin: test robots sign their card saves with the runner's staff key, so
  calendar-card-write accepts them), #2144 (connector: private addresses written in IPv6 form are refused; live check
  passed), #2139 (connector voice_cleanup through Auphonic; migration `20261017040000` applied, private `voice` bucket;
  answers "not switched on yet" until the owner adds `AUPHONIC_KEY`, and the project's global Storage upload limit
  must be raised to 400 MB before the first long file), #2145 (Probe: #2130 started the notes read one tick late, so
  for a moment after opening the Notes dialog Send looked ready and a note sent then was refused as "still loading";
  this turned three Calendar nightly probes red at 12:01; no real client affected; OPEN_REPAIRS 431).
- **Card saver:** stage B unchanged (test client plus the owner's two clients); 8 clean watcher runs, no real saves on
  the two clients yet (weekend), so stage C's count has not started.
- **Done by the owner (morning):** the one stuck card's work item moved to Tweaks Needed (the drift check is green
  again); `AUPHONIC_KEY` added and the global Storage upload limit set to 400 MB (voice_cleanup is on); Codex credits
  reset; GitHub production environment confirmed "main only".
- **Runner capacity (fixed):** #2148 (session Throttle, owner's go) gives pull-request jobs 12 shared runner seats with
  `queue: max`, so the 5-minute production lanes no longer queue behind PR tests (the sender had 90 of 589 runs
  cancelled over 48 hours); the schedule guard runs only on timer runs and still fails closed (Lighthouse's fix on top).
  An uncontended calendar PR run now takes about 20 minutes instead of 12.

**Evening 2026-10-16 (Lighthouse, checked live):**
- **First Section 4 release through the new lanes SUCCEEDED** (manual merge-lane run 38953309940 at `27ce2100`, 19:13 UTC):
  the Section 4 run 38953471717 verified the sealed backup, then deployed and verified `production-write`,
  `deliverable-write` and `batch-write`; `production-comments` deployed and attested after it. The server halves of
  Swift #2089 (Messages) and Scribe #2096 (notes) are live. The earlier failure was most likely the bundler image pull
  being rate-limited; #2117 (Mechanic) pre-pulls it by digest with retries and a second registry and publishes the
  CLI's own failure reason (OPEN_REPAIRS 425).
- **Live by merge:** #2113 (Nano Banana switched off; live check: a price_check for it answers "switched off" with a GPT
  Image price), #2116 (Open in Calendar button in Production), #2119 (Calendar and Samples card buttons: play icon for
  the video, picture icon for the thumbnail).
- **Studio:** version 0.3 in the `studio` bucket; a real Chelsey cut was made through it on the owner's computer.
- **Live by merge, later that evening:** #2121 (Post tab), #2122 (labelled Open in Calendar button), #2120 (Cinema: one
  view for video and notes; merged 20:37 UTC, and Lighthouse set `frame_viewer_clients` to `all: true` at 20:40 UTC once
  Pages had published), #2115 (video profiles; merged 21:22 UTC, on-merge deploy green; the first client video profile is
  to be saved through `studio_profile_save` by the connector supervisor). Then #2094 (Anchor: the production-polish suites wait
  for the page to finish loading instead of guessing; OPEN_REPAIRS 426) and #2087 (Thumb: phone Workload opens as an
  agenda with per-person queues, Week and Month keep the native planners, filters in a bottom sheet; phone-scoped only).
  Thumb's #2085 (phone Calendar and Samples) waits on Thumb (now red on the dialog backdrop browser test).
  #2126 (pipeline-google moved here from synchro-pipelines; on-merge deploy green, live version 26).
- **Card saver, stage B (23:34 UTC):** session Vigil Round made a full round of real staff saves on the test client
  through `calendar-card-write` (every save landed, Retry fix confirmed, no refusals), so `calendar_card_write_clients`
  now holds the test client and the owner's two own clients. Everyone else follows after 8 clean watcher runs that
  include real saves on those two. A component status change also writes a card-level ledger row; that is the old
  saver's behaviour too (130 of 368 status changes in 7 days), not a new-saver regression.

**Live (session Encore, #2130 merged 2026-10-17, OPEN_REPAIRS 427): the owner's five points on Watch here.**
The frozen picture with sound was the card's thumbnail left on top of the playing video (now hidden once the video has
a frame); a file that plays sound but no picture switches to the small H.264 copy. Speed 1x/1.5x/2x and 5 s back and
forward in the player; the "Syncing this thread" line is gone (Send is just disabled while the thread loads); the notes
read starts when a door is pointed at and beside the link check; the card's play button sits in the middle of the
thumbnail; when the video cannot play properly the player says "Having trouble playing this? Open it in Frame.io"
with the link (point 6). Page only, no function change.

**Live (session Cinema, 2026-10-16, #2120): Watch here, one view for the video and its notes.** Every door (the Notes
button, the Sheet's play icon, the Review tab's video preview, Kasper's "Watch here") opens the card's Notes dialog with
the player on the left (on a phone, on top). Nothing plays until play is pressed (bottom centre of the player). Staff
see the Frame.io comments as rows in the notes list, in time order, marked "Frame.io", with clickable video times; a
client link never does. The old pop-up and the in-place player on the Review tab are gone. No function
change; `frame_viewer_clients` is on for every client since 20:40 UTC.

**Later on 2026-10-16 (Lighthouse, checked live):**
- **Merged means live (#2101, Conveyor) is on main:** the page builds at publish (index.html is no longer committed) and
  Edge Functions deploy on merge through `deploy-edge-functions-on-merge.yml`; the Section 4 capture runs in GitHub.
  The capture-only proof passed (14:42 UTC, deployed nothing). Every merge since deployed itself and attested.
- **First manual Section 4 release FAILED CLOSED** (16:41 UTC, `production-write` and `production-comments`): the
  in-run capture passed, then `supabase functions deploy production-write --use-docker` exited in 1.6 s with its reason
  only in the private log. Nothing changed live (every function's bundle hash unchanged). Session Mechanic is finding
  the cause and making the lane publish the CLI's reason. The server halves of Swift #2089 and Scribe #2096 wait on it.
- **Live by merge:** #2111 (Vigil: a Retry on a never-pinged card no longer fails in `calendar-card-write`), #2112
  (Atelier: `studio_latest` on the Synchro connector; Lighthouse applied `hf_studio_downloads`; the owner uploaded
  studio 0.2 to the private `studio` bucket; a test call handed out 0.2 at 17:09), #2114 (Relay: a second status pick
  during the production-write wait now reaches Production; OPEN_REPAIRS 424). The one real card left behind by that race
  was moved to Posted by the owner; the card-vs-work-item drift robot is clean again.
- **Connector guide `video-studio`** added to `hf_guides` (first-time studio setup in Claude Code).
- **Owner decisions:** Nano Banana is dropped, the team uses GPT Image only (#2113 switches it off; Google billing not
  enabled). Kasper's bot reads the database through a project-scoped Read-only Supabase token the owner made.
  The Frame.io player gets one more design round (session Cinema: one view for notes and video, no autoplay) before it
  goes to everyone. The new card saver widens only when sure: a watcher every 3 hours, test client, then two of the
  owner's clients, then all staff saves; client review links stay on `calendar-upsert`.
- **Instagram upload** works for one more client (its Post For Me account id saved in its profile, allow-list secret
  set by the owner).

**Synchro video studio (session Atelier, 2026-10-16).** Step 1, `studio_latest`, merged (#2112): the newest studio zip
from the private `studio` bucket as a signed link valid about 10 minutes, each call logged in `hf_studio_downloads`. Live
since about 17:09 UTC; a real call at 17:32 UTC returned version 0.2 and was logged.
Step 2, merged (#2115): `studio_profile` reads a client's video look from the brain file `clients/<folder>/video-profile.json`
(or, with none yet, the brief's Look lines and exact spec values to draft from), and `studio_profile_save` files a profile
through the same change path as `brain_change`. The brain writes the file only once the "Video profile updates" section
is in its `POLICY/syncview-changes.md` (synchro-brain #83, merged by the owner at 20:19 UTC). Step 3 (`studio_transcribe`) is a design only.

**Live on 2026-10-16 (Sidney's one-function runs, checked by Lighthouse):**
- **`calendar-card-write` v1** deployed about 13:23 UTC. Lighthouse put the test client on `calendar_card_write_clients`
  (`{"clients": [test client]}`) at 13:33 UTC, so staff saves on the test client now go to the new writer; every other
  client and every client review link stay on `calendar-upsert`. An unsigned save is refused (401). Step 2 of the
  retirement plan (two working days of real test-client use, watching the function log, the ledger and the refusal log)
  starts now. Way back: take the test client off the switch.
- **`frameio-view` v3** (Lens #2100's polish) deployed about 13:34 UTC. The owner judged it ready for everyone; at the
  owner's word `frame_viewer_clients` now lists the test client plus two of the owner's own clients (13:47 UTC) for a
  short real-use test before `{"all": true}`.
- **Session Vigil, step 2 tried by hand (13:48 to 14:35 UTC, test client only, real browser on the live site):** every
  staff save the page can still make went to `calendar-card-write` and landed: create, name, caption (typed, cleared,
  generated), date, CTA, thumbnail and video links set, video link cleared, platform, colour, caption, graphic, video
  and title status, comments on all four cells, request change, Kasper comment, approve and undo, both urgent markers (the Slack sends were stubbed, no message went
  out), archive, restore, setting toggle and the on-load link adoption. Each reload showed what the row holds; the
  ledger has one row per change with the right action, role and source; every refusal reached the refusal log. A stale
  Kasper tab got the conflict answer and a clear message; a comment added in another tab survived. Switch read failing
  or the function refusing goes on to `calendar-upsert` (as built). A client review link still saves through
  `calendar-upsert`. Not reachable from the page: setting a Linear link (sealed since the Linear exit; set, clear,
  duplicate and archived-twin were tested by direct calls instead) and Kasper Finish.
  **Bug found, in both writers:** a Retry after a failed save sends the whole card, and on any card never urgent-pinged
  its blank urgent times are refused by Postgres, so the Retry fails again ("HTTP 500"). Only the test run hit it in
  the last day. Fixed in `calendar-card-write` (blank urgent time stored as no time), with the two step-2 test gaps
  closed (merge and stale-save ties, archived twin): PR #2111.
  Needs: merge, then redeploy `calendar-card-write` on the one-function lane. Clients still on `calendar-upsert` keep
  the bug until they move. Also seen, not this writer's: a stored work-item repair on the test card replays
  `repair_payload_mismatch` in the page on every load after an archive (status label and payload disagree), and the
  refusal log records the stale-save conflict as a 500.

**Live since the last update (2026-10-11 to 2026-10-15):**
- **Notify client** (#2080, #2084, #2088): one Slack alert to the client's private channel, short box that closes by
  itself, and the "Review now" link opens the Review view. The button is there for every client; 3 alerts recorded so far
  (checked 2026-10-16).
- **Messages** (#2079, #2083, #2090, #2092): a page under the header, the reviewer view follows the reviewer's threads,
  a hidden client message shows once staff answered it, and the phone version has native conversations with a docked reply.
- **Watch here, Frame.io inline viewer** (#2091): the Review tab plays the video in place. Switch `frame_viewer_clients`
  is on for the test client only; everyone else waits on the owner's word.
- **Caption helper** (#2077, #2086, #2095): call to action, platform, note, title ideas, hashtags; Redo as a pop-up that
  uses the video's own words (new `caption_jobs` columns `transcript` and `transcript_asset`, applied) and never saves a
  chat reply as the caption. `caption-generate` runs every caption (`caption_generate_ef_clients` = all, since 2026-10-09).
- **One client's caption prompt replaced** at the owner's go (2026-10-15); the old prompt is kept as a backup row in
  `caption_prompts` (name starts `_backup_`).
- **Synchro connector** (#2093): tool calls are logged to `hf_activity` with who and a one-line summary, best effort (a
  failed log write is dropped, never blocks the call; refusals are logged as failures), and a `guide` tool reads `hf_guides` (5 topics live; the newest row per topic wins, so a guide
  changes with no reinstall). The team skill `synchro` is managed in the Claude organization settings; its master copy is
  in the synchro-brain repo (`team-skills/synchro/SKILL.md`).
- **Pop-ups part 2** (#2081) and SyncLinear "Back to card" (#2078).

**Merged 2026-10-11 to 14 and not recorded here at the time (added 2026-10-16; Lighthouse missed these, see the
supervisor manual's "Writing it down"):**
- Calendar: status filter (Show only / Hide on the overall card status, #2043, item D3 below); clear on the pill, work item
  hover card, per-card files menu (#2059, #2064); background refresh keeps what the person is using and is invisible (#2061,
  #2065); a wheel over a long open caption scrolls the caption (#2057).
- Thumbnail titles: month fallback, long and template plans, re-queue, borrowed-tab check, cleaner default prompt (#2041,
  #2042, #2048).
- Phone: staff phone polish, Tabs grid, round 2 from the owner's own phone notes (#2047, #2050, #2056); dark mode contrast
  gate (#2049); Templates Audience section and Copy button (#2051).
- Notes and Messages: Notes step 1 (quiet composer, folding threads, #2060), done and delete reach the canonical thread
  (#2053), Notes step 2 Messages inbox for all staff (#2063, #2066, #2071), old-notes label script ran (#2062).
- Today: lists sorted by upload date with a date pill, cards and SyncLinear open in new tabs (#2070, #2072).
- Pop-ups part 1, one rule for Escape, outside click, focus and kept text (#2076).
- Frame.io key keeper `frameio-token` (#2053 branch) and Watch here first version (#2074).
- Connector: client_brain and brain_change tools (#2058), the person named on the shared team link, renamed "synchro"
  with an icon (#2068, #2069).
- Hiring: the 2026-10-14 audit findings and n8n fixes recorded in `docs/truth/` (#2073, #2075).
- Backups and robots: Track-B corpus v13 (#2046); monitoring pages only a confirmed failure; robots read their own admin key
  (#2027); calendar-upsert live delta lane (#2040); Production CI back to normal with no branch exceptions (#2055).
- n8n changes by Lighthouse that were not logged at the time are now in `docs/ops/N8N_EDIT_LOG.md`: the 2026-10-06 sales
  email fixes, CLIENTS METRICS and TOP VIDEOS off (2026-10-06) and four Calendar workflows off (2026-10-13). The 2026-10-06
  sales edit dropped the video-editor interview admit; another session restored it on 2026-10-14.

**Owner decisions, 2026-10-15 and 16:**
- **Staff use only the Synchro Social organization Claude accounts.** The skill and connector live in the org settings.
- **Every Edge Function deploys itself on merge** (session Conveyor, building). The owner's single "yes" is at the start of
  a request, not per deploy. **The F27 Section 4 capture moves off the owner's computer into GitHub** (Conveyor follow-up),
  so the three core save functions stop depending on a script on one machine.
- **`calendar-upsert` gets retired, carefully** (session Sunset; the measured caller map is #2097: 14 callers, about
  1,200 real saves a day). Plan: a new, small, separate function; move the test client first, then staff, then client
  review links last; the old route stays as an automatic fallback for about 14 days; then delete the old function.
  Nothing a client sees changes until the staff move has run clean. Until then `calendar-upsert` stays frozen.
- **Old n8n "SyncView Calendar, Generate Caption" workflow: DONE 2026-10-16.** Sunset's #2102 removed the page fallback
  (merged, checked live), then Lighthouse switched the workflow off (not deleted; N8N_EDIT_LOG). Original decision:
  **switch off, not delete.** Zero runs since 2026-10-09. First the
  page's fallback to it (`GENERATE_CAPTION_URL`) is removed (Sunset); once that is live, Lighthouse deactivates the
  workflow (owner's go given 2026-10-16 on that condition) and logs it in `docs/ops/N8N_EDIT_LOG.md`.
- **Messages:** clicking Messages again closes it and returns to where you were, and it gets a Close button (reverses the
  earlier "no Close button"). In #2089 (Swift).
- **Caption box:** a small regenerate icon replaces "Redo with a note" (#2098, Quill): merged 2026-10-16, live with the next Pages publish.
- **Frame.io pop-up polish** (session Lens): faster, autoplay, a vertical layout for phone videos, one comment list
  (Frame.io and SyncView notes together), less text, one Open/Reply button, no "FRAME.IO" label, full quality on the Review tab.
- **After Vista: a lifecycle review session** that walks every dependency end to end and tests everything, so nothing
  from the moves off Sheets, n8n and Linear is forgotten. Lighthouse writes its prompt once Vista and the review-sheet
  changes settle.

**Open sessions and where they stand (2026-10-16):**
- Swift #2089 (Messages opens fast, Close button, click again to close): merged 2026-10-16 04:35 UTC (`599b7a22`); the page
  part is live with the next Pages publish. Its `production-comments` speed-up (parallel reads) is NOT deployed on purpose:
  the only lane for it (deploy-onboarding-edge-functions) also redeploys `production-write`, which now differs from live
  (Scribe #2096) and should go through the Section 4 path with its rollback capture. It ships with Conveyor's deploy on
  merge (#2101). The page works with the old function meanwhile.
- Anchor #2094 (production-polish gate waits for the app instead of guessing): merged 2026-10-16 21:56 UTC.
- Scribe #2096 (a note shows the moment it is sent): merged 2026-10-16; the page part is live with the next Pages publish.
  Its small `production-write` change (the Slack sender wakes after the answer, not before) waits for the next F27
  Section 4 deploy; nothing breaks meanwhile. The fingerprint is re-pinned, so the next Section 4 deploy must use a main
  that includes #2096.
- Sunset #2097 (calendar-upsert map and retirement plan, docs only): merged 2026-10-16. Next: the fallback removal, then the new function.
- Quill #2098 (regenerate icon): merged 2026-10-16.
- Lens #2100 (Frame.io pop-up polish): merged 2026-10-16 03:31 UTC (`43d39e46`); the page part is live with the next Pages
  publish (still test client only). Needs a `frameio-view` deploy (deploy-single-function, merge SHA above); until then the
  old function answers with everything at once and the video still plays.
- Conveyor: auto-deploy on merge and the capture in GitHub; merges last.
- Thumb #2087 (phone Workload): merged 2026-10-16 21:57 UTC. Thumb #2085 (phone Calendar and Samples): red on the
  staff-phone-rules source-copy check, waiting on Thumb to fix it and merge main again.
- Vista: review sheet polish, running.

**Waiting on the owner:** the five doctor-funnel changes from Rewind; the branding session; the Frame.io viewer for every
client; the follow-up Slack message asking who still uses a personal Claude account.

---

## The owner's priority order (set 2026-09-29, keep this current)

The owner asked for this list to live here so no session loses it. Work top down.
When an item is done, move it to "Done" below in the same PR; when the owner
reorders or adds, edit this list, never a side document. **The supervisor
(Lighthouse) updates this file after every merge, owner decision or stalled
session, in the same sitting.** A session that stops without pushing is recorded
here with where it stopped, so it can be restarted.

**Owner direction, 2026-10-01 (the big picture, in order). This order outranks the numbered list below: work A before B, and treat the numbered items as the detail and history of each.**
- **A. Move everything off Google Sheets.** Every tab of every sheet SyncView or the pipelines read or write
  moves to Supabase (dual-write, flagged read, parity, then retire, as in
  `docs/plans/2026-09-24-sheets-to-supabase.md`). Clients Info is first and already copied daily; the Clients
  admin tab is the start of its replacement. The owner will improve that UI.
  **Scope, owner 2026-10-02:** only the main SYNCVIEW Sheet and the SyncView Calendar workbook are in scope; other
  Drive files are left alone. Project Central: archive (needs an n8n edit, owner's go). **Clients Info and Social
  Media Managers (session Roster): DONE 2026-10-02, live.** The database is the main copy (`client_profiles_authority` =
  `{"source":"syncview"}` since 20:00 UTC); six n8n workflows read or write through `roster-read` / `roster-write`; Manager Sync is off;
  the Sheet tabs are a mirror kept by the database, still editable by people until the owner protects them in Google (OPEN_REPAIRS 331, `docs/ops/N8N_EDIT_LOG.md`). Still open: the owner protects
  the two tabs in Google; the Finalizer's first real client is its end to end proof;
  CLIENTS METRICS and TOP VIDEOS keep reading the Sheet until Harbor's port. Beacon (onboarding) will extend the Clients tab.
  Cartographer's measured remaining map (84 tabs, readers/writers, costs and owner-gated slice order): [2026-10-03 Sheets remaining map](../plans/2026-10-03-sheets-remaining-map.md); evidence 2026-10-02, including live Roster progress beyond the older status above.
  **Slice 1, the page's own two reads (session Quarry, 2026-10-08, OPEN_REPAIRS 374): merged (#1997), NOT live (measured 2026-10-09):
  `analytics-read` is still v21 from 2026-10-02, the switch has no `roster` key, and the daily copy has not run since the fix
  merged. Owner steps 2 to 4 of `docs/ops/OWNER_SHIP_LIST.md`.** With
  `"roster": "database"` in `analytics_mirror_read_enabled` the page never downloads Clients Info or Social Media Managers (client
  list from `analytics-read`, review queue managers from `smm-weekly-reports`); merging deploys nothing (`analytics-read` gains a
  client-row-only read for links the numbers read is not on for, deployed by hand). Parity measured 2026-10-08 (read only): Clients Info 36 of 36 rows equal, all columns; manager assignments 41 and
  41, 0 differences. The daily copy job failed every day from 2026-10-03 (it tried to copy Clients Info, which the database now owns,
  and stopped before Metrics); this PR makes it skip Clients Info and adds the manager comparison. Steps:
  `docs/ops/ROSTER_PAGE_SWITCH_STEPS.md`.
  Analytics are paused by owner decision (2026-10-06): CLIENTS METRICS, TOP VIDEOS and their replacement jobs are off on purpose.
- **B. Move off n8n.** Phase 2 plan, step by step (item 6b below).
  TikTok Upload (Courier, OPEN_REPAIRS 362): LIVE on Supabase since 2026-10-07 17:42 UTC (`tiktok_upload_source` = `supabase`,
  sheet rows copied). Six n8n TikTok workflows switched off 2026-10-08 on the owner's go (`docs/ops/N8N_EDIT_LOG.md`). Still on:
  `TikTok Upload, Result`, because Post For Me's result webhook points at it. Courier's result action is deployed (`tiktok-upload`,
  2026-10-08 15:44 UTC); the webhook is not re-pointed yet: the n8n workflow ran 7 times on 2026-10-07 and 08 (measured 2026-10-09,
  OPEN_REPAIRS 370; owner step 6 of the ship list). Calendar Upsert Post and its Comment Merge helper were switched off the same day (zero runs since
  2026-10-07 15:00 UTC; the page never sends Calendar saves to n8n since #1858).
- **C. Onboarding (session Beacon, 2026-10-02: the checklist is built and in use on the test client).** The
  checklist tables, the `client-onboarding` and `client-hubspot-sync` functions are live, and the Clients tab now
  shows, under a client's details, the HubSpot deal and contract and payment state, the Resources list and the
  27-step checklist (admin only; OPEN_REPAIRS 332). Next, each with the owner's go: "Create client" (step 2.5),
  then the matching pass for the current clients (Stage 3). Plan: `docs/plans/2026-10-01-onboarding-checklist-and-profile.md`.
  **"Create client" is LIVE since 2026-10-08** (OPEN_REPAIRS 372): both migrations applied, `client-onboarding`
  deployed, throwaway create and teardown passed (Lighthouse). **Its Slack nudge is applied** (PR 2011, live database checked 2026-10-10):
  real clients only, no n8n edit; the database nudges the existing finalizer webhook after a create and when a filming
  plan link is saved, the 15 minute timer covers the rest. Clients who never fill the form
  would need an n8n change, written out in `docs/ops/CREATE_CLIENT_LIGHTHOUSE.md` for the owner's go.
  **A real client no longer needs an email** (owner decision, OPEN_REPAIRS 385): LIVE (measured 2026-10-09): the SQL is
  applied (no email check in `client_create_native`, EXECUTE closed to `anon` and `authenticated`) and `client-onboarding`
  was deployed 2026-10-09 01:37 UTC at #2015, after its last change, so the apply and deploy parts of steps 6 and 7 of that file are done (their throwaway checks are not recorded).
  **Stage 3 dry run done**, nothing saved:
  `docs/audits/2026-10-08-stage3-matching-dry-run.md` (Drive folder found for 31 of 35, HubSpot deal for 25; 192 high
  confidence proposals waiting for the owner). Next: the owner approves batches; the approvals screen (3.3) is not built.
  The measured picture of how a client is onboarded today (every step, every per-client resource with
  counts, and the owner's decisions) is `docs/audits/2026-10-01-client-onboarding-as-it-really-is.md`.
- **D. Navigation, then look and feel.** The owner plans to start this himself the weekend of 2026-10-03
  (item 7).
- **D2. The phone experience (owner direction, 2026-10-02).** The whole site gets a phone-first design, tab by
  tab, built by a Codex session with a real (not headless) browser the owner sets up with it first. Hard constraint:
  **nothing changes on desktop** (same bytes at desktop widths, proven by the existing desktop gates and screenshot
  diffs). On a phone each tab may look and behave differently from desktop; the bar is a first-class app (the owner
  named Wise as the reference): speed, button placement, one-hand use. Delivered in slices, one PR per tab, Lighthouse
  merges, test client only for live proof. Starts after Beacon's checklist panel (#1941) is on main.
- **D3. Calendar status filters (owner request, 2026-10-02, after the phone work).** The Calendar gets filters on
  the overall card status, including EXCLUDE (for example hide every approved post). "Overall status" means the
  card's existing computed overall status (the roll-up of video, graphic and caption that the card already shows;
  title review stays out of it, as designed). The filter reads that value; it does not redefine its inputs.
  **Built 2026-10-11 by session Sieve, merged the same day (#2043), live.** A "Status" pill beside Organize in Sheet,
  Month and Week (not Review, not the client link): Show only or Hide, any set of the nine overall statuses, remembered
  per client with the month and dated/undated filters, and a strip above the cards says what is on with a one-tap Clear
  (on a phone the pill sits in the More sheet and the strip is what shows). Test:
  `node docs/syncview-design/tests/calendar-card-status-filter-browser.js`.
- **Open question raised 2026-10-01:** Analytics "views in 30 days" and "views gained today" look too high for at
  least one large client (the stored source rows themselves carry the large numbers, so the page shows what the
  daily metrics job wrote). Needs an accuracy check of how that job counts views before the analytics switch-on.

1. **DONE 2026-10-01: analytics database on for every client.** The accuracy check found the stored view
   counts right; the 20 duplicate Metrics rows were removed (OPEN_REPAIRS 309) and `analytics-write` redeployed;
   the 16:31 UTC daily run ended `PARITY: clean` (0 differences in all five datasets); Lighthouse then set
   `analytics_mirror_read_enabled` to `{"enabled": true}` with the owner's go (EXECUTION_LOG.md). Rollback, one step:
   set it back to `{"enabled": false, "clients": ["<test client slug>"], "staff": true}`. Still to do: the
   one-message Slack alert (under "Needs the owner") and watching that the daily lane stays green.
2. **2026-10-01: n8n measurements for the plan-downgrade decision.** September
   is the first full month the execution-quota watchdog counts. Report the real
   monthly executions against the plan tiers (sizing in OPEN_REPAIRS 233: about
   100k a month, a 50k plan does not fit without cuts) and what would have to
   stop to fit a smaller plan. No n8n edits without the owner's go.
3. **Load-per-tab, step 4: DONE, merged 2026-09-29 (#1848, main
   `e5f36d6e5a55202b978ab3f666893de50c27d34c`).** Signed-in staff now load the page in parts; client
   links, forms and signed-out visitors still get the whole script as one file.
   Mason measured staff first load on a 4G phone at 2,652 ms before and 1,768 ms after.
   Vigil's six hand-test steps passed on the live site. Way back:
   `node scripts/split-switch.js off`, commit, merge; one browser: `?split=0`.
   SyncLinear stays in the always-loaded part (owner, 2026-09-29).
4. **Failed saves: finish the log.** Built: the write-refusal log (#1499), an
   admin page to read it (#1792), and (2026-09-29, OPEN_REPAIRS 290) refusals from
   every other save: Templates, Filming plans, caption prompts, Workload dates,
   TikTok, Hiring, credentials and the rest (list in
   `docs/audits/2026-09-29-write-paths-refusal-coverage.md`, kept honest by a test).
   Measured live 2026-10-09: `traffic` fills for browser reports and for the gateway's own
   rows (all 542 gateway rows since 2026-10-08 carry it; it shipped with the 2026-09-30
   Section 4 deploy). Nothing left from that deploy. Left: making the log easy to read and
   widening coverage (Time off saves, the six urgent-ping codes of OPEN_REPAIRS 314).
5. **Load-per-tab, step 5: client links get the smaller page. DONE: merged (#1868, key fix #1872),
   Vigil hand-tested the live client links 2026-09-30 (all five steps pass, test client only).
   Parts are also minified since 2026-09-30 (#1873).**
   The owner gave the go and waived the week of staff use. A client link now loads
   the parts (no TikTok, Templates, Workload or Kasper code, and no quiet download
   of them); forms, the SMM weekly report and signed-out visitors still get the whole
   script. Numbers: `docs/audits/2026-09-29-step5-client-first-load.md`. Three ways
   back: everyone `node scripts/split-switch.js off`; client links only
   `node scripts/split-switch.js clients off`; parts minified since 2026-09-30, back with
   `node scripts/split-switch.js minify off`; one browser `?split=0` (on a client link only after the
   follow-up fix: #1868 shipped with the link check refusing that key, found by Vigil on the live site). The client
   approve and request-changes tests pass on the parts. Left after this: step 6
   (measure everything again).
6. **Make this repo private: NOT NOW. Owner decision 2026-09-29 (later the same day): the repo stays public.** Only the site publishing fix from the plan is being done: **DONE (#1870, Pages source switched by the owner 2026-09-30; verified 0 app addresses failing, 0 of 17 source addresses published)** (OPEN_REPAIRS 294, `docs/ops/PAGES_SITE_ALLOWLIST.md`). The live site served the whole repo (docs, scripts, migrations); it will publish the allowlisted files only (about 137). One-setting way back: Pages source to "Deploy from a branch". The rest of this item is the earlier plan, kept for reference: **Make this repo private, maintainably (owner wanted it earlier on 2026-09-29; this
   replaced the 2026-09-24 "keep it public for now").** Move scheduled jobs and
   automation off GitHub Actions (for example Supabase pg_cron and Edge
   Functions) so going private costs little. Keep hosting on GitHub Pages
   (owner, 2026-09-24: "I want to keep using GitHub"; the owner already pays
   for GitHub Pro, which serves Pages from a private repo). Plan: `docs/plans/2026-09-24-owner-backlog.md` section 1; costs:
   `docs/ops/REPO_PRIVATE_COST_STUDY_2026-09-24.md`.
   **Plan written 2026-09-29 (Atlas): `docs/plans/2026-09-29-repo-private-plan.md`,
   awaiting the owner's decisions in its section 9.** Findings that change the
   picture: measured pace is about 135,000 billed minutes a month (about $790 on
   Pro), 90 percent of it pull-request checks, so moving scheduled jobs saves only
   about $13; and the live site publishes the whole repo (docs, scripts,
   migrations), so the Pages deploy must become an allowlist before any switch.
6b. **n8n exit, phase 2 (plan #1874, owner decisions recorded 2026-09-30; status 2026-10-01).** Order: D, B, A, E, F, C, K.
   Generate caption's AI job itself: LIVE for every client (`caption-generate` function, transcript box, fixed writing rules; OPEN_REPAIRS 388; `caption_generate_ef_clients` = all since 2026-10-09, checked 2026-10-16). The old n8n Generate Caption workflow has had zero runs since 2026-10-09. On 2026-10-16 the page's switch read and its n8n `generate-caption` fallback were removed (session Sunset); once that is live, Lighthouse deactivates the workflow (deactivate, not delete).
   D (TikTok poll trim) DONE #1878. B (caption progress in Supabase) DONE: `caption-jobs` live, Generate Caption edited and
   published, Calendar page switched (#1889). A (Slack Creative Channel Finalizer): trigger webhook and daily safety check are
   live next to the 15 minute timer (#1892); the timer is removed in a small follow-up only after the next real client's
   channels were created through the webhook. E (Filming Docs write) DONE with no new function: the only caller is the filming
   plan pipeline, which already writes through `pipeline-google`; the n8n workflow was deactivated 2026-10-01 (#1896, restore
   in `docs/ops/N8N_EDIT_LOG.md`). F (read fallbacks) DONE on the page (#1897); the three n8n readers stay on until a later check shows zero calls. C (Booking Recovery gating): the replay proof is built and passes, nothing switched (the queue is an n8n data table a database timer cannot read; see `docs/ops/BOOKING_RECOVERY_GATE.md`), owner decided 2026-10-01: stays hourly, no n8n edits (replay test and design doc kept). Last K (BUILT 2026-10-01, see OPEN_REPAIRS: client links always save through the functions). Generate Caption's Save step moved to `calendar-upsert` 2026-10-03 (OPEN_REPAIRS 334, session Sunset): every run of the two n8n save workflows (Calendar Upsert Post, Sample Review Upsert) since 2026-10-02 23:55 UTC was a test-client drill. Not yet proof of zero callers: staff repairs pinned to n8n that the on-load migration keeps (committed-tweak or unverifiable) can still replay there, so they must be rerouted or shown absent before switch-off. Both stay on until the owner's switch-off step. Earlier note: K (client approve and request-changes move).
   Every n8n edit is logged in `docs/ops/N8N_EDIT_LOG.md`.
   **Owner decision 2026-10-02: the 30-day safety window becomes 5 days.** An old n8n workflow may be switched off 5 days after
   its replacement ships and its live proof passes, each switch-off still its own n8n edit with the owner's go. Step K (#1906,
   client approve and request-changes to the functions) was given the go the same day; it waits only on a rebase and Lighthouse's
   merge. Generate Caption's Save step, the last real caller of the n8n Calendar save, moved to the function 2026-10-03 (OPEN_REPAIRS 334).
6c. **n8n exit, analytics jobs (owner, 2026-10-01): Metrics step built, waiting for the owner (session Harbor, OPEN_REPAIRS 322).** Order: daily metrics, Top Videos, Market Research. Our own Edge Function
   `analytics-metrics-collect` runs beside n8n CLIENTS METRICS in shadow (writes a shadow table only), compared daily; n8n is not edited. Plan with the node
   by node map and the steps: `docs/plans/2026-10-01-n8n-off-analytics.md`. (Measured 2026-10-09: the shadow migrations are applied, the shadow tables and both timers exist, both functions are deployed; both flags are `off` by the owner's 2026-10-06 pause; the live mode of 356 is not applied; Market Research is neither applied nor deployed.)
   Owner decisions 2026-10-01: Apify double spend accepted; Pro plan; day 1 shadow = test client plus one real client with Instagram, TikTok and YouTube, then all clients for 3 days; 3 clean days is the bar before proposing to switch n8n off. Next: Lighthouse merges, then the owner's click-by-click steps (`docs/ops/ANALYTICS_COLLECT_OWNER_STEPS.md`: three secrets, the key also in Vault). **Top Videos (2026-10-02, OPEN_REPAIRS 327, plan section 7): built the same way, in shadow beside n8n TOP VIDEOS (`analytics-top-videos-collect`, timer 08:00 to 12:59 UTC, same key and secrets, nothing new for the owner to create), not deployed, not applied; steps `docs/ops/ANALYTICS_TOP_VIDEOS_OWNER_STEPS.md`, after the metrics steps.** **Market Research (2026-10-02, OPEN_REPAIRS 335, plan section 7c): mapped and built the same way, in shadow (`analytics-market-research-collect`; it is NOT a daily job: n8n has five webhooks and no timer, so it builds one brief per request, test client first, with a daily cap), not deployed, not applied; steps `docs/ops/ANALYTICS_MARKET_RESEARCH_OWNER_STEPS.md` (one new secret, `ANTHROPIC_API_KEY`; confirm `OPENAI_KEY`).** Evidence of use: 13 briefs for 9 clients, none since 2026-06-03; the owner decides later whether to keep the Keywords brief at all. The other four enabled branches stay on n8n for now. **The switch for Metrics and Top Videos (2026-10-06, OPEN_REPAIRS 356, plan section 8b): built, in PR, nothing deployed or applied.** Flag mode `live` writes the real tables (source `edge`, first writer wins per client per day), n8n's safety checks rebuilt over our queues and named by the combined Slack message (which must be switched on first), the daily copy and parity lane no longer fail when the two tabs stop. No Sheet copy kept (owner). Steps: "Going live" in `docs/ops/ANALYTICS_COLLECT_OWNER_STEPS.md`; n8n deactivation needs the owner's explicit go.
7. **Navigation, then look and feel** (roadmap phases D and E in
   `docs/plans/2026-09-21-post-modularization-roadmap.md`), each starting from
   the owner's own observations.

8. **Agreed earlier, not yet scheduled** (found by an audit of the owner's
   requests on 2026-09-29; the owner orders these):
   - **Move SyncView's own traffic off n8n** (owner 2026-09-28, "completely
     optimize n8n execution"): Filming Plan Tabs (about 36% of runs), Calendar
     Upsert Post and its comment merge, Caption Prompts, Sample Review Upsert.
     Pairs with item 2. Forge restarted it on 2026-09-29: the plan
     (`docs/plans/2026-09-28-n8n-exit.md`) and PR 1a, the `filming-plan-tabs`
     Edge Function plus its cache-table migration, merged in #1846 (main
     `66750995efb371eadaf503b45ade6d984fd1f8cb`). Live since 2026-09-29: the cache
     migration is applied, the owner deployed the function
     (`https://github.com/sidney-afk/client-analytics/actions/workflows/deploy-single-function.yml`),
     switched on the Google Docs API and shared the Filming Plan folder with the
     thumbnail service account, and a bulk read of 25 recent Filming Plan Docs came
     back from Google with no n8n fallback (source `google` in the cache). PR 1b
     (#1854, main `b1039f0a27c1e0c2239dca13e6564531ac61be39`) puts Kasper > Filming behind the runtime flag
     `filming_plan_tabs_source`; the flag row is applied and set to
     `{"mode":"function"}` (owner's go, 2026-09-29). Live, every browser read of that
     flag answered 400 because of a `_t=` cache-buster, so the page kept using n8n;
     #1857 removes it, after which Kasper > Filming reads from the function, with
     n8n kept as the automatic per-Doc fallback. Rollback: set the flag to
     `{"mode":"n8n"}` (takes effect on the next Filming open). The n8n Filming Plan
     Tabs workflow stays on for 30 days. **PR 2 (Calendar, #1858) merged 2026-09-29:** staff saves hold or pause on a fresh flag read and never fall back to n8n; client
     approve and request-changes untouched (byte-identical test); pinned repairs migrate on load;
     the n8n Calendar workflows stay on 30 days after it ships. **PR 3 (Caption Prompts, session Anvil) built 2026-09-29,
     awaiting Lighthouse's merge:** prompts are read from the `caption_prompts` table (browser saved copy, then n8n `caption-prompts-get`, only on error); the save is guarded by a fresh, bounded read of `settings_ef_clients` (paused or held, never n8n). `Caption Prompts - Save` can be deactivated 30 days after it ships; `Get` stays as the first-load fallback. **PR 4 (Sample Review, session Anvil) built 2026-09-29, stacked on PR 3, awaiting Lighthouse's merge:** staff Sample saves and reorders hold or pause on a fresh `sample_review_ef_clients` read and never reach n8n; client approve and request-changes untouched (byte-identical test); `sample-review-upsert` stays frozen; pinned Samples repairs migrate on load; the four urgent-marker writes now use the guarded step. `Sample Review - Upsert` and `Reorder` (n8n) can be deactivated 30 days after it ships; `Get` stays as the read fallback. Owner decisions: the client approve and request-changes buttons are
     not touched at all, and old n8n workflows stay on 30 days.
   - **Staff can see and restore recently archived Calendar cards and Samples**
     (owner 2026-09-29): BUILT in PR 1853 (session Harbor), waiting for
     Lighthouse's merge; move to Done after that. From the More menu, admin and
     SMM only; the card and each work item come back exactly as they were (plan
     `docs/plans/2026-09-29-calendar-unarchive.md`, ledger item 288). Still to do
     as a separate change: a warning when someone moves a work item whose card is
     archived (needs the sealed capture and an owner deploy).
   - **Daily real-browser client check from a local session, Samples included,
     noting odd loads, pop-ups and delays** (owner 2026-09-22). The shipped
     morning check is headless on GitHub. **2026-10-09 (session Gatekeeper, OPEN_REPAIRS 392, in PR):
     it now includes a client Samples approve** on the test client's sample with real work items (staff sends it
     with a real sign-in, the client approves, staff puts it back). It reads the SMM role key from the repository secret `ROBOT_ROLE_KEY_SMM` (entry 392). The local-session half is still open.
   - **Write down how to prompt local sessions to use the app's Browser pane
     instead of Chrome** (owner 2026-09-23, "write this somewhere").
   - **Public-key reads of `calendar_posts` and `sample_reviews`, phases 1 and 2**
     (#1691; owner 2026-09-27, "let's do it later"). Same pass: `anon` still
     holds INSERT, UPDATE and TRUNCATE grants (no write policy, RLS on) on ten
     tables, among them `clients`, `templates`, `team_members` and
     `syncview_runtime_flags` (measured live 2026-09-29). Row writes are
     refused; TRUNCATE ignores RLS, so this is defence in depth, as #1772 did
     for three other tables.
   - **The shared SMM key after a former SMM left**: changing it is the only
     complete fix; needs the owner's decision.
   - **Remove the Production "archive asset repair" button**: kept only for the
     Linear rescue, which is no longer needed.
   - **Stop Slack channels being missed**: a client's channel lives in two
     places; have the profile fill the notification setting automatically.
     Done 20 Nov 2026 (OPEN_REPAIRS 735,
     `migrations/2026-11-20-creative-channel-notification-copy.sql`, applied).
   - **Move everything else off Google Sheets, SMMs included** (owner
     2026-09-27 and 09-28, "a story for another day"). Analytics is item 1.

Dated items that must not slip: 2026-10-01 (items 1 and 2), 2026-10-15
(assurance-ledger rows expire, under "Needs the owner"), and retiring the
hiring senders when the editor hire closes.

## Needs the owner

- **Retiring calendar-upsert, step 1 (session Sunset, `docs/ops/CALENDAR_UPSERT_RETIREMENT_PLAN.md`): merged 2026-10-16 (#2104, `e0652a7a`), live v1 since 2026-10-16, switch on for the test client only.** The new `calendar-card-write` function writes a card's own fields with calendar-upsert's guards (proven equal on generated saves by `test/calendar-card-write-parity.js`). Staff saves go there only for clients on `calendar_card_write_clients`; client review links stay on calendar-upsert. Deployed and on for the test client 2026-10-16; Vigil's hand test the same day passed every staff path (see Latest). Needs: the Retry fix (#2111) merged and redeployed on the one-function lane, then step 3 or 4.
  Lighthouse review 2026-10-16: the function's logic was diffed against live calendar-upsert v90 and the parity test re-run
  against live (21,205 checks pass). Intended differences only. Notes: a rejected staff key fails the save instead of
  saving; switch entries must be exact slugs; never list a client before the function is deployed (a 404 does not fall
  back). Test gaps for Sunset's step 2: two deliberate breaks went unnoticed (comment merge `>` to `>=`, the archived-twin
  exclusion in the duplicate-link guard). Closed by Vigil's PR: the parity test now fails on each of them, on the
  stale-save tie, and on the urgent-time fix being undone.
- **Scheduled posts turn Posted by themselves (session Herald, OPEN_REPAIRS 402): LIVE, on for every client since 2026-10-27** (switch `calendar_auto_posted`, read live 2026-12-23). A trial card is held back by `calendar_auto_posted_trial_holds`.

- **One ordered sitting for everything built and waiting: [`docs/ops/OWNER_SHIP_LIST.md`](../ops/OWNER_SHIP_LIST.md)**
  (measured 2026-10-09, OPEN_REPAIRS 389): 8 items, none needs the sealed capture. The roster switch (374) and the
  `analytics-read` deploy come first after a look at the backup.
- **Thumbnail titles follow-up (OPEN_REPAIRS 394, 2026-10-10): week-tab plans and stored failure reasons, in PR.**
  Release: apply `migrations/2026-10-10-thumbnail-titles-error-record.sql`, then deploy `thumbnail-titles`; then re-queue
  the 15 `generation_failed` and 4 week-tab items. Owner decision open: 21 items whose plan's newest month tab is older than the post.
- **Thumbnail titles, the stuck "Needs info" items (OPEN_REPAIRS 406, 2026-10-11): in PR, not deployed.** Measured 2026-10-11:
  67 open Needs info items on real clients (39 no match, 21 no month tab, 4 empty plan, 2 no plan, 1 failed). Causes: long plans cut
  at 20,000 characters, a plan with no tab for the post's month (now falls back to the next, then the previous month), plans that
  are only a header (now reported as an empty plan), numbering that restarts in a second list, and posts that are not plan videos.
  Release (the 2026-10-10 error-record migration is already applied, checked 2026-10-11): apply `migrations/2026-10-11-thumbnail-titles-requeue.sql`, deploy `thumbnail-titles` (lane `deploy-single-function`),
  then dry-run and run the re-queue. Owner decisions open: see the entry.
- **Thumbnail titles (OPEN_REPAIRS 391): LIVE.** Switch `thumbnail_titles` = `{"clients":["*"]}` since 2026-10-09 19:48 UTC
  (checked 2026-10-10); backfill ran 2026-10-09 (queue: 33 titles written, 111 Needs info lines, 3 skipped as already
  filled). Prompt editor is in the Calendar "..." menu under "Caption prompt". Follow-up above (394).
- **Retire the hiring senders once the editor hire closes.** Both n8n hiring
  dispatchers (interview invite, practical test) are still active; since
  2026-12-23 they run only when an email waits (OPEN_REPAIRS 927). The journal says the "Hiring Raw Log" data table (applicant data) is to be cleared then (not re-counted today).
  Evidence: n8n list 2026-09-26, both `active: true`. No deadline, but it is
  personal data sitting in a third-party tool.
- **2026-10-15: assurance-ledger lane goes red again.** Four quality-tier rows
  were restated, not re-proven, and reach 90 days on about 2026-10-15
  (OPEN_REPAIRS 205a). **2026-10-09 (session Gatekeeper, OPEN_REPAIRS 392, in PR): the three Tier 0 rows
  (client links, link issuance, client thumbnails) were re-proven on the live site, test client, 12 of 12
  (`node qa/dawn/tier0-live-proof.js`), plus Calendar staff writes and Samples + Kasper; the State column is
  restamped 2026-10-09.** Still past their window: submit intake, staff sign-in, the Linear mirror row, PTO,
  Templates, Filming plans, Weekly reports (re-prove or retire before the lane's 90-day line). The separate "Linear access extension to
  2026-10-15" is moot: all Linear keys were revoked on 2026-09-23.
- **Slack alerts become one message (owner said yes, 2026-09-28): BUILT 2026-10-02, merged, switch off (OPEN_REPAIRS 328; measured
  2026-10-09: the 09:37 UTC run printed `ALERT_DIGEST_ENABLED` empty, so it is still shadow).**
  Runs hourly in shadow (prints the message in the run summary, posts nothing); every old alert still posts. Owner's
  steps: compare shadow with real alerts, approve one edit to the n8n alert relay (snippet in
  `docs/ops/LINEAR_EXIT_STEP29C_ALERT_CONSOLIDATION.md`), set `ALERT_DIGEST_ENABLED` to `true`, then old alerts are removed one by one.
- **Modularization C3: every script fragment is a module; only step 13 (the
  runtime switch) is left, and it waits for the owner's go.** The prep is in
  (Keystone, 2026-09-29): each module lists the functions its buttons call on
  `window`, a check fails if a list goes stale, and the screen guard
  (`inline-handlers-browser.js`) enforces it. Owed: delete the dead
  `_sxrSyncStatusFromLinear` calls in `270` and update `test/sxr-move-link-*.js`. The measured proposal for the
  switch is `docs/plans/2026-09-29-c3-step13-switch-proposal.md`: serve today's
  code in today's order (native modules and a plain bundle both fail to boot,
  because of load order), and re-run `prod-boot-budget.js` on a machine with
  the live backend first.

- **Instagram upload is deployed; real post proof remains separate (Atlas read-only verification, 2026-09-30).** The live catalog has `instagram-upload` v3 and `instagram_uploads`; configured secret names include `POST_FOR_ME_API_KEY` and `INSTAGRAM_UPLOAD_ALLOWED_CLIENTS`. The account-ID Sheet column and a successful real Reel were not verified by Atlas. Source defaults restrict admission when the allowlist is unset; actual allowed-client values were not published. Keep wider rollout owner-gated. Steps: `docs/ops/INSTAGRAM_UPLOAD.md`.

## Needs a session

- **Something still saves Samples through n8n** (measured 2026-10-09, OPEN_REPAIRS 389): `Sample Review — Upsert`
  ran 729 times since 2026-10-02 and was running during the check, although staff and client saves go to the
  functions (289, 292, 333). Find the caller before that workflow can be switched off. Five other old n8n
  workflows had zero runs and are listed for the owner's switch-off go (ship list step 7).
- **Add `Access-Control-Max-Age: 7200` to `production-write`** (owner decision 2026-10-01; OPEN_REPAIRS 326). Measured 2026-10-09: it is **not in the source yet** (today's Section 4 deploy shipped main as it is), so a session adds it with the fingerprint re-pin and it ships at the next Section 4 deploy. `calendar-upsert` is frozen and stays without it.
- **The two-hour preflight header, live state (measured 2026-10-09, OPEN_REPAIRS 389):** live on `key-verify`, `smm-weekly-reports`, `thumbnail-revision-read`, `brain` and `workload-plan`. Waiting: `analytics-read` (single-function lane, ship list step 2) and `production-comments` (live build from 2026-09-17; its lane's manual dispatch also redeploys `notify`, `production-write`, `production-archive` and eight onboarding functions, all equal to main today; optional, ship list step 8).
- **Duplicate ledger numbers in OPEN_REPAIRS:** 13, 14, 22, 23, 175, 176, 177,
  180 each appear twice, and 220 sits before 218/219. Append a renumbering
  note; never rewrite.
- **Write-refusal log works; read it.** 4,573 refusals recorded since
  2026-09-23 (OPEN_REPAIRS 225 said "never recorded one"). 4,206 are
  `invalid_staff_key` on the Production gateway, almost all on 09-23 and 09-24
  and down to 2 on 09-25, so it looks like one automated caller that stopped.
  The `traffic` column (256) fills on browser reports and, since the 2026-09-30
  Section 4 deploy, on gateway rows too (measured 2026-10-09, item 4).
- **Scheduled lanes that are red** (the lanes in OPEN_REPAIRS 205). Repair or retire each.
  **2026-10-02 (OPEN_REPAIRS 329): the Production polish interaction and heavy lanes and the card vs
  calendar drift check had causes found and fixed (test code and test-client data only); confirm
  they are green on main after the merge.** The other lanes were not re-checked.
  **2026-10-08 (OPEN_REPAIRS 373, session Mend): Calendar E2E, Samples E2E and the drift check.** Robot causes
  fixed in test code (fake-key refusal shadowing the fake gateway; fake-key 401s on staff reads signing the robot
  out, which since admin-only Kasper sends it to Home; notes sent before their thread loads; two probes on
  retired addresses or rules). The drift check now lists N/A slots apart (owner: N/A wins). Measured 2026-10-09: the migration is
  applied from the LF copy (both routine bodies match the preflight pins, OPEN_REPAIRS 381), the test-client repair ran,
  and the pins are re-pointed (today's Section 4 run passed its preflight). Left: the `SYNCVIEW_STAFF_KEY` repository
  secret holds a role key (p96); a secret cannot be read, so the next Calendar and Samples nightly runs show it.
- **Workload plan `list` deadline** is only budget-raised, not fixed
  (OPEN_REPAIRS 210).
- **Dialog press-and-release (OPEN_REPAIRS 215) is DONE.** Fixed on main since
  #1431 (2026-09-19), 21 backdrops guarded by one shared helper. The Latch
  session's stall was a false alarm on a fixed item. A test now proves it on
  22 dialogs (`test/dialog-backdrop-press-browser.js`, OPEN_REPAIRS 287).
- **Mixed-batch orphans:** a browser fix should re-attach 22 cards; nobody has
  confirmed it on a live read (journal 2026-09-22).
- **Copy transport retry** (OPEN_REPAIRS 223/279): the native brief copy now
  retries with bounded attempts and reconciles ambiguous uploads by readback,
  tested offline. No live re-copy has been run.
- **Onboarding runbooks have no native steps** for their retired Linear parts
  (OPEN_REPAIRS 227).
- **Sheets to Supabase, next steps:** the mirror write is on and backfilled;
  CLIENTS METRICS and TOP VIDEOS mirror every client (since 2026-09-28). The
  mirror READ is enrolled only for the test client. Parity on 2026-09-28: no
  value differs; Supabase lacks Metrics 26-28 Sept and TopVideos 26-27 Sept,
  filled by the new daily copy lane once the owner adds its secret and
  variable. Staff read, daily parity check and catch-up job are built but the
  staff scopes needed `analytics-read` deployed, which the owner did on
  2026-09-28 (#1810). Switch-on plan and every other
  reader: `docs/plans/2026-09-28-analytics-switch-on.md`.
  `client_profiles_authority` was `sheet` then; since 2026-10-02 20:00 UTC it is `syncview` (OPEN_REPAIRS 331).
- **`mirror_outbox` still grows** (236 new rows in the last 24 hours, all
  receipts; 12,974 total). Retiring it is a planned later slice, not urgent.

## Dormant on purpose (switched off, leave alone unless asked)

- `linear_outbound_enabled` = off and `linear_legacy_parity_enabled` = false
  since the 2026-09-20 cutoff. Kept only because `production-write` reads them.
- `native_card_materialization` = `hold` since 2026-09-17 (dropped, could reopen).
- Native client provisioning and SyncView retirement activation: the SQL
  functions exist and are never called; retirement activation always refuses.
- Native intake completion, native notification sender, native urgent handoff,
  named append, existing-card assignment: built or drafted, not switched on.
- Linear-only calendar slots: the repair script found **0** slots to connect
  (2026-09-24), so there is nothing to apply.
- The historical monitoring cutover workflow retains only its manual TEST
  cleanup and roster report. Its Linear-dependent proof jobs are retired.
  Other Linear-only workflows are unscheduled for hand dispatch.
- SyncView v2 (Next.js): plans only. (Making the repo private is no longer
  dormant: the owner wants it, see priority item 6.)

## Done (was listed as open somewhere)

- **Escape closes a Calendar card's thumbnail or video edit box (owner report 2026-09-26; DONE, merged 2026-10-08 in
  #2000, OPEN_REPAIRS 371).** Re-checked on the live site that day (session Sentinel, test client) and found still
  broken, then fixed: Escape puts back the link the box opened with and closes it, Enter keeps what was typed; Samples
  too. Not yet re-checked on the live site after the merge.

- **Opening an item is faster, and the two SyncLinear saved-copy decisions are done (2026-10-01, OPEN_REPAIRS 323, PR open
  until merged).** The saved list lives 7 days; finished rows are kept in the browser's larger store and a boot reads only
  what changed (hourly full pass kept); a link at a finished batch shows its title in about 1.5 s warm instead of 5.3 s;
  new-tab links skip a redirect; SyncLinear rows start their reads when you hover. The staff check (about 1.0 s) is the
  floor under every new-tab open and was not touched. Record: `docs/audits/2026-10-01-open-item-speed.md`.
- **Kasper review board: a refused decision is no longer quiet, and the board says what it shows (2026-10-01,
  OPEN_REPAIRS 316, PR open until merged).** A refused save is re-read and re-applied only when nobody changed the part;
  otherwise a "not saved" alert stays until he acts. Returned cards say "Sent back to you", urgent cards say who and when,
  "Tweaks pending" opens by default, and a part staff moved past him without his decision shows in his history with
  who and when (owner decision: staff may skip him, never silently). Browser only, no deploy. Not yet seen in his browser.
- **SyncLinear opens and finishes faster, same page (2026-10-01, OPEN_REPAIRS 315).** Measured on the live
  site first: quick to use (switch 60 ms, no dropped frame, card under 100 ms), slow to finish (complete
  list 7.9 s in, 3.25 MB cold). The finished-items read now starts beside the live read (with a catch-up
  point for the next refresh), page one of the big reads starts when sign-in passes, and the per-row scans use lookup tables.
  Same rig, interleaved: cold complete list 8.2 to 5.9 s, cold first rows 3.7 to 3.1 s, warm fresh data
  3.5 to 3.2 s; 1,642 rows compared old against new, 0 differences. Way back: revert the PR.
- **Workload: unfinished work pinned to a past day is carried over (2026-09-30, #1875,
  OPEN_REPAIRS 295).** It shows on today (or Monday at a weekend, when Workload opens on the
  coming week) with a "Carried over" mark; the saved plan day is left unchanged. Cause found
  on a card archived and unarchived with an old manual day.
- **Two dormant censuses retired (#1871)** and **the load-per-tab split key fix (#1872).**

- **Today shows fresh items about 2x sooner and never yesterday's list (2026-09-30;
  OPEN_REPAIRS 296).** Reads start from the head script, one parent check instead of eleven, and
  a saved copy from an earlier day is not painted. Desktop cold 3,727 to 1,709 ms. Remaining floor
  is the wait for Clients Info (priority 1). Way back: revert the commit.
- **The two dormant censuses are retired (owner, 2026-09-29; OPEN_REPAIRS 293).**
  The outbox-debt and retirement-admission monitors only wrote heartbeats. Their
  workflows are deleted, both dead-man lanes are marked retired (dated, with a
  reason), and `lane-ticker` no longer dispatched them (it was itself deleted 2026-10-09, OPEN_REPAIRS 388). Scripts, SQL and tests stay
  as a frozen reference. Their 69 and 72 old heartbeat rows are kept in the event
  log, as every earlier retired lane's were; deleting them is a separate owner go.
- **Kasper loads on demand (#1841), checked by the owner with a real login on
  2026-09-29:** the Time Off and Clients tabs work. (Vigil's test account saw
  those two tabs error, as before the change; that was the account, not #1841.)
- **An SMM revived a work item whose Calendar card was archived (2026-09-29).**
  The item showed only in SyncLinear, because the Calendar hides archived cards
  and so does Workload, and SMMs have no way to see or restore an archived card.
  Lighthouse restored that one card to In Progress on the owner's request
  (logged in `calendar_post_events` as an `unarchive`). The owner said yes: PR 1853
  adds the view and the restore (see the priority list above).
- **Publishable-key reads of `workload_issues`, `workload_issues_native_v1`
  and `production_deliverables_browser_v1` stay open. Owner decision
  2026-09-28; do not raise these three again.** Keel (#1840) found they return
  tasks with staff names and emails (or staff ids) to the publishable key.
  #1840 stops a signed-out page from showing or keeping the board; these three
  grants are left as they are by choice. Only these three: `workload_plan`
  keeps zero browser privileges (measured 2026-09-29), and any other new
  public read is a regression.
- **Linear archive rescue (F34) is NOT needed. Owner decision 2026-09-28; do
  not raise it again.** Linear is being cancelled. Measured live the same day:
  3,478 briefs (with their images, see Brief media rescue below) and 14,205
  Linear comment bodies are already in SyncView, including those of cards
  archived in Linear. The only thing not copied is files pasted into about 246
  old comments on 46 cards (newest 2026-08-11), which stop opening once Linear
  is gone. The owner accepted that loss. The rescue script and its empty
  config table stay as dead reference.
- **Restore scratch Supabase project deleted** by the owner (only
  `syncview-calendar` remains, `list_projects` 2026-09-28).
- **Archived-in-Linear cards still open: swept 2026-09-28 on the owner's word**
  (OPEN_REPAIRS 282). 80 non-test cards in archived batches, with no calendar
  post link and untouched since their Linear archive, set to `canceled`. 8 left
  on purpose: 4 `posted` (correct), 1 edited after its archive, 3 linked to a
  calendar post (a status change there projects onto the client's calendar).
- **Design decisions closed 2026-09-28.** 212 (server recompute of a post's
  overall status): not needed, the page recomputes it on every load
  (`130-calendar-model-cache.js.part`), so the stored copy is never shown.
  Topbar "New issue": already removed in #1662. 254: not a decision; already
  deployed 2026-09-25 and checked live on the test client.
- **Analytics Sheets to Supabase:** the finishing prompt went to Prism on
  2026-09-28 (parity report, staff overview read, daily comparison, catch-up
  job, switch-on plan). Flags unchanged until the owner says go.

- **Guest-login gap closed before v2 sign-in (applied 2026-09-27).** The
  `authenticated` role no longer holds any right `anon` lacks: a live
  re-measure across tables, sequences, columns, functions, schemas and
  policies returns 0 rows (`migrations/2026-09-27-authenticated-grants-revoke-three.sql`,
  PR #1772). Anonymous sign-in stays OFF until the owner turns it on.
  The separate `anon` write and TRUNCATE revoke on the same three tables is
  applied too (#1772; measured live 2026-09-29: no anon write on
  `filming_plans`, `smm_weekly_reports`, `social_media_managers`), although the
  migration file's header still says NOT APPLIED. Ten other tables still carry
  anon write grants: priority item 8.

- **F27 capture guidance already names the three-function closure.** Read-only
  source check on 2026-09-26: `CLAUDE.md` and the Section 4 workflow both name
  `production-write`, `deliverable-write`, `batch-write`, and the old Linear
  inbound lane is absent. The saved `%USERPROFILE%\.syncview\f27-capture.ps1`
  also contains exactly `--slugs=production-write,deliverable-write,batch-write`
  and no Linear slug. This confirms the saved script text, not a fresh capture,
  bundle readback, or deployment; follow the fresh-capture gate before dispatch.
  **Superseded 2026-10-16 (session Conveyor):** the Section 4 lane captures,
  seals and stores the prior three itself (`capture` as both bundle inputs) and
  is dispatched on merge by `deploy-edge-functions-on-merge.yml`; nobody runs the
  saved script any more. Not yet run live: the first `capture-only` dispatch after
  merge is its live proof (see `docs/ops/EF_AUTO_DEPLOY.md`).
- **Linear is fully off.** No `linear-*` Edge Function is deployed
  (`linear-inbound`, `linear-outbound`, `workload-linear` all gone); all Linear
  API keys revoked 2026-09-23 (the runbook's STEP 7, which some docs still call
  pending). The n8n Linear calendar workflows and the monitoring pager are
  inactive, which also ends the n8n bill item in OPEN_REPAIRS 233.
- **Brief media rescue.** `native_brief_media` = `required` since 2026-09-21;
  1,338 of 1,338 occurrences `verified`, 1,338 files in the bucket. Supersedes
  F34 and LINEAR_MEDIA_RESCUE (the rest of F34 is not needed, see above). (The execution map row saying `off` is stale.)
- **All native capabilities on:** intake epochs, assignment, ordinary receipts,
  label catalog, identifier mint are `native` for both teams.
- **Migrations applied** that the ledger still calls "built, not applied":
  rename propagation release 1 and 2 (242, 243; flag on 2026-09-23), secure
  2026-08-24 backup table (248; RLS on, no browser grants), retirement assert
  re-pin (249), B2 Slice 10 (view dropped, two flag rows gone), sheets mirror
  phase 1, client profile edits, write-refusal page and traffic (256).
- **Deploys done:** `production-write` v95 (2026-09-25), `write-diagnostics`
  v14 (2026-09-25), `brain` (2026-09-24, OPEN_REPAIRS 251), `analytics-read`,
  `analytics-write`, `client-profile-write`.
- **Client links require their secret token.** `client-token-verify` runs
  browser entry in strict mode, which always requires one active client and
  its current token. `auth_enforcement` = `permissive` only affects legacy
  non-strict callers, and none remains: the only caller in this repo (and none
  in the other three repos) is the browser entry, which sends `strict: true`
  (`src/index/260-production-refresh-boot.js.part`).
- **Urgent ping and public intake** are both enabled (docs that say "flag row
  absent" or "off by default" are old).
