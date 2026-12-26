# Leads (CRM)

The Leads page is where we keep everyone we might sell to, where each person is
in the conversation, and what happens next. It lives at **`/leads`** and is
linked from **Kasper > More > Pipeline & Admin > Leads**. Admin only today.

Step 1 was the model, the Pipeline and the person panel. Step 2 adds the
sequence engine (data only), four draft sequences, and the Today, Sequences
and Systems tabs. **Nothing in Leads sends a message.** Sending is a later
n8n step that asks the `due` action what it may send and records each result
with `log_send`.

## What is where

| Piece | File |
|---|---|
| Tables | `supabase/migrations/20261026120000_crm_leads.sql`; n8n wording: `supabase/migrations/20261027210000_crm_n8n_sequences.sql` |
| Edge Function | `supabase/functions/crm-leads/index.ts` |
| Shared rules (access, normalisers, validation, events, import) | `supabase/functions/_shared/crm-leads-core.mjs` |
| Sequence rules (timing, quiet hours, stop rules, step edits, send log) | `supabase/functions/_shared/crm-sequences-core.mjs` |
| The n8n automations list (Systems tab) | `supabase/functions/_shared/crm-automations.mjs` |
| Page | `src/index/328-crm-leads.js.part` (route `leads`, `092` navTo, stub `leads.html`) |
| Import | `scripts/crm-import.js` (run by a person, never by CI) |
| Tests | `test/crm-leads.js`, `test/crm-sequences.js`, `docs/syncview-design/tests/crm-leads-browser.js` (real browser, fully mocked), plus the Kasper nav keys in `test/kasper-priority-more-nav.js` and `test/hiring-process-ui.js` |

## The model

- **`crm_people`**: one row per person. Display name, email, phone, Instagram
  handle, lead type (`dream100`, `ad_lead`, `past_call`, `email`), niche,
  source (the import batch), stage, owner, next step and its due date, lost
  reason (`price`, `trust`, `timing`, `budget`, `no_show`), tags and
  `state_version`. Email, phone and handle are each unique **after
  normalising** (lower-case trimmed email, digits-only phone of 7 or more,
  handle without `@` or `[bracketed tags]`), through generated columns, so the
  database itself refuses a duplicate.
- **Stages**, in order: to contact, contacted, replied, call 1 booked, no-show,
  call 1 done, call 2 done, nurture, won, lost.
- **`crm_events`**: the timeline. Append-only: the service role may only insert
  and read, and a trigger refuses update and delete for every role. Each row
  has a kind (`stage_changed`, `owner_changed`, `next_step_set`, `note`,
  `lost_reason_set`, `tags_changed`, `imported`, and for later `message_sent`,
  `reply`, `call`), a channel, the actor, optional sequence and step ids, and
  a `detail` JSON.
- **`crm_sources`**: where a batch of people came from (name, kind, link).
  The Pipeline's "Batch" filter is this.
- People also have `timezone` (IANA name; blank means America/New_York),
  `call_at` (when call 1 is booked for) and `opted_out_at`.
- **`crm_sequences`, `crm_sequence_steps`, `crm_enrolments`**: the follow-up
  sequences (below).

**Access.** The tables hold contact details. RLS is on and every privilege is
revoked from `public`, `anon`, `authenticated` and `service_role`; then the
service role gets back exactly what it needs. The browser never reads them;
only the `crm-leads` function (and the import script, with the service role
key) does.

## The function

`POST /functions/v1/crm-leads`, staff role key in `X-Syncview-Key`:

| action | body | answer |
|---|---|---|
| `list` | `{ filters: { lead_type, niche, owner, source_id, stage, due_this_week } }` | `{ people, sources, truncated }`, up to 500 cards, no email or phone |
| `get` | `{ id }` | `{ person, source, events }`, events newest first |
| `update` | `{ id, expected_version, patch, note? }` | `{ person }`, or `409 { error: "conflict", current }` |
| `note` | `{ id, note }` | `{ person }` |

`patch` may set `stage`, `owner`, `next_step`, `next_step_due`, `lost_reason`
and `tags`, nothing else. Unknown filter values are dropped (the list just has
fewer filters); a bad patch is refused with a code. A change goes through the
database function `crm_apply_change`, which does the compare-and-swap on
`state_version` and writes the `crm_events` rows in the **same transaction**,
so a change without its timeline row cannot happen. A save that changes
nothing writes nothing.

On the page, a refused write is recorded with `_writeUiRecordFailure('leads', ...)`
(the write-refusal log) and the person is told what happened. A lost race shows
the newer copy and asks them to make their change again if it still applies.

## Who can use it, and adding one person

The `leads` capability is `role === 'admin'` in `_syncviewStaffCan` (page) and
`LEADS_ROLES = ['admin']` in `crm-leads-core.mjs` (function).

To let **one** non-admin staff member in, add one line in each of two places,
in the same PR:

1. `supabase/functions/_shared/crm-leads-core.mjs`: `LEADS_MEMBER_GRANTS`, add
   `{ role: 'smm', actor: '<their display name as SyncView shows it>' }`.
2. `src/index/328-crm-leads.js.part`: `CRM_LEADS_MEMBER_GRANTS`, add the same
   display name (this only makes the page open for them; the Kasper link is
   already admin-only, so they use `/leads` directly).

The function redeploys by itself on merge. Plainly: staff keys are per role,
not per person, and the actor header is attribution the browser sends. So this
grant keeps Leads out of everyone else's way but cannot stop another member of
the same role who forges the header. It is a grant inside an already-trusted
role. Real per-person isolation needs per-person keys (a key per staff member
checked by `staff-role-auth.ts`), which SyncView does not have yet. To open
Leads to a whole role instead, add the role to `LEADS_ROLES` and the
`_syncviewStaffCan('leads')` line.

## Importing people

```
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
node scripts/crm-import.js --source="<batch name>" --lead-type=dream100 [--tag=bench] [--apply] export.csv
```

- Dry run unless `--apply`; prints counts only, never a name or contact.
- Dedupes on email, then phone, then handle, against the stored people and
  within the files.
- Cuts `[NEAR-MISS: ...]` (and any other bracketed tag) out of handles and tags
  the person `near-miss`; a `bench` column saying yes, or `--tag=bench`, adds
  `bench`; a row whose `excluded` / `exclude` / `status` column says yes or
  `excluded` is skipped; a row with no email, phone or handle is skipped.
- An existing person only has blanks filled and tags added: stage, owner and
  next step are never touched. Each new or changed person gets one `imported`
  timeline row. The batch name becomes a `crm_sources` row.

## Sequences (step 2)

**Model.**

- `crm_sequences`: `key`, name, description, `stay_stages` (the stages a person
  must still be in; a move anywhere else stops their enrolment) and `active`
  (**off** by default).
- `crm_sequence_steps`: `step_key`, position, `day_offset`, `hour_offset`,
  `send_hour` (an hour in the lead's own time, or blank for "N hours after
  they joined"), channel (`sms` or `email`), `audience` (`all`, or a lost-reason
  variant: `lost_price`, `lost_trust`, `lost_other`), subject (email), template,
  `version`, `is_current`, and `approval_state` (`draft` or `approved`) with
  `approved_by` / `approved_at`. Texts are capped at 300 characters by the
  table itself.
- **Editing a step** (`crm_step_new_version`) marks the current row not current
  and inserts version + 1 as a **draft**, so every edit needs approving again.
  Enrolments record what they sent by `step_key` (`sent_step_keys`), so a step
  already sent stays sent and only unsent steps pick up the new wording.
- `crm_enrolments`: one active row per person per sequence, `paused`,
  `sent_step_keys`, `skipped_step_keys`, `stop_reason`. Enrol, pause, resume,
  skip, stop, complete and every send result go through `crm_enrol` /
  `crm_enrolment_apply`, which write the `crm_events` row in the same
  transaction (`enrolled`, `enrolment_paused`, `enrolment_resumed`,
  `step_skipped`, `enrolment_stopped`, `enrolment_completed`, `message_sent`,
  `send_failed`, `send_skipped`).

**Placeholders.** `{first_name}` (first word of the name, without "Dr") and
`{niche}` are filled from the person. `{rebook_link}`, `{call2_link}`,
`{case_study_link}`, `{testimonials_link}` and `{useful_link}` are left in place
and listed in `needs` for the sender to fill. An edit with any other
`{placeholder}` is refused.

**The `due` rules** (`evaluateEnrolment`, tested in `test/crm-sequences.js`),
for each active enrolment, in this order:

1. **Stop** if the person opted out (`opted_out_at`, or an `opted_out` event),
   replied (`reply` event) or booked (`booked` event) after enrolling, or their
   stage is no longer one of the sequence's `stay_stages`.
2. **Complete** when every step for them (their lost-reason variant only) is
   sent or skipped.
3. Otherwise the next step in position order, one at a time (a backlog never
   sends a burst):
   - **wait** until it is due;
   - **hold** if the enrolment is paused, the sequence is **off**, the step is
     **not approved**, the person has no phone (text) or email (email), the
     rendered text is over 300 characters, or, for a text, it is outside
     **08:00 to 18:00 in the lead's time zone**;
   - else **send**: channel, to, subject, rendered body, `needs`.

`due` is a dry run unless the body says `dry_run: false`; only then does it
write the stops and completions it found. It never sends. `log_send
{ enrolment_id, step_id, result: sent|failed|skipped, provider_id?, error? }`
records the result as an event (and marks the step sent on `sent`), even if the
enrolment stopped in between, so nothing a sender did goes unlogged.

**Who may call what.** `due`, `log_send` and `ingest` take only the server key: header
`X-Crm-Sender-Key` equal to the `CRM_SENDER_KEY` secret (24 characters or
more; unset means off), or `Authorization: Bearer <service role key>`. They
refuse a staff key, and the page never calls them. Every other action takes
the staff key with Leads access; `step_approve` takes the **admin** role only.

**The four seeded sequences** (all OFF, every step a DRAFT for Kasper):

| Sequence | Stays while | Steps |
|---|---|---|
| No-show on call 1 | `no_show` | text right away with the rebook link, text next morning 09:00, email day 2, text day 4, email day 7 "Rebook or close your file?" |
| Did call 1, no call 2 | `call1_done` | text 2 hours later with the call-2 link, email day 2 (case study from their field), text day 4, email day 7 (something useful for their account), text day 10, email day 14 |
| Did call 2, did not sign | `call2_done`, `lost` | six touches over 14 days: text day 0, email day 2 by lost reason (price: case study; trust: testimonials; other: an example), text day 5, email day 8, text day 11, email day 14 "What would need to change?" |
| Nurture | `nurture`, `lost` | one useful email a week for six weeks |

The copy is in Kasper's voice (plain, short, warm, first person, signed
"Kasper"), written for doctors who sell a course, a program or a membership,
and claims no results or numbers. The test checks each text is under 300
characters, each email signs off Kasper, and only known placeholders appear.

## The tabs

- **Today**: next steps due today or overdue, grouped by owner; calls that
  started more than 90 minutes ago while the person is still "Call 1 booked", each with
  **Showed** (stage to Call 1 done) and **No-show** (stage to No-show, and the
  person is **enrolled** in the No-show sequence; enrolment only, it sends
  nothing while the sequence is off or its steps are drafts); and the
  automatic sends due in the next 24 hours with their state (ready, scheduled,
  or held and why).
- **Sequences**: one card per sequence: on/off switch, people in it now,
  approved count, and each step (when, channel, lost-reason variant, subject
  and text, Draft/Approved). **Edit** opens the step in place (Escape keeps
  what you typed; Cancel throws it away) and saves a new draft; **Approve** is
  shown to admins.
- **Systems**: read-only map of every automation: the sequences (generated
  from the data) and the n8n automations in
  `supabase/functions/_shared/crm-automations.mjs`. For each: trigger, who gets
  it, channel, who it comes from, timing, and whether it is logged in the
  Leads timeline yet (n8n ones are not, until they call `ingest` or `log_send`). **To
  change that list, edit that one file**; describe senders by role only (no
  phone numbers, addresses or ids: the repo is public).
- The **person panel** also lists their sequences (pause/resume, skip the next
  step, stop) and can add them to one.

A staff sign-out or a change of staff member clears everything Leads holds in
memory (people, notes, drafts, sequences) and ignores any read still in
flight (`_crmPurgeSensitiveState`, `_crmOnIdentity`, called from
`100-onboarding-staff-controls`).

**Unsaved words stay (23 Dec 2026).** A note being typed and the fields being
changed under Edit are kept in the shared draft store (`131-core-html`), under
the signed-in member's id, until they are saved or discarded. After a refresh
the panel opens with them, says they are not saved yet, and names any field
somebody else changed since.

**What the lists hold back (23 Dec 2026).** Only from view, nothing is changed:
test entries (`is_test` from the server: tagged `test`, or an address at our
own domain), behind "Show N test entries"; and the second entry of somebody who
is already a client, matched on the full name, unless it has a call still to
come. The client's row says how many entries there are, and its panel links the
other so the two can be merged.

## Ingest: n8n logs lead activity


`match_only: true` logs the event only when the person is already in the CRM and otherwise returns `{ ok: true, matched: false }` without creating anyone. Use it where a message can come from anyone, such as inbound texts.
`ingest` is a server-key action (same key rules as `due`) that n8n calls once
per fact: a form, a booking, a cancel, a send, a reply. No migration was
needed: each event maps onto a `crm_events` kind the table already allows,
and the n8n event name is kept in `detail.event`.

Request (POST `/functions/v1/crm-leads`, header
`Authorization: Bearer <service role key>` or `X-Crm-Sender-Key`):

```json
{
  "action": "ingest",
  "event": "booked",
  "idempotency_key": "iclosed:booking:<booking id>:booked",
  "occurred_at": "2026-11-01T14:03:00Z",
  "call_at": "2026-11-03T16:00:00Z",
  "person": { "name": "First Last", "email": "a@example.com", "phone": "+1 555 010 0000", "instagram": "@handle", "timezone": "America/Chicago" },
  "source": { "name": "doctors-ad", "kind": "ad" },
  "channel": "call",
  "actor": "n8n:Booking Handler",
  "detail": { "utm_source": "facebook", "utm_campaign": "c1", "provider_id": "abc" }
}
```

- `event`, `idempotency_key` (1-200 chars) and at least one of email, phone
  or instagram are required. `call_at` is required for `booked` and
  `rescheduled`. `source.kind` is one of `csv_import`, `quiz`, `ad`,
  `referral`, `manual`, `other` (anything else becomes `other`). `channel`
  overrides the default below. `actor` defaults to `n8n`.
- `detail` is flat: strings (cut to 300), numbers, booleans; at most 30 keys.
  Keys like `body`, `text`, `html`, `message`, `content`, `transcript` and
  anything token-, secret-, password- or key-shaped are dropped. **Never send
  message bodies**: send a provider id or template name instead.
- `occurred_at` is stored in `detail.occurred_at` (the row's own time is when
  it was logged).

| event | kind written | default channel | person change |
|---|---|---|---|
| `form_capture`, `form_submit` | `imported` | system | none |
| `booked` | `booked` | call | stage to Call 1 booked if it was To contact, Contacted, Replied or No-show; sets `call_at` |
| `cancelled` | `call` | call | clears `call_at` (old slot kept in detail); stage unchanged |
| `rescheduled` | `call` | call | sets `call_at` |
| `no_show_marked` | `call` | call | none (staff mark the outcome in Today) |
| `sms_sent`, `recovery_sms_sent` | `message_sent` | sms | none |
| `email_sent`, `recovery_email_sent`, `confirmation_sent`, `nurture_sent` | `message_sent` | email | none |
| `sms_reply` | `reply` | sms | stage to Replied if To contact or Contacted; **stops every active sequence** (reason `replied`) |

A `booked` row also stops sequences at the next `due` run (the stop rule
reads `booked` and `reply` rows). Every stage or `call_at` change also writes
its `stage_changed` / `call_at_set` row.

The person is found by normalised email (including other spellings kept in `external_ids.alt_emails`), then phone, then handle. When a booking matches by phone or handle but brings an email nobody holds, that email is kept as an alternate so a later email-only fact (a nurture send) lands on the same person instead of creating a duplicate; Merge keeps the dropped person's email the same way (max five). A new one
is created as `ad_lead` at To contact with a `created` row; an existing one
only has blanks filled (name, email, phone, handle, timezone, source), never
with a value another person holds. The source is created if missing.

**Dedupe.** The key is stored in `detail.idempotency_key`. The key check runs
after reading the person's version and the row is written by
`crm_apply_change` on that version, so a parallel retry loses the
compare-and-swap, re-reads and answers `{ ok: true, duplicate: true }`. Use a
key that is stable per real fact (provider id + event).

**Test leads.** `sidney.laruel+anything@gmail.com` or `detail.utm_source`
`test` are accepted and tagged `test` (person tag and `detail.test`).

Answer: `{ ok, person_id, created, stage, stopped_enrolments, test }`, or
`{ ok, duplicate: true, person_id }`. Errors: 400 `bad_event`,
`bad_idempotency_key`, `no_contact`, `bad_occurred_at`, `bad_call_at`,
`call_at_required`, `bad_channel`; 401 without the server key; 409 after four
lost races. The function logs counts and the event name only, never contact
details.

Once a workflow calls `ingest`, mark its row `logged: true` in
`crm-automations.mjs` (Systems tab).

## Plugging in the sender later (n8n, not built)

1. Set the `CRM_SENDER_KEY` secret (Edge Function secrets).
2. Every few minutes: POST `{ action: "due", dry_run: false }` with the key;
   for each `send` row fill the `needs` links, send by `channel` (email from
   hello@ signed Kasper, texts from the toll-free number), then POST
   `log_send` with the result.
3. Switch a sequence on in the Sequences tab only once its steps are approved.
4. Mark the matching row in `crm-automations.mjs` `logged: true` once an n8n
   automation calls `log_send`.

## Applying the migration (Lighthouse)

The migration starts with an `ef-auto-deploy-applied-when` line, so the merge
lane holds `crm-leads` until the tables exist, then deploys it by itself.

1. Apply `supabase/migrations/20261026120000_crm_leads.sql` in the Supabase SQL
   editor and read back: `select to_regclass('public.crm_people'),
   to_regclass('public.crm_events'), to_regclass('public.crm_enrolments');`
   (three names, none null).
2. If the merge's lane run held `crm-leads`, run
   [the merge lane](https://github.com/sidney-afk/client-analytics/actions/workflows/deploy-edge-functions-on-merge.yml)
   by hand: `commit_sha` = the merge commit, `migrations_applied` = ticked.
3. Check: `/leads` as an admin shows an empty Pipeline that says how to import,
   and the Sequences tab shows the four sequences, all Off, every step Draft.

Rollback: the drop statements are at the top of the migration file; nothing
else depends on these tables.

## Gmail: who Kasper has emailed

`crm-gmail` (Edge Function, server key only) reads the sent mail of the one
sales mailbox (a constant in the function: domain-wide delegation would let the service account act as anyone in the Workspace, so the function only ever acts as that one address), with the `gmail.metadata` scope (headers only: Google refuses message bodies with it).
It returns To and Cc addresses only, never a subject or body, and skips our
own domain. It uses the existing Google service account through Workspace
domain-wide delegation, so nobody signs in: a Workspace admin approves the
service account's client id once (Admin console, Security, API controls,
Domain-wide delegation, scope `https://www.googleapis.com/auth/gmail.metadata`).
Until then `probe` answers `unauthorized_client` with the client id to approve.

- `probe` checks access.
- `sent_recipients { after?: "YYYY/MM/DD", max_messages? }` lists each address
  with how many emails, first and last date.
- `contact_digest { emails: [up to 40], per?: 1-3 }` returns, for each address,
  its latest few emails: date, whether we sent it, subject and Gmail's short
  snippet (never a full body). It uses `gmail.readonly`, which Kasper added to
  the same delegation on 1 Nov 2026, so leads can be told apart from podcast
  hosts, friends and vendors by what was said.

The list is reviewed (clients, staff and vendors left out) before anyone is
imported with `scripts/crm-import.js --lead-type=email`.


## n8n automations as sequences (27 Oct 2026)

Every n8n automation that messages a lead shows in the Leads side menu as its
own read-only sequence, with each email and text word for word. The wording
lives in `crm_n8n_sequences` (one row per automation, `messages` as a list of
label, channel, when, sender, subject, text, live), not in this repo, because
it names clients and results. It is a snapshot read from n8n: when an n8n
message changes, refresh its row. `crm-leads` `sequences` returns the rows as
`n8n`; a missing table gives an empty list. The person timeline links each
automatic send (`message_sent` from an `n8n:` actor) to the sequence it came
from, matched by workflow name and calendar.

**How the copy stays current (26 Dec 2026).** The page asks `crm-leads` for
`n8n_changes` after the wording is on screen. The function reads (GET only, Edge
secret `N8N_API_KEY`, kept 10 minutes) when each workflow was last changed and
compares it with the row's `synced_at`; `_shared/crm-n8n-core.mjs` says which
workflow each row's key comes from. Changed ones are marked on the page. It says
only that something changed, not that the wording did. To refresh: read the
workflow in n8n, update `messages`, and set a new `synced_at` on the row. A row
with a new kind of key needs its workflow added to `N8N_WORKFLOWS`, else the page
says it could not check it.

## Search, Report and merging (27 Oct 2026)

- **Search** sits at the top of the side menu (the site's search pill). Every
  word has to appear in the name, email, phone, handle, niche or source; typing
  on another tab opens the Pipeline.
- **Report** (side menu) is one row per source: people, booked a call, showed
  up, signed. Booked and showed count anyone whose timeline or current stage
  ever reached that point (`crm-leads` action `report`).
  **Dates (26 Dec 2026):** This month, Last 3 months (this month and the two
  before) and All time. A period holds the people who *came in* then, and how far
  they have got by now. The day comes from `crm_hub_facts` when we worked it out
  there, else from the day we stored them. People whose day is not known are only
  in All time, and the page says how many. Rules: `_shared/crm-report-core.mjs`.
- **Merging**: email, phone and handle are unique already, so a duplicate is
  two people with the same full name (`duplicates`). The Report lists them and
  the person panel shows "Also in Leads as"; Merge asks once, then
  `crm_merge_people` moves the other person's timeline, enrolments, contact
  details and tags onto the kept one and deletes the duplicate, with one
  `merged` timeline row.
- **Referral** is a lead type, for clients and past clients who came by word
  of mouth. `external_ids` keeps the HubSpot contact and deal ids for the later
  HubSpot takeover; `deal_value` is what the deal is worth.

## Round 4 (28 Oct 2026)

- What the Report's columns mean: "Started a form" is anyone who started our form or came in from an ad, finished or not. "Booked" and "Showed up" also count everyone who signed, because many older calls were never recorded. Someone in Leads twice, once as a client, counts once (`clientTwins`), so the total is the same as in Leads.
- People tagged `not-a-lead` (staff, test and made-up rows) are left out of the Pipeline, Today, Report and the duplicate check. They stay in the table with their history.
- "Nurture" is now called "Gone quiet". Stage names and lead types explain themselves on hover.
- A lead with no typed next step shows a greyed suggestion from its stage.
- Sequences are grouped: After the ad form (Doctors, Educators, Other calls), After they book (Booked, Before the call), After the call, After they sign. The last two hold the post-call next steps, the agreement and first invoice, and the onboarding email, read from n8n.
- The side menu leaves room for the page bottom, so the Leads title and search never get pushed up at the end of the page.

## Round 5 (28 Oct 2026): home page and one table

- Leads opens on a home page: the search bar and four tiles (Today, Leads, Report, Automations), each with its key number.
- Every other page is full width with a top bar: back to Leads home, the four parts, and search. The side menu only shows on Automations, with its folders closed until opened.
- "Pipeline" is now "Leads" and "Sequences" is now "Automations" on screen. Internal keys (`pipeline`, `sequences`) are unchanged.
- The Leads list is one table: Name, Stage, Where they came from, Niche, Next step, Due. It splits into Cold leads (Dream 100) and Warm leads (everyone else), and each section folds. Stage, Where they came from, Niche and Due filter when you click their title; Name sorts. Rows alternate a faint background, with faint column lines.
- Search opens its own results panel (stage, source, niche, contact, next step). A result opens the person.
- Drag and drop between stages is gone with the stage sections; change a stage in the person panel.

## Ads tab

**Results per ad (26 Dec 2026)** sit on top: leads, booked, showed up and signed
for each ad, worked out in the page from the same rows as the list below, tests
left out. The same ad written with a bar or a dash is one line; people whose ad is
not known are the last line.

`/leads` > **Ads** is the ad leads view: name, email, ad (`utm_content`),
calendar, the day they came in, status (form only, booked, rescheduled,
cancelled, no-show, call done, signed) and the call time. Clicking a name shows
the answers and an Instagram link. Tests are hidden behind a button.

- **The data lives in Supabase.** Each time the tab opens, the `crm-leads`
  action `ads` first brings in every iClosed strategy call (or status change)
  not stored yet: it reads iClosed (`GET /v1/eventCalls`, read only, Edge
  secret `ICLOSED_API`) and writes each one through the same idempotent
  `ingest` n8n uses, as a `form_submit` event (no stage change) with key
  `iclosed-<id>-<status>`. The first open is the backfill. Then the tab is read
  from `crm_people` (lead type `ad_lead`, plus anyone with such an event) and
  their latest iClosed event (ad, calendar, status, call time, answers as
  `q1..q8` / `a1..a8`).
- Rules: `supabase/functions/_shared/ads-leads-core.mjs`; tests:
  `test/ads-leads.js` and the Ads checks in `crm-leads-browser.js`.
- iClosed keeps utm values per contact, not per booking, so the ad shown is
  the contact's newest `utm_content`.

**What the Ads page claims (26 Dec 2026).** `{{ad.name}}` is Facebook's placeholder: it is only filled in when Facebook shows a paid ad, so an old copied
link brings the placeholder itself. It is never used as a name or campaign and never replaces a real one; the row says "Ad name missing" (`ad_missing`).
`link_in_bio` is our Instagram profile link, not an ad. iClosed only knows that a call's time passed, so "Call done" and "No-show" come from what was marked
in Leads, and a passed call nobody marked is "Not marked yet" (`settledStatus`). Someone who booked twice shows their newest booking. Calls from the old records
have a day and no hour (`call_at` is then `YYYY-MM-DD`). Test people are left out of the Report and "Same person twice?" too (`isTestPerson`).

## Money fields and the Clients tab (HubSpot exit, steps 1 and 2; Dec 2026)

Behind the runtime flag `leads_clients_v1` (row in `syncview_runtime_flags`,
`{ "staff": [...] }` or `{ "all": true }`, read with the same helper as the other
staff switches, `svLeadsClientsOn` in `188-review-stage-switch`). Missing or
unreadable: Leads exactly as before. Flag on: a Clients tile and tab, and a Deal
block in the person panel.

- **Migration** `supabase/migrations/20261207010000_crm_money_and_clients.sql`
  (Lighthouse applies it; the deploy lane holds `crm-leads` until it is in). New
  `crm_people` columns: `client_slug` (which `public.clients` row this person
  became; one person per client), `contract_signed_at`, `first_paid_at`,
  `onboarding_sent_at`, `funnel` (`ai` or `normal`). `deal_value` and
  `external_ids` (HubSpot contact and deal ids) already existed.
  `crm_apply_change` takes patch keys for all of them and the timeline gets one
  new row kind, `deal_set`. Rollback lines are at the top of the file.
- **`update`** accepts `contract_signed_at`, `first_paid_at`, `onboarding_sent_at`
  (a date or date-time, or empty), `funnel` (`ai`, `normal` or empty),
  `deal_value` (a number from 0, or empty) and `client_slug` (must be a real
  client in `public.clients`, not already linked to someone else, or empty). Each
  change writes one `deal_set` row naming only what moved.
- **`ingest`** (server key) accepts `contract_signed`, `invoice_paid` and
  `onboarding_sent`. Each sets its date (`contract_signed_at`, `first_paid_at`,
  `onboarding_sent_at`) from `occurred_at` (else now) only if it is blank, and
  writes one `deal_set` row with the key, so a retry is a no-op. n8n does not call
  these yet.
- **`clients`** (staff, Leads access) reads `public.clients` with kind `client`
  (test and internal rows are left out, the way the production lists do), splits
  them into `current` (active) and `past`, and returns per client: slug, name,
  status, signed date (the linked lead's contract date, else the day the client
  was added, marked "added"), deal value, where the lead came from, the SMM (from
  the roster managers table, the same source `roster-read` serves), whole months
  with us (to now for current, to the last update for past), and the linked lead.
  Since 26 Dec 2026 the page shows `started_at` instead of the signed date, and the months
  count from it: the same start (and leaving day) as the client timeline at `/crm`, from
  `clientSpans` in `crm-hub-core.mjs`, marked "around" when the day is not exact and "added"
  when nothing better is on record. No stored date was changed: `signed_at` and `signed_kind`
  are still in the answer as they were, so putting the old dates back is taking `spans` out
  of the `buildClients` call.
  It also returns `unlinked_won`: won leads with no client, for linking by hand.
- **Page**: the Clients tab has the Leads table look with two folding sections;
  a column title sorts; a row opens the linked lead, or offers "Link to a lead"
  (a search over `unlinked_won`, which saves `client_slug` through `update`). The
  Deal block shows and edits the money fields and links to the client's page.
- **Import** `scripts/crm-hubspot-import.js` (run by a person, never CI; dry run
  unless `--apply`; counts only): reads a JSON export of HubSpot contacts and
  deals, matches people by stored HubSpot id, normalised email, then phone, stores
  the HubSpot ids in `external_ids`, fills blanks only, sets won for a deal at the
  stage labelled Closed Won (stage ids are renamed in places, so labels come from
  the export), creates missing people (referral, or ad lead with ad source data)
  with one `imported` row, and links won people to clients only on an exact,
  unique email or name match. HubSpot holds the contract, payment and onboarding
  gates as plain yes flags without dates, so those are counted, not guessed. The
  dry run works before the migration is applied; `--apply` refuses until it is.

## Opening without a flash (15 Dec 2026)

- A reload or a link straight to `/leads` is tagged by the boot script (`data-boot-nav="leads"`), so the SyncView bar is hidden from the first paint and no stand-in skeleton shows: the page is blank until Leads draws.
- The home tiles keep their numbers (counts and words only, no names) in `localStorage` key `sv_crm_home_facts_v1`, per signed-in member, so a reload or a new tab draws every tile with its number at once. Each number is replaced when its own read answers. Sign-out or a change of member clears it.
- The Ads read (which asks iClosed for new bookings first) starts when the page mounts, with the other reads.

## Found on the walk (26 Dec 2026)

- Showed / No-show means the same on Today and on a person: the call that is over is marked, the answer is kept in `call_showed` and the stage moves. Only No-show on Today goes on to the No-show automation. Where `call_showed` is empty, the page reads it from the stage (`_crmShowedOf`).
- A read that was asked before a save landed is thrown away and asked again (`_crmState.writes`), for the list and for Today.
- `find { q }` looks people up by email or phone for the search box; the list still carries neither.
- The timeline shows a row on `detail.occurred_at` when it has one, not on the day it was logged.

## Today: coming calls, cancelled calls, follow-up buttons (26 Dec 2026)

- `today` also answers `calls_coming` (a call still ahead or started less than 90 minutes ago, not signed) and `calls_cancelled` (stage Call 1 booked, no call time, no follow-up date), each cancelled one with `cancelled_at`.
- **New time sent** sets the next step "Did they pick a new time?" for three days later, so they leave the list and come back under Follow up. Once they have a call time again that step is no longer shown. **Not interested** moves them to Lost.
- **Done** clears the follow-up; **Tomorrow** and **Next week** only move its day. Someone who still has no new time gets Not interested in place of Done.
- All of these are the normal `update` save with Undo. None starts an automation or sends anything.
- Someone marked Lost who books a call that is still to come goes back to Call 1 booked. An old booking that arrives late changes nothing.

## Calls that mark themselves (26 Dec 2026)

`robot-crm-calls` runs every 15 minutes (pg_cron) over the people at "Call 1 booked" whose call is ahead or at most 14 days old. Rules in `_shared/crm-call-marks.mjs`:

- **Moved or cancelled in iClosed**: the booking behind the newest `booked` row gives the new time, or clears it, with the same rows n8n writes (`call` with `detail.event` `rescheduled` / `cancelled`). Each change is applied once, and a time set in Leads after it stays.
- **Showed**: a Fathom recording the person was invited to, from the call's time on, in which the lead says at least 30 words. Same change as the Showed button, plus a note with the recording. A call moved by hand in the calendar gets its real time from the recording.
- **Never a no-show.** No recording proves nothing, so Today asks, from 90 minutes after the start. Nothing is sent and nobody is enrolled.
- Put back by a person: the same recording does not mark that person again.
- The Fathom key is in Vault (`crm_call_check_fathom_key`), saved with the server-only function `crm_call_check_key_set`. Without it calls are still followed and the answer says `recordings: not_connected`.
