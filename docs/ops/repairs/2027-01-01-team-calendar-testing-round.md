# Team calendar: small fixes and time savers from a testing round

- **Why:** the owner asked for the calendar to be tested control by control and made better, on computers and phones.
- A box holding words that are not a link says so (card and phone More sheet). The mouse wheel slides the posts without a date.
  A failed archive brings back only its own card. Left and Right keys step through posts in the post window. Today's number is
  readable when it falls in the neighbouring month. In a small window Month keeps its name, arrows and weekdays on screen.
  Organize puts the cursor in "Find a card by name" and the search has an x. A filtered Sheet starts at its first card and long
  names end in dots. Live post icons are always Instagram then TikTok. Frame.io notes sent from SyncView show under their writer.
- New: Create Post opens with the cursor in the post's name, and a day's + can create a post on that day.
- **Known and left:** browser Back with a post window open still leaves the page on a computer.
- Guards: the new calendar-* browser tests, `posts-live-browser.js`, `frame-comments-in-notes-browser.js`. Undo: revert the merge.
