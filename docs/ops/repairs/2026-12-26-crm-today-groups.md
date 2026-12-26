# CRM Today: coming calls, cancelled calls and follow-up buttons

**Date:** 2026-12-26. **Status:** built and tested, goes out with the next CRM release.

- Leads who cancelled their first call kept the stage "Call 1 booked" with no call time and were on no to-do list. Today now lists them until someone sends a new time or marks them not interested.
- Today also shows the calls still to come, and follow-ups can be closed or moved from the card.
- Fixed on the way: a lead marked Lost who booked again stayed Lost, so nobody was asked if they showed up.
- Needs the `crm-leads` function from the same change; before it is live the two new groups stay empty. No migration.
- Tests: `runTodayGroups` in `docs/syncview-design/tests/crm-leads-browser.js`, two checks in `test/crm-leads.js`.
