# The admin's review tab: a trial card has one set of approve buttons, and an approved caption is shown whole

- **Why:** the owner said yes to both on 25 Dec 2026, from pictures. On the wide page a trial card had two sets of buttons for the same version, one beside the version tabs and one under the parts.
- Under the parts nothing moved: each part has Change and Approve, and the last button now says which version it takes, "All of A" ("Approve all of A" where there is room).
- Beside the tabs only what those buttons do not do is left: drop this version, and approving every version still waiting, by name ("Approve A and B").
- An approved caption is no longer folded to three lines with "Expand the caption": its box keeps its size beside the video, so folding it only left it empty.
- **Known and left:** a narrow window, and a trial card on the older rules, keep the buttons they had, because there the parts have no row of buttons of their own. A version that shows another version's thumbnail or caption has no "All of B", as before: its parts are approved one by one.
- Guards: `test/trial-kasper-answers-browser.js` (which buttons there are, and every press), `test/review-stage-kasper-layout2-browser.js` (the caption). Undo: revert the merge.
