# Team calendar: second testing round

2027-01-01. From the practice copy and the real-site walk.

- A week that crosses New Year now names both years in the Week heading ("28 Dec 2026 – 3 Jan 2027"). Before, the
  first date read as a year later than it was.
- "Find a card" in Organize also searches captions, as the phone's search does.
- The caption history window said every change is kept from now on, even when the card's history showed a change.
  Nothing was lost: a change put straight back within a few minutes, or a first caption, leaves no earlier version.
  The window now says so.

Added 2027-01-01: a stray bracket or quote copied along in front of a pasted thumbnail or video link is taken off when the box is left (the card said "not a link"). Text already on a card is not changed until someone types or pastes in that box. Test: test/calendar-link-not-a-link-browser.js.
Added 2027-01-01: a client's templates opened by address now make that client the current one (top chip and "Back to calendar" named the previous client). Test: test/templates-address-client-browser.js.
Added 2027-01-01: a day changed with no internet was saved on reconnect, but the Sheet card went on showing the old day until the page was drawn again. Test: test/calendar-offline-move-shows-day-browser.js.
Added 2027-01-01: with no internet, archiving a card or saving a prompt said "Failed to fetch". It now says there is no connection. Test: test/calendar-archive-failed-one-card-browser.js.
