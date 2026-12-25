# The admin's review tab: the next video, and a trial card's next version, is ready before the press

- **Why:** the owner asked for the review tab to be super fast. Timed on the live page on 25 Dec 2026: a version of a trial card took 0.8 to 1.6 seconds to show its video after the press, every time, even when going back to the one just watched. The next card took 0.8 to 1.7 seconds once the video before it was watched for more than 45 seconds, because what had been loaded ahead was thrown away by then.
- On a trial card the page now loads the version after and the version before the one on screen, then the next card's video. On an ordinary card it still loads the next and the previous card.
- What is loaded ahead is kept for three minutes, as on a client's page, and at most six such videos are held at once.
- A video that was on screen a moment ago is loaded again, so going back to it is ready too.
- On the stand-in page with a slow line: a version press went from 1.2 seconds to about 0.03, the next card after 49 seconds from 1.2 seconds to 0.06.
- **Known and left:** the first card opened after the page loads is not faster, and a jump to a card far down the list still loads at the press.
- Guards: `test/trial-version-review-parts-browser.js` (three rows on the next version), `test/kasper-fast-boot-browser.js` (the next card). Undo: revert the merge.
