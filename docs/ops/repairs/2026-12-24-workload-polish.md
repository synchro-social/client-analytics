# Workload polish: quicker, calmer, and the small oddities gone

**Why.** The owner asked for a polish pass on Workload (computer version): it should feel instant, behave sensibly and
look tidy. Every control was clicked in a browser with invented data, and the real page was looked at before the change.

**Cause of the jump on opening.** The first paint put each piece of work on its latest sensible day; the capacity pass
that decides the real day ran only once the saved plans had arrived. So the week filled up in two steps. The first
paint now runs the same pass as an estimate (`080`, `067`). Saved plans are still never cached: only the estimate is early,
and nothing can be saved from it.

**What changed** (all behind the calm view, `wlCalmOn()` / `.wl-calm`):

- A redraw that would write the same page writes nothing (`wlDraw`), and links are looked up once.
- Month starts on Monday. The heading row above the dates lost its empty line; the weekend notice sits beside the arrows,
  closes with Escape or a click elsewhere, and names the client.
- A filter that is on is said in words beside the dates, with "Show all".
- The client box works with the arrows, Enter and Escape. Escape closes the list and no longer clears the client.
- Needs assignment shows long-named work by number ("1 to 4"); the names are in the tip.
- An opened client group stays open after a refresh or Back (kept for the tab only).
- The pop-up keeps one width and never causes a sideways scrollbar; a failed load says so in one sentence, with "Try again", and a press shows the loading shape at once.
- Plan + Due Date on a 1024 screen no longer squeezes a client name to one letter a line.
- A window that was narrow for a moment gets its arrow signs and Refresh button back (`099`).

**Measured** (invented board of ordinary size, processor slowed 4 times, median of two runs each, milliseconds):
to Month 90 to 119 before, 48 to 50 after; to Week 136 to 150, now 62 to 66; a redraw with nothing new 119 to 122, now 53 to 64;
next and previous week 109 to 112, now 87 to 92; Team filter 160 to 184, now 134 to 153. Opening a pop-up did not change.

**Tests.** New: `docs/syncview-design/tests/workload-polish-browser.js` (wired in `calendar-unit-tests.yml`). Changed on
purpose: the pop-up link reads "SyncLinear", the empty-notes wording, and the first-paint rule in
`workload-plan-source.js` and `workload-capacity-placement.js`.

**Left.** Phone, seen and not touched (another session has it): the bottom bar starts too high, and phone and computer can
show a different count for the same person and day because the phone counts tweaks.

**Undo.** Revert the merge. No data, setting or function changed.

**24 Dec, second round.** The look at the real site after the first round found faults the invented board did not show; fixed the same day:

- The board jumped 50 px when it opened: a test client's work was drawn until the list of test clients arrived. The browser now remembers that list for the first paint (`syncview_workload_test_client_keys_v1`); it is still read again on every load.
- At the end of a page, a choice in the View menu left the menu over its own button. The page now scrolls by what moved, so menu and button keep their distance.
- Plan + Due Date at 1024: a deadline box in the same column covered a name of two lines (it now starts 14 px lower), and the week needed sideways scrolling (its smallest width is 740 px, was 800).
- Hover names stand one to a line; "Video 6 — Video 6 - ..." says its number once (display only, the saved title is untouched); a refresh or Back returns to the scroll place, for the tab only.

Left on purpose: work pinned by hand takes its place when saved plans arrive, because saved plans are never kept in the browser.
Checks for all of it are in `workload-polish-browser.js`. `workload-board-browser.js` and `workload-render-browser.js` fail the same way without this change and no workflow runs them.

**24 Dec, third round**, from the look at the real site after the second:

- With the View menu open at the end of a page, "Show all" (any press outside the menu) did nothing: closing took away the added room, and the page moved between the press and the click. The room now goes after the click.
- Plan + Due Date: only the first deadline box in the planned column had been moved lower, so the second still covered 5 px of a long name and stood out of date order. All of them now go below the name, in date order.
- The scroll place comes back only when Workload itself was refreshed, not another page, and also when the tab was hidden while it loaded.
