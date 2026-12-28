# SyncMate could not watch a video from a Frame.io short link

2026-12-28. `watch_video` fetched a Frame.io share link as it was and got the share's web page, so it answered "not a video". Seen 11 times over three days in the activity log. The link is now looked up with the team's Frame.io access (the same lookup `review_notes` uses), and a folder link is refused, never guessed.

In the same change: the connector instructions say it cannot upload to YouTube, and `feedback_note` covers anything about SyncMate, not only filming plans.
