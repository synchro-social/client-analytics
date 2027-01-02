# Posting: pressing again while the first press was still being sent made a second post

- **Why:** found in testing with a stand-in for Post For Me. The page says "press the button again, it cannot post twice".
  That was true once the first press had finished. While it was still waiting on Post For Me (a slow connection, Cancel,
  a lost page), the same press found no post yet and sent it again.
- A row written moments ago, with no post id and not failed, is now left alone (503 `still_sending`, the page keeps the
  press's key). Two presses arriving together are settled by taking the row only if nobody wrote it since.
- A failed post is retryable as before, and a press that died half way can be sent again after about two minutes.
- TikTok and Instagram functions (so Facebook, YouTube and LinkedIn too). Guard: `test/post-once.js`. Undo: revert the merge.
- Also: a Retry of an old failed post could be called "never got" by a queue read while it was still being sent, and
  Retry pressed again then posted twice. The 15 minutes now count from the last send, not from the row's birth.
