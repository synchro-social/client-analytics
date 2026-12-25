# Leads opens at /crm with a client timeline and lead paths, for the people one switch names

- **Why:** the owner wanted to see clients and leads instead of reading lists: who is with us and since when, money, videos, and how far each lead got.
- New at `/crm`, behind the switch `leads_hub_v1` (the owner first): Clients (a timeline to zoom and open), Leads (one line per
  lead, a click opens their story), then Today, Ads, Report and Automations as they were. The old list is one click away.
- Everyone without the switch keeps `/leads` exactly as before, and old `/leads` links open the matching view for those who have it.
- What SyncView never recorded (older start and leaving dates, payments, handovers) sits in a new server-only table, `crm_hub_facts`.
- Payments grow by themselves: opening the page reads Stripe and Commas in the background when the kept ones are over six hours old. No timer. It
  needs the function secrets `STRIPE_READ_KEY` (read only) and `COMMAS_API_KEY`; either works without the other, and the page says from which day the missing one is missing.
- **Known and left:** many older dates are estimates, marked as such; bank transfers are added by hand.
- Guards: `test/crm-hub.js`, `test/crm-payments.js`, `docs/syncview-design/tests/crm-hub-browser.js`. Undo: take the person off the switch (at once), or revert the merge.
