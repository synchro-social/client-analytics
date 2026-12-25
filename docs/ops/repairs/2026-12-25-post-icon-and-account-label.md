# A new icon for Post, and "No account" stays on one line

- **Why:** the owner never liked the Post icon in the top bar, nor the "No account" label on the Post page that broke onto two lines.
- The Post tab and its browser tab show a plus in a square, the owner's pick of four. It has a new file name (`nav-icons/post-icon.png`), so nobody keeps seeing the old one
  from their browser's memory.
- On all four sides the label names the platform ("No TikTok account"), never breaks, and has the status bars' corners instead of a pill.
  The words beside it no longer repeat the label and say only what to do, so the whole line fits on one row. The refusal on submit
  still gives the whole reason.
- On a phone the LinkedIn side said the account links itself. It does not: it now says to ask for it to be linked.
- Guards: `test/post-tab-browser.js`, `test/postforme-link-browser.js`, `test/post-networks-browser.js`. Undo: revert the merge.
- **A check that went red once on this change** (visible boot, "first boot must paint neutral verifier"): the test's own timing, not the
  page. It waited on the page's live state while the assertion reads a log written once per drawn frame, so on a slow machine it could
  move on before the log had the first screen. It now waits for the log too. Shown by starting the log 400 ms late: the old test fails
  with those words on its first scenario, the new one passes them.
