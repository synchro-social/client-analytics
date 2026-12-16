# SyncView polish, December 2026

This log covers the staff Calendar, the admin review queue, client review, SyncLinear and Workload. Repeated observations use the same steps at least twice. A single observation is marked **seen once**. The lab uses fictional data and intercepts network traffic. The live and preview sites share one database.

| Page | What I tried | What happened | Expected | Impact | Status |
| --- | --- | --- | --- | --- | --- |
| All pages | Leave a clean tab hidden on the current build. Start without a version header and let the host send one on the next check. | The tab reloaded even though the app had not changed. | Compare version tags, dates and build names with their own kind. | High, unexpected reload | Fixed. Chromium switches between all three sources and still detects a real update. |
| Calendar | Scroll several screens and immediately switch to Month and back, or pick another client. | The previous saved position won. A delayed write read from the discarded Sheet. | Remember the last position for that client even on a quick switch. | Medium | Fixed. Covered by the Sheet navigation walk. |
| Calendar | Change card sizes repeatedly halfway along the Sheet. | The middle of the window moved several cards, especially on zoom in. | Keep the same card in view and stay at the start if already there. | Medium | Fixed. Covered by the Sheet navigation walk. |
| Calendar | Open a status with Enter, use arrows and then Tab. | The arrows left focus on the opener and Tab went behind the open menu. | Navigate available choices and return to the card. | Medium | Fixed. Covered by the Sheet navigation walk. |
| Calendar | Open a status from a card partly off the right edge. | The list extended 75 px past a 1280 px window. | Fit the final width of the menu. | Medium | Fixed |
| Calendar | Scroll down the status list on a short desktop window. | The list closed on its own scroll. | Scroll to the last choice without closing. | High, choices unreachable | Fixed |
| Calendar | Zoom out and back in on a 164 card desktop Sheet. | At normal speed the next picture took 328 and 296 ms. Chromium laid out the contents of distant cards and measured captions twice. | Only lay out nearby cards and size the others before they come into view. | High | Fixed. After the change, 80 and 72 ms. All sizes checked through to the last card. |
| Calendar | Leave for Review or Week, then return to Sheet. Go to another page and use Back. | Returning took 608 and 632 ms from the two views, then 827 ms with Back. | Get the same cards back promptly, with current data. | High | Improved. A quick return can reuse the last untouched desktop strip for the same person and client. Changed fields, layout or markup force a fresh strip. |
| Calendar | Pick a status and hold the server reply. | The label changed quickly but long tasks took 260 ms before the reply, including work to rebuild the other cards. | Refresh the affected card without blocking the next action. | High | Improved. The desktop Sheet checks the order, filters and next card marker before reusing unchanged cards. A separate update still refreshes all data. |
| Calendar | Inspect short, empty and long captions, switch views and return. | Even an empty caption offered an expand button. The label still said Show more after expanding. | Only offer the arrow for a long caption and announce its current action. | Low | Fixed in the shared caption control |
| Calendar | Focus a regular card's Trial button while the first list is on the way. | A reply with no versions replaced all 164 video fields and dropped focus. | Keep controls on unchanged cards and draw the returned versions. | High | Fixed. A delayed reply with one trial now replaces just its own field. |
| Calendar Review | Open Review with notes on each card, then switch posts. | A single draw read each of 13 conversations 17 times. It also copied the text of every page style while looking for the player rules. | Read each conversation once and only copy styles for the player. | High | Fixed. Fresh data on the next draw and no extra reads of other styles. |
| Calendar | Double click the selected Sheet button after scrolling. | Both clicks destroyed all the cards, with a pause on each. The current view was conveyed only by color. | Leave the selected Sheet where it is and announce the selected view. | Medium | Fixed. The view button now leaves the Sheet alone. Direct jumps to a card still work. |
| Calendar | Receive one changed title on a large Sheet, or refresh a tab in the background. | The page kept searching the whole board for each video link and Notes button. It scanned every field to remember the scroll of one card. | Find the mounted controls once per refresh and visit only the changing areas. | Medium | Improved. The browser check covers pasted links and changed and unchanged Notes buttons. |
| Calendar | Refresh with the access check held for a moment. | A desktop placeholder appeared even on a phone, and the Sheet's position and colors disappeared. | Keep the visible cards in place without opening the app or loading private text before verification. | High | Improved. A single-use drawing keeps post numbers, status colors and layout in the same tab. It expires, clears on denial, and never includes client content or opens the Sheet. |
| Calendar | Return both viewer and review settings after cards have already appeared, then repeat with the viewer first. | All 24 cards were replaced in three reloads. All 164 were also replaced in the large test, including the focused caption. | Update the controls that became available and keep the card in place. | High | Fixed for delayed viewer and Trial switches. This explains one way a second draw can happen. The frequency in production is still unknown. |
| Calendar | Tab from a title past the date button and press an arrow. | The next three stops were invisible date segments. Arrow Down really saved a different month in the lab. | Tab once to the date control and once to the next field. Only the visible picker should change the date. | High, unintended edits | Fixed. The native field is only a storage and change target. |
| Calendar | Tab from More onto a card, then through a filled caption. | The focused Copy link and Archive buttons remained transparent. The hidden Generate button also accepted Tab. | Visible focus on every available action and no hidden stops. | High | Fixed for keyboard users. The phone keeps its visible action row. |
| Calendar | Focus the caption and immediately click Copy or press Tab to reach the next button. | Clicking once copied nothing. Tab lost focus. Leaving the field removed the very button being pressed. | Keep the same actions attached when leaving the caption. | High | Fixed. A single click now copies once and Tab keeps focus on the first available action. The buttons still track an empty caption and new history. |
| Calendar | Open a date, receive a title change on that card, then select a different day. | The new day saved but the card still showed its old day. Picking again used that old value. | Keep the picker and its input attached to the same visible card. | High | Fixed. After replacement, the picker checks the new field, updates the day on the card and still saves each date once. |
| Calendar | Open Organize and choose Custom on desktop. | An invisible native month control took focus. | Pick the month in the app with the keyboard or pointer. | Medium | Fixed. Custom uses the in-app picker with 12 months. On phones it opens inside the More dialog so it can receive taps. Changing years, choosing a month and clearing the filter leave card dates alone. |
| Calendar | Open Organize, Status or More by keyboard and try the arrow keys and Home or End. | Focus stayed on the trigger. Picking a content filter or switching from Show only to Hide then lost focus completely. | Navigate and choose within each open menu. | Medium | Fixed for all three menus. Tab leaves a menu immediately. Mode and filter changes keep their place. |
| Calendar | Leave a card status list open while a title or status changes. | A title update disconnected the button from the menu. A different status left the old one selected in the list. | Keep the controls together when the title changes and close stale choices. | High | Fixed. Escape returns to the replacement button and the open menu closes when its status has changed. |
| Calendar | At 910 px wide, open Status and switch between choices. Repeat at 1280 px. | The closed filter made the page 67 px too wide. The open list lost its right edge. On a laptop a single pick moved the row 123 px to the left. | Fit the toolbar and keep a second click on the same row. | High | Fixed. Aligned the tools, kept a stable edge for each list and grouped tools on a second row in narrow windows. |
| Calendar | Resize a Sheet in WebKit, then repeat on the original build. | Changing which cards were visible caused a caption to resize inside the browser's resize callback. WebKit reported a loop on the branch. | Resize without browser errors. | High | Fixed. The next frame sizes all newly visible captions together. Three of three WebKit walks reported a loop before and none after. No resize callback changed a watched size. |
| Calendar | Go to Week for a moment and return to a reused Sheet. Then change a caption's width. | The browser stopped watching the detached caption but the reused field still claimed it was watched. It kept a width of 288 after narrowing to 123. | Follow a field's width after coming back. | High | Fixed. The watch now follows the field across removal and reuse. |
| Calendar | Pick a status filter in More on a phone, close its list, then try a month. | The selected text and arrows vanished. In both themes the button was transparent with the panel colour as its text. | Show the active filter as clearly as its desktop version. | High | Fixed. Both active summaries use a solid contrasting background. |
| Calendar | Read cards, Notes counts and the toolbar in both themes and on a phone with bright cover art. | Some muted labels had contrast below 2 to 1. The status of a locked part was barely visible. Buttons and counts used different corner sizes. | Read quiet labels and status text easily without growing the cards. | Medium | Fixed. Strengthened muted labels, counts, initials and the shade behind phone titles. Aligned Sheet controls to the 7 px status corners. The tested card heights stay the same. |
| Calendar | In More, move by keyboard between the collaboration and title review switches. On a phone tap a help icon twice. | Neither switch announced its current state. Keyboard focus showed no help, and a second tap left the explanation over the next setting. | Explain each label on hover, focus or tap, and change the setting only when its switch is used. | Medium | Fixed. Labels use the shared help inside the active dialog. The two switches show and announce their state separately. Both tested on fictional data only. |
| Calendar | Expand Import inside More in a short window and try to reach Archived cards. Repeat with the filters on a narrow laptop. | More ran past the bottom. Both filters also lost 39 px at 910 × 400. Setting labels wrapped unnecessarily. | Keep all options inside the window with room to read the labels. | Medium | Fixed. More has wider rows and each menu scrolls within the available height. |
| Calendar | Focus the title or call to action. In another tab change the text and save it. Return to the first tab and press Tab without editing. | Merely leaving the field wrote the old value over the newer one. A pause after real typing also sent the same edit twice. | Write a real edit once and leave newer work alone. | High, lost edit | Fixed. Both fields reverted in all four runs across Chromium, WebKit and both themes. No reversion or duplicate save after the fix. Pending edits and restored captions still save on leaving the field. |
| Calendar | Type into a title or call to action and immediately reload with the network slowed. | The text was gone. | Protect typed text until a save completes. | High, lost edit | Fixed. A draft returns in its own field on desktop and phone. Discard works even from the separate phone title editor. |
| Calendar | Save different edits to the same title or call to action from two open tabs. | The stale tab saved over the new text. | Offer both versions. | High, lost edit | Fixed. The Sheet reuses the caption check and its three choices for both fields. The same limits apply if a read fails or writes land at the same instant. |
| Calendar | Type a second caption and immediately reload with the network slowed, or edit it in two tabs. | The text was gone after reload. The stale tab overwrote the newer caption. | Keep the draft with the right platform and catch competing edits. | High, lost edit | Reproduced in both themes, on desktop and phone. |
| Calendar | Keep typing a caption while a competing edit is being checked, then press Keep mine. | The box had the last words, but the notice still had the first version. Pressing Keep mine dropped the last words. | Keep the latest typing. | High, lost edit | Fixed. The decision includes the last keystroke even when it arrives during a slow check. Saving a different field cannot carry the held text. |
| Calendar | Choose Use theirs, then write and save a new caption. | The earlier notice still offered Put mine back over the new text. | Retire a stale choice. | Medium | Fixed. The next edit replaces that field’s set-aside copy. |
| Calendar | After a reload, click inside a restored caption and immediately press Discard. Repeat and let the restored text save. | Leaving the box started a save before Discard ran. The old draft stayed in place and falsely reported a competing edit. After a successful save the restoration message still showed. | Discard should drop the draft without a write. A saved box should have no Discard button. | High | Fixed. A move to Discard skips saving the restored text. New typing or resuming the save retires the old message. Recovery messages fit over the preview, with no change to card height. |
| Calendar | Bring a partly hidden card into view and open Add alternate caption immediately. | A late scroll event closed the list within 10 ms. The button had stayed in place. | Wait for a choice unless the button moves. | High | Fixed for the shared card menus. Moving the strip still closes a menu. |

## Browser notes

With the pinned Linux WebKit browser, the second reload of a phone card closed the page. It also did this on unchanged main and on a plain local page with one browser history entry and no app code. Opening the same address again worked four times. Each reload also worked four times on WebKit 27.2, including during typing. Keep the real Back entry. Removing it to work around a test browser would break returning to the grid.

## Timing notes

Measured on 164 fictional cards, 1920 × 1080, Chromium. Each number is the middle of five runs. Input times are milliseconds to the next picture. History uses the first frame after the browser changes page. Frozen time counts whole tasks of at least 50 ms, including any after the picture. These results compare the same machine and actions. They are separate from earlier measurements on other computers.

| Action | Before | With distant cards skipped | Before at 4× slower | With distant cards skipped at 4× slower |
| --- | ---: | ---: | ---: | ---: |
| Zoom out | 328 | 80 | 2288 | 328 |
| Zoom in | 296 | 72 | 1672 | 304 |
| Return to Sheet from Week | 632 | 256 | 3928 | 1232 |
| Return to Sheet from Review | 608 | 272 | 3232 | 1648 |

On top of that change, the first empty trial list now replaces zero video fields. With the list held until the cards settle and then released, frozen time fell from 280 to 0 ms at normal speed and from 1408 to 484 ms at 4×. These windows include background activity. Browser work fell from 346 to 52 ms and from 1644 to 957 ms.

The original status pick, the distant card change alone, and the targeted repaint gave the following results, in that order.

| Step | Normal | 4× slower |
| --- | ---: | ---: |
| Show chosen status | 80 → 56 → 48 | 480 → 256 → 208 |
| Frozen before the held save reply | 260 → 170 → 74 | 1857 → 1329 → 594 |
| Browser work through the save request | 466 → 367 → 254 | 2378 → 2018 → 1037 |
| Frozen after the save reply | 0 → 0 → 0 | 0 → 0 → 0 |

With a note on every post and every third video waiting for review, opening staff Review fell from 264 to 192 ms, or 1088 to 704 ms at 4×. Reopening it in the same tab fell from 88 to 64 ms and 408 to 208 ms. Clicking another post took 48 ms both times at normal speed, 96 and 104 ms at 4×.

Halfway along the Sheet, repeating the selected tab took 416 ms before and less than 16 ms after, or 2104 to 48 ms at 4×. Browser work comparing the strip fell from 159 to 123 ms (655 to 430 ms at 4×), a background reload from 73 to 47 ms (325 to 140 ms at 4×), and a single title update from 149 to 110 ms (762 to 531 ms at 4×). The return from Month was still slow and variable.

A separate run isolated a quick return with no edits. All ten runs kept the same strip through all four returns. The app still produces current markup and only reuses a strip if that matches exactly. It holds at most one for 90 seconds.

| Return to Sheet | Before reuse | After | Before at 4× | After at 4× |
| --- | ---: | ---: | ---: | ---: |
| From Review | 288 | 216 | 1616 | 872 |
| From Week | 336 | 216 | 1880 | 1048 |
| Back from Today | 413 | 179 | 2567 | 894 |
| Calendar button after Forward | 256 | 224 | 1640 | 936 |

On a warm reload with an 800 ms wait for the staff check, the first post positions and status colors returned in 361 ms, or 785 ms at 4×. Previously these appeared only with the interactive Sheet, at 1713 and 4677 ms. The full Sheet now appeared at 1683 and 3911 ms in this run. The check and the requests for card data are unchanged. A new tab, a different identity, an older visit or a different address still gets a generic placeholder.

With the viewer settings released first and the review settings 110 ms later, all 164 cards were replaced in every run. The new version keeps all of them and updates the two buttons in place. From release to the next picture with both buttons took 677 → 270 ms (2975 → 893 ms at 4×). Frozen time fell from 540 to 98 ms and from 2847 to 750 ms at 4×. Browser work fell from 613 to 225 ms and from 3088 to 1036 ms at 4×. The slower processor applied from the reply onward. A changed title arriving at the same time still updates.

The day picker builds one date formatter per grid. In five walks on the 164-card Sheet, opening the picker took 56 → 24 ms, moving one day took 32 → 16 ms and changing month took 56 → 32 ms. At 4× the same actions took 224 → 112 ms, 136 → 56 ms and 240 → 120 ms. No requests. These compare the original Sheet with the combined changes including offscreen cards.

On the 164-card Sheet, tabbing out of an untouched title took 40 → 24 ms, or 112 → 48 ms with the processor slowed. An untouched call to action took 40 → under 16 ms and 112 → 40 ms. Ten writes across the five pairs became zero, at each speed. Leaving the main caption stayed at 40 ms and 168 ms.

## Where to repeat the checks

Run `npm run build:index` first. The browser walks use Playwright and local test data.

`node test/calendar-boot-switches-browser.js` checks a direct reload, including a held and a rejected staff check, the phone grid and late replies.

`node test/calendar-sheet-navigation-browser.js` checks the Sheet position across view and size changes, the toolbar menus, the month picker on desktop and phone, date and caption edits, keyboard use and scrolling in status menus, including short windows.

`node qa/calendar-scroll-perf/actions.js` times real keyboard and pointer input, status replies and history navigation on a fictional 164-card Sheet. It reports medians for five runs at normal and four times slower processor speed. The network is mocked by `qa/calendar-scroll-perf/measure.js`.
