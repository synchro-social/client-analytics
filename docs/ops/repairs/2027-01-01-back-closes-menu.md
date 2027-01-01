# Back left an open menu floating (1 Jan 2027)

In SyncLinear on a computer, pressing the browser Back button with a menu open (status, assignee, due date) went back to the
list but kept the menu on screen. A pick there changed the issue just left, out of sight. The menu now closes with Back or
Forward (`250-production-controls-data.js.part`). Guard: section 11 of `test/synclinear-big-check-browser.js`.

Same round: an editor lands on My issues, but the address did not say so on a computer, so the browser's Back from an issue
showed every issue. The address now names the view (it already did on a phone). Guard: section 12.
