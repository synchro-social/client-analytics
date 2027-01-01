# Workload on the phone: a refused due date spoke of "native" and "authority"

2027-01-01. Found while using the phone Workload page with mocked answers.

When a new due date was not taken, the phone showed the computer's words: "The current native due date
was reloaded" and "Due-date authority changed ... Workload refreshes the current owner". Nobody on a
phone can act on those. The new phone interface now says who changed it or that it is back to how it
was, and what to do. The computer's words are unchanged.

Proof: `ONLY=workloadDateWords node test/phone-team-pages-browser.js` (2 of 4 failed without the fix).
