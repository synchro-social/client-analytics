# The live post on its card: icons that open it, and its numbers

**Why.** The owner asked for it on 30 Dec 2026, for the account managers and for the client's link, and approved the pictures the same day ("below the card" for the client).

**What changed.** The daily check ([2026-12-31-posts-really-live](2026-12-31-posts-really-live.md)) keeps, per card and network, the address of the post it found and its views, likes and comments. The Calendar now shows them:

- The team's Sheet: the networks on the date line open the post, and the numbers stand beside Notes. The card gets no taller. Month shows one number, Week two, both with the icons; hover says each network's own numbers. On a phone they are in the open post, and beside Posted in the list under Month; the client's phone has the same.
- The client's Sheet: the numbers stand under the card, with words. All cards are as high as the tallest one, and the caption takes the room that is left; a caption opened to read makes only its own card taller. For that the cards of a client link no longer use `content-visibility` (a skipped card has no real height). Measured with 150 cards, four times: going from Month to Sheet takes 181 to 277 ms, it was 99 to 164 ms; scrolling is the same.
- `posts-live-read` is the one door: a staff key, or that client's own active link, for that one client. It answers with addresses and numbers only. That a post is missing, or that two posts fit a card, never leaves.

A number a network does not give is left out, never shown as 0. A card that more than one post fits has no icon and no number. A read that fails shows nothing and says nothing. A total is the networks added up.

**What is left.** "Not found online" on Today waits until the check has run silently for two weeks. LinkedIn, Facebook and YouTube are not looked at.

**Tests.** `test/posts-live-read.js` (who gets an answer, what leaves), `test/posts-live-browser.js` (team and client, Sheet, Month, Week, phones, no answer).

**Undo.** Revert the merge: the pages and the function go back. The record itself stays.

## 31 Dec 2026, a few hours later: old numbers are not shown as new

**What was wrong.** December's links came with the numbers of the Monday after each post, read once. Nothing on the card said so. And ten days after a post its numbers stood still, also without a word.

**What changed.** `posts-live-read` leaves out every number from before the first daily check (31 Dec, 14:00 UTC): the icon stays, the number comes once it is counted again. The daily check now renews every older post that is on the page it reads anyway, so it costs no extra read. The hover says the day each network was counted. When a look proves nothing, the old numbers keep their old day. A number the page leaves out one day is left out, not carried over under the new day.

**What is left.** A post that is no longer on the first page of its account keeps its last numbers and their day.
