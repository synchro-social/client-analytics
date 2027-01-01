# The client link on a computer: faults found by walking it

- **Why:** the owner asked for the client's pages on a computer to be fast, work as they should and look right.
- Picking Week (or another tab) after Month had scrolled down to today kept that scroll, so Week opened with its day names above the screen. A new tab now opens at its top on a computer.
- Week's year had no space before it ("3 Jan2027"): as a flex item it lost its leading space.
- Guards: `test/client-desktop-walk-browser.js`. Undo: revert the merge.
- A post waiting on the client with no video link said "No video yet." and still offered "Approve the video". It now says the team is adding it and offers only "Ask for a change", as a missing thumbnail already did. None of the 105 videos waiting on clients that day was in this state.
- The Notes window called a client's change request "Tweak", a staff word; a client now reads "Change asked".
- The "Done. … Undo" message after Finish reviewing stood in the middle of the bottom edge and covered Finish reviewing and Send message on screens under about 1600 px. On a computer it now stands at the bottom left and wraps.

Added 1 Jan: after a refresh, a client's Month could open a little scrolled with today under the bars (the browser put
the old place back once the page had loaded, before the posts arrived, and that read as the person's own scroll). A
refresh on a client link's Month now always opens at today. Guard: test/month-client-review-browser.js. Two tests that
broke with the new year were repaired (month names a year ahead; the trial journey's client card now has a video link).
