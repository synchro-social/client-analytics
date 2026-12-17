# Desktop polish handover

## Where to resume

The branch is `codex/syncview-polish`, pull request #63. The owner applied the first package. At 04:04 UTC on 17 December the published tip was `0669c71f98` with 72 commits. The review preview covers that published tip only. See [the findings and timings](docs/qa/polish-codex-2026-12/FINDINGS.md) for repeat steps, impact and remaining questions.

## Done

- Calendar Sheet and Review have had interaction, timing, save and recovery work. This includes switching views, zoom, history, duplicate painting, updates that used to disturb typing, menus, titles, captions, trial versions and media. A change request now appears while its confirmation is pending. A refused request retains its text.
- The first package also includes the version reminder and saved-calendar checks. After that package, Create Post gained immediate access to names, safer late replies, a keyboard batch picker and one update for completed cards. Week stops sliding when you leave it and skips hidden days when tabbing. The date buttons accept repeated Enter and Space presses. Today also works on busy months.
- All reproduced desktop failures on the published tip have a local fix. Both review layouts passed 2,024 desktop checks in Chromium and WebKit. The video player passed 267 desktop checks. Unchanged client requests passed all 37 checks. See the end of the log for the remaining hosted checks.
- Desktop Month and Week preserve the full cover, keep date controls visible and let staff drop close to the bottom edge without landing a week late.
- Desktop lab checks use fictional cards. Real access was checked separately. No test rows were created on the shared service so far.

## In progress

Continue the desktop Calendar pass. Three quick reorders can lose the second move when a save is slow. Check refusal, Undo, cancellation and leaving the board while saving. Keep a separate record of requests blocked by this workspace or outside the desktop scope.

The hosted checks still cover the original tip. Some failed jobs were repeated at more than one width. The shared fixes have been exercised on desktop. The small-screen loading and scroll differences in those logs are outside this pass. No checks were disabled or excluded from the repository.

## Next

Finish Calendar dragging, search, filters, archive, posting simulations and recovery. Then finish the admin review queue, private client review, SyncLinear and Workload in that order. Repeat the desktop journeys, measure with five samples at normal and reduced processor speed, run the checks again and finish the private comparison gallery and public handover. This is ongoing work.

## Decisions and handoff

- Desktop only. Read existing failure logs to identify shared causes. No new work on small screens, no running those layouts locally, and no weakening checks. Keep any remaining size-specific issues visible for the separate project.
- Only the designated test client may change. Use offline substitutes for contact, assignment, publishing and other unsafe actions. No real notifications or scheduling. No database or deployment changes.
- Use the company connection for reading pull request status. No pushes from this workspace. No new pull request or merge. Use a fresh cumulative Git bundle from the latest confirmed published tip roughly hourly. Each later bundle with the same base supersedes earlier ones.
- Backups are in the owner's private Google Drive, under **My Drive / SyncView polish backups 2026-12**. Keep the links out of this public repository. `polish.bundle` is the already published first package. The later files have UTC timestamps. The local copy is at the workspace root. Verify the downloaded package with `git bundle verify` in a checkout that has the published branch and current main. Fetch the bundle's HEAD and compare before applying it.
- Waiting for the owner after the run only. Apply the latest verified package, allow the hosted checks to run and review the preview before deciding on release. Keep the pull request unmerged for review.

## Work log in UTC

- 17 Dec 04:04. Confirmed the 72 commits and checked the individual failures. The first Drive backup was downloaded and matched the local bytes. Two repeatable desktop failures concern the selection in a second note and exiting full screen. Also investigating loading geometry, quiet refreshes and controls that overlap.
- 17 Dec 04:08. Finished the in-flight Month and Week preview repair. Keyboard focus returns to the post, long titles wrap and the image scrolls with the text above the actions. The desktop Calendar test passed 43 checks. The desktop loading-grid pass met 915 checks when rerun without parallel load. The gateway desktop run and the preview backdrop check passed.
- 17 Dec 04:14. Fixed returning from full screen in admin review. The browser used to identify the outer page as the video. The hosted guard failed on both local repeats of the published code and passed after the fix, including the button and its labels. The first package after the updated PR imported cleanly on that exact commit. Its nine commits also matched the private Drive download byte for byte. Next are the quiet refresh, placeholder alignment, saved notice and overlapping controls.
- 17 Dec 04:19. An unchanged calendar refresh now leaves both settings alone. Two repeated failures became zero changes on screen. The full desktop refresh and scroll checks and the desktop saving checks passed. Next is the incorrect notice after a confirmed request.
- 17 Dec 04:23. Fixed the false save warning that interrupted the next note. A matching signed-in staff request still needs an exact read from the server and a stored receipt. It no longer waits for a step that can only finish on a client link. Kept that step for clients. A stricter browser check failed before and passed three times after. Both desktop sizes and themes, six saving suites and the desktop gateway passed. Next are first paint and picture controls.
- 17 Dec 04:26. Matched the desktop loading placeholders to the finished toolbar. The controls no longer grow by up to five pixels or push the cards down. The original desktop loading checks passed 239 comparisons, plus 216 at the two target sizes and 40 start and return checks. Desktop saving also passed. Next is separating picture controls from folder actions.
- 17 Dec 04:30. Separated the expand button from Play, Open in Drive and the image count. Updated the keyboard tests to use the actual button and added checks for separate targets, protected pictures and a successful retry. The original image remains clickable. Both browser engines passed 125 desktop viewer checks. The cover, privacy, Files, trial, module and saving checks passed too. A broader review layout pass is running. Next is the single report of duplicate video notes.
- 17 Dec 04:35. Reproduced the intermittent video Notes failure. A player retry removed three notes and drew the same three again. Kept the loaded rows when the player reuses the same read. Waiting reads still reach the new player. All five repeats in each order passed, with one update instead of three and no extra requests. The strengthened desktop comments suite passed 34 checks. A longer player run continues. Next is a second kind of false confirmation on older cards.
- 17 Dec 04:40. Fixed a second request being blocked on older posts with a retired task link. The card itself still has to confirm the saved target and exact change. No new requests, delivery or permission changes. Both video and image requests worked in the desktop lab, with both messages saved once. Six saving suites, client request checks, version retries and the desktop gateway passed. All reproduced desktop failures now pass locally. The owner will need a hosted rerun after importing the package. Next up are Month and Week.
- 17 Dec 04:47. Month and Week now show full artwork. Chose a neutral margin where shapes differ because cropping lost headlines. No card or page got taller. Checked eight staff and client combinations with both themes and sizes, 95 carousel checks, 915 loading checks, 43 calendar checks and the desktop save gateway. Next is keeping the date controls in reach.
- 17 Dec 04:53. Pinned the two existing control rows in desktop Month and Week. Kept them at their original positions so they do not move under the mouse. Keyboard focus stays below them and changing views starts at the top. Passed 47 calendar checks, 915 loading checks, 26 drag checks, placeholders, modules and the desktop gateway. Next is a second check of drops close to the bottom of the window.
- 17 Dec 05:01. A drop near the bottom could silently move a post to the following week. Limited scrolling to a short hold at the edge. The date highlight follows the pointer, and the browser carries no image address or identifier. The stronger desktop tests failed five checks before and passed all 32 after. The desktop gateway also passed. A separate bare page reproduced browser scrolling after Escape, with no app timer or write. Next is the repeated Sheet move lost behind a slow reply.
