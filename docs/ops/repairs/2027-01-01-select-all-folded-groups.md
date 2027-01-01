# Select all took the rows of folded groups too (1 Jan 2027)

Found in the all-night testing. In SyncLinear, Ctrl or Cmd and A selected every issue of the list, including those inside a
folded group that are not on screen, so a bulk change then reached work the person could not see. It now selects what is on
screen. Guard: section 16 of `test/synclinear-big-check-browser.js`. Undo: revert the commit.
