# A caption the team took back could still be approved by the client (27 Dec 2026)

**What happened.** A client had a caption waiting for their OK on screen. The team set it back to In Progress and rewrote
it, and the client pressed Approve before their page had refreshed. The approval was refused, but the page then showed the
team's unfinished words with Approve still under them, and a second press approved them. With the words unchanged, the
first press already put the caption from In Progress to Approved. Seen on the offline copy, not reported by a client.

**Cause.** The check before a caption's answer goes out (`_calClientCaptionRead`, 170) read only the caption's words, not
its status.

**Fix.** It reads the status too. A caption that is with the team again ends the answer (`_calCrqTaken`, 185): nothing is
saved, the caption leaves the client's steps as after a refresh, the unfinished words are never shown, and a message says
the team is working on it again. If the client had rewritten the caption, their words reach the team as a note. Trial cards
are left as they were: their one caption status stands for all versions. Page only.

**Guard.** `test/review-stage-gauntlet2-browser.js`, cases 3b, 3c and 3d. They fail without the fix.
