# The client timeline and the lead paths (`/crm`)

Two pictures on top of the Leads page: every client over time, and how far every lead got. Read only.
Shown to whoever the switch **`leads_hub_v1`** names (`{ "staff": [ids] }` or `{ "all": true }`, a row in
`syncview_runtime_flags`). For everybody else Leads is exactly as before, at `/leads`.

| Address | What it is | Inside |
|---|---|---|
| `/crm` | Clients: one bar per client, with clients, money and videos on top | `?v=clients#leads` |
| `/crm/client/<key>` | One client: managers, payments, videos, Instagram | `?v=client:<key>` |
| `/crm/leads` | Lead paths: one line per lead | `?v=paths` |
| `/crm/list` | The list of leads as it always was (the Visual and List switch above the numbers) | `?v=pipeline` |
| `/crm/today`, `/crm/ads`, `/crm/report`, `/crm/automations`, `/crm/person/<id>` | The same pages as under `/leads` | `?v=today` and so on |

Back is always at the left of the menu, on a client's, a person's and an automation's page; it never moves the menu.

`/leads` addresses keep working: `/leads` opens the lead paths, `/leads?v=today` opens Today.

**Moving around.** Scroll goes up and down the clients. Ctrl (Cmd) and scroll, or a pinch, zooms where the pointer is.
Shift and scroll, or a drag, goes through time. With the keyboard: up and down pick a client, Enter opens them,
left and right go through time, + and - zoom. On a phone a tap shows what a mouse would show by pointing.

**Money.** A click on a month (or anywhere above it) lists who paid in it, most first, and what could not be matched to a client
(`unplaced_by_month` in the answer). Beside every current client is the day of their last payment; one more than 45 days old, or no
payment on record, stands out. "No record" is not "never paid": bank transfers and older tools are not seen.

**An account manager.** Picking one makes the numbers and the chart those of the clients they have now, over those clients' whole time
with us, also before that manager took over.

## What is where

| Piece | File |
|---|---|
| The pictures (canvas) | `src/index/329-crm-hub.js.part` |
| Menu, addresses, reading the data | `src/index/328-crm-leads.js.part` (`_crmHub`, `_crmLoadHub`), `src/index/003-sv-route.html.part` |
| The answer (`crm-leads`, action `hub`) | `supabase/functions/crm-leads/index.ts`, joined in `supabase/functions/_shared/crm-hub-core.mjs` |
| Kept facts | table `crm_hub_facts`, `supabase/migrations/20261225180000_crm_hub_facts.sql` |
| Payments from Stripe and Commas | `supabase/functions/_shared/crm-payments-core.mjs`, `readPayments` in `crm-leads` |
| Tests | `test/crm-hub.js`, `test/crm-payments.js`, `docs/syncview-design/tests/crm-hub-browser.js` |

## Where the numbers come from

Live, on every read: the client list, account managers, posted cards, weekly Instagram followers, leads and their history.

Kept in `crm_hub_facts` (server only, no browser role can read it): what SyncView never recorded, such as when an old client
started and left, handovers, and when a lead first came in. Payments are kept there too, one row each, and grow by themselves (below).
The page says "No record" after it.

**Payments.** Nothing runs on a timer. When the page is opened and the payments are more than six hours old, `crm-leads` answers with
what it has, then reads Stripe and Commas in the background (`_shared/crm-payments-core.mjs`) and saves new or changed rows; the page asks
again 20 seconds later. A read that fails is tried again after half an hour. It only ever reads from both. It needs two function secrets: `STRIPE_READ_KEY` (a restricted key: Charges, Customers and
Invoices, read only) and `COMMAS_API_KEY`. Each works without the other: `stripe_to` and `commas_to` in `meta / hub`
say up to which day each was read, and the page names the one that is behind ("without Stripe since 25 Dec"). Take a key away to stop that one. A new payment goes to the client that payer
paid for before, else by their email in Leads, else by name; one nobody can place counts in the month without a client. To place it, set
`client` in its row: a kept client or package is never overwritten. Bank transfers are not seen; add them as a row (`source` says so).

- "Today" is the day where the team is (`HOUSE_TIME_ZONE`), not in UTC: from 6 in the evening UTC is already in tomorrow.
- The same goes for everything with a time: a payment, booking or signature in the evening counts on that evening (`dayOf`), not on the next day in UTC.
- A lost lead, and one that went quiet, stays at the furthest step it reached. Booked and then cancelled is "Booked a call", as in the Report.
- Posted cards without a video (`video_status` N/A: carousels, thumbnails) are not counted as videos.
- `first_video` on a kept client is the day their first video was finished in the old task tool, for clients from before SyncView kept videos. The page says "First video finished".
- Before August 2026 only Stripe was read, so the money says "Stripe only"; the first month says from which day.
- A last payment through a place that is behind is not called late: it is measured up to the day that place was read.
- The number of clients on an earlier day says "around": most old start and leaving days are estimates, and a past client with no leaving day is not counted.
- A leaving day that is a guess is never before the last payment or posted video. A known one stays, whatever came after.
- A won lead nobody linked to a client goes to the client with exactly the same name, if there is only one.
- Someone in Leads twice, once as a client, counts once, as in the list, unless they have a call coming up. What happened moves to the client's entry.
- On a client's page "Since Sep 2025" under the total means: they were here before payments were recorded, so the total is not all of it.
- A date that was estimated is marked (`start_known`, `end_known`): the bar fades out, or the words say "around".
- A client added in SyncView appears by itself; one that is switched off ends on the day its row changed.
- More than 20 posted cards on one day is an old batch typed in at once: they count as videos without a date.

## Who

The function asks twice, because the answer carries what clients paid: first the Leads key check (an admin key, or a person granted
Leads), then the switch, by the signed-in name. With a shared admin key that name is what the browser says it is, as everywhere in
Leads; only a personal staff pass proves it. So the switch decides who is shown the page, and the admin key is what keeps others out.

## Links from one page to the next (26 Dec 2026)

- A client's own page has "Open their page" (the lead they were, `leads[].client`) and "Open their calendar" (`clients[].slug`), each only when there is one.
- A lead's story also holds the call still to come ("Call with Kasper"), while their stage is `call1_booked`.
- The sources have one name everywhere: `GROUPS` in `crm-hub-core.mjs` and `CRM_SOURCE_NAMES` in fragment 328 say the same words. Change both.
