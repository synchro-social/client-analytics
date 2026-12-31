# The client link on a computer: faults found by walking it

- **Why:** the owner asked for the client's pages on a computer to be fast, work as they should and look right.
- Picking Week (or another tab) after Month had scrolled down to today kept that scroll, so Week opened with its day names above the screen. A new tab now opens at its top on a computer.
- Week's year had no space before it ("3 Jan2027"): as a flex item it lost its leading space.
- Guards: `test/client-desktop-walk-browser.js`. Undo: revert the merge.
