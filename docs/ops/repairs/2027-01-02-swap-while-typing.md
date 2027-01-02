# A swapped video could be approved unseen while a box held the cursor

The review page is not drawn again while a box is typed in, so the "just changed" line (2027-01-01) never appeared and
the first Approve approved the new file. On the simpler page the cursor goes back to the message box after every
message, so this was the ordinary path. Approve now looks at the latest card itself before it counts: a swapped part
says so, is drawn, and the next press approves. Guard: `test/review-swap-warning-browser.js`.

Same day: on Kasper's page, a press while his fresh list is in but not drawn is left to the old-list hold, which already
says "this card just changed" (`test/review-first-card-browser.js` caught the two answering the same press).
