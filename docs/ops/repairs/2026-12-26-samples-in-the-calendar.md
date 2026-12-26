# Samples are made and reviewed in the calendar

- **Why:** the owner, 26 Dec 2026: a new client's samples had their own page and their own, older way of reviewing. They should be
  reviewed as posts are, in the calendar the client gets anyway.
- A calendar card can be marked as a sample (`calendar_posts.sample = '1'`, migration `20261226030000_calendar_samples.sql`).
  Create Post has "This is a sample". The tasks, the batch and the card are then called samples. The client reviews it on the same
  review page as a post, and is told that nothing gets posted.
- A sample has no day, no caption, no call to action, and is never Scheduled or Posted. The database blanks its day for every
  writer; `calendar-card-write` refuses a day or a posted status in words; the page does not offer them. Without a day nothing
  can post it by itself. It stays out of Month, Week, the lists of posts with no day, Today's list, the Post page's picker,
  trials and caption making.
- On the Sheet it stands in every month until it is approved, then under "All months".
- A mistake can be undone on the card: press "Sample" where the day was to make it a post. "Make it a sample" stands under a
  post's day. The caption's words stay on the card.
- The onboarding list counts these samples too, and its Samples line opens the calendar.
- Switch `calendar_samples` (`{ "staff": [...] }` or `{ "all": true }`): who can make samples here. With it on, the Samples page's
  + points to the calendar. A card already marked is a sample for everyone, whatever the switch says.
- The old function `calendar-upsert` does not know the mark, so the page never sends it there: it says the save is waiting instead.
- **Known and left:** samples made before this finish on the Samples page. When none waits there, the page, its client link and
  its functions can go, and old samples links should open the calendar. The sample keeps the word "Sample" in its name if it is
  made into a post.
- Guards: `test/calendar-samples.js`, `test/calendar-samples-postgres.js`, `test/calendar-samples-browser.js`.
- Undo: take the staff off the switch (nothing new is made; cards already marked stay samples). To take it all out, revert the
  merge, then run `20261226030000_calendar_samples.ROLLBACK.sql`.
