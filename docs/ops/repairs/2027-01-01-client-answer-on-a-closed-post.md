# A client's page that is behind no longer writes over a scheduled, posted or removed post

- **Why:** practice testing, after `2027-01-01-client-press-on-archived-post` covered archived posts: on a post the team had since scheduled or posted, Approve, Ask for a change or a rewritten caption still put it back in review. Scrap clip on an archived post still wrote N/A over the archive.
- The same read before their save now also ends the answer for a scheduled, posted or removed post, the way an answer that had been waiting ends: nothing moves, they are told, and the words of a change or caption reach the team as a note. Scrap clip on an archived post just drops it.
- **Known and left:** the card save function has no rule of its own, so this is the page's check. Text typed on the Sheet, Samples, and a part the team only moved back to internal review are not covered.
- Guards: `test/client-closed-post-browser.js`. Undo: revert the merge.
