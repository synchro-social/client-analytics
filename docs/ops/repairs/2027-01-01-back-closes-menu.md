# Back left an open menu floating (1 Jan 2027)

In SyncLinear on a computer, pressing the browser Back button with a menu open (status, assignee, due date) went back to the
list but kept the menu on screen. A pick there changed the issue just left, out of sight. The menu now closes with Back or
Forward (`250-production-controls-data.js.part`). Guard: section 11 of `test/synclinear-big-check-browser.js`.
