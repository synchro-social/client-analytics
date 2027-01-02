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
