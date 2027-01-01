# Enter on a menu search with no match said "View only for now" (1 Jan 2027)

Found in the all-night testing. In SyncLinear's status or person menu, typing a name that matches nothing and pressing
Enter closed the menu and said "View only for now", which reads as if the person had lost the right to edit. The menu now
stays open and says nothing. Guard: section 15 of `test/synclinear-big-check-browser.js`. Undo: revert the commit.
