# A suggested post sent late could go missing from the client's Sheet

2027-01-01. Found joining the night's branches: the new "is it archived?" question before a client's save also made
every other save wait one beat, and a post suggested with no internet was then saved but not drawn on the next visit.
Fixed: the question is asked only when an answer is queued for that post (170, 185). Check:
`test/client-sheet-never-lost-browser.js` ("and it is on the Sheet, once").
