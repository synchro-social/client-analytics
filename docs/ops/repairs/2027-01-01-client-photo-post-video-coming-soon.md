# 2027-01-01: a photo post told the client a video was coming

On a client link's Sheet, a carousel whose video part is N/A showed a faded "Video (coming soon)"
box. There is no video and never will be, so the box is left out for the
client. The "Video: N/A" tag stays, as ruled on 19 Aug (`test/client-unlinked-na-pill.js`). A post that is still waiting for its video keeps the "coming soon" box, and staff pages
are unchanged. Check: `test/client-computer-pages-browser.js`.
