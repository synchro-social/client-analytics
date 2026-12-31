# SyncMate can read a client's two Slack channels, and daily client checks are not activity

- **Why:** account managers share one Claude account, so Slack's own connector cannot tell them what clients wrote (asked by the owner).
- New `studio_action client_slack`: recent messages, what is waiting for an answer, search, one thread. Logins are hidden before anything is shown (`slacksafe.mjs`), after SyncView's review: older kickoff messages hold them. Read only, only the two channels on the client's record, through the team bot. Switch and clients left out: `fp_settings` key `slack_read`; nothing is read without it.
- The activity log summary of `client_brain` now ends with the handbook page or topic read.
- A call whose summary starts with "Daily check:" no longer counts as a manager's check-in or as work that needs a save.
- **Known and left:** "waiting for an answer" is a guess (a call or email is invisible); file contents are not read.
- Guards: `test/higgsfield-client-slack.js`, `higgsfield-activity-log.js`, `higgsfield-checkins.js`, `higgsfield-save-nudge.js`. Undo: delete the `slack_read` row, or revert the merge.
