# 2026-12-31: the date picker used the computer's day, not the post's zone

Scheduling late in the evening for a client whose zone is behind the computer, the earliest day
offered was already tomorrow, so the client's "today" could not be chosen. The earliest day is now
today in the chosen zone, on both sides of the Post tab. Test: `test/post-tab-browser.js`.
