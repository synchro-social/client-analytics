# CRM: whole tasks work from start to end

- **Why:** before the CRM goes to its daily user, six whole tasks were walked across all tabs (first visit, morning look, a call and what follows, a new lead, a client who may leave, which ad works). Asked for by the owner.
- A person's page now says when the call is, also on their own clock, and shows their answers from the booking form. Showed and Outcome are asked once there was a call, and no longer stand there twice.
- An ad opens the people it brought, a line of the Report opens its people in the list, an ad lead's answers lead to their page, and a client's page leads to who they were as a lead and to their calendar. These were dead ends.
- The Visual side panel says when a coming call is (`crm-leads` function, no migration).
- One word for one thing: "automation" instead of "sequence", one name per source, "Became a client" instead of "Signed" (it counts people who sent the onboarding form back, not signatures).
- **Known and left:** an outcome of Won or Lost still does not move the stage, and Follow-up asks for no day. Both are visible changes and wait for the owner.
- Guards: `crm-tabs-browser.js`, `crm-hub-browser.js`, `crm-leads-browser.js`, `test/crm-hub.js`. Undo: revert the merge.
