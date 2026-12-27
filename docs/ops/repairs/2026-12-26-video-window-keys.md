# Space did nothing after pressing the picture in the video window (26 Dec 2026)

- **Seen:** in the calendar's Notes and post windows, a press on the video plays it, but Space, K and the arrows then did nothing. The keys only listen while the player holds the focus, and a press on the picture left the focus on the page.
- **Fixed:** in the team's windows that press now hands the player the focus. The client's review page is left alone, because there the arrows move between posts.
- **Test:** `test/frameio-viewer-browser.js`, the three lines after "pressing it again pauses it". They fail without the change.
