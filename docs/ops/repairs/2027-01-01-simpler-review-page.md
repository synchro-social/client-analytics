# The review page is calmer, and one message box asks "Should we change it?"

- **Why:** the owner found the client review page noisy and the chat scary, and clients do not know a comment from a change request (1 January 2027). Approved from mockups the same day, for the client page, Kasper's page and the window opened from Month, Week and the Sheet.
- Behind the switch `review_plain_chat` (`{ "clients": [slugs], "staff": [ids] }`, or `"all": true`). No row = the pages are exactly as before. Computers only (861 px and wider).
- Gone with it on: the repeated Video, Visual, Caption under each waiting post, the tags on the player, the word Frame.io (an icon stays), "Your team" with its reply time, "Content calendar" beside the client's name, a Finish button that cannot be pressed yet.
- The conversation is bubbles: one's own on the right in colour, the others on the left. A change shows "Working on it", then "Done".
- One box. The message shows at once, then the page asks "Should we change the video?". **No answer is a change request** (the owner's choice: it usually is one). It goes after a minute, or at once when another post is opened, Finish is pressed or the page closes. Until then nothing is sent, so "love it!" never starts an editor or a bot by mistake. With no connection the words stay in the browser and go on the next visit.
- Approve while the question is open means the message was a comment. A part that is already approved is never asked about, and a message never takes an approval back.
- Kasper sees every part at once, so his question offers Video, Thumbnail, Caption or "No, just a comment". Unanswered, it goes to the part his words name, else the part he is on, else the first one still open. Words that name an approved part are a comment there.
- **Known and left:** the account manager's page, the phone page, Alfred's board and the designer's board keep the old chat.
- Guards: `test/review-stage-plain-chat-browser.js`. Undo: remove the switch row, or revert the merge.

1 Jan, later: on the real site the "Send" tip stayed up after a click on the arrow and covered part of "Yes, change it". The arrow has no tip any more; its name for screen readers stays.

1 Jan, 20:12 UTC, the owner on the live page: a refresh on Review opened Month (the saved view is shared by every SyncView page in the browser; a client link now keeps its tab in this browser tab alone), the video began as a square (the 4:3 thumbnail gave the first shape; now only a 9:16 or 16:9 picture does, and the shape a video played in is remembered), and the step numbers sat a pixel off (now drawn, centred). "Not ready for approval yet" on an example post was right: the throwaway example had no work item behind it.

## Second round (1 January 2027, 22:34 UTC; approved from pictures 22:54 and 22:58)

Same switch, same people. Computers only (861 px and wider).

- Clients read **Image**, never Visual. The team keeps Thumbnail. **Approve is the last button, on the right**, on every review page. A pencil on the caption opens its editor.
- No boxes inside boxes: the window from Month, the Review tab and Kasper's page have no frames round the parts.
- Month and Week: a bar without frames. Cards without frames, the picture at the side (the owner picked it from four drawings), not taller than before. Clients see one filled label, "Needs your OK"; the rest are dots. The bin left the client's card: Scrap is in the window.
- The client's Sheet: the picture shows a play sign and plays in **the Viewer**, the review window without its steps. Notes opens it too. A message there asks "Should we change something?" and offers only the parts still open. When the video is approved already, no answer means a comment, so silence never takes an approval back.
- The team's Notes are a chat with one box. After the arrow it asks **"Who should read this?"**: the client's first name, "Team, to change it" (a change request, the status moves) or "Team, just a note". Nothing is sent before the answer, and the words stay in the box. A reply goes at once.
- **Known and left:** Notes on Samples, the phone pages, Alfred's board and the designer's board keep the old look.
- Guards: `test/simpler-pages-two-browser.js`, `test/review-stage-plain-chat-browser.js`. Undo: the switch row, or revert the merge.

2 Jan, 01:30 UTC, the live check of the second round: the client link kept the first look. The switch names clients, and on the real site it is read before the page knows its client, so the answer was no and nobody asked again. Now it is asked again each time the Calendar draws (160). The tests used "everyone", which hid it; `simpler-pages-two-browser.js` now names its client and has a slow client answer.

2 Jan 2027: on a window about 1180 to 1240 wide (a tablet on its side) the Month card cut "Needs your OK". The picture now gives way to the words there.

2 Jan 2027, three finds on the live pages: a tablet held upright still had Approve first (the order now follows the switch on every width); a long post name beside the steps was cut (it takes two smaller lines); closing a window with Escape left the name's tip floating (focus given back by that same press shows no tip, everywhere).
