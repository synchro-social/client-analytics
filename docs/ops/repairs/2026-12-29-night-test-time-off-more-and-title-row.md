# Time Off "+N more" names can be read, and a sub-issue row keeps its name

- **Why:** found by the non-stop testing on the live site. On a computer the Time Off month calendar showed "+3 more" with no way to see
  those names. In SyncLinear, a long thumbnail title message on a narrow window squeezed a sub-issue's name to nothing.
- "+N more" now shows the hidden names on hover and reads them to screen readers. The name in a row with such a message keeps at least 35% of the row.
- **Known and left:** "+N more" is still not a button; the phone calendar already lists everything.
- Guards: none added; both are look changes. Undo: revert the merge.
