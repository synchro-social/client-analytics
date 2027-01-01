# SyncLinear and Workload: four small faults from a night of testing, and J and K in an item

- **Why:** the owner asked for every button to be pressed and small quality of life changes.
- The box on a group heading refused every click. It now ticks and unticks the group.
- With "Show sub-issues" off, the Projects table counted only the posts' own cards and read almost empty. It counts every item, and its Display button (grouping and ordering did nothing there) is gone.
- On Workload, two posts of one client in one box showed as identical rows. Each now names its post.
- J and K step through a post's sub-issues.
- **Known and left:** the client picker in the header does not filter Workload; the filter is under View.
- Guards: `test/prod-group-select-honest.js`, `test/prod-board-counts-every-item.js`, `test/workload-twin-chips-name-the-post.js`, section 8 of `test/synclinear-big-check-browser.js`. Undo: revert the merge.
