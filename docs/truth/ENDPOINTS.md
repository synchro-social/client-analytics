# Endpoint inventory — what `index.html` actually calls

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. **Corrected 2026-11-06:** the inbound webhook no longer remains. `linear-inbound` and `linear-outbound` are not in the live Edge Function list (deleted 2026-09-24; source kept only as a frozen reference, no deploy path) and Linear is being cancelled; STEP 7 credential revocation is still owner-gated. Earlier Linear topology, provider-write and authority statements below are retained for provenance and are superseded by this cutoff state. Legacy symbols, IDs, stored rows and endpoint definitions may remain without being live work paths. This correction does not re-verify unrelated counts, versions or historical findings. See [cutoff record](../ops/LINEAR_CUTOFF_RUNBOOK.md).

> Last verified: 2026-12-15 @ c685a24 (Restamp only: the automated checks in test/truth-sync.js pass against this commit, the prose below was not re-read. Earlier stamp: 2026-11-06 @ db3bf24; GitHub commit 980b492; the history restarted on GitLab, and the snapshot db3bf24 of 13 Nov carries that commit's verified tree. Not re-verified on the restamp.) (re-verified this pass: the endpoint inventory against a full unsplit build of `index.html` (test/truth-sync.js set equality: 20 `webhook/` names and 45 literal + 4 composed `functions/v1/` names, 49 `functions/v1/` names in this file); the live Edge Function list read through the Supabase connector (72 deployed, read-only). Drift corrected in place: the section counts (webhooks 47 -> 20, Edge Functions 23 -> 45 literal) and the backend-only entries for `linear-inbound` / `linear-outbound`, which are NOT deployed (deleted 2026-09-24; source kept as frozen reference). Live vs source: 72 live; source-only are `linear-inbound`, `linear-outbound` and `analytics-market-research-collect`; live with no source folder are `doctors-partial-capture` and `fp-tab-test`; the only function the page calls that is not deployed is `workload-linear`, as the entry below says. Everything else in the prose was not re-read; earlier stamps below are historical.) Earlier stamp: 2026-10-07 @ cbd443a3 (TikTok upload function `functions/v1/tiktok-upload` added behind the `tiktok_upload_source` switch, OPEN_REPAIRS 362; Cancel moved to `functions/v1/tiktok-upload-cancel`, OPEN_REPAIRS 361). Earlier on 2026-10-07 @ bce14f17 (endpoint inventory re-checked against index.html by test/truth-sync.js set equality; prose below not re-read in this pass). Prior stamp: 2026-09-07 @ 4e57e744 (Slice 4 live since 2026-07-24; Slice 5 LIVE since the
> 2026-07-26 window: `assignee_options` and the transition policy serve from `production-write`
> v26, now retained in the F27 closure v27 — and the browser's keyset projection reads
> the applied view v2; the §3 TEST drills of `docs/ops/SLICE5_APPLY_WINDOW.md` remain owed)
> (26 literal + 4 composed app callers; 36 source slugs / 35 live — `description-image-upload`
> is source-only until its first path-triggered deploy on main — `production-archive` and
> `kasper-ad-performance-read` are deployed and callable from `main`; both hiring functions are
> deployed with a private sidecar, application capture and reviewer alerts are live, and
> `hiring_invites_enabled=false` keeps candidate email default-off — **corrected 2026-09-21:
> `hiring_invites_enabled` and `hiring_practical_tests_enabled` both read `{"enabled": true}` and
> both dispatchers are active for the editor hire, so candidate email IS sent; see
> `docs/truth/N8N.md`**; #850 write gateway remains
> deployed dark)

**Machine-enforced:** `test/truth-sync.js` re-derives the n8n-webhook and Edge-Function sets
from `index.html` (`grep -oE 'webhook/[a-zA-Z0-9_-]+'` / `grep -oE 'functions/v1/[a-zA-Z0-9_-]+'`)
and fails if they differ from the sets named in this file. Add/remove an endpoint in code →
update this file in the same commit.

Several operations remain **dual-homed** after Track A: an n8n webhook and an Edge Function port
exist for the same operation. The three routing flags contain the full active roster, while unlisted
clients fall to n8n. Flag-read failure and some EF failures also silently select the unauthenticated
n8n writer (F67); this is an open auth/failover defect, not a safe fallback contract. See the audit
register and `ROLLBACK.md` before changing routing.

## n8n webhooks (20)

**Corrected 2026-09-21:** The Linear bridge list below is a retained endpoint/source inventory. It is not a list of active staff write targets after cutoff. Outbound and parity are off; new native work must not require a provider request.

Calendar (**n8n exit PR 2, 2026-09-29:** every staff and Kasper Calendar save, reorder and
import-confirmation read goes to the Supabase functions `calendar-upsert` and `calendar-reorder` and
`calendar_posts`; nothing falls back to n8n, and the page's calls to `calendar-append-post`,
`calendar-delete-post`, `calendar-reorder` and `calendar-reorder-batch` are gone):
- The page no longer calls the n8n calendar read (retired in step F, 2026-10: a failed Supabase read is retried once, then the saved copy and a notice show; pinned repairs are verified against `calendar_posts`). `webhook/calendar-upsert-post` stays only to replay a repair already pinned
  `webhook` in someone's browser, until the on-load migration moves it. The n8n workflows stay on 30 days
  from the day this ships, then are snapshotted and deactivated.
- **Client approve and request-changes (n8n exit step K, 2026-10-01):** a write made from a client link always goes to `calendar-upsert` (Samples: `sample-review-upsert`) with the link's own token, whatever the routing flag says, and a retried save pinned to n8n goes to the function too (`test/calendar-client-approve-function-browser.js`). The old n8n save workflows stay on until their runs show zero calls.
- Before every staff write and reorder the page reads `calendar_upsert_ef_clients` afresh (one read per
  write, 2 second bound, `cache: 'no-store'`, no query parameters beyond `select`, `key`, `limit`). An
  unreadable, timed-out or malformed flag HOLDS the save; a flag that does not list the client pauses it
  with a message. Neither sends anything to n8n.

Sample reviews (SXR). **Corrected 2026-09-24:** the legacy Samples page was removed; its three
`samples-*` webhooks (get, upsert, reorder) and its `content_samples` REST read are no longer called
(old `#samples` links redirect to Sample reviews). The n8n workflows and the table still exist.
- `webhook/sample-review-upsert` (the n8n Samples read was retired in step F, 2026-10)
- **Sample review saves and reorders (n8n exit PR 4, 2026-09-29):** every staff and Kasper Sample save and reorder goes to `functions/v1/sample-review-upsert` and `functions/v1/sample-review-reorder` only, after a fresh, bounded read of `sample_review_ef_clients` (own read per write, 2 s, `cache: 'no-store'`, only `select`, `key`, `limit`). An unreadable, slow or malformed flag HOLDS the write; a flag that does not list the client PAUSES it with a message; neither reaches n8n. The n8n `sample-review-reorder` call is gone. The n8n Samples read (`sample-review-get`) is retired (step F, 2026-10): a failed Supabase read is retried once, then the saved copy and a notice show, and repairs still pinned `webhook` are verified against `sample_reviews`; `sample-review-upsert` stays only to replay such a repair, until the on-load migration moves it. A client link's approve and request-changes always go to `sample-review-upsert` with the link token, never by flag and never to n8n, including a retried save pinned to n8n (step K, `test/samples-client-approve-function-browser.js`). `sample-review-upsert` itself stays frozen and ungated.

Linear bridge:
- `webhook/linear-issues`, `webhook/log-linear-submission`
- Submit's Linear projects read is **no longer called** (removed 2026-09-24: it
  read Linear with the revoked key, failed 401 and raised an n8n alert on every
  open; the client list comes from the native `clients` registry). Its path is
  not written out here for the same set-equality reason given below.
- The Workload tweak-comment preview's Linear read is **no longer called** (retired
  2026-09-23, B2; the popover reads `production-comments` only).
- The sub-issues lookup webhook is **no longer called by the browser** (Import from
  Linear, Bulk Linear sync and link-time status adoption removed 2026-09-23, B2;
  see `docs/ops/B2_LINEAR_CLEANUP_PLAN.md`). Its path is not written out here for
  the same set-equality reason given below.
- The `linear-issue-statuses` webhook is **no longer called by anything** (browser
  caller removed 2026-09-22, OPEN_REPAIRS 236; its last two CI callers — the card
  and sample status reconcilers — retired 2026-09-22, OPEN_REPAIRS 238; the
  endpoint itself is revoked 2026-09-27). Its path is deliberately not written out
  in full anywhere in this file: the inventory above is compared for SET EQUALITY
  against the paths index.html actually calls (`test/truth-sync.js`), so spelling
  it the usual way would re-add it to the inventory and demand a caller that no
  longer exists.

The `linear-set-status` and `linear-add-comment` webhooks are **no longer called by the app**
(the legacy Calendar and Samples write transports and their Linear retry queues were retired
2026-09-22, OPEN_REPAIRS 239; the endpoints are revoked 2026-09-27). Like the
`linear-issue-statuses` entry above, their paths are deliberately not spelled out in the
inventory, which is compared for SET EQUALITY against the paths index.html actually calls
(`test/truth-sync.js`). They had team-direction gates but no incoming caller authentication
(F91); do not confuse `prod_authority` with principal verification.

AI generation (briefs, captions, summaries):
- `webhook/generate-content-summary`, `webhook/generate-tab-summary`
- `webhook/caption-prompts-get`
- `functions/v1/caption-generate` (the Generate caption AI job off n8n, staff key, for every client; the page's `caption_generate_ef_clients` switch and its n8n `generate-caption` fallback were removed 2026-10-16; OPEN_REPAIRS 388)
  Also reads: `?action=caption_history`, and `?action=card_history` (OPEN_REPAIRS 932, staff only: who did what to a card).
- `functions/v1/frameio-view` (Watch here: a staff key and a card's Frame.io link in, a fresh playable video address and the comments out; or a client review token and a card id in, the playable address only for that client's own card; read only; OPEN_REPAIRS 418, 419)
- Not called by the page: the timer-only Edge Function `calendar-auto-posted` (a database timer every 15 minutes turns Scheduled posts Posted once their day has ended in US Eastern time, through `production-write` and `calendar-upsert` like a click; switch `calendar_auto_posted`, default off; OPEN_REPAIRS 402)
- `functions/v1/thumbnail-title-prompts` (read and save one client's thumbnail title prompt from the Calendar "..." menu; staff key only, client tokens refused; the save waits on `settings_ef_clients` like the caption prompt save. The titles are written by `thumbnail-titles`; OPEN_REPAIRS 391)
- `functions/v1/thumbnail-titles` (the Production "Thumbnail titles" and "Write title" buttons, for every signed-in staff member, no switch since 2026-10-29: actions `run`, `status`, `decide`, `retry`, `pick_tab`, `cancel` with the staff key, admin/SMM only, SyncView-authoritative teams only. The same function is also called by the per-minute database timer with its own Vault key; OPEN_REPAIRS 481)
- `functions/v1/trial-reels` (trial reels on the staff card, behind `trial_reels_pages`: every action in `supabase/functions/trial-reels/logic.mjs` `ACTIONS`, plus `list_many` and `waiting` for every client at once, with the staff key (`staffAllows` says which role may do what); a client review link may only `list`, `read`, `answer`, `change_withdraw` and `card_scrap`, and `card_scrap` only with the link's own token. Every write takes an optional `request_id`, one per press: the same press sent again answers as done and writes nothing (the same id on another press is a press of its own). `waiting` is the review bot's list and answers `on: false` until the switch `trial_alfred_review` names a client. The card's one link still goes through `production-write` `attachment` or the card save; plan docs/features/TRIAL_REELS_PLAN.md, OPEN_REPAIRS 514, 515. `kasper_ping` (staff key, OPEN_REPAIRS 738) stores the urgent ping's marker of a v2 trial card on its trial row; the Slack message itself is still sent by the page through `send-urgent-kasper-slack`)
- `functions/v1/trial-request` (the Trial reels request queue: the trial bot's Make button asks it for one `studio_trial_requests` row; the card's Trial menu reads its answer)
- `functions/v1/caption-jobs` (caption job progress and cancel, staff key; it replaced the two n8n caption job status and update webhooks, which the page no longer calls)
- **Caption prompts (n8n exit PR 3, 2026-09-29):** the Calendar reads prompts from the `caption_prompts` table (plain REST read, `cache: 'no-store'`, query `select=client_slug,prompt&order=client_slug.asc`). `caption-prompts-get` stays only as an error-only fallback, after a last-known-good copy kept in the browser, so a failed table read cannot make Generate send an empty prompt. The save goes to `functions/v1/caption-prompts-save` only, after a fresh, bounded read of `settings_ef_clients` (an unreadable flag holds the save, an unlisted client pauses it with a message, never n8n). The n8n `caption-prompts-save` call is gone.

The three brief generators (the Keywords, Competitors and Synthesis briefs) are **no longer
called by the app** (buttons, polling and the auto-run Synthesis card removed 2026-09-24).
Existing briefs still display from the two brief sheets. The n8n workflows behind them were
left untouched for the owner to decide on; their paths are listed in that removal's PR, not
here, because this inventory is compared for SET EQUALITY against index.html.

TikTok upload (Post For Me; the TikTok pilot and its TTP auth were removed 2026-09-24, see below):
- `webhook/tiktok-upload`, `webhook/tiktok-upload-status`, `webhook/tiktok-uploads-list`
- `functions/v1/tiktok-upload` — the tab off n8n and the Sheet (2026-10-07, OPEN_REPAIRS 362): mint,
  create, list, status and retry, with the queue in the table `tiktok_uploads`. The page calls it only
  while `syncview_runtime_flags.tiktok_upload_source` reads `{"source":"supabase"}` (read with the
  publishable key; a failed read keeps the last value this browser saw, a browser that never read it
  stays on n8n). With it on, every video goes direct to storage and none of the n8n TikTok webhooks
  in this section is called. The rollback `{"source":"n8n","read_table":true}` sends new uploads to n8n again
  but still lists, checks and retries the table's rows here. Staff key required.
- `functions/v1/tiktok-upload-cancel` — Cancel (2026-10-07, OPEN_REPAIRS 361; the table first since 362). Replaces
  the old n8n cancel webhook, which only marked the TikTokUpload row cancelled and never told
  Post For Me. The function deletes the post in Post For Me, reads it back to prove it is gone,
  and only then marks the row cancelled; already posted or any failure leaves the row as it was.
  Staff key required. Until the function is deployed, Cancel fails closed ("Cancel failed, try
  again") and nothing is marked cancelled.
- `webhook/tiktok-upload-url`, `webhook/tiktok-upload-direct` — direct-to-storage transport
  (2026-08-18, F-tiktok-cf-cap). Videos over 100 MB skip the in-band `tiktok-upload` webhook
  entirely: the browser calls `tiktok-upload-url` for a one-time Post For Me upload URL, PUTs
  the video straight to Post For Me's storage, then calls `tiktok-upload-direct` with only
  metadata + the resulting media URL. Exists because n8n Cloud sits behind Cloudflare, which
  hard-rejects request bodies over 100 MB before they reach any workflow — the browser saw only
  a generic "could not reach n8n" network error (root-caused 2026-08-18 from three independent
  reports: Laura 113 MB, Analia 122 MB). `tiktok-upload` (≤100 MB) is unchanged and stays the
  fallback. Both new workflows are live in n8n (n8n workflow IDs `FlvoUXIFwRDg8KUb` for
  `tiktok-upload-url`, `qGJ7mUjml98DSiGo` for `tiktok-upload-direct`), verified end-to-end
  2026-08-18 (mint → PUT to storage → create-post call, all confirmed live). No import needed.
  `n8n-backups/tiktok-upload-direct.2026-08-18.json` is kept only as the point-in-time backup
  copy, same convention as the other files in that directory — the live n8n copy is authoritative
  going forward.
  **2026-09-08 — photo carousel mode.** TikTok photo/carousel posts (1-35 images) always take
  this same direct-to-storage lane, regardless of size: the browser mints and PUTs each image
  individually, then calls `tiktok-upload-direct` once with `mediaUrls` (a JSON array of the
  resulting URLs) instead of the singular `mediaUrl`. `tiktok-upload-direct`'s Build Upload
  Row/Build Post Body nodes now accept either field — `mediaUrls` present builds a multi-item
  Post For Me `media[]` array (photo post); `mediaUrl` alone is unchanged from the description
  above (video post). `n8n-backups/tiktok-upload-direct.2026-09-08.json` is the matching
  point-in-time backup.
- **Removed 2026-09-24:** the TikTok Pilot's six `ttp-*` webhooks (auth-init, accounts-list,
  creator-info, list, status, submit) are no longer called; the pilot was abandoned after TikTok
  rejected the app and its browser code was deleted. The n8n workflows and pilot tables still
  exist; what to do with them is the owner's call.

Onboarding + intake forms:
- `webhook/onboarding-submit`, `webhook/onboarding-fallback`, `webhook/ai-onboarding-submit`,
  `webhook/sales-intake-submit`

The B1-2 cleanup removed the orphan browser sender for `video-form` and `graphic-form`; neither
endpoint is called by the current app. Submit preserves a pre-existing legacy receipt in a visible
same-identity recovery hold and otherwise uses native intake.

`sales-intake-submit` is a separate active privileged paperwork route. Its live webhook also has
no caller authentication (F106). Both send branches respond before the client-email result; the
preview-send branch trusts browser-round-tripped row/contract/link state, and no durable request
idempotency key exists (F107). Treat its response as neither authorization nor completion evidence.

The standard and AI onboarding submit routes acknowledge after the intake-row insert (or direct
duplicate classification), not after onboarding completes. Credential import is a separate
fail-soft branch and provisioning is dispatched after the response without waiting; the duplicate
path reaches neither. Until F110 closes, a 2xx/Thank You screen proves **captured**, not provisioned,
and cannot be used as a new-client readiness receipt. The current operator handoff is the SyncView
standard/AI inbox, not the replaced Notion intake (F111).

Templates:
- none on n8n. The two Google Sheet webhooks (templates get and templates save) were
  retired 2026-09-24; Templates reads the `templates` table and writes `functions/v1/templates-save`.

Other:
- The editor urgent ping no longer has a webhook: its n8n route (send-urgent-slack) was retired 2026-09-23 (B2); it is native only (`native_urgent_dispatch` in production-write).
- `webhook/send-urgent-kasper-slack` — urgent ping DMing Kasper about a card parked at Kasper Approval, with a link to his review tab
- `webhook/weekly-slack-top-reel` — weekly top-reel Slack post
- `webhook/filming-plan-tabs` — filming-plans tab data (Kasper > Filming's default source and its fallback for any Doc the function below cannot answer)
- `webhook/add-hook-to-library` — hook library capture

## Supabase Edge Functions (45 literal URLs + 4 composed onboarding URLs)

- `functions/v1/calendar-upsert`, `functions/v1/calendar-reorder` — Track A ports of the
  calendar write path
- `functions/v1/calendar-placeholder-write` — the calendar's placeholder writer (add, edit, delete placeholder cards in `calendar_placeholders`); same gateway rules as calendar-card-write. Also writes promo marks and day labels (`promo_set`, `day_label_set`, table `calendar_marks`, switch `calendar_marks`); a client link may set a day label when the switch has `clients: true`, never a promo mark.
- `functions/v1/calendar-card-write` — the native card writer replacing calendar-upsert
  (retirement plan step 1, 2026-10-16): same request and answers, staff key required, used only
  for clients on the `calendar_card_write_clients` switch; not deployed yet
- `functions/v1/sample-review-upsert`, `functions/v1/sample-review-reorder` — SXR write ports
- `functions/v1/brain` — Templates page: reads one client's Synchro Brain facts and records "Send a change" text into the private brain repo's syncview-changes inputs folder (staff key only).
- `functions/v1/templates-save`, `functions/v1/caption-prompts-save` — save-path ports. Candidate
  source applies the same fail-closed policy to all six writers: exactly one configured staff/
  automation key or active exact-client token, server-derived attribution, and no trust in caller
  actor/role claims. Reorder/settings writers are deployed with missing/wrong-key `401` plus restored
  TEST allow proof. `calendar-upsert` and `sample-review-upsert` are ⛔ FROZEN OWNER-UN-GATED live
  (2026-07-15 double-outage directive — AGENTS.md callout + ROLLBACK.md F35 row): intentionally
  tokenless so existing client links keep saving. DO NOT deploy or re-gate them without explicit
  owner approval AND full fresh-link re-issue. Direct legacy n8n writers remain F67.
- `functions/v1/onboarding-capture` — onboarding funnel capture
- `functions/v1/client-token-verify`, `functions/v1/client-review-link`, `functions/v1/client-credentials` — client auth, staff-only current review-link issuance, and staff credentials surface. F89: token telemetry logs access-allowed as `ok`, so permissive tokenless opens are not validation evidence. F84: credentials bulk-delivers plaintext before masking and accepts shared/legacy keys without active-member binding. **2026-08-04:** `client-review-link` source now provisions a client's missing `client_access.review_token` (INSERT-only for a verified staff principal against an active client; the single guarded UPDATE fires only on a blank token, so a live link is never rotated) and returns `provisioned`. `client_access` rows had only ever come from the one-time B0 seed, so every post-seed client — the first was 2026-07-29 — got `review_token_missing` from the share button. Deliberate-manual deploy: the live version still fails those clients closed until an operator redeploys. Companion layers: `migrations/2026-08-04-client-access-auto-provision.sql` (source-only) and `scripts/provision-client-access.js`.
- `functions/v1/client-review-alert` — staff-only (admin and SMM role keys) "Notify client" button on the Calendar and Samples toolbars: `status`, `send`, and admin-only `preview` and `audit`. The page sends only the client and surface; the function looks up the private Slack channel (never the creative channel) and the review link, records every attempt in `client_review_alerts`, and posts through the Slack bot. Source only until deployed; sending to clients is off until `CLIENT_REVIEW_ALERT_LIVE=1` (`docs/ops/NOTIFY_CLIENT.md`).
- `functions/v1/key-verify` — B0 staff role-key verifier; the sign-in modal pings it at boot to revalidate the stored role key, and sensitive staff EFs share its secret-to-role matcher. F87 requires uniform denials, request controls, bounded audit retention, and explicit audit-outage behavior for both verifiers.
- `functions/v1/analytics-read` — reads the Supabase copy of the Sheets. The page uses it only for
  Kasper > More > Clients (`action: list_client_profiles`, admin role key only, read-only); the
  per-client analytics reads are not yet wired into the page (plan 2026-09-24, Phase 2).
- `functions/v1/client-profile-write` — Kasper > More > Clients edits (admin role key plus an active
  admin member id). While `client_profiles_authority` is `sheet`: writes the changed cells to the Clients Info Sheet first, then Supabase
  (`source='syncview'`, one `client_profile_edits` row per field); `refresh_from_sheet` after a conflict. Since 2026-10-02 the authority is `syncview`: it saves to the database only (same version check and history) and the read-only Sheet copy follows.
  Since 2026-10-07 it also serves the Clients tab's manager picker and history (same admin key and member):
  `list_managers` (active managers and which one owns each client; read), `assign_manager` (moves one
  client to another existing active manager through `smm_assign_client` with role `admin` and the member as
  editor, so the move is recorded in `smm_assignment_edits` and the Sheet copy is queued; refuses an
  unknown manager, an archived client, and `manager_changed` when the manager differs from the one the page
  showed) and `history` (the newest `client_profile_edits` and `smm_assignment_edits` rows; read).
  Two more n8n-only doors exist: `roster-read` and `roster-write` (key `ROSTER_SERVICE_KEY`).
- `functions/v1/client-onboarding` — Kasper > More > Clients, under a client's details (admin role key plus an
  active admin member id, for reads AND writes). `action: get` returns the 27-step onboarding checklist, the
  resource presence list and the stored HubSpot sales state; `action: set_step` changes one step (done, skipped
  with a note, back to to-do) through the admin-only database function, version checked. The page never reads
  those tables itself and never shows a review token, a login or a password. Step 2.4 of
  `docs/plans/2026-10-01-onboarding-checklist-and-profile.md`.
- Moved to the separate Hub page (`/hub`), not index.html: `ads-hub-read` — admin-only read for the Ads section of the Hub page (`/hub`).
  GET with the admin role key in `x-syncview-key`; other keys get 401 or 403. Reads the four `ads_hub_*`
  tables with the service role (no anon/authenticated grant) and returns `daily` rows (last 400 days),
  `entities`, `weekly` reach and `meta` (Read stamp from the last good refresh, plus a failed-refresh flag).
  `ads-hub-refresh` (timer or admin key only) fills the tables; the page never calls it. Runbook: `docs/ops/ADS_HUB.md`.
- Moved to the separate Hub page (`/hub`), not index.html: `projects-hub-read` — admin-only read for the Projects section of the Hub page (`/hub`).
  GET with the admin role key in `x-syncview-key`; any other role gets 403, no key 401. Reads three locked tables
  (service role; none has anon/authenticated grant) and returns `projects` (with their latest updates), `tasks` and
  `generated_at`. Never writes: the owner's agent fills the tables. Runbook: `docs/ops/PROJECTS_HUB.md`.
- `functions/v1/kasper-ad-performance-read` — admin-only read for the Kasper tab's Ad Performance
  panel (More > Analytics). Reads four tables (service role; none have anon/authenticated grant)
  and returns `rows` (daily campaign-level counts) plus a server-computed `summary` (CPC,
  landing-page-view rate, conversion rate, cost-per-booking with and without cancelled bookings) so
  the browser never re-derives a ratio the backend didn't, `by_ad` (same daily counts broken out by
  `kasper_ad_performance_by_ad_daily.ad_name`), `leads` (`kasper_ad_leads` rows — real PII, name +
  email), and `unfinished_leads` (`kasper_ad_unfinished_leads` rows — real PII, name/email/phone;
  the function logs aggregate counts only, never a row's content, for either PII-bearing field).
  Read-only — it never writes any of the four tables. **Deployed to production 2026-08-24,
  redeployed twice more the same day** (`--no-verify-jwt`, deliberate-manual, no CI path yet,
  matching `workload-plan`'s first release); anonymous GET verified returning `401` after each
  deploy. The browser caller (`index.html`) for `rows`/`summary`/`by_ad`/`leads`/`unfinished_leads`
  is merged and live via #1127/#1131/#1137.
- `functions/v1/crm-leads` — the Leads CRM page (`/leads`, linked from Kasper > More > Pipeline &
  Admin; `src/index/328-crm-leads.js.part`). POST `{action}`: `list`, `get`, `update` (compare-and-swap on
  `state_version`, 409 with the current row on a lost race), `note`, `today`, `call_outcome`, `sequences`,
  `step_edit`, `step_approve` (admin), `sequence_toggle`, `enrol`, `enrolment`, `systems` and `hub` (the client timeline and lead paths at `/crm`, only for whom
  the switch `leads_hub_v1` names: `docs/features/CRM_HUB.md`); plus `due` and
  `log_send`, which take only the server key (`CRM_SENDER_KEY` or the service role) for a future n8n sender.
  Nothing in it sends a message. Staff role key required; access
  is the `leads` rule in `supabase/functions/_shared/crm-leads-core.mjs` (admin, plus per-person grants,
  none shipped). Every change runs `crm_apply_change`, which writes the person and its `crm_events`
  rows in one transaction. The tables have no browser grants. Added 2026-10-26; held by the merge lane
  until `supabase/migrations/20261026120000_crm_leads.sql` is applied. `docs/features/CRM_LEADS.md`.
- The Quiz Leads panel on the Kasper tab was removed on 2026-12-16 (Sidney: never used), so the app no longer
  calls the admin-only `quiz-leads-list` Edge Function. The function and `quiz_responses` are untouched.
- The public, unauthenticated capture endpoint for the same quiz (Edge Function directory
  `supabase/functions/quiz-capture`) is deliberately **not** listed with a `functions/v1/` path
  here — it is not called by this app (`index.html`) at all; it's called from the separate
  `synchrosocial` repo's `/quiz` page. Listed by name because it writes to this project's Supabase
  (`quiz_responses` + `quiz_intake_log`). Gated by the `quiz_intake_enabled` runtime flag
  (fail-closed) and a durable per-hour rate limit, same posture as `public_intake_log`. Deployed to
  production 2026-08-24 (`--no-verify-jwt`); `quiz_intake_enabled` is still `{"enabled": false}`
  pending an end-to-end test, so the live endpoint currently fails closed.
- `functions/v1/workload-plan` — staff-authenticated Workload sidecar projection/writer. Candidate
  source allows Admin/SMM/Creative to list the same global plan projection while retaining
  Admin/SMM-only per-issue mutations. Creative's plan controls render read-only/disabled and its
  drag handles are absent. The function
  handles only internal
  `plan_date` rows keyed by stable sub-issue id, validates active issue/client scope, and reports
  rows actually written so the browser can require exactly one and revert on a short count. It never
  writes the Linear due date and has no n8n fallback or runtime flag. The function is ACTIVE v2 from
  merge `fd3e0eaa`; that live version still denies Creative list/set until the candidate source is
  manually deployed. Live readback matches the locked table posture represented by
  `2026-07-19-workload-plan.sql`, while F147 tracks the exact revoke-correction artifact provenance.
- `functions/v1/write-diagnostics` — private WR-101 refusal-receipt endpoint (OPEN_REPAIRS 101/240).
  A staff page also sends the signed-in name (OPEN_REPAIRS 932, `docs/ops/SITE_LOGGING.md`).
  The Calendar/Samples write path posts a fire-and-forget claim to it when a write is refused in the
  browser, so a refusal the gateway never saw still leaves a durable, server-side record. It is not
  awaited, never retried, aborts at 1.5 seconds, is capped at 20 reports per page, and carries only
  six allowlisted identifiers — no comment body, author name or token. Identifiers are hashed to
  sha256 before storage. Browser claims are always recorded as unverified principals; the operator
  actions (`health`, `lookup`, `retention`) sit behind a separate runner key. LIVE and ENABLED
  since 2026-09-23: deployed deliberate-manual (`--no-verify-jwt`, no CI deploy path) from
  `344006c511dcd03d668ee8bafec11e6f7c9218d6`, `WRITE_DIAGNOSTICS_ENABLED=true` and a runner key
  set by the owner, and its SQL owner
  (`supabase/migrations/20260913044451_write_refusal_diagnostics_preparation.sql`) is on the live
  project. An unauthenticated operator call answers 401. The gateway half (receipts written by
  `production-write` on refusal) is live from Section 4 run `35800967363`. Kill switch in `ROLLBACK.md`.
- `functions/v1/workload-linear` — source-only deliberate-manual Workload metadata/deadline gateway.
  Admin/SMM/Creative may request bounded exact due dates and `2× Workload` / `3× Workload`
  label metadata for active mirrored sub-issues; Admin/SMM alone may update a Linear due date.
  Metadata rejects incomplete alias/label connections, and writes require an exact Linear
  issue/date acknowledgement before a bounded best-effort mirror update. A missed mirror update is
  an explicit successful `mirror_pending` receipt, never a false pre-commit failure. The function
  uses only shared staff/browser-write auth plus `LINEAR_MIRROR_API_KEY`; it has no schema, n8n,
  frozen-writer, plan-sidecar, or runtime-flag fallback. It is not live and has no CI deploy path.
  Release is paired: exact-merge-SHA `workload-plan` must be deployed/read back before
  `workload-linear`, then Creative must prove plan/metadata reads `200` and both functions must prove
  mutation `403`; deploying only `workload-linear` preserves the old role-dependent calendar.
- `functions/v1/production-archive` — deliberate-manual F34 archive-repair reader, **deployed
  2026-07-24** from `1738ad3` (run `30129490033`) with its F34/F53 migration applied the same day.
  It provides bounded staff list/detail pages, repeats active-client and exact Admin/SMM or
  same-team Creative authorization, and exposes only capability-, private-folder-, and byte-readback-
  certified rescue links. Rescue configuration seed, full inventory reconciliation, and retrieval
  drills still require a separate owner-approved window.
- `functions/v1/production-comments` — bounded, no-store canonical-thread reader. The deployed
  version (from `1738ad3`, run `30129490033`, 2026-07-24) **includes the F39 scope closure — the
  cross-team read gap is CLOSED**: it resolves exactly one active compatible
  roster member or one active exact-client token, authorizes the exact target/team/client before
  reading bodies, records durable non-secret allow/deny audit, applies principal/request budgets,
  filters client pages/totals by audience, and uses non-enumerating denials. Client principals must
  also send the verified Samples Review `sxr` card/component identity, revalidated
  against the exact Samples-origin deliverable and component team. The client UI
  defensively projects client audience only and staff Client-visible depends on durable Samples-card
  linkage, not an endpoint assertion. The tokened TEST read drill is still owed before
  client-visible UI widens further. **Staff principals may additionally send
  `include_feedback: true`**, which adds a read-only `feedback` object
  (`{version, status, complete, scope, rows}`) projecting the notes still held
  in the linked Calendar/Samples card cell. It is staff-only, runs after the
  existing budget/target-authorization/allow-audit and re-checks the five
  crosswalk fields before responding, adds no SQL, and returns
  `status:'unmapped'` when the deliverable carries no verified card link. Two
  readers send it: the SyncLinear **Feedback & tweaks** panel and the Workload
  Tweak Needed popover, both at `limit: 50`. **`total` is nullable**: the exact
  count scans every comment row on the deliverable while the page is bounded, so
  it is settled independently and fails OPEN — a count that errors or rejects
  yields `total: null` and the page is served anyway (`null` means *not counted*;
  an empty thread is still `0`). A failed PAGE read is still a 500 `read_failed`.
  Neither browser consumer DISPLAYS `total`, but the Workload Tweak Needed reader
  (`_wlNativeTweakComments`) validates it and uses it as its completeness proof,
  so both consumers must be checked when this field changes. The page is read
  BEFORE its count, deliberately: they are separate transactions, so run
  concurrently the count can predate the page it certifies and a legitimate
  mid-walk deletion then reads as a mismatch. Note also that `before` is applied
  to the PAGE query only, never to the count, so every `total` is a whole-thread
  count at the moment its page was served: the reader proves a paged
  walk against its TERMINAL count alone: intermediate counts are neither retained
  nor compared, because counts taken at different moments differ legitimately (an
  older unserved row deleted mid-walk) and catch nothing the terminal count does
  not. A paged walk whose terminal count failed open refuses (an earlier count
  predates the pages after it and cannot catch a head insertion), and a walk with
  no count is accepted only when it never paged.
  Every other non-integer (`undefined` included) stays a refusal. Whether the endpoint should
  compute an exact count at all is an open owner decision (`OPEN_REPAIRS` 172).
- `functions/v1/production-write` — authenticated native status/comment/due/assignee gateway for the
  Linear mirror; browser controls fail closed unless the target team is SyncView-authoritative or
  the active TEST client uses the bounded override.
  **One deliberate exception, owner decision 2026-08-24: `intake_create` on the `submission`
  surface accepts a caller with NO credentials.** Clients and videographers submit footage through
  the `?intake=1` link and are not staff; from the 2026-08-14 full-roster enrollment until this
  landed, none of them could submit at all. The opening is bounded on five axes and each one is
  load-bearing: one operation, one surface, a default-OFF runtime flag (`public_intake_enabled`,
  fail-closed on a missing/unreadable/malformed value), a lower item cap than an authenticated
  caller gets, and a per-client plus overall rate limit counted from the service-role-only
  `public_intake_log`. Accepted rows are stamped `created_by = 'public-intake'`, so anything that
  arrives this way is identifiable and reversible in one query. The public principal is minted at
  the intake call site rather than inside `authenticate()`, which is what keeps every other handler
  closed, and a caller who DID present a credential is judged on it and can never fall through to
  this path. The client the submission names is caller-asserted — the owner chose one open link
  over per-client tokens, exactly as the legacy n8n lane it replaces already behaved — and the rate
  limit is what bounds that choice. The backend has CAS-capable operations, but
  Calendar/Samples callers omit a canonical expected version and the live two-writer drill proved
  last-write-wins (F36). Do not claim end-to-end CAS until every mutation sends the version, stale
  requests create no intent, and 409 compare/reapply UX is proved. Successful accepted operations
  commit through the ledger/outbox RPCs before the UI updates.
  Slice 5 (introduced by the 2026-07-26 `production-write` v26 deploy; current F27 closure v27) adds one protected read
  action, `assignee_options`, and changes no operation name. It resolves the target deliverable's own team
  and returns the same eligible-assignee projection the commit enforces (F94), gated by the same
  `assignee` authority as the write, with missing/cross-client/cross-team targets collapsed into one
  `assignee_scope_forbidden`. The same candidate makes `assignee` and `create` reject an ineligible
  or unmirrorable target **before** the native write, using one bounded Linear `users(id, active)`
  read per invocation that fails closed on a truncated pool, and gives the shared `status`/
  `attachment` guard the row's current status and assignee (F136).
  F53/F137 (live-applied and deployed 2026-07-24) adds the authenticated
  no-store typed-asset read and
  guarded Graphics attachment operation. Its paired migration — applied
  2026-07-24 — revokes
  browser table-level SELECT on `batches`/`deliverables`, withholds the three
  typed batch URL columns plus `file_url`, `brief`, and `linear_raw`, and
  exposes only bounded derived, URL-free fields through
  `production_deliverables_browser_v1`; service reads remain unchanged. The
  endpoint
  returns the exact four asset URLs only after active-client and role/team
  authorization. This also closed the historical
  `brief`/`linear_raw` body exposure: anonymous `linear_raw` reads were
  verified live returning `401` (and `production_deliverables_browser_v1`
  `200`); `brief` is covered by the same table-level revoke/withhold.
  PR #850's merged dark cohort extends this same endpoint—without creating another function—with shared
  Submit/Calendar `intake_create`. Calendar provides paired Video/Graphics creation and append to
  an active same-client `batch_id` under batch CAS; Submit still permits Advanced single-team
  intake until F101 closes. It validates persisted project and parent routes before
  the service-only atomic append RPC commits. Its principal-bound source-repair path permits only
  authenticated read-only `reconcile_only` receipt lookup for historical status/comment payloads;
  it bypasses no scope, authority, parity, RPC, drainer, or Linear gate and does not support intake.
  Browser credentials still cannot enter the service-only TEST override. The current F27 closure
  identity was read back from exact `main@968a895108beb2a2c41e86bb8b788115e35b14a0` at the
  2026-08-02 window close: `production-write` v27, with Section 4 run `30763278795` successful and
  the exact-four provider readback 4 PASS / 0 FAIL / 0 ERROR. The 2026-07-26 v26 run,
  2026-07-24 run, and earlier v24 identity remain superseded historical evidence;
  #850's callers are live on Pages only for the allowlisted dark cohort
  (last verified private TEST fixture only). Any real-client enrollment remains owner-gated, and an
  ordinary merge/push still deploys neither write function.
  F43 extends this same gateway with canonical add/reply/edit/delete/resolve/reopen,
  safe attachments, CAS/idempotency receipts, audit, refresh, and ordered existing-`comment`
  outbox debt. F2 `off` or drainer outage pauses applicable debt; it does not retire or discard it.
  Its migration was applied 2026-07-24, the gateway deployed from `1738ad3`, and the F42
  linked-cohort import executed 2026-07-25; the TEST drill remains separately owner-gated.
- `functions/v1/filming-plan-tabs` — Doc tab lists for Kasper > Filming, in one bulk request (`?docs=`, or `?doc=` for one; `refresh=1` re-reads from Google). Staff role key required. Reads the Docs with the Google service account and keeps a 3 hour copy in `filming_plan_tabs_cache` (service_role only); a Doc it cannot read falls back to the n8n webhook for that Doc and the answer names the service account's email (`share_with`, never a key). Used by the page only when the runtime flag `filming_plan_tabs_source` says `{"mode":"function"}` (default `{"mode":"n8n"}`; read afresh at every Filming load, Refresh and cached-rows reuse).
- `functions/v1/post-source` — the Post tab's "From a card" (both sides; switch `post_sources_v1`; plan row P1, OPEN_REPAIRS 649 to 651). POST `{ client, post_id, letter?, side? }` with a staff role key: the card's (or trial version's) Frame.io video, and its thumbnail (a version's own, else the card's; P4, OPEN_REPAIRS 684), copied server to server into Post for Me storage; a letter is read from that version's own row, A included (A is the card only when it has no row); answers the storage addresses and the file's facts, never a Frame address. The link is read from the card on the server. Writes no table, creates no post. Refuses clients not in `INSTAGRAM_UPLOAD_ALLOWED_CLIENTS`.
- `functions/v1/instagram-upload` — Instagram side of the TikTok Upload tab (through Post For Me). POST `{action}`: `mint` (one-time storage URL), `create`, `list`, `status`, `cancel`. Staff role key required; holds the Post For Me key; refuses every client not listed in `INSTAGRAM_UPLOAD_ALLOWED_CLIENTS` and any account that is not the one on file for the client. Queue table `instagram_uploads`. See `docs/ops/INSTAGRAM_UPLOAD.md`.
- `functions/v1/filming-plans` — filming plans backend. Source authenticates every GET before
  constructing the service-role client, accepts verified admin/SMM/creative staff role keys for
  reads, and keeps writes admin-only. The function is live and missing/wrong keys return `401`.
  Current Pages sends the reverified staff key and has no raw PostgREST, realtime-table, or Sheets
  fallback; the F88 raw-table revoke is already live.
- `functions/v1/hiring-applications` — **deployed; private capture/review live and invitation
  delivery default-off.** The private, admin-gated Hiring Process panel may list application
  summaries/detail, update an internal review state, and queue a durable interview-invite job only
  through this function. The deployed non-browser `hiring-automation` bridge accepts only complete,
  fresh dedicated iClosed snapshots and advances the server-side state version; the active capture
  workflow sends the resulting Slack/Telegram reviewer alert. The migration aborts rather than adopt
  an existing, malformed, or enabled `hiring_invites_enabled` row; its current value is false. The
  inactive dispatcher must recheck that flag immediately before claim and provider send, record a
  provider receipt before setting `invited`, and turn a stale claim into `delivery_uncertain` with
  no automatic resend. The dedicated interview booking reaches the existing iClosed booked-call
  receiver through a strict first branch and writes only the hiring status mirror, never the sales
  flow. The browser never calls iClosed, Gmail, n8n, or PostgREST directly.
- `functions/v1/note-reactions` — staff-only (2026-12-22): puts one person's emoji on a note, or takes it back. Staff role key plus an
  active member of that role; calls `note_reaction_set`, which writes `note_reactions` on the card and leaves `updated_at` alone.
  Client links have no key and cannot react.
- `functions/v1/frame-notes` — staff-only (2026-12-23): the notes on a video's Frame.io versions, a tick on one of them, and a round of timed
  notes written on Frame.io. Staff role key; a tick or a post also needs an active member of that role. Client links have no key.
- `functions/v1/staff-sign-in` — staff only (2026-12-25): takes Google's signed token or an emergency code and answers with a personal pass
  (`docs/ops/STAFF_SIGN_IN.md`). Writes `staff_passes`, ties the Google account in `staff_logins`, logs to `syncview_auth_events`. Switch
  `staff_google_sign_in`. Admins with their own pass make, list and cancel codes; signing out cancels the pass.
- `functions/v1/staff-usage` — staff-only usage log (2026-12-21): pages and tabs opened, how long they took, and the tab an SMM
  approval came from. Staff role key plus an active member of that role; writes `staff_usage_events`, reads nothing back.
  Fire-and-forget. See `docs/ops/STAFF_USAGE.md`.
- `functions/v1/smm-weekly-reports` — staff-gated SMM weekly reports. Anonymous GET and anonymous
  `sync_managers` return `401`; Admin/SMM may submit/read as allowed and manager sync is Admin-only.
  The signed n8n caller reaches the authenticated branch, and current Pages already sends the
  verified staff key for browser calls.
- `functions/v1/pto` — staff-key-authenticated PTO overview/request gateway and server-owned
  accrual engine. **LIVE-ON since 2026-07-15**: `pto_v1={"mode":"on"}` under owner decision D-36
  (the owner explicitly accepted launching on shared role keys; the individually revocable session
  gate in `docs/features/PTO_TRACKER.md` stays a roadmap upgrade, not a launch gate). All private
  PTO tables remain inaccessible through browser PostgREST, approval uses versioned
  snapshot/finalize RPCs, and admin-only decisions, adjustments, and member setup are role-checked
  here. Do NOT "correct" the flag to off based on older docs — off is the behavior kill for a live
  HR tool the team actively uses. Candidate source standardizes the policy day to the IANA zone
  America/Guatemala, minimizes non-admin calendar absences to rendered name/date fields, and adds
  an identity-bound read-only `quote` action for server-owned business-day counts outside the
  overview holiday projection. It also separates approved usage from adjustments in Admin balances,
  exposes future approved leave plus recent terminal history to Admin, serializes request creation
  against start-date setup, and preserves approval attribution when Admin cancels future leave. The
  additive cancellation-audit migration required for dedicated cancellation actor/time fields plus
  the request/setup RPCs and active-roster approval finalizer is source-only until a value-free
  apply/readback receipt confirms its columns, functions, and service-role-only grants.
- `functions/v1/thumbnail-folder-resolve` — thumbnail Drive-folder resolution
- `functions/v1/description-image-upload` — staff-only (admin/SMM) writer for an image pasted or
  dropped into a SyncLinear description. Raw image bytes in, one durable public URL out
  (`syncview-description-images` bucket, UUID path, extension from the VERIFIED type). Verifies
  the staff role key plus one exact active roster actor, the declared type against the magic
  bytes, a 4 MiB / 8000px ceiling and a per-actor hourly rate limit read off the
  `description_images` ledger before any service-role write. The browser downscales to 1600px on
  the long edge first and inserts `![alt](url)`, which #1204 renders and the outbound mirror
  carries to Linear as ordinary markdown (`docs/ops/DESCRIPTION_IMAGE_UPLOAD.md`).
- `functions/v1/thumbnail-revision-read` — no-store Calendar/Samples Previous/Current reader. It
  accepts one `{surface, client, source_id}` scope, verifies either a staff role key plus exact
  active roster identity or the exact client review token, confirms the source card belongs to that
  client, and returns only minimal timestamps plus five-minute signed private-snapshot URLs. The SPA
  never receives raw Storage paths, Drive metadata, requester attribution, or internal scan errors.

The four calls composed from `ONBOARDING_EDGE_BASE` are `functions/v1/onboarding-list`,
`functions/v1/ai-onboarding-list`, `functions/v1/legacy-onboarding-list`, and
`functions/v1/onboarding-full`. All four now authenticate before constructing a service-role client;
the first three are live at v26 and missing/wrong keys return `401`. The SPA callers (live on Pages
since the 2026-07-15 #836 merge) obtain the key only after verified Admin sign-in and never
hardcode it. `onboarding-capture` remains public intake but has no stored-data SELECT/read
path. **F77 remains partial:** wildcard CORS and full-list background discovery still need closure.
**F85:** shared/legacy key compatibility does not bind an active member or audit reads, so retained
secret possession can still export the corpus; retire that fallback behind individual sessions.

### Backend-only Edge Functions (not part of the machine-enforced `index.html` set)

- `linear-inbound` — **not deployed (deleted 2026-09-24; verified against the live list 2026-11-06).** Source remains only as a frozen reference. Was the HMAC-verified Linear webhook target; the browser never called it.
- `linear-outbound` — **not deployed (deleted 2026-09-24; verified against the live list 2026-11-06); the text below is historical.** Was the service-triggered durable-outbox drainer, deployed from pinned `1738ad3`
  (run `30129490033`, 2026-07-24) and invoked
  by scheduled/backend jobs rather than the SPA. Runtime mode must be read fresh before action.
  Part 2 provides a separately killed targeted `legacy_parity` allowance for server-derived
  create/status/comment intents while a team remains Linear-authoritative, plus F07's exact
  `syncview_live` target for successful SyncView-authoritative writes while normal outbound is live.
  Deployment does not itself enable either lane.
- `deliverable-write`, `batch-write` — service-only low-level wrappers over the existing ledger
  RPCs. They are not browser authorization boundaries and must not be exposed to the anon client.
  The Production tab calls `production-write`, never these low-level functions directly.
- `thumbnail-revision-scan` — bounded scheduled Drive scanner; the browser never calls it. It
  requires the dedicated `X-Syncview-Scheduler-Signature`, fails closed if the secret is absent or
  wrong, honors the backend `thumbnail_revision_v2` off/test/on scope, and exposes aggregate counts
  only. `THUMBNAIL_REVISION_SCAN_ENABLED=true` is live; scheduled run `29370658087` completed green
  with 239 checked, 239 unchanged, and 0 failed.
- `crm-gmail` — Leads CRM Gmail reader, server key only, read only (`docs/features/CRM_LEADS.md`, "Gmail"). POST `{action}`: `probe`, `sent_recipients`. The browser never calls it.

These are documented separately by design. Do not add them to the literal endpoint set checked by
`test/truth-sync.js` until `index.html` actually calls them.

## Supabase tables (curated — NOT machine-enforced)

Table names are partly built dynamically (`'/rest/v1/' + table`), so this list is maintained
by hand; verify before relying on it.

> **F88 live exhaustive correction:** this curated SPA list is not the public-read boundary. A
> count-only check across all 37 OpenAPI table paths found 20 nonempty anon-selectable tables,
> including operational rows/event histories and tables with no SPA reader. Client-token/UI checks
> do not constrain direct PostgREST. The owner must accept every exposed field as public or migrate
> to scoped projections and revoke raw policies. F86 separately blocks raw staff/client inactive
> rows and internal email/Slack/Linear/project mappings.

- String-literal in `index.html`: `syncview_runtime_flags` (kill switches), `calendar_posts`,
  `workload_issues` (read-only Linear mirror), `templates`, `caption_prompts`.
- Via dynamic refs: `sample_reviews` (through `SXR_TABLE`), and the visible Linear mirror's
  internal `production` boot reads
  `clients`, `team_members`, `batches`, `deliverables` (plus `deliverable_events`) through a
  table-parameterized helper.
- Event ledgers: `sample_review_events`, `calendar_post_events` — written via backend paths
  *(per `docs/audits/2026-07-05-supabase.md`; UI-source rows only to date)*.
- Thumbnail comparison history: the SPA does **not** call PostgREST for
  `thumbnail_media_revisions`. The v2 migration revokes raw browser SELECT and the protected
  `thumbnail-revision-read` function is the sole browser projection. The migration is live: raw
  browser table access returns `401`, unsigned private-object access returns `400`, exact authorized
  reads pass, and cross-client scope returns `403`.
- Filming plans: current Pages calls the live staff-gated `filming-plans` Edge Function and no longer
  calls raw PostgREST, subscribes anonymously to table changes, or falls back to the Sheet. The
  `migrations/2026-07-14-f88-safe-sensitive-read-revocations.sql` table revoke is already live.
  `clients` is deliberately not in that safe-subset migration:
  Production still calls `_prodRestRows('clients', ...)` and needs a scoped projection first.
- PTO HR data: the SPA does **not** call PostgREST for `pto_members`, `pto_requests`, or
  `pto_adjustments`. The live base migration enables RLS with no anon/authenticated policies,
  revokes both browser roles, grants service role only, and exposes only the staff-authenticated
  `pto` projection; go-live readback verified that boundary. The candidate hardening delta reasserts
  the same boundary, adds only service-role RPC execution, and writes no HR rows or flag state, but
  is not yet claimed live.
- Workload plan dates: the SPA does **not** call PostgREST for `workload_plan`; the live
  service-role-only table is reachable only through the staff-authenticated `workload-plan`
  projection/writer. Historical 2026-07-20 release proof confirmed Creative `403` for both list and
  set. Candidate source supersedes only that list policy after manual deployment: Creative may read
  the same global projection but set remains `403`; direct browser-table access remains denied. The
  literal REST-table inventory remains 9.
