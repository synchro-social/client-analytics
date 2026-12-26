# Samples are made and reviewed in the calendar

- **Why:** the owner, 26 Dec 2026: a new client's samples had their own page and their own, older way of reviewing. They should be
  reviewed as posts are, in the calendar the client gets anyway.
- A calendar card can be marked as a sample (`calendar_posts.sample = '1'`, migration `20261226030000_calendar_samples.sql`).
  Create Post has "This is a sample". The tasks, the batch and the card are then called samples. The client reviews it on the same
  review page as a post, and is told that nothing gets posted.
- A sample has no day, no caption, no call to action, and cannot be set to Scheduled or Posted on the calendar. The database blanks its day for every
  writer; `calendar-card-write` refuses a day or a posted status in words; the page does not offer them. Without a day nothing
  can post it by itself. It stays out of Month, Week, the lists of posts with no day, Today's list, the Post page's picker,
  trials and caption making.
- On the Sheet it stands in every month until it is approved, then under "All months".
- A mistake can be undone on the card: press "Sample" where the day was to make it a post. "Make it a sample" stands under a
  post's day. The caption's words stay on the card.
- The onboarding list counts these samples too, and its Samples line opens the calendar.
- Switch `calendar_samples` (`{ "staff": [...] }` or `{ "all": true }`): who can make samples here. With it on, the Samples page's
  + points to the calendar. A card already marked is a sample for everyone, whatever the switch says.
- A post that is booked, or whose booked posts cannot be read at that moment, cannot be made a sample. The two upload functions
  also refuse a card that is a sample, right before they send it.
- A press on the mark is kept through a refresh, as statuses and days are, and it shows in the card's history.
- The old function `calendar-upsert` does not know the mark, so the page never sends it there: it says the save is waiting instead.
- **Known and left:** the calendar refuses Scheduled and Posted on a sample, but Production can still set them on its task, and the
  card then shows them. Nothing is posted by that, and the sample leaves the months as an approved one does. SyncMate's calendar
  summary counts a sample as a post with no day, and the client's Slack reminder calls it a post.
- **Also left:** samples made before this finish on the Samples page. When none waits there, the page, its client link and
  its functions can go, and old samples links should open the calendar. The sample keeps the word "Sample" in its name if it is
  made into a post.
- Guards: `test/calendar-samples.js`, `test/calendar-samples-postgres.js`, `test/calendar-samples-browser.js`.
- Undo: take the staff off the switch (nothing new is made; cards already marked stay samples). To take it all out, revert the
  merge, then run `20261226030000_calendar_samples.ROLLBACK.sql`.
- **The old page is closed (26 Dec 2026, later):** no real client's sample waits there any more. `"old_page_closed": true` in the
  same switch takes the Samples tab away for the team and sends a client's old samples link to their calendar. The address
  `/sample-reviews/<client>` still opens it for the team, because archived samples are brought back there. Undo: take the key out
  of the switch. **Left:** the page's own code (270 to 292) and its two functions, to be deleted once nobody needs the undo.
- **Added 26 Dec 2026, later:** the client's Sheet no longer shows "Caption: N/A" on a sample. And on the client's old samples
  link a refused save is said in the client's words, on the part and in the window over it: it showed the sentence written for
  the team, with its code. The code still reaches the diagnostics. Guards: `test/samples-client-never-lost-browser.js`
  ('refused'), `test/write-ui-failure-messages.js`, `test/calendar-samples-browser.js` (R2).
- **Added 26 Dec 2026, later still (the owner's note):** "This is a sample" in Create Post was the browser's own tick box, a white
  square on the dark window. It is a switch now, the promo card's, in the neutral colour. The cause was general: a light
  `accent-color` makes Chrome draw the light box, so every plain tick box looked like that in dark. One rule at the top of
  `010-styles-foundation.css.part` now draws them all; it weighs nothing, so a place with its own drawing keeps it.
  Guard: `test/calendar-samples-browser.js` (C5).
