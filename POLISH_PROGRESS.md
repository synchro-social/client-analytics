# Desktop polish

## Done

- The client and staff review pages now apply a desktop selection immediately. Rapid clicks used to finish on an earlier choice. Two quick Right presses now reach Caption, and keyboard focus stays on the selected step.
- The list, conversation and decision buttons reuse one set of posts for a single draw. A later event, including another click in the same frame, reads the board again.
- Escape closes the client's comment menu and keeps the chosen part and draft. Up and Down open it. Tab and clicking away dismiss it.
- Staff can use the approval menu without rebuilding all the other controls. The desktop list opens on the current post, supports keyboard browsing and keeps its focus on refresh.
- Updated the branch from main after #63 merged at 15:57 UTC. Kept its staff review optimizations and full-screen checks. The four targeted desktop review suites passed together on the new base.
- A desktop Sheet grip now follows the mouse between slots. Cards keep their controls and pictures during a drag. Only the drop changes the order. Escape, releasing outside, a conflicting update and losing the pointer cancel safely. Moving on from a caption still works. A previous success message can no longer claim the next move has saved.
- On desktop, the next suggestion is ready for typing immediately and survives the previous save. The first staff status change on a suggestion now recognizes the displayed default. A genuine conflicting change still prompts the editor.
- A pause while naming a suggestion no longer locks the card to half a title. Enter saves and moves to the caption. Leaving the field also saves. Repeated clicks reuse a blank, Escape can dismiss an empty one and newly saved client cards have no Archive button. This keeps the rule against renaming an existing card.
- Closing client Notes after a redraw now returns to the new button on the same card. After accepting another editor's status, a fresh choice on the same part removes the old restore offer.
- A date change keeps the undated list when every item matches. A card keeps its picture only on the same board, with the same post and image attributes. A second click on an active Month or Week leaves the desktop grid in place. Today still returns to the current date.
- After a jump to Sheet, changing a filter now removes the temporary exception for that card. The jump itself still works with saved filters. Keyboard choices also take the old card out of the address.
- In Month and Week, the desktop drag preview stays at the pickup point. A title refresh waits until release. A conflicting date or a missing post stops the save. Losing window focus cancels the move.
- A desktop staff Sheet keeps unchanged cards while filtering. Repeating a filter or switching Show only to Hide with no picks leaves the board alone. A linked post still loses its exception on an explicit choice.
- After Use theirs on a desktop Sheet, the explanation keeps focus. The accepted caption's platform is visible immediately. Tab reaches Put mine back. Another Enter cannot undo the choice.
- Desktop WebKit keeps the clicked control under the pointer when leaving a field. This covers restoring an edit and removing a second caption.
- The desktop staff review session starts downloading its script when the loader chooses the files. It still runs through the normal staff and page checks. Other tools and client links keep their previous loading rules.
- On the desktop Sheet, a long caption on a returning card fits the new zoom as the card enters the window. The thumbnail height resets with the new width. A Sheet already at the top avoids two unnecessary layout passes.
- Desktop status, Set all and alternate captions accept a choice on their first frame. The colour menu names each option, shows the current choice and skips a duplicate save. Tab leaves both Files and the colour menu. A folder update keeps focus on an unchanged link.
- Files and colour menus close when scrolled away. On a 1440 px wide test board, an offscreen Files menu used to stretch the document to 3604 px. The same scroll now leaves it at 1440 px. A colour picker at the right edge brings all five choices into view.
- Reopening a long desktop note shows the last line. A reply arriving while you edit the middle keeps the cursor, scroll and native Undo. A late cover error leaves focus on Files after Escape.
- Desktop Sheet captions grow as you type. The cursor stays in view on a shorter window, and scrolling up to read a different line still works. A late Show more no longer forces a full Sheet rebuild on return from Week.
- Updated from main again after eight new commits. Both branches had added to the repair log. Kept the main entries intact and renumbered only the new branch entries. Kept the shorter image wait and the updated review startup tests from main.
- The desktop Calendar picker accepts the first key immediately. Up and Down keep the chosen name in view. If the roster arrives late, Enter still opens the highlighted client. Leaving the picker closes it. A keyboard choice returns focus to the badge. The sticky header still clears both rows when moving around Month or Week.
- On return to a client, the desktop Sheet shows the unfinished text in its editor. A second edit during the board refresh now updates the same pending change. It used to save first and get overwritten by the earlier version.
- Switching clients on the desktop Calendar now goes straight to the new board or its loader. A quick return can use an unchanged Sheet again. Each board still gets a fresh read and keeps its own scroll position.
- A desktop reload can show the saved cards as soon as the live check succeeds. A drag started there continues through the fresh response and can still be canceled.
- After all 28 active checks passed on the reload correction, updated from main through #82. The full screen picture button and the caption controls both adjust themselves after layout. Kept both exceptions so those changes alone do not invalidate a Sheet on a quick return. Real field and label changes still invalidate it.
- The client and staff review lists now keep their buttons and images when only the selection changes. A change to content, badges, membership or order still takes the normal update path.

### Local measurements, 17 December 2026

Median milliseconds from a click to the selected control changing in the DOM. Chromium, 1440 × 900, 107 fictional waiting posts, one warm-up and five timed choices, alternating the first and third posts or Video and Visual. These numbers exclude network and media decoding. The last column repeats the full comparison with 4× CPU slowdown.

| Action | Before | Immediate selection | Reuse per draw | Slower CPU, before → after |
| --- | ---: | ---: | ---: | ---: |
| Client changes part | 174 | 22 | 9 | 295 → 36 |
| Client changes post | 192 | 36 | 21 | 387 → 132 |
| Reviewer changes post in the wide list | 214 | 76 | 29 | 517 → 156 |

The smooth switching, wide list, client composer, player departure, client navigation and comment menu tests passed locally. The desktop browser walk also reproduced the draft menu fault before the fix and kept the words and part afterwards.

The approval menu took 26.1 → 3.1 ms to open and 27.9 → 1.0 ms to close. With the slower processor it took 171.9 → 19.8 ms and 173.9 → 4.3 ms. This measures the click handler and synchronous work in the same wide fixture.

At 1280 × 900 a list refresh used to replace every row and lose focus. On 107 posts an unchanged refresh kept the same row and scroll position and went from 12.1 to 5.1 ms. Opening now focuses the current row, which added about 6 ms of work at click time. The two-frame measurement stayed around 33 ms at normal speed. Check this again under load.

### Desktop Sheet dragging, 17 December 2026

Compared the merged #63 build with this branch, offline in Chromium at 1440 × 900 on 164 fictional cards. Each number is the median of five runs after a warm-up. For the mouse test, start two thirds of the way along the Sheet, sweep across several cards and back five times in 54 mouse moves, then press Escape. The frame interval measures the time between animation frames during the gesture. The browser may combine input events. It delivered 12 positions before and all 54 here at both speeds.

| Measurement | Before | After | 4× CPU slowdown, before → after |
| --- | ---: | ---: | ---: |
| Mouse drag, 95th percentile frame interval | 33.3 ms | 16.7 ms | 183.3 → 16.8 ms |
| Mouse input to next frame callback, 95th percentile | 18.2 ms | 15.9 ms | 110.5 → 17.9 ms |
| Changes to the strip's children during a cancelled move | 16 | 0 | 16 → 0 |
| Scripted sweep, frames per second | 58 | 60 | 14 → 37 |
| Scripted edge scroll, frames per second | 59 | 60 | 23 → 38 |

The last two rows send a native drag event on each of 60 frames. The edge test holds 18 px from the right. It used to place the card 120 times in those 60 frames. It now does that 60 times. The mouse and native tests use different input paths. The timings exclude network saves and do not predict every computer's frame rate.

Both browser engines passed the drop, pending refresh, conflicting move, cancellation and Undo tests. The desktop save gateway passed with a fictional backend. In the built-in browser the live test Sheet kept its original order after three cancelled sweeps. A separate 165-card fixture saved a move and reversed it with Undo.

### Consecutive suggestions, 17 December 2026

On the live shared page, leaving the date field and starting another suggestion twice produced a blank that immediately vanished. The new card appeared 54 ms into one trace and disappeared around 140 ms. On the staff Sheet, changing the caption status on a new suggestion produced a false conflict with an empty value.

At 1440 × 900 in local Chromium, the median click to name focus was 92.1 → 4.3 ms, or 127.2 → 25.7 ms at 4× CPU slowdown. Five timed opens after one warm-up on the same fictional board. In a separate test using the app's own fields, Tab out of a title and click Suggest again with a quiet refresh pending. With a delayed first save, the second name field stayed focused in 0 of 5 attempts before and 5 of 5 after. With the first save already finished, both builds kept it in all five. Chromium and WebKit saved both names exactly once in the new regression case.

The live desktop test also saved a move between two temporary suggestions and confirmed Undo put them back. Typing 41 characters in Notes produced 41 input samples, with a 95th percentile of 13 ms to the next frame callback. Escape returned to Notes, reopening kept the draft and clearing it left both editors empty. No note was sent.

Both suggestions are now archived. Each appeared once in Archived cards and the staff and shared Sheets are back to their original counts. The shared tab had an earlier build open. After a cache bypass it loaded the same public scripts as the staff page and kept the middle card through eight zoom changes. The suggestion and Notes regressions were reproduced separately on the updated local code. On the new two-word title test, a one-second pause used to leave only the first word after Tab. The completed name reached the mock in one write in both browser engines.

### Dates and filters, 17 December 2026

Local Chromium at 1440 × 900, 164 fictional posts including 55 without a date. One warm-up, then Month twice, Next, Previous, Week twice, Next and Previous on each pass. For CPU time, leave the picture and asset fields empty. These are median milliseconds inside the click over seven passes. For requests, put the individual covers back, turn off HTTP caching and count image requests over five passes. The request counts show repeated work under those conditions. They do not predict network bytes with a warm cache.

| Action | Click before → after | 4× slowdown | Image requests before → after |
| --- | ---: | ---: | ---: |
| Month again | 9.2 → 0.1 | 67.7 → 0.4 | 139 → 0 |
| Next month | 8.7 → 5.3 | 52.2 → 37.9 | 90 → 7 |
| Week again | 22.0 → 0.1 | 118.1 → 0.5 | 69 → 0 |
| Next week | 21.0 → 8.8 | 120.1 → 81.9 | 69 → 0 |

Keeping only the pictures still left the next week at 14.3 ms without images. Leaving the unchanged tray attached brought that down to 8.8 ms. Opening Week from Month on the slower CPU still takes about 117 ms. The first switch builds the whole grid.

On both live test pages, Open in Sheet left the same post under Scheduled and Unscheduled. Three new checks reproduced it on a link and the two preview paths. All three now pass locally. The live filter choices were restored. In a separate tab two live Back and Forward round trips returned to the same 14 cards and horizontal position. Within the shared page, reversing direction and changing tabs restored Review, Sheet, Month and Week as expected.

Chromium and WebKit kept the original picture through a round trip, showed a new one after a cover change and passed the drag, refusal and edge cases. The desktop date loading checks passed 915 assertions. The built-in browser also showed all 154 covers on a dense fictional month and all 118 after a trip from Week to the following week and back.

### Date dragging, 17 December 2026

On the same desktop size with 164 fictional posts and six undated, a sweep across all seven days and back already reached each date. Five measured runs after a warm-up. The 95th percentile frame interval was 16.7–16.8 ms before and after, including at 4× slowdown. Kept the native drag. The change corrects the grip position and handles interruptions.

Compared the actual press with the offset passed to the browser's drag image at the top-left grip. The gap went from 91–92 px in Month and 142 px in Week to under 1 px in each, in both Chromium and WebKit.

In a second pass, change the dragged post's title during a 17-move sweep and request a background repaint, then cancel. Median synchronous repaint work during the gesture went from 17.4 ms to below 0.1 ms in Month and from 10.8 to 0.1 ms in Week. At 4× slowdown the results were 114.4 → 0.2 and 73.3 → 0.2 ms. The work moves to release. The new title showed up after cancellation, and the browser tests also cover dropping, a changed date, a refused save and leaving the window.

### Desktop Sheet filters, 17 December 2026

Chromium at 1440 × 900. Fourteen fictional cards with individual covers, eleven with a date. After one warm-up these are the median milliseconds in the click handler across five runs. The image count includes the next two frames and 80 ms to catch late requests. The local fixture intercepts requests, so the counts describe reloading work under test conditions.

| Choice | Click before → after | 4× slowdown | Image requests before → after |
| --- | ---: | ---: | ---: |
| Scheduled | 18.9 → 3.1 | 122.5 → 20.4 | 7 → 0 |
| Scheduled again | 17.9 → 0.2 | 127.2 → 0.8 | 7 → 0 |
| All content | 19.6 → 9.3 | 115.1 → 45.9 | 10 → 0 |
| Hide with nothing picked | 18.4 → 0.6 | 120.9 → 3.3 | 9 → 0 |
| Hide Posted | 15.7 → 9.7 | 57.5 → 52.1 | 9 → 0 |
| Clear two picks | 18.9 → 12.1 | 155.5 → 73.8 | 9 → 0 |

On 164 fictional cards without pictures, Scheduled went from 73.0 to 20.2 ms and a second click from 61.8 to 0.2 ms. Returning to All months still cost 71.5 ms in that run, close to the previous 73.1 ms. The number of cards returning matters.

On the 164-card fixture with covers, picking an unused status hid all the cards. Removing that pick immediately afterwards used to rebuild all 164. Returning took 188.8 → 62.6 ms at normal speed and 838.4 → 332.3 ms under slowdown. Image requests in the next two frames plus 70 ms went from 13 to zero. The empty message and the status menu both brought the cards back.

Kept the existing staff identity check, 90-second expiry and clean Sheet requirement. A hidden card only returns if the new render still matches and the browser has left the old fields alone. Tested an incoming caption and a changed field while hidden. Both browser engines kept the right controls and passed the next drag. The built-in browser restored all 165 covers in a separate fixture after mixed status picks and a trip through an empty result. On the live test board, range selection and Escape worked in both selection modes without applying a bulk action. End reached the last card in caption mode.

### Caption conflict, 17 December 2026

An intermittent navigation failure showed a blank platform after accepting a second caption. Reproduced it on the previous push too. In a 1280 × 800 Chromium fixture the accepted label was present in the markup but the new card was skipped until the next frame. Focus went to the page. Check the label and focus in the same event as the decision. Both were right in 0 of 5 runs before and 5 of 5 after. Median time inside the click went from 5.0 to 6.7 ms. Three WebKit runs also kept focus and showed the label. WebKit adds a newline after the label, so the text assertion ignores surrounding whitespace.

In WebKit, pressing Put mine back could land on the right button and releasing without moving could hit the card instead. The same happened when removing a second caption. Leaving a field could make the browser skip the visible card's contents. Keep the card drawn during the press and while it shows recovery choices. Both actions completed in a desktop navigation pass. The extra WebKit pass checked the custom property that sets placeholder color. That browser reports the ordinary text color even for a transparent placeholder. Chromium checked the rendered style as usual.

Repeated the 164-card mouse drag with the extra rule. Both builds received all 54 positions at both speeds. The 95th percentile frame interval stayed at 16.7 ms and 16.8 ms with slowdown. Both browser engines passed the reorder checks. The desktop save gateway, 33 Sheet checks and 57 calendar checks passed.

### Starting staff review, 17 December 2026

The hosted startup test saw the review script requested 113 ms after the list on the old address, then 141 ms after the list on a different case. Its 100 ms limit is unchanged. With the script in parts, the list already started in the page head while the script waited for all the core files to run. The desktop review landing now asks for the correct file as soon as its name is available. The same file is used once. This starts no additional data read.

Local Chromium at 1440 × 900. Alternate the two builds on a repeat visit with a fictional staff account and a warm queue. Median of five runs after a warm-up on each route. The review request moved from 74 ms after the list to 39 ms before. On the older address it moved from 59 ms after to 39 ms before. At 4× CPU slowdown the two gaps went from 338 and 337 ms after to 15 and 13 ms before. Each run requested the script once.

With a 180 ms delay on the first core file and a 400 ms delay on review, the browser started fetching review at 305 → 61 ms. From navigation to the first visible review, including test setup in the page, took 794 → 566 ms. Without added delays, the same local measurement varied by route, 367 → 377 ms and 344 → 322 ms. The main benefit is overlapping downloads. The loader tests cover other tools, signed-out visitors, client links and the single-file fallback.

On the live shared review page, two quick Right presses stopped at Visual. Escape left the comment menu open. The desktop changes in this branch address both. The unsent draft stayed with the original post during a trip through all four test posts. Cleared it and verified the empty composer after reloading.

### Zoom and distant cards, 17 December 2026

On a 1280 × 800 desktop Sheet, zoom out twice at the first card and jump to the last of 36. Its long caption sometimes kept the old 135 px height where it needed 67 px. Waiting for the browser to report that it had drawn the card could be too late in WebKit. Watch for a card entering the visible strip if it had an old measurement. The ordinary resize observer still handles newly drawn cards.

After a warm-up, five cycles of two sizes down and two up. Each cycle jumped to the last card at each size. The caption matched its width and height by the second frame in 0 of 20 jumps before and 20 of 20 after, in each engine. At the smallest size, median time from the jump to the first frame callback with the right size fell from 50.8 to 19.5 ms in Chromium and 77 to 35 ms in WebKit. The built-in browser also kept the last of 165 fictional cards visible through all four sizes.

On 164 fictional cards at 1440 × 900, visit the whole Sheet once and start in the middle. Alternate builds over five cycles of two sizes down, three up, one down. These are median milliseconds inside the click handler, excluding the next paint.

| Desktop size change | Before → after | 4× CPU slowdown |
| --- | ---: | ---: |
| Medium to small | 36.2 → 31.4 | 204.1 → 160.0 |
| Small to smallest | 55.8 → 34.7 | 317.1 → 242.2 |
| Smallest to small | 64.0 → 50.3 | 336.3 → 274.2 |
| Small to medium | 44.8 → 34.0 | 222.3 → 168.0 |
| Medium to large | 56.0 → 48.4 | 290.1 → 258.3 |
| Large to medium | 52.3 → 24.4 | 276.0 → 132.7 |

Kept the center card on each step. Both browser engines passed desktop Sheet navigation and the 489 fit and wheel checks. Also passed the desktop save gateway, 33 repaint checks and 40 calendar startup checks.

After zooming, three horizontal scrolls of 6,000 px and back at 3,000 px per second kept a median 95th percentile frame interval of 16.8 ms before and after. After seven full replacements, no discarded strip remained reachable in either build following garbage collection.

### Sheet menus, 17 December 2026

Chromium, 1440 × 900, 164 fictional cards. One warm-up then five runs per menu. The trigger starts focused in the middle of the Sheet. These are median milliseconds from dispatching a click to the first animation frame where the menu is fully visible. A second check hits the first enabled row at its screen coordinates. These are local measurements and exclude the server.

| Menu | Before → after | 4× slowdown |
| --- | ---: | ---: |
| Caption status | 131.8 → 15.0 | 256.8 → 66.4 |
| Set all | 140.0 → 14.7 | 180.0 → 61.4 |
| Alternate caption | 141.3 → 15.1 | 184.3 → 61.8 |
| Files, keyboard | 18.5 → 14.8 | 120.7 → 63.2 |
| Color | 16.3 → 15.4 | 83.9 → 84.1 |

The three status-style menus went from eight or nine frames to one. Caption status accepted the first hit at 18.8 → 15.0 ms or 141.7 → 66.4 ms at 4×. Set all already accepted a hit before the fade ended, 12.6 → 14.7 ms. Opening a status menu changed one attribute on the card, down from 16 changes. An intentionally stale label and colour still updated.

Color stayed at one frame. Moving keyboard focus into the row adds synchronous work, 0.7 → 8.5 ms. A separate tip on the focused choice initially pushed the slower run above 200 ms. Showing the name in the row and dismissing the old tip before measuring removed that extra wait. On 14 fictional cards, five repeated choices made five saves before and zero after, and five actual changes still saved five times in each browser.

An unchanged Files refresh through the next geometry read took 10.3 → 0.1 ms in Chromium and 20 → below 1 ms in WebKit. Changing a different folder took 10.1 → 8.8 and 20 → 6 ms. Both browsers kept focus on the same link in five out of five refreshes for each case, up from zero. The live desktop walk reproduced Tab leaving both menus open. No file link was followed.

The hosted N/A check expects the updater to apply the displayed status directly. A shared colour helper obscured that step. Kept the early return for an unchanged colour and made the assignment explicit again. The original check passed locally. The desktop popup checks passed 138 cases and the Files walk passed 93.

### Notes and cover focus, 17 December 2026

With 14 fictional cards at 1440 × 900, an 18-line draft opened with the last 215 px hidden in Chromium and 208 px hidden in WebKit. The caret was already at the end. One warm-up and five openings per browser now showed the last line on the first frame five times, up from zero, with no gap. Median time to open through the first layout was 5.0 → 5.2 ms in Chromium and 13 → 13 ms in WebKit. The built-in browser also kept the cursor in the middle across editing and Undo. Nothing was sent.

On 164 fictional cards, Chromium did 38 layouts instead of 76 for 38 Notes insertions, one per frame. After two warm-ups, the median input handler for both a short and a long draft took 0.1 ms, down from 0.4 ms. At 4× slowdown it took 0.7 ms for the short draft and 0.6 ms for the long one, down from 1.5 and 2.2 ms. Including a geometry read at 4× gave 2.3 → 2.5 and 3.1 → 3.0 ms. The frame interval stayed near 16.7 ms.

The hosted checks caught two issues after the menu changes. Desktop colour menu labels now attach when the Sheet mounts, keeping the comparison stable on resize. Files checks the focused control before handling keys. Both original guards remain in place.

A separate stress run exposed focus loss when a delayed image error detached all the cover controls. A direct cover swap with the colour button focused kept focus zero of five times before and five of five times after in each browser. Median time through the next geometry read on 14 cards fell from 4.2 to 2.0 ms in Chromium and 5 to 2 ms in WebKit. The Files tests passed 95 checks and 84 repeated keyboard sequences across light and dark themes, including a slower processor run.

### Captions and returning to Sheet, 17 December 2026

Local 1440 × 900 desktop, 164 fictional cards, long editable caption. For 38 insertions, one per frame, Chromium performed 38 layouts instead of 114. The field and arrow went from three attribute writes to zero per steady key. After two warm-ups the median time through a geometry read went from 2.4 to 1.5 ms, or 6.3 to 4.7 ms at 4× slowdown. WebKit took 28 → 4 ms in the same comparison. Regular Chromium frame intervals stayed near 16.7 ms.

Five fresh runs per build with 40 rapid keyboard characters, measured from the first to the last input, include the browser driver. The median in Chromium changed little at full speed, 342 → 334 ms with a wide spread. At 4× slowdown it went from 1214 → 686 ms. WebKit went from 492 → 222 ms. Each of the 30 runs kept the exact text, saved once to the fixture and ended with the caret in place.

Shrinking the window from 1040 to 800 px tall left the bottom 216 px offscreen. It now sits 24 px inside the window. An arrow key in the middle of the text could jump 240 px. The cursor now stays visible. Scrolling to another line before resizing still keeps that reading position. An initial approach added a measuring element every time. Reusing one disabled field and clearing it immediately reduced the median work during a steady resize from 30.1 to 2.6 ms, or 125.4 to 16.5 ms at 4× slowdown. The old build took 1.1 and 1.6 ms respectively but missed the fit in all 22 steps.

The desktop checks covered Undo, Escape, wheel scrolling, a queued caption, history and the prompt editor. Two browsers matched the previous heights within one pixel, scroll ranges and arrows on 432 combinations of text, alternate tabs and zoom. The same comparisons passed when the browser reported no support for content sizing.

With long captions, five out of five Week returns kept the same fields after a fresh draw, up from zero. The median time from returning to Sheet to the first animation frame changed as follows in Chromium. These local times include the card layout and exclude a network load.

| Cards | Normal | 4× slowdown |
| --- | ---: | ---: |
| 14 | 41.6 → 24.4 ms | 283.4 → 175.5 ms |
| 164 | 343.1 → 200.2 ms | 1488.5 → 536.7 ms |

The previous hosted resize and keyboard findings both passed on the next run. The expanded navigation test also rejects a button changed outside the renderer. The original viewport and comparison guards remain in place.

### Desktop Calendar client picker

The live test board left the picker open after Tab reached the navigation bar. In the local test, pressing Down while the roster was loading could move the highlight to a different name when the new section appeared. Eight new checks failed before the fix. The desktop picker passed in Chromium and WebKit, including wrapping a long list. With two fictional boards in the built-in browser, Enter, Up, Down and Enter again worked during a delayed read. Search had focus in the opening event on all five opens after the fix, up from zero.

Chromium at 1440 × 900, medians of five runs after warm-up on a 164-card Sheet. Each time includes reading the highlighted row's layout. The picker column shows that change alone. The last column also limits the desktop sticky header rule to the toolbar path. The browser used to search the board for an active Month or Week button when a menu changed.

| Operation at 4× CPU slowdown | Before | Picker | Picker and CSS |
| --- | ---: | ---: | ---: |
| Open from the badge | 55.5 ms | 58.1 ms | 44.5 ms |
| Down | 54.0 ms | 1.2 ms | 1.2 ms |
| First search result list | 52.8 ms | 52.4 ms | 36.3 ms |
| Another letter with the same matches | 52.6 ms | 1.3 ms | 1.4 ms |

The first frame after opening went from 121.7 to 58.7 ms at 4×. At normal speed Down took 8.0 → 0.3 ms on 164 cards and 2.0 → 0.3 ms on 14. The first frame stayed close to 17 ms. WebKit on the larger board took 7 → 1 ms for Down. Focusing search immediately added work on open in WebKit (15 → 24 ms to layout), while the next frame arrived sooner (67 → 47 ms). The 86 desktop date checks, 138 popup checks, dialog and write gateway checks passed.

GitHub found a title issue in the desktop header portion of the shared picker test. The first local run had left that section out along with unrelated sizes. Four checks failed locally at 1366 and 1440 px after adding the desktop header cases to the run. Returning focus after closing the picker opened a tooltip and removed the badge title. Returning focus while the picker is still expanded keeps the title. All four original checks now pass locally. The test also checks the title immediately after a keyboard pick.

### Switching during a save

In the built-in browser, leaving a fictional board during a caption check produced the expected warning. Returning showed the older caption until the read finished. Typing during that gap could leave the newest words on screen while the server held the earlier ones. With the fix the unfinished caption appeared immediately, the extra words survived Tab and a reload, and the other board stayed unchanged.

Six sequences on each of Chromium and WebKit, 1440 × 900, two fictional 14-card boards. The test varied the return read, the field check and the save independently. The expected text was there 110 ms after the return in 12 of 12 runs, up from zero. The final input and server both had the intended text after a single write in 12 of 12, up from two. Six new assertions failed on the earlier build.

Another 16 runs included clearing the field, a second switch, edits during a save and a teammate's change. A missing card or changed account produced no write. The other editor's text stayed on the server with a choice on screen. There were no writes to another board. The field remains a preview in the editor until the usual live read checks the card and account. This keeps unfinished text out of unrelated saves. The existing warning and conflict choices still apply.

### Returning to the previous client

Two fictional boards in the desktop picker at 1440 × 900, a 320 ms data delay, one cold switch and five warm switches per case. The table gives the median time to the next animation frame in Chromium. Every warm switch showed the right board inside the click handler, including while an earlier reply was still pending. Each triggered one board read and no writes.

| View | Cards | Before | Skip empty view | Also reuse a matching Sheet |
| --- | ---: | ---: | ---: | ---: |
| Sheet | 14 | 36.2 ms | 25.4 ms | 21.8 ms |
| Sheet | 164 | 96.5 ms | 100.6 ms | 59.2 ms |
| Sheet at 4× slowdown | 14 | 175.8 ms | 199.5 ms | 142.9 ms |
| Sheet at 4× slowdown | 164 | 723.3 ms | 696.9 ms | 378.5 ms |
| Week at 4× slowdown | 14 | 89.1 ms | 71.2 ms | — |
| Week at 4× slowdown | 164 | 262.6 ms | 248.2 ms | — |

Removing the throwaway view cut two mounts to one in all 60 warm checks. By itself this had mixed timing results. Month at normal speed stayed around 18 ms on 14 cards and 35 ms on 164. With covers and image caching disabled, a 164-card return in Chromium took 122.9 → 76.4 ms and requested 9 → 0 covers. WebKit took 460 → 357 ms with covers. In four switches each engine kept the scroll positions separate, including a first visit at the beginning of the strip.

Only the immediately previous Sheet is eligible, under the original 90-second limit. It must pass the account, board, fresh markup, changed controls and field value checks. Pending edits, an in-flight save or an active selection prevent the handoff. In Chromium, ten switches that changed the controls left just the current Sheet alive. Ten more with clean controls kept two Sheets (47.4 MiB in browser objects), returning to one (28.8 MiB) after expiry. The first memory probe itself held a card on each visit. Releasing those test handles let the browser collect the old boards.

The extra desktop picker, navigation and ownership cases passed in Chromium and WebKit. The 33 Sheet, 40 boot and 86 date checks passed locally. GitHub passed all 28 active checks after the badge correction.

### Desktop refresh and final drag checks

On a reload the staff check sometimes finished just before the live authority read. That left the saved cards unused for the entire board download. Give the same filtered cache one more chance when that read succeeds, only for a reload of the same desktop Sheet with the same staff member. Keep the live request running and use its reply immediately if it wins. No new network requests.

Chromium, 1440 × 900, 14 fictional cards. Medians from navigation to the first frame with a card grip. Normal reload transferred no script bodies. Hard refresh bypassed the HTTP cache and fetched 17 scripts. Nine measurements per case at 100 ms and five per case at 900 ms.

| Delay on the board read | Normal before → after | Hard before → after |
| --- | ---: | ---: |
| 100 ms | 383 → 289 ms | 505 → 473 ms |
| 900 ms | 1196 → 308 ms | 1338 → 534 ms |

All 56 reloads kept the expected card count and position, with no early cards, errors or writes. With 164 cards and pictures, six measurements per case at 100 ms gave 527 → 405 ms normal and 622 → 607 ms hard. The smaller gain on fast hard reloads varied. A previous five-run check at 100 ms was slower, 511 → 524 ms, so the table uses alternating builds. One earlier WebKit run reported a page error without details. Eleven repeats with error capture passed. The live site had one 77 second script stall that did not repeat. The cache change only helps once the scripts run.

GitHub caught stale trial links and statuses when the previous board also appeared on a new visit. The additional cache read now requires an actual reload of that board. An unchanged saved row cannot win a tie with the live row. A newer or locally changed card, pending write, repair or failed save keeps its protection. The new checks reproduced both problems before the fix. Afterward, 50 desktop boot checks, 28 checks of missing, late or invalid data and 253 desktop trial checks passed locally. The trial checks included the approval control in both Chromium and WebKit. No approval, notification or trial code changed for this fix.

Across eight switches between fictional 164-card boards in Chromium and WebKit, canceling kept the original order with zero writes and zero page errors. Each measured drag followed 54 of 54 mouse movements. A final Chromium run kept the 95th percentile frame interval at 16.8 ms at normal speed and 4× CPU slowdown. The reload test holds both reads, releases the live check, starts a drag and releases the fresh posts before Escape.

### Both desktop review lists

With 107 waiting posts the browser parsed 107 buttons and read back 214 pieces of markup on a single change in the wide list. When only the selection changed, both counts fell to zero. The selected row stayed connected on all nine picks per configuration, up from zero. Compare the full new markup with the result of moving the selection before doing this. That keeps changed badges, messages and ordering on the ordinary update path.

Median click time in ms, after the earlier review improvements. One warm-up, nine choices across seven posts on the same fictional board, Chromium at 900 px high.

| Review page | Normal before → after | 4× slowdown before → after |
| --- | ---: | ---: |
| Client, 1440 px | 26.7 → 14.4 | 154.9 → 68.2 |
| Staff list, 1440 px | 31.1 → 16.2 | 203.8 → 91.7 |
| Staff strip, 1280 px | 24.8 → 11.3 | 153.3 → 67.7 |

WebKit on the two wider pages took 65 → 27 ms and 62 → 34 ms. The smaller desktop strip had variable media delays in that engine. Two runs after the change took 219 ms and 18 ms, so no consistent timing claim there. Selection, focus and the tab order passed. In a separate check, 324 rapid picks across the three layouts and both engines kept three distinct drafts per session, with zero decisions, writes or page errors.

The two new selection checks failed before the change and passed afterwards. The desktop review tests covered 185 wide list and layout checks, 17 quiet refresh checks, badges, composer, player departure, draft recovery, keyboard choices and the comment menu. Another 61 WebKit checks covered refusals, double clicks and changes elsewhere. A final 107-post queue refresh took 3.7 ms, or 23.8 ms with 4× slowdown, with focus and scroll intact. The live shared page was exercised only with the designated test account and board. The live staff queue would read other clients, so only fictional boards were used for that queue. The built-in browser disconnected after the live passes. The final comparisons used local builds with simulated replies.

## In progress

All requested desktop passes are complete. The latest update to main added a local check runner. Use its filtered desktop suites to keep local testing within scope. The unchanged hosted workflow runs the full set of pull request checks and records their current results on the pull request.

## Next

No further code changes planned. Leave the branch unmerged for review.

## Waiting for the owner

Review the pull request before release. The preview uses the live backend. Keep any manual checks on the designated test board.

## Historical log from #63

The previous pass is on main. See [the findings](docs/qa/polish-codex-2026-12/FINDINGS.md) for its coverage. Dates below use UTC.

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
- 17 Dec 05:08. Found a leak after ten sorts of 164 cards. All ten discarded boards stayed in memory. Their page objects used 227 MiB before and 28 MiB after. Both processor speeds now release all of the old strips. The new listener check failed before and passed after. Grip, strip, the 33 desktop Sheet checks and the save gateway passed. A separate intermittent quick return was traced to a tooltip. Next are safe reuse and fast reorders.
- 17 Dec 05:13. Hovering the color tag invalidated a clean Sheet every time in a direct repeat. Verify restored titles before reuse while still rejecting real changes. Returning from Week fell from 344 to 136 ms and from 1504 to 600 ms at reduced speed. The strengthened navigation check failed before and passed after. The desktop gateway passed. Next is the unconfirmed drag left on screen after Escape.
- 17 Dec 05:16. WebKit sometimes kept an unsaved order on screen after Escape or a release outside the strip. It also lost quick drops. Only a drop on the strip now confirms the final position. All eight cancellation comparisons and twelve quick releases passed. The two new drag cases, four controls suites and desktop saving checks passed. Next is keeping separate quick changes together through slow and failed saves.
- 17 Dec 05:24. Three fast moves used to lose the middle pair. Each board now keeps its own pending moves. A rejection restores affected positions and leaves unrelated moves alone, even after switching boards. Undo touches only the latest move. Twelve comparisons failed before and passed after. The new browser cases, the 33 desktop Sheet checks, write guards, modules and desktop save gateway passed. Next is a refresh during a very slow move.
- 17 Dec 05:29. A concurrent title edit and a delayed save reversed three Sheet moves in all four desktop comparisons. All four kept the order and the edit after the fix. The existing 20 second deadline now releases unrelated moves. Two stalled runs warned, and one check of the server recovered a saved move after an error without repeating it. Updated the order test to exercise the real release and merge instead of a copied rule. The desktop Sheet, write guards, gateway and module checks passed. The server still saves rows individually. A single transaction would guard against a partial server failure and needs separate review. Next is sorting 164 cards.
- 17 Dec 05:41. Switching Order on 164 scheduled cards took 264 to 112 ms for Date and 248 to 120 ms for Manual. On the slower processor both now took 504 ms. A full content comparison falls back to normal replacement after other changes. Moving the caption width read outside resize delivery fixed a WebKit loop seen in the first attempt. Five runs at both speeds, mouse and keyboard checks, 123 sizing checks, 33 desktop Sheet checks, grip and drop tests, module checks and the desktop gateway passed. Next is reducing the remaining work in weekday formatting.
- 17 Dec 05:45. Kept the existing US date format and local time zone while removing a formatting step repeated for every card. The next picture went from 112 to 96 ms and 120 to 112 ms on the two sorts. At reduced speed it went from 504 to 480 and 488 ms. Some processor totals varied upwards, so the gain is modest. Date, order, both browser engines and the desktop save gateway passed. Next is the much longer pause when entering and leaving selection.
- 17 Dec 05:58. Selecting a group on 164 cards now takes 120 ms to start and 144 ms to finish, down from 1144 and 1072 ms. A single pick stayed at 48 ms. Both tools support the keyboard, return focus and leave covered controls inactive. I moved the actions above the cards and the checks inside them to keep status rows visible in both themes. The new test failed before and passed in both engines. Eight desktop walks, 32 posting checks with a fake service, the 33 Sheet checks, five unit suites, modules and the desktop save gateway passed. Next are two archive races found on a slow connection.
- 17 Dec 06:08. The backdrop check mistook two day drag comparisons for dialog dismissal. Named the hit element and departing child explicitly, keeping the same drag behavior and the full guard. Both archive dialogs and 32 drag checks passed. Next finish the archive checks across closing and reopening.
- 17 Dec 06:11. Closing and reopening archived cards now starts a fresh read. Back, Forward and client changes dismiss the old question. A confirmed save can still finish once, with no popup over the next page. The new desktop test failed on the previous version and passed in Chromium and WebKit. Twelve checks on reads, archive and routing, plus both backdrop tests, passed. Next check long names and failed restore replies.
- 17 Dec 06:12. Archived card titles now wrap in both the list and the question. I chose one line between rows and a stronger date color to keep the crowded list readable. Both desktop sizes and themes had no sideways spill in either browser. The new tests also cover the end of the list and Checking and Restoring. Next handle incomplete replies.
- 17 Dec 06:16. An empty success reply or a still-archived echo can no longer move linked work. A refused position or zero affected rows now asks for a check without repeating the save. I kept the existing writers, roles and order of operations. Both browser engines, the full restore suite and seven archive and write checks passed. Next cover changing clients during archive and rolling back a failed group.
- 17 Dec 06:19. Back and changing clients now cancel just the pending archive question. A missing or deselected post cancels the whole group before any writes. The question points to Archived cards. Both browser engines passed the new checks plus seven routing and archive checks. Next restore only refused cards and protect edits queued just before archiving.
