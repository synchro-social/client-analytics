# CRM clients: who paid in a month, last paid, a manager's own numbers, and one start date everywhere

26 December 2026. The owner said yes to the three ideas of the clients walk and to the start dates.

- **Who paid.** On `/crm`, with money chosen, a click on a month lists who paid, most first, and what could not be matched to a client.
- **Last paid.** Every current client has the day of their last payment; older than 45 days, or none on record, stands out.
- **A manager's numbers.** Picking an account manager makes the three numbers and the chart those of the clients they have now.
- **Kasper's Clients tab** showed the signed date, or the day a client was typed into SyncView. 14 current clients were more than two
  months off. It now shows the start the timeline shows, and counts months to the real leaving day for past clients (before: to the last
  edit of their row). Nothing stored was changed; undo is in `docs/features/CRM_LEADS.md`, "Money fields and the Clients tab".
- Found on the way: "No payment records before ..." ran into the first bar at some widths. It is now left out where it does not fit.

Checks: `test/crm-hub.js`, `test/crm-clients.js`, `crm-hub-browser.js`, `crm-leads-browser.js`.
