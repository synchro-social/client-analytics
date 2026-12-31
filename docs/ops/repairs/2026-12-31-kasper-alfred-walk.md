# Review boards walk, 31 Dec 2026: two small faults

Why: walking Kasper's review and Alfred's board on a computer and a phone.

What:
- A video that opens in a new tab draws its thumbnail behind the button. When that picture could not load,
  the browser's broken-picture mark sat in the corner. It now leaves the plain box.
- A long post name is cut with "…" in the heading. Pointing at the heading now shows the whole name.

Guards: test/alfred-board-browser.js (both checks fail without the change).

Undo: revert the commit.
