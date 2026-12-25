# A client's change request on a scheduled post is told to the account manager

- **Why:** the owner said yes (25 Dec) to a warning. Staff who ask for changes are asked about the scheduled post; when a client asked on
  their link, nobody was, and the old version went out.
- **Worse than it looked:** a client's request leaves a Scheduled card at Scheduled (`_calApplyAutoStatus`, on purpose), so nothing on the card
  showed it but the note count. The rule therefore goes by time, not by status.
- **The rule** (`changedCards` in `_shared/card-upload.mjs`; the page's copy is `_cpChanged` in 198): a change was asked, or a part was marked
  Tweaks Needed, after the post was made, and the post is still to go out. It holds when the change is made and approved again, since the
  post was made from the old file. It ends when the post is cancelled, goes out, or somebody answers "Let it go out".
- **Where:** Today has "Still going out" first, with the client's words and both answers, and Going out says "Changes asked"; the Sheet's
  date line, Month and Week say it in red. All open the question staff already knew. Never on a client link.
- **"Let it go out" is kept on the post** (`let_go` in its options, new action of `instagram-upload`), so it counts for everybody. A newer
  request is told again.
- An open Today asks again when its 20 second pause ends. A change that came inside the pause used to wait for the next one.
- Found on the way: on a phone the buttons of Today's "Didn't go out" rows were empty boxes. They have their words now.
- **Not done:** no Slack message. After a cancel the page says to set Tweaks Needed, it does not do it by itself.
- Guards: `test/card-upload.js`, `test/card-posts-browser.js`, `test/today-render.js`. No database change. Undo: revert the merge.
