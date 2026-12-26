# Onboarding emails go out from house@ instead of hello@

- **Why:** the owner asked for it on 26 Dec.
- The two automatic onboarding emails and the by-hand fallback send with the "House gmail" login in n8n. Agreements, invoices and sales emails stay on hello@.
- The fallback looks in the Sent folders of both house@ and hello@ and skips when either already sent one.
- The Systems list in the CRM names house@ for this email. Versions, tests and undo are in `docs/ops/N8N_EDIT_LOG.md`, 2026-12-26.
- **Known and left:** the two automatic emails don't look in a mailbox. They trust "onboarding sent" in Leads and HubSpot, so a form link sent by hand must be filled in there. Changing the house@ password disconnects the login until someone reconnects it in n8n.
- Guards: `test/crm-sequences.js` checks the Systems list has a sender on every row. Undo: restore the earlier n8n versions, then revert the merge.
