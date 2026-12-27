# CRM, second pass: a forgotten call, a note saved twice, a message lost on refresh

Found in the big test of 26 Dec by using `/crm` for a morning on a private copy with made-up people.

- **"Gone quiet" made Leads forget the call.** Someone moved to Gone quiet (`nurture`) after their call was drawn as only
  "Contacted" on the lead paths and left "had a call", while the Report still counted them. `stepOf` (`crm-hub-core.mjs`) now
  reads their history, as it does for Lost. Other open stages still stand where their stage says, on purpose.
- **A note could be saved twice.** When the note was saved but the answer got lost, the page said "Note not added", and pressing
  Save again stored it a second time. The second press now says it is one (`retry`), and `crm-leads` looks for the same words
  by the same person on the same lead within the hour before saving. The same words written again on purpose are a new note.
  Page and function can go live in either order. Not covered: a refresh between the two presses.
- **A message being rewritten in Automations was lost on a refresh.** It is now kept on that computer, like a note, and the
  editor says it is unsaved text that came back. Typing in the subject alone is kept too.
- **The same editor blamed somebody else for your own save** when that save's answer got lost. If what is stored is what you
  typed, it now counts as saved.

Tests: `test/crm-hub.js`, `test/crm-leads.js`, `docs/syncview-design/tests/crm-leads-browser.js`.
