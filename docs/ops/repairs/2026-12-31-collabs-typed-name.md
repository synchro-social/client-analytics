# Post: a person's name typed into Collabs or Tag people is refused, not split into two usernames

- **Why:** found in the owner's round of testing posting. "First Last" in either box was read as two accounts, "first" and
  "last", and both would have been invited or tagged on the client's post.
- A space may still separate usernames when at least one is written with "@" or as a profile link. Otherwise the box asks
  for the username, with a comma between two.
- Guards: `test/instagram-people-browser.js`. Undo: revert the merge.
