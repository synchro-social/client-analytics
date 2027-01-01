# SyncLinear: the Projects table counts every item, and J and K in an item

- **Why:** the owner asked for every button to be pressed and small quality of life changes.
- With "Show sub-issues" off, the Projects table counted only the posts' own cards and read almost empty. It counts every item.
- J and K step through a post's sub-issues.
- Guards: `test/prod-board-counts-every-item.js`, section 8 of `test/synclinear-big-check-browser.js`. Undo: revert the merge.
