# One change for all versions of a trial reel, in Kasper's review

- **Why:** Kasper gave the same feedback on every version of a trial reel, one by one. The owner said yes to an "All versions" choice.
- The change box on a trial card (part by part rules) starts with the version on screen, and offers **All versions** beside it. The
  line above names who gets it. It is one press and one entry in his browser, with one `answer` request per version, each
  with its own request id. So the server, the history and the bots see what they saw before: a change on each version. The
  trial bot joins changes on sister versions within ten minutes into one wake (`trial-request` change_wake).
- Who gets it: every live version with a video, also one still with the team or already in tweaks. Not one he approved on that
  part (it is not pulled back; the box says so), nor one the client dropped. A shared thumbnail or caption is asked once, on the
  version it belongs to. With only one version to send it to, there is no choice.
- A version that refuses does not stop the others. He is told once, by name. A refresh, a double click and a lost line keep
  each version at one change (194-review-trial-answers).
- The words are saved as one note under each version's name, because every page finds a version's change by that name. His own
  review page shows them as one message, until one is answered or done.
- **Known and left:** the team sees one note, and gets one Slack message, per version, as when he wrote it on each by hand. The
  SMM's and the client's review do not offer the choice. "Tweaks are on Frame" and "Approve after tweaks" stay per version.
- Guards: `test/trial-kasper-answers-browser.js`, case 20. No server change, no migration. Undo: revert the merge.
