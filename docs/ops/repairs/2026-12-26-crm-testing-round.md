# CRM: nine small faults from a testing round

- **Why:** the owner asked for a round of pure testing. The CRM was clicked through on a private copy (the real `crm-leads` function on a local database, made-up people), with slow, failing and lost answers.
- "Showed for the call": tapping the chosen answer again takes it back. Before, it said "Saved" and stayed pressed, because the stage still gave the same answer. They go back to a booked call, so Today asks again. With an outcome, a second call done or no call time, it says to change the stage with Edit.
- Merging two entries takes the merged one off Today at once. It stayed, and its buttons then failed with "no longer in Leads".
- A save whose answer was lost on the way and is sent again counts as saved when the stored values are exactly what was asked for. It said somebody else had changed the person first.
- Cold and Warm count only their own people, and a column filter that leaves nobody there says so instead of an empty page.
- An email or phone followed straight away by Enter opens the person once they are found.
- Ads dates from another year say their year (from 1 January, December's would have looked like this year's).
- Cents are written in full ($1,500.50, not $1,500.5). The line under a client's name starts with a capital.
- The lead picture asks again when somebody was saved while it was being read.
- **Known and left:** "Showed" and "No-show" on Today have no Undo; the answer can be taken back on the person.
- Guards: `crm-leads-browser.js` (`runTestingRound`) and `crm-hub-browser.js`. Undo: revert the merge.
