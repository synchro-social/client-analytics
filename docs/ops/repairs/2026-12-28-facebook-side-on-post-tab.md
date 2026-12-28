# Facebook has its own side on the Post tab

- **Why:** the owner asked for a Facebook choice on the Post tab. Facebook was only a tick inside the Instagram side.
- The platform switch now has Facebook. It posts a video to the client's Facebook Page alone, through the same create the
  other sides use (the server already took a post with Instagram left out). No server or database change.
- A client with no Page saved sees why, with Open Post for Me. The buttons show with `post_networks_v1`, as YouTube and LinkedIn do.
- The "Also post to Facebook" tick on the Instagram side is unchanged.
- **Known and left:** a photo carousel still reaches Facebook only through that tick; the Facebook side takes a video.
- Guards: `test/post-networks-browser.js`. Undo: revert the merge.
