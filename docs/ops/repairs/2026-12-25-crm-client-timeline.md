# Leads opens at /crm with a client timeline and lead paths, for the people one switch names

- **Why:** the owner wanted to see clients and leads instead of reading lists: who is with us and since when, money, videos, and how far each lead got.
- New at `/crm`, behind the switch `leads_hub_v1` (the owner first): Clients (a timeline to zoom and open), Leads (one line per
  lead, a click opens their story), then Today, Ads, Report and Automations as they were. The old list is one click away.
- Everyone without the switch keeps `/leads` exactly as before, and old `/leads` links open the matching view for those who have it.
- What SyncView never recorded (older start and leaving dates, payments, handovers) sits in a new server-only table, `crm_hub_facts`.
- **Known and left:** payments are a copy up to 25 Dec 2026 and do not grow by themselves; many older dates are estimates, marked as such.
- Guards: `test/crm-hub.js`, `docs/syncview-design/tests/crm-hub-browser.js`. Undo: take the person off the switch (at once), or revert the merge.
