# Kasper's review: a card he answers keeps its place, and Next post goes to the one after it

- **Why:** found while testing a long sitting. Approving every part of a card moved it to the end of the list (nothing of
  it waits on him any more, and the list is ordered by waiting time). The list scrolled to the bottom, and "Next post"
  opened the last card instead of the one that was next. Approving one part moved the card down too.
- A card he answered keeps its place until he moves on. One answered elsewhere, or sent back after he finished it, is
  ordered by time as before.
- Guards: `test/kasper-waiting-sent-order.js`. Undo: revert the merge.
