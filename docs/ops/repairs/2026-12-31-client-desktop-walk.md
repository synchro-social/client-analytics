# The client link on a computer: faults found by walking it

- **Why:** the owner asked for the client's pages on a computer to be fast, work as they should and look right.
- Picking Week (or another tab) after Month had scrolled down to today kept that scroll, so Week opened with its day names above the screen. A new tab now opens at its top on a computer.
- Week's year had no space before it ("3 Jan2027"): as a flex item it lost its leading space.
- Guards: `test/client-desktop-walk-browser.js`. Undo: revert the merge.
- A post waiting on the client with no video link said "No video yet." and still offered "Approve the video". It now says the team is adding it and offers only "Ask for a change", as a missing thumbnail already did. None of the 105 videos waiting on clients that day was in this state.
- The Notes window called a client's change request "Tweak", a staff word; a client now reads "Change asked".
- The "Done. … Undo" message after Finish reviewing stood in the middle of the bottom edge and covered Finish reviewing and Send message on screens under about 1600 px. On a computer it now stands at the bottom left and wraps.
