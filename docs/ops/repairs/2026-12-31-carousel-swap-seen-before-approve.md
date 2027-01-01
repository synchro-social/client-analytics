# A swapped carousel folder could be approved unseen on a phone

- **Why:** found on the practice copy. A carousel's Drive folder can sit in the video field. The phone review only
  watched the thumbnail fields for the picture part, so after the team swapped that folder the old slides stayed up and
  Approve saved.
- The review now counts the folder as part of the picture (new slides are drawn and a second press is asked), and an
  approval still waiting for internet is compared with it too.
- Guards: `test/phone-client-review-browser.js`. Undo: revert the merge.
