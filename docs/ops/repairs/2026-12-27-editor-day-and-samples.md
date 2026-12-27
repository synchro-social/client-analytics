# An editor's day, samples and the filming plan: three small faults

27 Dec 2026, round five of the big test. Walked in a local copy with made-up people, never on real clients.

- **Submit let an editor or designer fill in the whole form and refused only at the last press.** The page now says at
  the top who can create work (`SV_INTAKE_WHO` in `100`, `_linearWhoNote` in `200`). The refusal at the press stays, and
  says the same in plain words, also when Create Post is opened from the calendar.
- **The client's Slack reminder called a sample a post.** Now "1 sample is waiting for your yes" or "2 posts and 1 sample
  are waiting" (`reminderWords` on the server, `_notifyClientWords` in `160`). Closes that leftover of
  `2026-12-26-samples-in-the-calendar.md`. The server half is the function `client-review-alert`; it needs no database step.
- **On Today the due date label covered the bottoms of the letters y, g and j in the title above it.** The label is a
  little lower; the row is as tall as before.

Tests: `test/client-review-alert-handler.js`, and in `docs/syncview-design/tests/`: `upload-form-browser.js`,
`today-upload-dates-browser.js`.

Walked without a fault: making posts from a filming plan (two tabs, double press, a plan that fails to open), a sample
from Create Post to the client's answer, "Make it a sample" and back with a refresh at once or no internet, and an
editor's work from Today to handing back.

Undo: revert the merge.
