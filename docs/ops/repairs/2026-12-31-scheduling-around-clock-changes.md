# Post: a time picked just after a clock change is no longer scheduled an hour late

- **Why:** found in the owner's round of testing posting. The page turned the picked date and time into the real moment with
  one guess, made from the picked numbers. On the day clocks move forward, a New York time between about 3 and 7 in the
  morning was sent an hour late; the autumn change had the same kind of hour out.
- It now tries the zone's offset from a day before and a day after and keeps the one that shows the picked time.
- A time the clock skips moves on by that hour; a time that happens twice takes the first.
- Guards: `test/upload-schedule-zone-and-queue-guards.js`. Undo: revert the merge.
