# A preview of the client's phone page that looks like the team's (?phone=next)

- **Why:** the owner: the team's phone version is good, the page a client opens from their link looks very
  different and not good. He saw still pictures of four screens first and said yes to them.
- Off for everyone. A browser that opens a client link with `?phone=next` gets the new look and keeps it;
  `?phone=new` or `?phone=old` puts it away. Nothing changes for a client who does not do that.
- What it has: a first screen with the waiting posts as cards; one post with the video on top and the caption and
  two buttons under it, where one Approve answers video, cover picture and caption; one box to ask for a change,
  with a choice of what it is about; the calendar in the team's style with the waiting posts marked.
- What one Approve is careful about: a cover the screen cannot show is shown first; a part that arrives while the
  post is open, or words the team changed, take a second press; the caption goes first, so a changed caption holds
  back only the caption.
- **Known and left:** approving one part by itself is gone in this look (asking for a change is still per part).
  Not drawn or designed yet: messages, changing a caption, suggesting a post, trial versions.
- Guards: `test/phone-client-next-browser.js`. Undo: revert the merge.
