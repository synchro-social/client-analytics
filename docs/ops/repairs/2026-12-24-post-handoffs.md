# What the next person sees when the last one is done: nine faults between roles

- **Why:** the owner asked for another round of bug hunting. Posts were walked through every role (editor, designer, account manager,
  Alfred, Kasper, client) on a local copy with the real functions and an invented team: a carousel, a trial, a sample, a moved date,
  a changed assignee and a scrapped clip.
- **An approved sample went where nobody looks.** With Alfred's review on, the account manager's approve in Samples set "Alfred Review",
  but Alfred's board shows no samples, so it waited until somebody noticed. Samples go to Kasper again, and Samples no longer offers
  that status. The Calendar is unchanged: Alfred still comes first there. If the owner wants Alfred to see samples, his board must show
  them first.
- **A cursor left in a box held back the card.** A click into a title (Create Post does it by itself) kept that card's old file and
  status until the person clicked elsewhere, on the Calendar and in Samples. After five quiet seconds with nothing typed the card is
  drawn again and the cursor put back (`svRestingField`, `svRestingRepaint`). Computers only.
- **A click in and out of a sample's box saved its old text again**, over a new title somebody else had just given it. Leaving a box
  now saves only what is new, as on the Calendar.
- **A change the account manager asked did not say who asked.** It was signed as the team. It now carries the person, on the Calendar
  and in Samples, and the letters on the card are theirs.
- **A card kept the old editor's name** after the work was given to somebody else, until the page was opened again. It follows within a minute.
- **The client's page stayed half changed** when the new cut came while their empty change box was open. An empty box now closes with the
  part it stood under; a box with words in it stays.
- **Kasper's closing line said "Sent to the editors"** after he approved, when somebody else had sent the other part back.
- **The arrow in Kasper's change box covered the end of each line.**
- **Known and left:** the trip stopped before a post is scheduled, and no filming plan was used.
- Words typed under the cursor are only drawn again when the card holds the same ones (`sxr-focus-return-browser.js`).
- Guards: `test/handoffs-between-roles-browser.js` (new), `test/who-has-it-browser.js` (W7). The arrow has no test. Undo: revert the merge.

## Changes the owner picked from a list, and one more like them (24 Dec)

- **Today says which finished posts have no date.** They were in no list, so nobody saw that a post was ready and going nowhere.
- **Editors and designers see due dates on Today, soonest first**, and pressing a row opens the task.
- **Setting one part of a post or a sample to "Tweaks Needed" asks what to change** and names who will read it. The words and the status go out as one
  request, the same way as the change button (`_calReviewRequestTweak`, `_sxrReviewRequestTweak`). "Set without a note" keeps the old press. If the send fails the words stay in the
  box. Not on client links, not for trials that go through their own review, not for several cards at once.
- **A post's first day, or a move, says when its work is due after it goes out** and offers the day before. A move that already offers to
  shift the dates still offers only that.
- **A thumbnail sent for approval with no file asks for the link**, as a video does. There is no "send without file" for a thumbnail, because
  the server refuses it, so the box says "Not now".
- **A sample's task and its row on Today open the sample** ("Open in Samples", "Open sample"). Only Calendar posts had that button. Read live
  that day: all 89 open sample tasks name a sample that exists (`open-in-calendar-browser.js`).
- Guards: `today-upload-dates-browser.js`, `dates-follow-browser.js`, `handoffs-between-roles-browser.js` (H7), the gateway browser
  suite's `thumbnail_missing_file` phase, `prod-asset-state-guidance.js`.

## A reader pulled back down in Notes (25 Dec)

- Scrolling up in Notes in the very moment a picture or late text made the list longer sent the reader back to the end. The page took it for a move
  of the browser's own (note 928). A longer list never moves up by itself, so that is now a reader. It was on main too: about 1 try in 12 of a
  scroll followed at once by growth, and it turned one browser check red by chance. Guard: `review-stage-one-question-browser.js` (step 7).
