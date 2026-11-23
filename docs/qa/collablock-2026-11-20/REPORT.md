# Client link, Collaborative mode on: parts not yet at the client are locked (20 Nov 2026)

OPEN_REPAIRS 741. Offline harness, fictional data (`test/collablock-client-parts-browser.js` with
`COLLABLOCK_SHOTS=<dir>`), Chromium, page clock pinned to Wed 18 Nov 2026. Every test picture is the same
colour-bar poster, so a blurred one is easy to tell from a sharp one. Cards:

- **Still being made**: video, thumbnail and caption In Progress (caption "A draft caption nobody outside the team should read yet.", call to action "A draft call to action").
- **Ready for your review**: every part at Client Approval.
- **Video ready, thumbnail not**: video at Client Approval, thumbnail In Progress, caption Approved.
- **No thumbnail yet**: no thumbnail of its own, video In Progress, thumbnail and caption at Client Approval.
- **A finished post**: every part Approved (the only card a client sees with Collaborative mode off).

Each picture was opened and looked at. What it shows:

| Shot | What I see |
|---|---|
| `before-main-client-sheet-1440-collab-on.png` | **Before (main).** Sheet, 1440. All four cards show their picture sharp, a pink "Video" link, and their caption in a text box. The first card shows its draft caption and "A draft call to action" in full although every part reads "In Progress". |
| `client-sheet-1440-collab-on.png` | **After.** Same view. "Still being made": title and date as before; the picture is a soft colour blur with a white "In production" badge in the middle; the video row is grey, "Video · In production", with no link icon; the caption box is a single grey "In production" line and there is no call-to-action row. "Ready for your review", beside it: sharp picture, pink Video link, caption and "Link in bio" as before. "Video ready, thumbnail not": picture blurred with the badge, pink Video link, its Approved caption shown. "No thumbnail yet": the empty-picture icon (no picture to blur), grey "Video · In production", its caption shown. The status pills under each card are unchanged. |
| `client-sheet-390-collab-on.png` | **Phone, 390.** "Still being made" fills the width: blurred picture with the "In production" badge, title, date "Wed, 18 Nov 2026", a muted grey "Video · In production" line (no link icon), a Caption heading over one grey "In production" line, no Call to action section, then Notes and the three "In Progress" pills. No sideways scroll. |
| `client-sheet-390-collab-on-ready-card.png` | **Phone, 390.** "Ready for your review": sharp picture, a bordered "Video" link row, its caption in the text box and the "Call to action" section, as before. |
| `client-month-1440-collab-on.png` | Month, 1440. Wed 18: "Still being made" tile blurred, "Ready for your review" sharp under it. Thu 19: "Video ready, thumbnail not" blurred. Fri 20: the empty-picture icon. Sat 21: "A finished post" sharp. Titles readable on every tile. |
| `client-month-preview-1440-collab-on.png` | The small preview opened by a click on the "Still being made" tile (not the player). Blurred picture on top, title, the three "In Progress" pills and the date, then three rows, Video, Thumbnail, Caption, each reading "In production". No links, no caption text, no call to action. |
| `client-sheet-1440-collab-off.png` | **Collaborative mode off, 1440.** Only "A finished post" is on the Sheet (the four unfinished cards stay hidden, as before), with its sharp picture, pink Video link, caption and call to action, and three green "Approved" pills. Nothing blurred, nothing says "In production". |

Not taken on the live site: the change is not deployed before the merge, and a live check would need a
throwaway card on the test client in three states; the offline harness draws the same page. WebKit: NOT RUN
(not installed in the build container).
