# Supabase — current truth

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. The inbound webhook remains, and STEP 7 credential revocation is still owner-gated. Earlier Linear topology, provider-write and authority statements below are retained for provenance and are superseded by this cutoff state. Legacy symbols, IDs, stored rows and endpoint definitions may remain without being live work paths. This correction does not re-verify unrelated counts, versions or historical findings. See [cutoff record](../ops/LINEAR_CUTOFF_RUNBOOK.md).

> Last verified: 2026-12-15 @ c685a24 (Restamp only: the automated checks in test/truth-sync.js pass against this commit, the prose below was not re-read. Earlier stamp: 2026-10-23 @ db3bf24; GitHub commit 7065095; the history restarted on GitLab, and the snapshot db3bf24 of 13 Nov carries that commit's verified tree. Not re-verified on the restamp.) — a live read-only re-read (Supabase list and SELECT calls
> only, nothing written) of this document's countable current-state claims: the Edge Function
> list, every `syncview_runtime_flags` key, the row counts of the main tables, the two event
> ledgers' `source` breakdown, `client_access` token coverage and the frozen Workload mirror.
> **Drift found and corrected in place, each marked `Corrected 2026-10-23`:** live Edge Functions
> 64 (was 47), `calendar_posts` 18,429 rows, `sample_reviews` 9,152, `workload_plan` 576,
> `deliverables` 7,626, `batches` 1,985, `db`-source ledger rows 56 + 1, runtime flag rows 45
> (was 27), `linear_inbound_enabled` no longer exists. Confirmed unchanged: the Workload mirror
> is still frozen at 3,836 rows with newest `synced_at` 2026-09-21 14:50:16Z, `prod_authority`
> is SyncView for both teams, `linear_outbound_enabled` is off, `linear_legacy_parity_enabled` is
> false, and no `client_access` row has a blank `review_token`. NOT re-verified this pass: the
> F27 install receipts, the access findings, the Slice 4/5 deploy provenance, grants and RLS, the
> write-contract and thumbnail-rotation behaviour, the measured read-path timings, and the
> backup/PITR/disk/billing section. Earlier stamp (2026-09-23 @ 344006c5) covered the same
> kinds of counts; its corrections stay in place below.
>
> Earlier stamp, retained for provenance: 2026-08-24 @ c7f088a + scoped 2026-09-10 re-measurement of the two event
> ledgers (row counts and the `source` breakdown, which corrected a "100% `source='ui'`"
> claim that was never true) and the `kasper_urgent_ping_enabled` flag + the
> fully-installed ledger trigger (see the runtime-flags and event-ledger bullets)
> + scoped kasper_ad_performance v2 and v3 additions (see
> callouts below) + scoped F27 verification 2026-08-02 @ 968a895 + Slice 5 read path LIVE
> (`migrations/2026-07-25-slice5-production-read-path.sql` applied 2026-07-26 ~23:45Z pinned to
> `f3cf20e`: view v2 single-detoast body + `deliverables_updated_at_idx`, 46 columns / grants /
> `security_barrier` read back; measured 1,273→392 ms per full page; Slice 5 introduced through
> `production-write` v26/run `30226070558` and is now served by F27 closure v27; TEST drills still owed)
> + Slice 4 live (five migrations applied 2026-07-24 ~22:00Z
> pinned to `1738ad3`; `linear-outbound` → `production-write` → `production-comments` →
> `production-archive` deployed from `1738ad3` via run `30129490033`; F42 linked-cohort import
> executed 2026-07-25) + F27 installed and production-verified on 2026-08-02
> (attempt 2 entered from the retained 2026-08-01 Section 7 boundary; migration/self-probe,
> four protected closure readbacks, reserved drill, and packaged final verification all PASS)
> + Phase-3 Order-1 reconciliation + Workload Creative read-only plan
> candidate (plan-date effective schema/grants and v2 live; exact correction provenance F147; #850
> write gateway deployed dark; candidate function source requires manual deployment)
> Live facts from `docs/audits/2026-07-05-supabase.md` (verified 2026-07-05) unless noted.

> **Scoped F27 update:** attempt-2 owner/window receipts on 2026-08-02 establish
> the installed contract, pinned function versions, restored parity, and ACTIVE
> monitor-only reconciler posture described below. They do not refresh unrelated
> Supabase facts retained from the earlier dated evidence.

> **Scoped kasper_ad_performance_daily addition (2026-08-24):**
> `migrations/2026-08-24-kasper-ad-performance.sql` adds one new standalone table (see the Tables
> section below). **Applied to production 2026-08-24** via `supabase db query --linked`; readback
> confirmed all 9 columns and that `service_role` holds exactly SELECT/INSERT/UPDATE with no
> anon/authenticated grant. It changes no existing table, flag, or authority value. This scoped note
> does not refresh unrelated Supabase facts retained from earlier dated evidence.

> **Scoped kasper_ad_performance v2 addition (2026-08-24):**
> `migrations/2026-08-24-kasper-ad-performance-v2.sql` adds two new standalone tables (see the
> Tables section below): `kasper_ad_performance_by_ad_daily` (per-ad breakdown of the existing
> daily metrics) and `kasper_ad_leads` (per-lead HubSpot funnel status — carries real PII, name +
> email). Same locked-down posture as `kasper_ad_performance_daily`. **Applied to production
> 2026-08-24** via `supabase db query --linked`; readback confirmed both tables and that
> `service_role` holds exactly SELECT/INSERT/UPDATE on each with no anon/authenticated grant. It
> changes no existing table, flag, or authority value. This scoped note does not refresh unrelated
> Supabase facts retained from earlier dated evidence.

> **Scoped kasper_ad_performance v3 addition (2026-08-24):**
> `migrations/2026-08-24-kasper-ad-performance-unfinished-leads.sql` adds one new standalone table
> (see the Tables section below): `kasper_ad_unfinished_leads` (people who started the iClosed
> booking flow but never finished — carries real PII, name/email/phone). Same locked-down posture
> as the other `kasper_ad_*` tables. **Applied to production 2026-08-24** via
> `supabase db query --linked`; readback confirmed the table and that `service_role` holds exactly
> SELECT/INSERT/UPDATE with no anon/authenticated grant. It changes no existing table, flag, or
> authority value. This scoped note does not refresh unrelated Supabase facts retained from earlier
> dated evidence.

> **Scoped Hiring Process sidecar (2026-08-25; private capture/review live, invitation delivery
> default-off):**
> `migrations/2026-08-24-hiring-applications.sql` installed a separate private application mirror,
> invite-job outbox, and minimal event ledger. The `hiring_invites_enabled` row is exactly false;
> an existing, malformed, or enabled value would have aborted the migration rather than being
> adopted or overwritten. **Corrected 2026-09-21: that was the install-time value. Live, the
> row reads `{"enabled": true}` (updated 2026-08-28T23:49Z) and `hiring_practical_tests_enabled`
> reads `{"enabled": true}` (updated 2026-09-16T14:21Z), so candidate email and practical-test
> mail are sent for the editor hire; the dispatchers are in `docs/truth/N8N.md`.** Both `hiring-applications` and the server-to-server
> `hiring-automation` bridge are deployed. The active n8n capture workflow mirrors only the
> dedicated application event and alerts Kasper; a strict branch in the existing iClosed booked-call
> receiver records only the dedicated interview booking. The invitation dispatcher remains inactive
> and the false flag prevents candidate email. The applied authorization and output-name-qualification
> deltas keep the one-shot receipt and state transitions fail-closed.

## Tables

**Corrected 2026-09-21:** The older Linear-cache/provider descriptions are historical. Video and graphics Workload now use the native snapshot, and normal outbound/parity delivery is off. Stored Linear IDs and outbox rows remain data, not live-authority evidence.

See `docs/truth/ENDPOINTS.md` for the access inventory. Highlights:

> **READ-ACCESS BLOCKER (F88; pre-thumbnail-remediation live census 2026-07-14).** Of 37 exposed table paths, 20
> have nonempty rows selectable with the browser publishable key, including cross-client operational
> rows/events, rosters/mappings, reports, filming plans, and thumbnail revision metadata. Client
> tokens gate SPA behavior only; direct PostgREST does not consult them. The owner must explicitly
> accept every exposed field as public (with legal/client review) or replace raw policies with
> principal/client/role-scoped projections. F86 specifically requires minimizing raw staff/client
> tables. B1 proved anonymous writes were denied; it did not prove read confidentiality. This was
> not rerun as a 37-path census after thumbnail remediation, so the historical count remains the
> baseline and systemic F88 stays open.
>
> **Thumbnail v2 remediation verified live; F83 closed 2026-07-14:** the migration revoked raw
> anon/authenticated reads, and a browser-key table request now returns `401`. Unsigned private-object
> access returns `400`; the SPA instead uses a principal/card-scoped Edge reader that returns only
> short-lived signed images. Exact authorized reads pass and cross-client scope returns `403`.
>
> **F88 safe-subset remediation (partly live):**
> `migrations/2026-07-14-f88-safe-sensitive-read-revocations.sql` repeatably revokes anon SELECT
> from `thumbnail_media_revisions`, `social_media_managers`, `smm_weekly_reports`, and
> `filming_plans`. Anonymous reads to the thumbnail and both weekly-report tables now return `401`.
> The gated filming-plan Edge reader is live and denies a missing/wrong key with `401`; its protected
> browser caller is staged here, so the table revoke must wait for the Pages caller to merge. The
> migration deliberately leaves `clients` alone: Production
> still reads it directly through `_prodRestRows('clients', ...)`. The other direct-use tables named
> in F88 likewise remain separate projection work.

- `calendar_posts` — main calendar store. **Corrected 2026-10-23: 18,429 rows live** (it was 12,647 on 2026-09-23 and the "~3.4k" before that). **Corrected 2026-09-23: 12,647 rows live, not the
  "~3.4k" this line claimed.** The store has roughly quadrupled since that count was taken; the
  TEST-share and archived-share figures that used to sit here were not re-derived this pass, so
  they are removed rather than carried forward as if measured.
- `sample_reviews` — SXR store. **Corrected 2026-10-23: 9,152 rows live** (7,318 on 2026-09-23). **Corrected 2026-09-23: 7,318 rows live**, so "barely adopted by
  real clients" is no longer a safe reading of this table; the per-client split was not measured
  this pass. Referenced in code via `SXR_TABLE`.
- `workload_issues` — **read-only mirror** of Linear; 3,836 rows, 2,097 of them active
  (2026-09-23). **Corrected 2026-09-23: this mirror is FROZEN, not maintained.** Its only writer,
  the n8n `SyncView Workload — Reconcile` workflow, was deactivated 2026-09-21; the newest
  `synced_at` in the table is `2026-09-21 14:50:16Z` and has not moved since. Anything that reads
  this table — including Workload's `synced_at` watermark poll — is reading a fixed snapshot, which
  in the browser is indistinguishable from a healthy quiet system. See `docs/truth/N8N.md`.
  **But the Workload board does not read it** (supervisor re-check, same day): the board loads
  `workload_native_snapshot_v1()`, live 6,734 rows all `source: native` with `legacy_teams: []`,
  and its live poll never reads the watermark. The frozen table is left only to a diagnostic and
  unreachable legacy code; see the second correction in `docs/truth/APP.md`.
  (4 teams present: VID/GRA/CON/STR; the "56 messy `client_name` variants" count is from the older
  evidence and was not re-derived — normalize via `wlNormalizeClient()` regardless.)
- `workload_plan` — **live internal sidecar**, keyed by stable sub-issue id, with normalized
  client scope, nullable `plan_date`, and server-owned update attribution/time. It intentionally has
  no foreign key or added column on the rebuildable `workload_issues` mirror. Live readback shows
  RLS with zero policies, no browser PostgREST privilege, and service-role
  SELECT/INSERT/UPDATE only; DELETE/TRUNCATE/REFERENCES/TRIGGER are explicitly revoked.
  **Corrected 2026-10-23: 576 saved plan rows now.** **Corrected 2026-09-23: the table is no longer empty — it holds 408 saved plan rows.** "Exact
  release cleanup left the table empty" described the state at release and is now history; do not
  treat an empty read as the expected one. F147 tracks which exact SQL correction artifact
  established those effective grants.
- `kasper_ad_performance_daily` — **live, applied 2026-08-24.** One row per UTC day of Kasper's
  Meta prospecting campaign (raw spend/impressions/clicks/landing-page-views plus iClosed booking
  counts, both including and excluding cancellations). Same posture as `workload_plan`: RLS enabled,
  zero anon/authenticated policy or grant, service-role SELECT/INSERT/UPDATE only, DELETE/TRUNCATE/
  REFERENCES/TRIGGER revoked even from service role — readback-confirmed live. Only raw counts are
  stored — CPC, conversion rate, and cost-per-booking are computed at read time by
  `kasper-ad-performance-read`, never persisted. Written by the `Kasper Ad Performance — Daily Pull`
  n8n workflow on a 2x/day cron; read only by the admin-gated Edge Function behind the Kasper tab's
  Ad Performance panel (merged and live in `index.html` on `main` via #1127).
- `ads_hub_daily`, `ads_hub_entities`, `ads_hub_weekly_reach`, `ads_hub_refresh_log` — **added 2026-11-23, applied only when the Ads Hub migration is applied** (`20261123230000_ads_hub.sql`). Raw daily Meta numbers per ad, the campaign/ad set/ad list, unique weekly reach and one row per refresh run. Same locked posture as the Kasper ad tables: RLS on, no browser-role policy or grant, `service_role` select/insert/update only. Read only by the admin-gated `ads-hub-read`; written by `ads-hub-refresh` or the connector stopgap. See `docs/ops/ADS_HUB.md`.
- `note_reactions` on `calendar_posts` and `sample_reviews` — **added 2026-12-22, applied only when its migration is applied** (`20261222000000_note_reactions.sql`). The emojis staff put on the card's notes, one entry per person and emoji. Read with the card, like its notes; written only by `note_reaction_set` (service_role only) through `note-reactions`.
- `frame_note_ticks` — **added 2026-12-23, there only when its migration is applied** (`20261224000000_frame_note_ticks.sql`). The editor's Done, or "Can't do it" with why, on one Frame.io note. RLS on, no browser-role grant; read and written only by `frame-notes` (`service_role`).
- `card_history_kept_v1`, `write_refusal_diagnostics.staff_names_v1` — **added 2026-12-23, there only when their migration is applied** (`20261223180000`). The first keeps what a card's history needs from cleaned-up `card_change_journal` rows (`20261223190000`), the second who had a reported problem. RLS on, no role may read either; asked through `card_history_v1` and `site_problems_v1` (`service_role` only). See `docs/ops/SITE_LOGGING.md`.
- `staff_usage_events` — **added 2026-12-21, applied only when its migration is applied** (`20261221233000_staff_usage.sql`). One row per page or tab a staff member opens (with its load time) and per SMM approval or change request (with its tab). RLS on, no browser-role grant, `service_role` select/insert only; written by `staff-usage`, kept 180 days. See `docs/ops/STAFF_USAGE.md`.
- `monthly_checkin_list`, `monthly_checkin_send_v1` — **live, applied 2026-12-30** (`20261230150000_monthly_checkin_list.sql`, then `20261230160000_monthly_checkin_cc.sql` and `20261230170000_monthly_checkin_slack.sql`). Who gets the monthly check-in email, and the view n8n reads. RLS on, no browser-role grant, `service_role` only. See `docs/ops/NEW_CLIENT_ONBOARDING.md` 6j.
- `projects_hub_projects`, `projects_hub_updates`, `projects_hub_tasks` — **added 2026-11-24, applied only when the Projects Hub migration is applied** (`20261124170000_projects_hub.sql`). Projects, what happened on them and tasks, with a free-form `details` object per row. Locked like the Ads Hub tables: RLS on, no browser-role grant, `service_role` only; written by the owner's agent, read by the admin-gated `projects-hub-read`. See `docs/ops/PROJECTS_HUB.md`.
- `kasper_ad_performance_by_ad_daily` — **live, applied 2026-08-24.** Same shape as
  `kasper_ad_performance_daily` plus an `ad_name` dimension (PK `(date, ad_name)`), joined to
  iClosed bookings via `utm_content`, matched with a trailing `| COPY N` suffix stripped from
  Meta's `ad_name` (Meta appends this when an ad is split for delivery testing; the booking's UTM
  tag is never updated to match) — same grouping `iclosed_bookings.py` already used locally for its
  own per-ad breakdown. Same locked-down posture. Read by `kasper-ad-performance-read`'s `by_ad`
  field; written by the same n8n workflow's per-ad Meta pull.
- `kasper_ad_leads` — **live, applied 2026-08-24. Carries real PII (lead name + email).** One
  row per iClosed booking for the prospecting campaign, with `iclosed_status` and
  `hubspot_lifecyclestage` synced from the matching HubSpot contact (joined by email) so the
  dashboard can show real funnel outcome — "customer" in `hubspot_lifecyclestage` is the actual
  closed-deal signal, not just "booked". Same locked-down posture as the other two tables. The
  reading Edge Function logs aggregate counts only, never a row's name or email (see
  `test/kasper-ad-performance-auth.js`).
- `kasper_ad_unfinished_leads` — **applied 2026-08-24, n8n writer credential-wired and proven
  2026-08-25. Carries real PII (name/email/phone).** PK `lead_key`. One row per abandoned iClosed
  booking (prospecting campaign, still pending follow-up), mirrored from n8n's own
  `booking_recovery` Data Table rather than a new capture path — that table is fed by the
  pre-existing "Sales — Booking Recovery Capture (iClosed)"/"Dispatch" workflows.
  `email_sent_at`/`sms_sent_at` are set once the recovery email/SMS actually sends. Same
  locked-down posture as the other three `kasper_ad_*` tables. Read by
  `kasper-ad-performance-read`'s `unfinished_leads` field (deployed); written by a new independent
  branch on the `Kasper Ad Performance — Daily Pull` n8n workflow — rebuilt twice same-week to
  `6OtjILbhkYLY6yVE` (superseding `CdCYzye6Khp6x5A6`, itself superseding `BKl9OFVMb4VS2IHf`).
  **Corrected 2026-09-23: `6OtjILbhkYLY6yVE` is no longer the live workflow.** The live, active
  `Kasper Ad Performance — Daily Pull` is `2Ax4c78jgI7roXzv` (created/published 2026-09-02,
  15 nodes, active version `74798eb9-6b7f-449a-a526-64c7fdfd274b`, still a schedule trigger); all
  three earlier ids are gone from the workflow list. What changed in that 2026-09-02 rebuild was
  not read this pass and is NOT claimed here — only that the id in this document was stale. The
  second 2026-08-25 rebuild fixed a real filter bug found
  2026-08-25 (`status='pending'` silently excluded already-contacted leads; fixed to exclude only
  on `suppressed_reason`) and is proven via real execution `431479`, whose branch correctly
  re-discovered and corrected 4 real leads that a manual backfill had gotten wrong — see
  `docs/truth/N8N.md` for the full writeup.
- `hiring_applications`, `hiring_invite_jobs`, and `hiring_application_events` — **private live
  schema; capture and booking status mirroring live, candidate email default-off.** The sidecar
  mirrors completed iClosed applications only after the authenticated capture path accepts a full
  verified payload, stores a single durable interview-invite job per applicant, and records minimal
  non-content audit events. Browser roles receive no direct table access. The sidecar deliberately
  does not reuse `sales_intakes`, sales webhooks, or any public browser write path. Capture rejects
  partial/stale source snapshots and increments `state_version` on each accepted fresh snapshot. The
  iClosed contact ID, not email, binds a later dedicated interview booking. A dispatcher must reread
  the default-off flag directly before claim and provider send; only a provider receipt marks an
  application `invited`. A stale dispatch is `delivery_uncertain` with no automatic resend; only a
  verified Admin may explicitly retry a confirmed pre-send failure.
- `syncview_runtime_flags` — runtime kill-switches / migration routing. Values have different
  schemas and move during cutover; **never** assume they are all TEST-only. Read them live and
  reconcile with `ROLLBACK.md` plus `docs/independence/GO_LIVE_CHECKLIST.md` before an operation.
  B0's `BEFORE UPDATE` trigger maintains `updated_at`, and the separate `flag_flips` trigger records
  old/new value plus actor/time; read both after every change. Canonical `prod_authority` sides are
  only `linear`/`syncview`. F55 remains open because several backends also accept legacy `supabase`
  while the browser rejects it; do not use that alias.
  **Corrected 2026-10-23: 45 flag rows exist now, and `linear_inbound_enabled` is no longer among them** (the Linear inbound lane is gone). The readings below are from 2026-09-23 unless restated: `prod_authority`, `linear_outbound_enabled`, `linear_legacy_parity_enabled` and `native_card_materialization` (`hold`) were re-read 2026-10-23 and match. **Re-read live 2026-09-23 — 27 flag rows exist, and this bullet named only 5 of them.** The
  material readings, all read-only:
  `prod_authority` is `{"video":"syncview","graphics":"syncview"}` (both teams SyncView-owned since
  2026-08-28; any statement anywhere in `docs/truth/` that a team is "presently Linear-authoritative"
  is stale); `linear_outbound_enabled` is `{"mode":"off"}` and `linear_legacy_parity_enabled` is
  `{"enabled": false}`, both set 2026-09-20 at the cutoff; `linear_inbound_enabled` was
  `{"enabled": true}` at that read and is `{"enabled": false}` since 2026-09-23T14:02Z (read live
  2026-09-24 for the BRIEFING re-verification). Nine native-cutover flags the older text never mentioned are live and carry
  the current work topology: `native_intake_epochs`, `native_assignment_epochs`,
  `production_native_ordinary_receipts`, `production_native_identifier_mint` and
  `production_native_label_catalog` all read `native`; `native_brief_media` reads `required`;
  `native_card_materialization` reads `hold`. Also live and previously unlisted:
  `client_comment_gateway_enabled`, `description_image_upload_enabled`, `public_intake_enabled`,
  `quiz_intake_enabled` and `write_ui_overdue_due_bump`, all `{"enabled": true}`.
  Named flags carried forward from the older text and re-read this pass:
  `write_ui_reroute_clients` (write-UI reroute allowlist; re-measured 2026-09-23 and the FULL-roster
  claim STILL HOLDS — 43 enrolled slugs against 43 `active=true` clients, set-equal in both
  directions, no ghosts. A missing/unreadable read
  now routes a live write NATIVE rather than to the legacy lane, owner decision 2026-09-07, LX-C /
  OPEN_REPAIRS 175; the allowlist still answers factually for the outbox drain) and `pto_v1` (staff PTO
  tracker, live ON since 2026-07-15, owner decision D-36).
  Added 2026-09-10: `kasper_urgent_ping_enabled`, the Kasper-approval URGENT ping switch.
  It takes EITHER shape — `{"clients": […]}` for a roster or `{"enabled": true}` for
  everyone — and everything else, including an unknown client, reads as OFF. It went in
  as a one-client roster and was widened to `{"enabled": true}` the same day on the
  owner's instruction, so it is ON for all clients now. The browser re-reads it at CLICK
  time rather than caching at boot, so flipping it off contains open tabs without a
  reload. Rollback row in `ROLLBACK.md` §2.
- Event ledgers `sample_review_events` + `calendar_post_events`. **This entry said
  "~22k rows / ~473 rows, 100% `source='ui'` to date … inbound/reconcile bypass the
  ledger". All three parts were wrong**, and the counts by roughly 80x. Re-measured
  2026-09-10 by grouping each table on `source`:

  Snapshot **re-derived 2026-09-23 ~01:30Z** — these are live counts and the `ui` column
  moves continuously, so treat the shape as the finding and re-derive the numbers
  rather than quoting these:

  | | rows | `ui` | other sources |
  |---|---|---|---|
  | `calendar_post_events` | **47,091** | 37,537 (80%) | `calendar-reorder` 6,355 · `reconcile` **2,429** · `native-bridge` **468** · `linear` 230 · `calendar-upsert` 58 · `db` 12 · `sql` 2 |
  | `sample_review_events` | **65,017** | 64,863 (99.8%) | `sample-review-reorder` 81 · `reconcile` **72** · `db` 1 |

  **New 2026-09-23: `native-bridge` is a source this table did not have at the 2026-09-10 count.**
  It is the busiest non-`ui` writer still advancing on the calendar side (latest row
  2026-09-23 01:04Z, seconds behind the latest `ui` row), which is what you would expect now that
  native writes carry the work. `reconcile` last wrote **2026-09-18 15:46Z** on the calendar and
  2026-09-14 on samples and has been silent since, consistent with the reconcilers' retirement.

  So `reconcile` did NOT bypass the ledger: it wrote 2,429 calendar and 72
  sample events, continuously from 2026-07-07 until its retirement (OPEN_REPAIRS 238). **The mechanism is worth knowing, because it is not what the
  old wording assumed.** The reconciler wrote no events itself; it set the header
  `X-Syncview-Source: reconcile` and POSTed through the ordinary writer, and the
  WRITER logs the change under whatever source the caller declared. Ledger
  coverage is therefore a property of the ROUTE, not of the caller.

  **What the 2026-07-07 date does and does not establish.** `upsertUrlForClient`
  sends each client to the edge function or to the legacy n8n lane, per
  `calendar_upsert_ef_clients` for the calendar and `sample_review_ef_clients`
  for Samples, so `source='reconcile'` appears as clients are enrolled onto the
  EF. It is tempting to read that as "before this, reconciler writes were
  invisible". **Do not** — the retained legacy writer
  (`n8n-backups/sample-review-upsert.2026-06-25.initial.json`) also appends
  `sample_review_events`, with `source: 'ui'` HARD-CODED. A reconcile routed
  through it would therefore have been recorded and mis-attributed, not lost.

  So 2026-07-07 marks when source ATTRIBUTION became truthful, not when ledger
  coverage began, and some share of the `ui` rows before it are very likely
  reconciler writes wearing the wrong label. How large a share is not known and
  is not derivable from the `source` column, which is the point: it is the
  column that was lying. Whether "reconcile bypasses the ledger" was ever true
  is therefore open, not settled. A `linear`
  source wrote 230 calendar rows between 2026-07-06 and 2026-07-11 and has been
  silent since. Do not reason from "the ledger is UI-only" — a session did, and the
  conclusion it drew about `deliverable_events` (Track B) inheriting a bypass rested
  on a premise that was never true. Track B still must not be bypassable, but that is
  a requirement, not an inherited property.

  `db` is the Kasper urgent ping's source. **Corrected 2026-10-23: 56 calendar rows and 1 sample row now, newest 2026-10-22.** **Corrected 2026-09-23: there are 13 such rows now
  (12 calendar + 1 sample), not the 3 this paragraph described**, and the newest is
  2026-09-22 19:16Z — so `db` is an ongoing writer, not the frozen set of deliberate proof rows
  the older wording implied. The original three remain what they were: one
  backfill of the ping that predated the triggers, and one end-to-end verification
  on EACH surface, both deliberately retained and labelled `LedgerVerification`.
  What produced the other ten was not traced this pass.
  Both surfaces were proved the same way and separately: a real marker write to
  the live `calendar-upsert` and to the live `sample-review-upsert`, each followed
  by reading the row the trigger wrote. Samples is a distinct code path into a
  distinct table, so a Calendar-only drill would have proved nothing about it.

  **The ledger write is BEST EFFORT, by design, and marker count is NOT a
  guaranteed match for ledger count.** The trigger body swallows every exception
  (`migrations/2026-09-10-kasper-urgent-ping-ledger.sql`), so a future schema or
  privilege change on the events tables loses the audit row rather than failing
  the client's save. That trade is deliberate — a ledger row is never worth a
  refused approval — but it means "attached" is not "guaranteed". Reconcile a gap
  against `kasper_urgent_pinged_at` on the cards, which is the durable record; do
  not assume parity.
  See `migrations/2026-09-10-kasper-urgent-ping-ledger.sql` and OPEN_REPAIRS 195.
- Track B tables (`batches`, `deliverables`, `deliverable_events`, `clients`, `team_members`)
  are additive; read by the visible Linear mirror's internal `production` boot.
- F27 is installed. Attempt 2 on 2026-08-02 entered from the exact retained
  Section 7 boundary left by the real 2026-08-01 failed attempt. The migration
  applied exactly once with transaction/self-probe PASS; immediate verify-after
  preserved all 661 queue rows, left zero probe residue and a zero flag-flip
  delta, and matched post-contract SHA-256
  `7bbfbedc30fb12674d7f581e80efd92c7a82352e2387fd52120f531a5cdb04ff`.
  The installed contract includes the rollback/intent ledgers, per-team
  generation fence and hold, guarded begin/classify/replay/finalize functions,
  and permanent audit. The final production receipt reported 0 open rollbacks,
  0 replay-eligible work, and exactly one retained completed reserved drill.
  The 2026-08-01 Section 7 event remains historical evidence, not current state.
- `thumbnail_media_revisions` stores private baseline/latest metadata and Storage object paths for
  Calendar/Samples continuous Drive-thumbnail history (with the older graphic-tweak capture as a
  fast path). Browser SELECT is removed by the 2026-07-14 migration;
  the private bucket remains non-public. `thumbnail-revision-read` is the only browser comparison
  projection and binds one authenticated principal to one surface/client/card before signing the
  two image objects for five minutes.

## Write contract (calendar/SXR upsert paths)

- Payload shape `{client, post|sample, comments_base_at}`; `__CLEAR_LINK__` sentinel clears
  a Linear link; a guard gauntlet exists in n8n and is ported to the EFs.
- Candidate source gives all six browser writer EFs one fail-closed policy: exactly one configured
  staff/automation key or active client token scoped to the written client; the server derives
  attribution and ignores caller actor/role claims. `calendar-reorder`, `sample-review-reorder`,
  `templates-save`, and `caption-prompts-save` are live with missing/wrong-key `401` and restored
  TEST allow proof. `calendar-upsert` and `sample-review-upsert` are ⛔ FROZEN OWNER-UN-GATED live
  (2026-07-15 double-outage directive — see the AGENTS.md callout and the ROLLBACK.md F35 row): the
  live functions are intentionally tokenless so existing client review links keep saving. DO NOT
  deploy or re-gate them — not even "atomically after merge" — without the owner's explicit
  approval AND confirmed fresh-link re-issue for every active client. Direct legacy n8n writers
  remain F67.
- The EF ports string-extract 11 symbols from `index.html` **by name** (`grabFunc`) — renaming
  those symbols silently breaks the port. Check `supabase/functions/` before renaming
  anything the write path touches.
- Known dropped field: SXR writes `kasper_finish_log` but the column doesn't exist on
  `sample_reviews` and the EF allow-list omits it (calendar has both). Data is lost silently.
- Thumbnail v2 uses server-owned `thumb_rev` for cross-viewer cache invalidation. The additive
  database triggers mint for enrolled clients on media assignment (including a same-value
  assignment) and when graphics leave `Tweaks Needed`; the two upsert EFs mint before responding.
  They also enroll active Drive thumbnails in continuous watches; a bounded service-role repair RPC
  fills older-path gaps. A confirmed scanner change is rotated in one locked transaction: close the
  Previous/Current pair, bump the exact source row's `thumb_rev`/`updated_at`, and install Current as
  the next pending baseline. That reaches open tabs through their existing realtime row and keeps
  later replacements detectable even when no SyncView write occurs.

## Workload internal plan-date contract (live)

- In the current live release, Linear `due_date` remains display-only in Workload. The
  `workload_plan.plan_date` is an
  independent Admin/SMM-owned scheduling value keyed by the exact sub-issue id; clearing it restores
  the item-local automatic day derived from the mirrored deadline.
- The browser never calls `workload_plan` through PostgREST. It uses the staff-authenticated
  `workload-plan` Edge Function. Candidate source allows Admin/SMM/Creative to list the same global
  plan projection, while only Admin/SMM may set or clear an internal plan day. Creative receives no
  enabled browser planning controls or drag handles, and the server validates an active sub-issue and normalized client
  scope before every service-role write. The list widening is not live until this exact function
  source is manually deployed.
- The Workload actual-count contract requires the function to report the number of rows it actually
  wrote, not the number requested, and the browser to require exactly one. A short count, non-OK
  response, or malformed result reverts the optimistic date and notifies the user. Workload guards
  use Workload-specific names; F141 remains reserved for the Samples reorder finding.
- The projection uses stable issue-id keyset pages and rejects partial-list success. Browser reads
  and writes have bounded abort timers; only the newest overlapping refresh may publish state.
  Ordinary read failures retain a last-good snapshot with editing paused, while `401`/`403`
  responses purge the private plan projection instead of leaving revoked data visible.
- This path has no n8n or Linear-write fallback and no runtime flag. The migration, v2 function, and
  browser caller are live; the candidate list widening is not. Historical 2026-07-20 release proof
  covered a pre-write `409 issue_not_writable` browser revert/notify, Creative `403` on list and set,
  one actual-row save surviving a fresh list, clear to due-date fallback, exact row cleanup, and
  unchanged runtime flags.

## Workload Linear metadata/deadline contract (candidate; not live)

**Corrected 2026-09-21:** The older Linear-cache/provider descriptions are historical. Video and graphics Workload now use the native snapshot, and normal outbound/parity delivery is off. Stored Linear IDs and outbox rows remain data, not live-authority evidence.

- `workload-linear` is an isolated deliberate-manual Edge Function. Admin/SMM/Creative may request
  exact due-date and `2× Workload` / `3× Workload` metadata for at most 100 unique active
  sub-issue ids; only Admin/SMM may call `set_due_date`. It uses the shared browser-write auth
  helper and `LINEAR_MIRROR_API_KEY`, never `production-write`, n8n, a frozen client writer, or a
  runtime flag.
- Metadata is alias-batched 20 ids at a time and reports honest requested/returned/completeness
  counts. Missing GraphQL aliases, errors, malformed/truncated label connections, or an omitted
  due-date field keep `complete=false`; the browser rejects that chunk instead of silently
  downgrading a weighted item to one unit.
- A due write validates the exact active mirrored sub-issue/client before Linear and requires an
  exact returned issue id and due date. Only after that commit does it make a 2.5-second bounded
  update to `workload_issues.due_date`, `linear_updated_at`, and `synced_at`. The selected-row count
  is the actual mirror count. Zero/multiple/timed-out mirror rows return success with
  `mirror_pending=true` because a confirmed Linear commit must not be reversed or reported as a
  failure; the normal mirror reader converges it later.
- No migration or grant change is required. The function is absent from `supabase/config.toml` and
  has no CI deployment path. Deploy only after merge from the exact SHA with `--no-verify-jwt`,
  fingerprint readback, and a private TEST drill.

## Edge Functions

**Corrected 2026-10-23: 64 live functions** (read from the project's function list; the 47 below was the 2026-09-30 count). **Atlas catalog correction, 2026-09-30:** 47 live functions (Atlas count updated to 64 on 2026-10-23), 46 source entrypoint folders here and one shared helper folder. `fp-tab-test` has source in synchro-pipelines (`pipeline-google` moved here 2026-10-16, see below); `doctors-partial-capture` has no traced source in the four checked repo trees. `linear-inbound` and `linear-outbound` remain source-only and are absent live. [Atlas](../ATLAS.md#edge-functions) lists presence, versions and release lanes. Older release receipts below keep their original dates.

Client/staff verifier truth is also not ready for enforcement: F87 records missing request controls,
uniform denials, bounded event retention, and explicit audit-outage behavior. F89 proves
`client_access_events.ok` means access-allowed rather than credential-valid; the current seven-day
window has zero valid-token events and cannot satisfy the spec's active-client validation gate.

**`client_access` had no writer at all** (found 2026-08-04). Every row in it was created by the
one-time 2026-07-05/06 B0 seed (`scripts/b0-seed-auth-scaffold.js`), so a client whose roster row
postdated that seed had no `review_token` and `client-review-link` refused their share link with
`review_token_missing`. At 2026-08-04 exactly one active client was in that state.

**Corrected 2026-09-23: the gap is closed on the data, though this pass did not establish which
layer closed it.** **Corrected 2026-10-23: `client_access` holds 44 rows, none has a blank `review_token`, and a roster-to-access anti-join returns 0 active clients without a row** (6 inactive roster entries have none). A live left join of the roster against `client_access` returned, on 2026-09-23, **43 rows for 43
active clients, zero missing and zero blank `review_token`** — so the one affected client now has a
token and nothing currently active is refused for `review_token_missing`. Read the "no writer at
all" sentence as the 2026-08-04 finding, not as today's state. Whether the roster-insert trigger,
the on-demand mint, or a manual run of the script filled it was NOT determined here, so the
provisioning layers below are still described as candidates. The candidate fix
provisions at three layers (roster-insert trigger in the source-only
`migrations/2026-08-04-client-access-auto-provision.sql`, on-demand minting in the deliberate-manual
`client-review-link`, and `scripts/provision-client-access.js`), and none of them can rotate: writes
are INSERT / `ON CONFLICT DO NOTHING`, and the single UPDATE is guarded on the stored token being
blank. Rotation stays owner-gated behind full re-issue (F35).

The client-entry review candidate narrows the browser boundary without changing
`auth_enforcement`: requests carrying `strict: true` require a current token and an active client
regardless of permissive mode. `client-token-verify` resolves `client_access` plus its referenced
`clients` row in one joined PostgREST statement, so token/current-active proof is not split across
two snapshots. A successful strict response carries the explicit
`syncview-client-entry-v1` protocol, `strict: true`, `active: true`, exact view/slug, and canonical
display name; strict denials remain non-enumerating. Non-strict callers retain the existing
permissive-window behavior, so this does not claim F87/F89 or global token enforcement closed.
The function has no CI deploy path: deploy/read back the exact reviewed source and pass the
synthetic/TEST strict-protocol matrix before the matching Pages caller is served. The browser rejects
the old response shape, making an inverted rollout fail closed but visibly unavailable.

PR #850 superseded closed-unmerged #813 without broadening the workflow's push paths:
`linear-outbound` and `production-write` remain absent from the merge/push trigger and deploy only
from a manual `workflow_dispatch` pinned to one exact 40-character SHA already on `main`. The
current F27 closure identity was read back at the 2026-08-02 window close from
exact `main@968a895108beb2a2c41e86bb8b788115e35b14a0`. P.3 established
`linear-inbound` v40. Section 4 run `30763278795` dispatched exactly once and
completed successfully; independent provider readback returned 4 PASS / 0 FAIL /
0 ERROR for `linear-outbound` v35, `production-write` v27,
`deliverable-write` v26, and `batch-write` v26, with exact-four aggregate
SHA-256 `33cc19f9f91aea9a288230f1979abd6ee1afbcc14cf905f5a406b9e12258868f`.
The 2026-07-26 v26 production-write run, the 2026-07-24 run, and the earlier
`main@9d76df6` run remain superseded historical evidence. An ordinary
merge/push still deploys neither manually gated function. `calendar-upsert` and
`sample-review-upsert` remained frozen and unchanged throughout the F27 window.

App-called endpoints are in `docs/truth/ENDPOINTS.md`. **Corrected by Atlas, 2026-09-30: this repo has 46 function entrypoints and the live inventory is 47**, with the differences listed above. The earlier 2026-09-23 census was 38/38, superseding the 35/35 claim after the 2026-08-25
`hiring-applications` / `hiring-automation` deployments. The three added since are
`description-image-upload`, `notify`, and `write-diagnostics` — the last deployed 2026-09-23 as the
private WR-101 refusal-receipt endpoint (`functions/v1/write-diagnostics`, called by the browser,
listed in `docs/truth/ENDPOINTS.md`, OPEN_REPAIRS 101/240). Source and live sets matched at that older census; they differ now. `production-write` reads **v102** live in the Atlas catalog (2026-09-30), superseding v82 from 2026-09-23; those older
integers stay below as the release identity of their own dated receipts, not as current state. The
hiring candidate-email kill switch is NOT "exactly false" any more — see the corrected Hiring
sidecar note above;
`workload-plan` is ACTIVE v2 with the four-file deployed source closure byte-identical to merge
`fd3e0eaa`; that deployed version still denies Creative list and set. The candidate widens only list
access and requires a deliberate manual deployment after merge. The release is a paired exact-SHA
operation: deploy/read back `workload-plan` first so Creative receives the shared plan snapshot, then
deploy/read back `workload-linear`; deploying only the new gateway leaves Creative on the old
deadline-fallback calendar. Both are intentionally absent from
`supabase/config.toml`, because that shared file is a push trigger for the unrelated thumbnail
deploy workflow; the post-merge operator deploys use explicit `--no-verify-jwt` instead. The
existing onboarding deploy Action covers 8 push-safe functions plus 2 guarded manual-only
functions and still uses an unpinned latest CLI. The separate pinned `2.109.0`
thumbnail workflow deployed and read back `calendar-upsert` v32, `sample-review-upsert` v33,
`thumbnail-revision-read` v12, and `thumbnail-revision-scan` v17 from the merged release. This
F27 P.3 replaced the sole floating F27-target import (`linear-inbound`'s `esm.sh`
alias) with npm package @supabase/supabase-js version `2.49.8` and its function-local
frozen Deno v4 lock/config. The four install closures keep their existing exact `2.49.8` import
surfaces byte-identical—direct in outbound/production-write and through
`supabase/functions/_shared/b4-write.ts` for deliverable-write/batch-write—and do not claim
synthetic locks for historical deployments. The final receipt read inbound v40
back exact and fresh. Six onboarding-family functions
still float on npm `@2` and remain deliberately
untouched because their directories auto-deploy on merge. F51 therefore remains open for broader
fleet release hygiene and records that historical transitive graphs are unrecoverable. The accepted
source-exact rollback standard captures provider source/entrypoint/JWT/release, redeploys it, and
requires an independent deployed-source/JWT hash match; it does not reconstruct that graph.

The 2026-07-14 containment deployments and anonymous `401` proofs remain independently recorded in
`EXECUTION_LOG.md`. Pinned same-source run `29601466479` later refreshed all three onboarding list
readers to v26, `smm-weekly-reports` to v23, and `filming-plans` to v25 from exact
`main@9d76df6`; their fingerprints passed. The four safe-to-deploy writers above are also live and
deny missing/wrong credentials. Function versions can increment when project secrets restart
functions, so the source commit plus downloaded/server fingerprint—not the version integer
alone—is the release identity.

Thumbnail v2 is controlled by backend flag
`thumbnail_revision_v2={"mode":"off|test|on","clients":[...]}`; the verified live value is
`{"mode":"on","clients":[]}`. `off` fails the protected reader
and scanner closed and prevents v2 server token minting; `test` requires an explicit enrolled client
scope; `on` permits all clients. The scheduled scanner separately requires
`X-Syncview-Scheduler-Signature`, fails closed when its secret is absent, limits each request, and
returns aggregate counts only. Repository variable `THUMBNAIL_REVISION_SCAN_ENABLED` is live as
`true`; first scheduled run `29370658087` completed green with 239 checked and 0 failed.

## Backup and capacity truth

> **NOT re-verified 2026-09-23.** Every claim in this section needs the Supabase Dashboard or the
> billing/backup Management API surface, neither of which was reachable read-only from the
> verification sandbox. The figures below are the 2026-07-13/15 readbacks and are now more than two
> months old; treat the disk number in particular as unknown rather than current, given that
> `calendar_posts` alone has roughly quadrupled since (see Tables).

- The live project is on **Pro**, not Free. The 2026-07-13 readback showed seven completed daily
  physical backups spanning the included seven-day retention window; the newest completed that day.
- PITR was **off** at the readback. That matches the approved temporary-window policy, but means PITR
  must be explicitly enabled and read back before each named risky window; it cannot be assumed.
- Database disk utilization was **0.45 GiB used**. The old "approaching a 500 MB Free cap" framing is
  obsolete. Capacity monitoring should use the live Pro disk/usage readbacks.
- **A successful independent restore rehearsal is now documented (2026-07-15, PR #840).** The
  independent Track-B backup/restore package (`docs/ops/TRACK_B_BACKUP.md`) is merged and active: a
  6-hourly HMAC-signed 14-table snapshot to a private Google Shared Drive with independent readback,
  and a proven 229 s dedicated-scratch restore (exact counts, zero core orphans). This satisfies the
  D-1 export/restore gate; native Supabase physical-backup restore-to-new-project entitlement remains
  available as a separate recovery path.
- The Management API does not settle billed egress or the project's spend-cap posture. Before the
  first flip, the owner must answer from **Dashboard -> Usage/Billing**: what is current egress, and
  is the spend cap enabled or disabled?

## Production browser projection read cost (measured 2026-07-25)

`production_deliverables_browser_v1` is the only browser-readable projection of `deliverables`;
the underlying table's `linear_raw`, `brief`, `file_url` and legacy `comments` remain revoked. The
view derives 24 of its 45 columns with separate `linear_raw #>> ...` extractions, and **each one
detoasts the row's Linear document again**. Read-only anon probes
(`qa/probes/prod_read_path_timing.js`) over the then-live 4,612-row mirror. **Scale note
**Corrected 2026-10-23: `deliverables` 7,626 rows and `batches` 1,985.** 2026-09-23: `deliverables` now holds 6,766 rows (+47%) and `batches` 1,754**, so the per-page
timings below are a shape, not a current measurement — the detoast cost they isolate is per row,
so a fresh probe would read higher. The probe was not re-run this pass.

| shape (1000-row page) | upstream |
|---|---:|
| full 43-column browser projection + `ORDER BY team,status,due_date` | ~1.2–1.5 s |
| same projection + `ORDER BY id` | ~1.2–1.4 s |
| base scalar columns only (no `raw_*`) + same order | ~33–92 ms |
| `id,status` + same order | ~14–24 ms |
| `raw_*`/`identity_repair_*` columns only | ~1.17 s |
| 0 / 1 / 24 `raw_*` columns under the same order | 16 / 224 / 1216 ms |

`ORDER BY` makes every page project the whole relation, so an offset walk of the projection costs
~5.9–6.0 s of upstream time; a sequential primary-key keyset walk costs ~3.4 s. Under the shipped
4-wide page burst each request inflates to 2.1–2.5 s (three bursts observed 2026-07-25, 0/12
failures in that window; the separately reported 15/15 `57014`/HTTP 500 is the same mechanism
crossing the anon statement timeout at higher baseline load). A composite index on
`deliverables(team, status, due_date)` was measured and does **not** help — the planner keeps the
sequential scan because the cost is projection, not ordering.

`migrations/2026-07-25-slice5-production-read-path.sql` (source-only, unapplied) replaces the view
body so each row detoasts once via a guarded `jsonb_to_record` lateral, leaves the Workload label
lateral byte-identical, and adds `deliverables_updated_at_idx` for the F95 delta predicate. Offline
PostgreSQL 16 over 4,626 rows: 951.8 ms → 312.5 ms per page (3.0×), delta window 6.9 ms → 3.2 ms,
with zero-row `EXCEPT ALL` equivalence in both directions across every column including 14
adversarial `linear_raw` shapes, and `create or replace view` preserving grants and
`security_barrier`.

## Migrations

`migrations/` is additive-only SQL, manually applied, baseline-plus-deltas
(`migrations/README.md`). Log every applied migration in `EXECUTION_LOG.md`.


**pipeline-google moved here, 2026-10-16:** source now at `supabase/functions/pipeline-google/index.ts`, deployed on merge like every other function; synchro-pipelines keeps only a pointer.
