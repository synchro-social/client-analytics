# The card's History names who wrote a caption note

- **Why:** found while testing the whole calendar on the live site, 26 Dec 2026. A change asked on a caption was told as "Synchro Social asked for a change", while the Notes window beside it named the person.
- **Cause:** a note kept on the card itself is signed by the team, with only the writer's id. The Notes window looks the name up; History did not. And when a note and its status became one line, the note's team name won over the person on the status.
- **What changed:** History looks the writer up the same way (`_svhWriter`, fragment 199) and takes the person from the status. Old notes without an id still say the team's name.
- Also: in the Notes window a card without a thumbnail showed a black box beside "No caption yet". It is now the same soft grey as an empty card.
- Guards: `test/card-history-browser.js`. Undo: revert the merge.
