# Desktop polish

## Done

- The client and staff review pages now apply a desktop selection immediately. Rapid clicks used to finish on an earlier choice. Two quick Right presses now reach Caption, and keyboard focus stays on the selected step.
- The list, conversation and decision buttons reuse one set of posts for a single draw. A later event, including another click in the same frame, reads the board again.
- Escape closes the client's comment menu and keeps the chosen part and draft. Up and Down open it. Tab and clicking away dismiss it.

### Local measurements, 17 December 2026

Median milliseconds from a click to the selected control changing in the DOM. Chromium, 1440 × 900, 107 fictional waiting posts, one warm-up and five timed choices, alternating the first and third posts or Video and Visual. These numbers exclude network and media decoding. The last column repeats the full comparison with 4× CPU slowdown.

| Action | Before | Immediate selection | Reuse per draw | Slower CPU, before → after |
| --- | ---: | ---: | ---: | ---: |
| Client changes part | 174 | 22 | 9 | 295 → 36 |
| Client changes post | 192 | 36 | 21 | 387 → 132 |
| Reviewer changes post in the wide list | 214 | 76 | 29 | 517 → 156 |

The smooth switching, wide list, client composer, player departure, client navigation and comment menu tests passed locally. The desktop browser walk also reproduced the draft menu fault before the fix and kept the words and part afterwards.

## In progress

Stress the desktop review controls, draft recovery, refresh and keyboard paths. Use fictional posts for anything that could contact people or schedule content.

## Next

After #63 merges, update from main before measuring Calendar dragging, refresh, history, editing, menus, view changes and zoom. Use fictional boards for switching between clients.

## Waiting for the owner

The live site needs the test user signed in through the browser. Keep sign-in details private. Review the preview before release. This branch stays unmerged.
