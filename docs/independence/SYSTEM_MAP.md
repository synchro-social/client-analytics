# SyncView System Map — v2 (whole-website optics)

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. The inbound webhook remains, and STEP 7 credential revocation is still owner-gated. The earlier migration topology and pre-cutoff gates below are retained history. They do not make Linear authoritative again or authorize resuming a retired mirror. Remaining recovery and credential decisions belong to the cutoff record. See [cutoff record](../ops/LINEAR_CUTOFF_RUNBOOK.md).

**Version note.** This is **v2**, and it replaces the v1 (Track-B-lens) draft in place. v1 mapped
the site *through* the Linear-replacement program and left four data-flow questions and all
per-surface depth on a "verify" list. v2 flips the lens: the **primary subject is the website** —
every user-facing surface of `index.html` traced surface-by-surface for what it actually
reads/writes (every endpoint verified against the code), the state it keeps (localStorage /
sessionStorage keys, URL params, kill switches, caches), how roles change its behavior, and what
happens when each backend call fails. The **Track-B impact** is kept as the last line of every
surface so the migration view survives. First drawn 2026-07-11 (v1); re-derived at full depth
2026-07-11 (v2).

**Status: LIVING.** Kept honest two ways: (1) the **freshness contract** in §8, enforced
mechanically by `test/system-map-sync.js` (runs inside `npm test`, so it gates every push); (2) the
prose in §4 must be updated in the same PR whenever a surface gains or loses a backend.

## 1. How to read this map

- **The app is assembled from fragments.** Edit `src/index`, rebuild with `npm run build:index` to test by hand (the built page is not committed since 2026-10-15; `npm run check:index` proves the build is deterministic). The [Pages workflow](../../.github/workflows/pages-site.yml) builds and publishes matching source changes from main; a documentation-only merge does not publish. Routes and screen owners are in the [Atlas](../ATLAS.md#screens).
- **Endpoint kinds.** Four backends serve the app and this map always names which one: **n8n**
  webhook (`…app.n8n.cloud/webhook/<path>`), **edge-fn** (Supabase Edge Function,
  `…/functions/v1/<name>`), **rest** (Supabase PostgREST, `…/rest/v1/<table>`), **realtime**
  (Supabase Postgres-changes channel). Plus **external** (Google Sheets `gviz` CSV, Slack, Drive)
  and **asset** (CDN libs, images).
- **The Track-A routing flags.** Three `syncview_runtime_flags` rows (`calendar_upsert_ef_clients`,
  `sample_review_ef_clients`, `settings_ef_clients`) are per-client-slug allowlists: a listed slug's
  writes go to an Edge Function; an unlisted slug currently routes to a legacy unauthenticated n8n
  webhook. Flag-read and some EF failures can select the same path. That is an auth fail-open (F67),
  not a safe kill switch; removal/empty-list rollback is blocked until equivalent auth/scope exists.
  They are read at load and live-updated over realtime. Full active roster on all three since 2026-07-07.
- **Auth is mixed, not one gate.** (The shared app-shell password was RETIRED 2026-09-10 —
  OPEN_REPAIRS 198. Staff entry is now the verified roster-name + personal role key, and the
  stored identity is a paint hint, not a credential: boot re-verifies it server-side and gates
  on a 401.) Public
  REST/endpoint locations remain visible in source. Protected client-token, staff-key, role, and
  Production gateway checks now enforce several server operations, while `auth_enforcement` is
  still permissive. Candidate source hardens all six Track-A service-role writers; four are deployed
  with live deny/TEST-allow proof, while `calendar-upsert` and `sample-review-upsert` retain their
  previous public deployments until their reconciler callers merge (F35). Legacy n8n doors also
  remain during transition (F67). Each surface below must name its actual server gate—shell
  visibility is never authorization.

## 2. Backends

**Corrected 2026-09-21:** The Linear-as-tracker, mirror and outbound topology in this section is pre-cutoff history. Since 2026-09-20 production work is native, with outbound and parity off. Retained route names and historical receipts do not establish current provider authority.

- **Supabase** (one project). REST tables the app reads directly: `calendar_posts`,
  `content_samples`, `sample_reviews`, `templates`, `caption_prompts`, `workload_issues`,
  `syncview_runtime_flags`; the visible **SyncLinear** mirror (internal
  `production` surface) additionally pages `batches`,
  `deliverables`, `deliverable_events`, `team_members`, `clients`. Ledger/mirror tables
  (`*_events`, `mirror_outbox`, `linear_archive`, `client_credentials_rev`,
  `thumbnail_media_revisions`) are written by Edge Functions / reconcilers, not read directly by the
  SPA. PTO's private `pto_members`, `pto_requests`, and `pto_adjustments` tables likewise have no
  browser REST path; the live base migration revokes anon/authenticated access and exposes them only
  through the staff-authenticated `pto` function. Its schema/RLS/grants and browser denials were read
  back at go-live. The candidate cancellation-attribution delta remains source-only and reasserts the
  same boundary. Thumbnail v2's protected least-field Edge projection and raw-read revocation are live:
  browser table access returns `401`, unsigned private-object access returns `400`, exact authorized
  card reads pass, and cross-client scope returns `403`. F83 closed 2026-07-14. **Systemic F88:** an exhaustive live count-only
  census found 20 nonempty anon-selectable operational tables. Client-token/UI verification does
  not constrain direct PostgREST; the owner must explicitly accept the exposed fields as public or
  migrate to scoped projections and revoke raw policies. Raw anon reads are now revoked for
  `thumbnail_media_revisions`, `social_media_managers`, and `smm_weekly_reports`. The staff EF
  now serves `filming_plans` and the raw table anon-SELECT is revoked (2026-07-15, post-#836): direct
  REST returns 401/42501. F86 separately blocks raw inactive staff/client rows and internal email/
  Slack/Linear/project mappings.
- The live `workload_plan` table is a separate, service-role-only internal-date sidecar keyed
  by stable sub-issue id. It adds no mirror column or foreign key, has no browser REST path, and is
  exposed only through the staff-authenticated `workload-plan` function. Candidate source widens
  the global list projection to Creative but leaves mutations Admin/SMM-only; that split is not live
  until the exact function source is manually deployed. Effective schema
  and grants were read back and the exact-source function is deployed; the release drill ended with
  zero sidecar-row residue. F147 tracks the exact revoke-correction artifact provenance.
- **Edge Functions.** Atlas verified 46 source entrypoints here and 47 live functions on 2026-09-30; see the [current function map](../ATLAS.md#edge-functions) for source-only and externally owned entries. The following app-call counts and release receipts are historical; **the app called 29** at the older checkpoint
  (**"49 literal + 4 composed" Edge Functions**, see §7; 45 since the Quiz Leads panel was removed on 2026-12-16; `staff-sign-in` came on 2026-12-25; `description-image-upload` is the
  2026-09-05 addition and is source-only until its first path-triggered deploy). Seven are backend-only: the Linear
  webhook target (`linear-inbound`), B4 outbox drainer (`linear-outbound`), service-only write
  wrappers (`deliverable-write`, `batch-write`), the scheduled thumbnail Drive scanner
  (`thumbnail-revision-scan`), and the synchrosocial.com quiz capture endpoint (`quiz-capture` —
  called by the separate `synchrosocial` repo, not by this app), plus the private n8n hiring bridge
  (`hiring-automation`). The admin-only `hiring-applications` sidecar and the private
  `hiring-automation` bridge are deployed. Application capture and reviewer alerts are live;
  `hiring_invites_enabled=false` and the inactive dispatcher keep candidate email default-off.
  `production-write` is app-called
  by merged #812; `production-archive` is app-called and **deployed 2026-07-24** from `1738ad3`
  (run `30129490033`) for F34.
  Real teams remain read-only under Linear authority; the bounded active-TEST lane can write.
- **n8n** (single host). **54 webhook paths** referenced by the app (§7). Live-instance check
  2026-07-11: **53 of 54 are served by ACTIVE workflows**; the lone exception is `ttp-status`, which
  has **no serving webhook** — its constant is defined but never fetched, and TikTok-Pilot status is
  advanced by a schedule-only cron and re-read via `ttp-list`. The n8n families: legacy calendar /
  samples unauthenticated compatibility writers (selected by F67 fail-open routing, not safe
  rollback), the `linear-*` bridge, reads + AI
  generation (`generate-*`, `caption-*`), intake (`onboarding-*`, `sales-intake-*`,
  `ai-onboarding-*`), TikTok (`tiktok-*`, `ttp-*`), and Slack pings (`send-urgent-kasper-slack`; the editor URGENT ping is native-only since B2,
  `weekly-slack-top-reel`).
- **Linear.** 4 webhook configurations in — 2 new HMAC-signed → the active `linear-inbound` EF
  (realtime mirror, B3), 2 legacy → inactive/unpublished n8n workflow `MJbMZ789B5ExZz9x`.
  Those enabled legacy source configurations do **not** currently provide a card-patch/Workload
  fast path; scheduled reconcilers/sweeps heal instead, pending the F46 topology decision. API out
  remains via the authority-gated n8n `linear-*` bridge;
  the B4 `linear-outbound` path is deployed but dark (`mode=off`, both teams Linear-authoritative).
  Adoption of brand-new issues uses a 30-min incremental-refresh GitHub Action. The Part 2 baseline
  adds an allowlisted native-first legacy-parity lane for create/status/comment, protected by a
  separate kill switch; it is deployed but has no production SPA parity caller and does not change
  global outbound.
- **Google Sheets** (`gviz` CSV, one workbook). Serves **all analytics numbers** (six tabs), the
  client roster (`Clients Info`), and the SMM directory. Current Pages uses the staff-gated
  `filming-plans` function and has no direct PostgREST, realtime-table, or Sheets fallback. The
  review-token column **does not exist and must not be added**; all four current copy-link surfaces
  use the live v2 staff issuer while real tokens stay only in protected `client_access` (F03/F33).
- **GitHub Actions (28 workflow files).** Three reconcilers (`linear-sync`, `sample-linear`,
  `linear-deliverables`), two E2E nightlies, unit tests, production-polish, B1 incremental refresh,
  B4 outbound drain, its read-only Graphics F2 evidence and hard pre-flight lanes, three scoped Edge-Function deploy workflows (onboarding/credentials,
  thumbnail, PTO), the thumbnail revision scanner, Production write drill, Production shadow
  audit, the n8n execution-quota watchdog, and the Track-B private backup—plus Pages hosting itself.
  **Slack:** alerts + pings.

## 3. App shell & cross-cutting mechanics

Everything below is shared by every surface; per-surface sections only note deviations.

- **Two-stage entry.** (1) A pre-paint boot-gate script in `<head>` reads the URL params
  and `localStorage` and tags `<html>` with `boot-*` classes / `data-boot-nav` so the first paint
  already shows the right chrome; it is wrapped in try/catch and never throws. (2) The entry router
  at the end of the script chooses a mode: `?onboarding` / `/onboarding_form` →
  public onboarding form; `?onboarding_view=<slug>` → standalone viewer; `?intake=1` → Submit-only
  lock; `?c=<client>` → client link; `#smm-weekly-report(s)` hash → SMM weekly form/viewer; else the
  **staff entry gate unless a stored identity re-verifies** (`syncview_staff_identity_v1`). `init()` then routes to the
  tab, with fast-tab and client-link fast paths that mount before analytics data resolves.
- **Entry side doors / F102.** The gate admits `_isSmmWeeklyEntry || _isIntake || _isClientLink
  || a stored staff identity` and then runs `init()`. So **`?c=…`, `?intake=1`, `?onboarding`,
  `?onboarding_view` and `#smm-weekly-*` all run without staff sign-in** (each hides staff chrome and locks nav to
  its own view). Because the `?prod=1` branch inside `init()` fires *before* the client-link
  branch (32948), a `?c=…&prod=1` URL reaches the currently read-only client Production preview without staff sign-in;
  an unknown `?c=` slug with no matching client falls through routing to `navTo('home')` and paints
  the staff dashboard without invoking the token verifier. F102 requires resolve+verify before any
  bypass/data load and forbids every client URL from falling into a staff route; token enforcement
  alone does not fix this.
- **Identity/roles are mixed and stored.** Verified staff state (key, roster member, secret-derived
  role) persists in `localStorage.syncview_staff_identity_v1`, is revalidated at boot, and supplies
  staff EF headers. Protected EFs must re-resolve the matched secret/member; F31/F35 name paths that
  still permit caller-selected attribution. Client scope still derives from `?c=` + `?t=`. Legacy
  Kasper routing also has an asymmetry: subtab unlock can come from `sessionStorage`, while older
  route-derived role logic recognizes only exact `#kasper`/`?Kasper=1`, so a legacy write from a
  nested hash can still be stamped `smm`. Never treat a browser header or persisted label alone as
  server authorization.
- **Runtime-flag machinery.** Three Track-A REST reads of `syncview_runtime_flags` (calendar-upsert,
  settings, sample-review keys) are primed unconditionally at script eval — *every* visitor,
  including client links, hits the flags table three times and opens three realtime channels
  (`syncview-runtime-flags`, `syncview-settings-runtime-flags`, `syncview-sample-runtime-flags`)
  lazily after supabase-js loads. Any flag read failure empties the set → all writes route to
  unauthenticated n8n writers. That is an authorization downgrade/fail-open (F67), not fail-safe.
  PTO separately reads `pto_v1` for a fail-closed staff-surface gate and opens one flag-only
  realtime channel (`syncview-pto-runtime-flag`) so an off flip retires already-open entry points.
  It opens no PTO data-table channel: missing, malformed, off, or unreadable state hides/bounces the
  feature, and the Edge Function independently rejects normal actions while off. The evidenced live
  state is on under D-36; PTO has no legacy or n8n fallback.
- **Thumbnail-v2 backend gate.** Edge/database paths read
  `thumbnail_revision_v2={"mode":"off|test|on","clients":[...]}` server-side. `off` disables the
  protected comparison reader/scanner and v2 token minting; `test` admits only listed client slugs;
  `on` admits all. This is not a fourth browser `*_FLAG_KEY` read and is therefore not counted in
  §7's machine-derived runtime-key list. Scheduled calls have a second operational gate,
  repository variable `THUMBNAIL_REVISION_SCAN_ENABLED`.
- **Realtime channels (13).** `cal-<slug>`, `sm-<slug>`, `sxr-<slug>` (per-client post/sample
  streams); `kasper-cal`, `kasper-sxr` (unfiltered cross-client Kasper queues);
  `client-credentials-rev-<slug>` / `-kasper`; `syncview-templates`,
  `workload_issues` (declared, dormant); the three Track-A runtime-flag channels; and the PTO
  flag-only channel. supabase-js is a lazy CDN UMD load, memoized once; failure resolves null and
  each caller follows its own fail-open/fail-closed path.
- **Theme / palette.** `syncview_theme='dark'` opt-in (light default; forced light + toggle hidden
  on client links) and `syncview_status_palette='classic'`, both read pre-paint. One-click rollback.
- **App-update nudge (advisory only; F127).** Polls `HEAD` of `location.pathname` every 5 min + on
  focus, comparing ETag/Last-Modified; never force-reloads and lets dismissal adopt the new token
  while old code continues. Since 2026-08-24 it is **disabled on a loopback host** (`localhost`,
  `127.0.0.0/8`, `::1`, `0.0.0.0`) rather than under `?prod=1` — the old guard silenced every real
  Production-tab user while leaving the nudge running in the browser harnesses, which serve over
  `http://127.0.0.1`; the Production tab is a real surface and now gets the nudge. *(Unrelated and
  still true: `?prod=1` separately skips resume of pending calendar-card jobs.)* Clean onboarding
  aliases probe a public 404 path, and the first network token
  becomes the baseline even when a cached older document is running. No embedded build/authority
  epoch, server minimum-version rejection, or build-population telemetry currently expires callers.
- **Client-entry QA credential/transport boundary (F173–F182; exact-head review at draft #891
  `02105e9`).** The candidate corrects F173's EF courier residue/argv path and F174's invalid
  overnight client route, but completed review found seven then-open release gates. Direct shared-SXR
  helpers still build protected REST URLs/headers into shell curl argv/errors (F175); both
  nightlies export the TEST token into inherited job/process state (F176); token-bearing client
  targets can reach static-server access and Playwright navigation failure output (F178); and raw
  manual-dispatch text is shell-interpolated in credential-bearing steps (F179). The full-quota
  probe, EF drift/settings helpers, and optional vision API also retain private shell/file
  transports outside the common guard (F180–F182). Evidence is source-only except for isolated
  local synthetic Python/Playwright proof of F178 and inert, no-payload-execution substitution
  proof of F179; no real token/staff/API key, external network, backend/API, live data or writer
  was used. F177 is the completed docs-only review-status correction. Post-F182 cloud source review
  at PR #891 `59022d` expanded F176 because `run-probes` still reconstructs the staff issuer key
  into every manually selected probe, including non-client probes, and expanded F179 because a
  valid selector component can mask empty/unknown components instead of failing the complete
  manual input. Then-current candidate `93fc297` began remediation. Candidate `13c042b` passed local
  `npm test` 149/149, but exact-head cloud source review (review `4741233371`; comments
  `3619424490`, `3619424493`) showed that
  inventory was incomplete: the Samples workflow directly selects `sxr_client_persist_guard.js`
  outside the nightly-manifest census, the registry omits it, and the probe calls
  `sxr_courier_lib.client()` without receiving the staff issuer key (expanded F176). The same
  review found that `qa/master.js` passes one `scn` to both flat and tree, while each
  `run_scenarios.js` invocation requires every term to match only its own catalog; legitimate
  flat-only and tree-only selectors fail their sibling lane (expanded F179). Selector validity
  must be decided once against the catalog union, after which each lane runs only its exact
  matches or skips cleanly; a union-unknown selector must fail before the live harness loads.
  No credential, browser, backend or live scenario was used for those source findings. Pre-split
  candidate `c9a79ef` locally inventoried all 39 registered probe consumers, applied
  the union-selector F179 remediation, applies the F184 persisted-debt owner/finalizer/retry
  remediation, and passes local `npm test` 150/150 plus actual visible boot 23/23. Its exact-head
  cloud source review is not clean: review `4741601566`, comment `3619744849` at
  `qa/overnight_runner.sh:109`, found an additional F176 occurrence: its direct process tree inherits
  `SYNCVIEW_STAFF_KEY` before the 39-probe registry can classify probe children. Follow-up local
  source tracing found `qa/overnight_cron_chunk.sh` forwarding both credentials, unrelated helper
  inheritance and no declared broker boundary for legitimate scenario/master consumers. Both shell
  entries must capture then unset before any child; only a registry-approved probe or declared
  scenario/master broker may restore the staff issuer to the final operative Node process, never the
  legacy token or a timeout/wrapper argv/log/output. No credential, data, browser, backend or write
  was used for either source pass. The owner later isolated the completed F176/F179 containment in
  parked, unmerged #908 for later review. It remains recorded but is non-blocking for #891 and must
  not be expanded or reopened here. Final #891 exact-head cloud review completed at `babbb2d` with
  no new findings; product-owned rows stay OPEN only through owner merge, while F185 remains deferred.
- **Client Brief async lifetime boundary (F183; post-F182 exact-head cloud source review at PR #891
  `59022d`, reconfirmed at then-current candidate `93fc297`).** `_syncviewPurgeClientEntrySurface()` clears
  `briefPollingState` and `tabSummaryCache` without first clearing the polling intervals retained
  by the old state or aborting the controllers created by `fetchTabSummary()`. Pagehide/BFCache
  capability revocation can therefore discard the cancellation handles while detached Brief jobs
  continue into global state, cache/localStorage and render mutations. Remediation must cancel
  intervals/controllers under the exact client-entry generation before zeroing state, make every
  late mutation prove currentness, and drive the actual visible Brief pagehide/persisted-BFCache
  held-response sequence. Pre-split candidate `c9a79ef` passed actual visible boot 23/23;
  its real pagehide / `pageshow.persisted` guard held polling, summary and Brief-sheet
  reads, denied late global/cache/localStorage/render mutation, and settled one fresh generation.
  No browser, backend, token, live data or write was used for the original finding, and the
  synthetic local proof preceded the final cloud review. Final #891 exact-head review completed at
  `babbb2d`; keep F183 OPEN only through owner merge. Parked #908 is not its blocker.
- **Pre-verification legacy-queue replay boundary (F184; exact-head cloud source review at PR #891
  `adb1bca`, reconfirmed unchanged at then-current `13c042b`).** Every document installs startup,
  focus, pageshow, online, visible and timer calls into `_writeUiResumeLegacyQueues()`. On a client
  link these can run while strict verification is pending or after it fails, reading or replaying
  residual same-origin Calendar/Samples Linear outboxes, Calendar card jobs, source-repair debt and
  native intake from a prior staff/session context. F184 is distinct from F171's stale in-memory
  client-A continuation: this is persisted cross-session retry-debt ownership without a verified
  principal. Gate every trigger behind an exact current principal generation. Before strict client
  verification, inspect no queue; afterward, a client document may resume only matching-slug,
  client-principal Calendar/Samples rows and must leave foreign/unknown/staff debt plus every
  staff-only job/repair/intake queue untouched. Staff-wide recovery requires a currently verified
  identity/session. Add a visible seeded A/B/unknown/staff-debt guard across invalid/rotated/valid
  client entry and every resume trigger, proving only eligible A debt drains after A verifies and
  stale BFCache work cannot post or mutate, followed by exactly one verified staff recovery owner. The
  source-only finding used no browser, backend, token, live data or write. Pre-split candidate
  `c9a79ef` locally gated resume behind an exact client generation or verified staff
  epoch, restricts client recovery to matching client-principal debt, rechecks ownership inside the
  per-surface finalizer lock when delivery has not started, exercises the actual retry timer and
  pagehide cancellation, and passed actual visible boot 23/23. Final #891 exact-head cloud review
  completed at `babbb2d`; F184 stays OPEN only through owner merge, and owner-parked #908 does not block it.
- **Config note.** The onboarding/list Edge Functions are composed onto a hardcoded edge-base
  constant declared *before* the main Supabase URL constant (TDZ avoidance). They account for the
  four composed callers in §7; the other 24 are literal URLs.

## 4. Surface catalog

**Corrected 2026-09-21:** The Linear-as-tracker, mirror and outbound topology in this section is pre-cutoff history. Since 2026-09-20 production work is native, with outbound and parity off. Retained route names and historical receipts do not establish current provider authority.

Sixteen surfaces. Thirteen carry over from v1 (verify items resolved); **SMM Weekly Reports**,
**Client Credentials**, and live flag-gated **Time Off** are promoted to their own rows. Code references use
stable symbols/routes; any dated line number is evidence history, never a current-file guarantee.

### 4.1 Analytics (home) — the default tab

*The v1 "Analytics data sources — not yet traced" item. Answer: 100% Google Sheets; no Supabase, no
n8n in the metric read path.*

- **Entry.** Default tab (`navTo('home')`); client profile via `#<ClientName>` hash, search, pins,
  or table rows; also the landing view for a bare `?c=` client link.
- **Reads.** Five `gviz` CSV tabs from one workbook: `Metrics` + `Clients Info` (essentials) and
  `TopVideos`, `Market Research Briefs`, `ContentSummaries` (extras). AI tab/
  summaries via n8n `generate-tab-summary` (compute-on-read, cached client-side). Existing
  Keywords briefs display read-only; generating new ones from the app was removed 2026-09-24.
  `Competitor Briefs` is retired (2026-09-24): no longer downloaded or shown; the tab stays in the
  workbook as a frozen archive. `client-token-verify` EF only on client links.
  Phase 2 (2026-09-25): a verified client link reads its own rows from the `analytics-read` EF
  instead, when `analytics_mirror_read_enabled` is on for everyone or lists its slug
  (`{"enabled": false, "clients": [slug]}`); it falls back to the five tabs on a failed read, an
  8 s timeout, or no complete copy. The staff overview always reads the Sheets. The flag is in the
  head boot flag batch. Chart.js CDN asset.
  Scheduled CLIENTS METRICS/TOP VIDEOS jobs populate the first/third tabs. CLIENTS METRICS version
  `b92fb693-1dd4-4ce2-a60e-98a1701c369d` now emits typed terminal coverage receipts: scheduled
  execution `287059` proved 29/29 unique clients, 29 writes, zero write failures, last-good
  preservation on provider failure, and fresh legitimate zero values. Each newly enrolled client
  must still appear in that receipt, with quota/coverage monitoring. TOP VIDEOS still has no
  per-client/platform completeness receipt and can serialize source failure as valid-looking empty
  or partial truth (F124).
- **Writes.** All n8n: `generate-content-summary` (also logs to the `ContentSummaries` sheet);
  `add-hook-to-library` (appends a Hook Library sheet row — **not** gated by `_isClientLink`);
  `weekly-slack-top-reel` (team + client has a Slack channel).
- **State.** `syncview_analyticsCache_v1` (7-day stale-while-revalidate snapshot of all six CSVs +
  a djb2 fingerprint for skip-repaint), `syncview_viewMode`, `syncview_gainPeriod`,
  `syncview_savedHooks`, `syncview_tabSummaryCache_v2` / `syncview_tabSummaryBriefIds_v1`,
  `syncview_contentSummaryState_v1`, `syncview_submittedMRKeywords_v1` (read-only since
  2026-09-24: it only relabels the keywords of an existing Keywords brief),
  `syncview_recent_searches`, `syncview_pinned_clients`. `syncview_gainMode` is **dead state**
  (written, never read). No REST tables, no kill switches, no realtime.
- **Roles.** Team: full overview + share/Slack buttons. Client link:
  `clientOnly` render, Brief tab only if data already exists. Since 2026-09-24 nobody can start a
  brief from the app: with no brief on file, staff see "No … brief on file" and client links keep
  "Check back soon". `syncview_generalBriefState_v5` and `syncview_pendingBriefs_v1` are no longer
  written or read (the client-entry purge still removes the first as legacy cleanup).
  The public roster has no token column; real tokens are protected. The verifier path is still permissive/cached under failure and revocation as scoped in F38, so sheet absence is not an
  authorization mechanism.
- **Failure/fallback.** Awaited home path with no cache → full error card. After a cache paint,
  fetch failure is `console.warn` only (stale data stays). `ContentSummaries` fetch is
  `.catch(()=>null)`. `generate-tab-summary`
  errors render **nothing** (silent). Chart.js CDN miss retries 40× then charts silently absent.
  F124 is now partial rather than wholly open. CLIENTS METRICS scheduled execution `287059` consumed
  all 29 roster clients, emitted 29 unique typed terminal receipts, completed 29 writes with
  `write_failures=0`, preserved last-good on one provider failure, and kept successful numeric zero
  results fresh. The remaining concrete false-empty gap is TOP VIDEOS: each of four retained green
  runs collapsed 4–7 of 15 configured YouTube lanes into the same no-source branch used for
  missing/empty input and still wrote 29 client results. Its SPA output has no source-coverage/
  freshness field to distinguish provider failure from real no-content. No Top Videos row value was
  inspected.
- **Staff document-lifetime gap (F172; SOURCE-ONLY at `86fe60c`).** Staff Analytics bootstrap has
  no document/BFCache generation or abort controller around essentials, extras, cache publication
  and re-render. Draft #891 candidate `02105e9` passes its new data run only for client links and
  its suspension handler exits for staff, so the unmerged candidate does not close this path. No
  staff browser reproduction or runtime-frequency claim exists yet.
- **Notable.** Client-viewable brief pages can write to the agency Hook Library (`add-hook-to-library`
  ungated) and can trigger the `generate-content-summary` AI workflow (ungated). Two hardcoded
  per-client display special-cases exist in the render path. Correction: the retired
  `content-ready` browser caller belonged to Workload, not Analytics.
- **Track B.** No impact — analytics stays on Sheets by owner decision D2; sources remain out of the
  Linear program.

### 4.2 Content Calendar

**Rename propagation (2026-09-23, OPEN_REPAIRS 242; not applied, all directions dormant).** A card rename is recorded by a database trigger and applied to the linked sub-issues by `rename_propagation_drain` (migration `2026-09-23-rename-propagation.sql`). The browser helpers in `125-title-name-rule.js.part` read the `rename_propagation_status_v1` view for the "name syncing" marker and call `rpc/rename_propagation_poke` / `rpc/rename_propagation_retry`. Every failure is swallowed, the save never waits on them, and until the migration is applied the view answers 404 and the marker shows nothing.

- **Entry.** Team tab / `#calendar[/<slug>/<cardId>]` deep link (unresolved slugs defer until the
  roster loads); client link `?c=…&v=calendar&t=…`; embedded per-client profile tab.
- **Reads.** Posts: `calendar_posts` REST (v2, **default ON**, keyset-paginated on `(id, client)`
  because post ids aren't globally unique) with no n8n fallback (step F, 2026-10: one retry after a short wait, then the saved copy and a refresh notice); realtime `cal-<slug>` (350 ms-debounced reload, 4 s self-echo suppression,
  catch-up snapshot on reconnect). Linear card-banner meta is no longer read from n8n at all: the
  `linear-issue-statuses` fetch and the v1-only Linear-to-card reconcile were both removed on
  2026-09-22 ahead of the endpoint's 2026-09-27 revoke (OPEN_REPAIRS 236), leaving only the
  persisted per-browser banner cache. `linear-subissues` was retired from the browser on
  2026-09-23 (B2): Import from Linear, Bulk Linear sync and link-time status adoption are gone.
  **F125:** both the v1 selector and automatic REST-failure fallback change only reads; full-roster
  writes/reorders still route to Supabase-only Edge Functions. Either is unsafe split-brain, not
  writable recovery.
  Caption prompts (n8n exit PR 3: `caption_prompts` REST read, browser last-known-good copy, n8n `caption-prompts-get` only as the error-only fallback — see
  §4.11). Caption job state via the `caption-jobs` Edge Function (staff key, 5 s poll while jobs active). Runtime-flag
  reads (calendar-upsert + settings keys). Rendered cards group at most 50 IDs into one or more
  authenticated `thumbnail-revision-read` availability calls; the response contains only IDs with
  a real pair and no signed URLs or history metadata. Clicking a visible Compare icon calls the
  same protected EF for one exact card and receives only its signed Previous/Current pair. The
  browser never reads the history table directly. supabase-js + `xlsx` CDN assets.
- **Create Post editor picker (2026-08-24).** Create Post offers a VIDEO editor dropdown, defaulted to
  the editor with the fewest OPEN videos and labelled as a suggestion. Built on the shared `sv-select`
  primitive, not an OS-native menu. The pool is its own anonymous read of `team_members`
  (`active`, `team=video`, `role=editor`, `linear_user_id not null` — the gateway's own eligibility
  filter, NOT the sign-in roster cache, which omits that column and would offer editors the gateway
  can never assign) ranked by a read of `production_deliverables_browser_v1` (`team=video`,
  `status in (todo,in_progress,tweak)`). Both reads are raced against a 4s timeout; a stall or
  failure degrades to an unranked list and never blocks or disables the dialog. The browser sends `assignee_id` **only when
  the suggestion is overridden** — the default path stays payload-identical to the pre-picker shape,
  because `index.html` deploys on merge while `production-write` is hand-deployed and an always-sent
  assignee would fail every video post in that window. Server side `autoAssigneeForIntake` balances on
  the same three live statuses, an override is validated by `assertEligibleAssignee`, and graphics still
  refuses any override (single `default_for_team` designer).
- **Writes.** Every card save (fields, comments, statuses, approvals, archive-as-`status:Archived`,
  imports) → **`calendar-upsert` EF** after a fresh, bounded read of `calendar_upsert_ef_clients` (n8n exit PR 2, 2026-09-29: an unreadable flag HOLDS the save, an unlisted client is PAUSED, neither goes to n8n; a client link's approve and request-changes always go to the function with the link token (step K, 2026-10-01), and only a staff repair already pinned `webhook` replays to `calendar-upsert-post`). Retirement plan step 1 (2026-10-16): a staff save for a client listed in `calendar_card_write_clients` (read at most every 30 seconds; unreadable, empty or malformed means calendar-upsert) from a tab with a staff identity goes to the **`calendar-card-write` EF** instead, which re-checks the switch and the staff key; when it refuses with `client_not_enabled` or `switch_unreadable` it has written nothing and the same save goes on to calendar-upsert
  (comments piggyback as JSON in `*_tweaks` columns; v2 sends `comments_base_at:''` to skip the
  server scalar-merge guard). Reorder is **EF `calendar-reorder` only**, behind the same
  fresh flag read (the n8n batch and per-row reorder routes were removed in PR 2). Status/comment legs are
  selected per client by `write_ui_reroute_clients`: enrolled clients call authenticated
  `production-write` once and await its durable acknowledgement before the Calendar row save;
  non-enrolled clients took the original `linear-set-status` / `linear-add-comment` request
  shapes until 2026-09-22, when both legs were retired from the app ahead of the endpoints'
  2026-09-27 revoke (OPEN_REPAIRS 239): that route now saves the card and the source row and
  sends nothing outbound. Gateway recovery reads the linked `deliverables` row only to compare current native
  status clocks and uses the authenticated receipt described in §9.2. The URGENT tweak ping is native-only (`native_urgent_dispatch` via production-write; its legacy `send-urgent-slack` fallback was retired in B2, 2026-09-23) and `send-urgent-kasper-slack` (URGENT ping DMing Kasper about a card at Kasper Approval; feeds the Urgent section of his review tab), gated by the `kasper_urgent_ping_enabled` runtime flag which fails closed — off until the four `kasper_urgent_*` marker fields are live in the frozen writers). Caption AI: `generate-caption`, or the `caption-generate` Edge Function (staff key) for clients listed in the `caption_generate_ef_clients` runtime flag (missing or unreadable means n8n; OPEN_REPAIRS 388); its job progress and cancel go through the `caption-jobs` Edge Function. `frameio-view` ("Watch here": a card's Frame.io video and comments inside SyncView for staff, read only; staff key, client tokens refused; asks Frame.io through the `frameio-token` key keeper and stores nothing; OPEN_REPAIRS 418). `trial-reels` (trial reels on the staff card: the card's switch, each version's Frame.io link, drop, the 24 h trial and the winner with Undo; staff key; behind `trial_reels_pages`, read with the review-stage switches; the card's one link still goes through `production-write` `attachment` or the card save; OPEN_REPAIRS 514, 515). `caption-prompts-save` (EF only, paused or held by the settings flag, never n8n). `thumbnail-title-prompts` (the per-client thumbnail title prompt in the Calendar "..." menu: read and save with the staff key, client tokens refused, save paused or held by the same settings flag; the titles themselves are written by the timer-only `thumbnail-titles` function, never from the page; OPEN_REPAIRS 391). `calendar-auto-posted` (timer-only, every 15 minutes, never called by the page: turns a Scheduled post Posted once its day has ended in US Eastern time by calling `production-write` and `calendar-upsert` exactly as a click does; switch `calendar_auto_posted`, default off; OPEN_REPAIRS 402). `thumbnail-folder-resolve`
  EF (Drive parent-folder link; skipped for client links) is currently anonymous (F79), and its
  remote-read/final-update sequence lacks atomic URL/version CAS (F80). URGENT "sent" marker → **`calendar-upsert`
  EF directly, bypassing the kill switch**.
- **Thumbnail refresh/comparison.** Single Drive files render from the final
  `lh3.googleusercontent.com/d/<id>` host with persisted `thumb_rev` in the browser's actual cache
  key. Enrolled server writers mint on media assignment (same-value included) and graphic Tweaks
  exit. Active-card watchers also detect same-file replacements that cause no SyncView write; each
  confirmed scan atomically closes Previous/Current, bumps the exact source row, and carries Current
  forward as the next baseline. Existing realtime then advances every open editor/review image
  without a hard refresh. Baseline/latest objects remain private. The comparison reader verifies
  staff+actor or exact client token plus source-card scope before returning an ID-only availability
  projection (maximum 50 requested IDs), and signs five-minute URLs only for an exact-card click.
  The v2 flag is backend-only and is documented in §3, not the browser runtime-key inventory.
- **Notification correction (F47).** The legacy urgent workflow can post a generic channel message
  and return success with no exact assignee mention; the browser then persists “Sent.” No caller may
  treat a channel post as delivery without an immutable member + provider receipt. Missing mapping
  must remain pending/retryable.
- **State (current plus #850 merged dark-cohort overlay).** `syncview_calendar_v2`/`_off` (sticky v2 read toggle), `syncview_cal_v2debug`,
  `syncview_calCache_v2:<slug>` (7-day SWR cache, authority-filtered), `syncview_calendar_prefs`,
  `syncview_cal_filters_v1`, `syncview_calendar_pins`, `syncview_calendar_settings_v1` (per-client
  collab/title-review, device-authoritative within a trust window), `syncview_cal_scroll_<slug>`,
  `syncview_cal_archived_v1_<slug>` (local archive ledger), `cal-skip-approve-confirm`,
  `cal-skip-setall-confirm-<status>`, `syncview_captionJobs_v1`, `syncview_linear_outbox_v1`,
  `syncview_calLinearMeta_v2`, `syncview_write_ui_queue_diag_v1`,
  `syncview_write_ui_legacy_quarantine_v1` (shared owner-review store),
  `syncview_write_ui_source_repairs_v1` (principal-bound, cross-tab-locked pre-network source-repair
  journal; attempted status/comment recovery requires an authenticated `production-write`
  `reconcile_only` receipt, not a local acknowledgement or blind replay; not a Linear mutation
  queue), plus secondary diagnostic/paint metadata inside existing v2/Kasper cache rows,
  `syncview_kasper_seen_v1`/`_at_v1`, `syncview_notes_seen_v1`,
  `syncview_calCardJobs_v1` (legacy drain/expire-only jobs). sessionStorage: `sv_noteDraft_<pid>`,
  the shared token-verify cache. **Kill switches:** `calendar_upsert_ef_clients` (upsert+reorder
  routing), `settings_ef_clients` (caption-prompts-save pause switch), Generate caption always runs on the `caption-generate` function (its switch `caption_generate_ef_clients` and the n8n `generate-caption` fallback were retired from the page 2026-10-16), `frame_viewer_clients` (who sees "Watch here": `{"all": false, "clients": [...]}`; missing, malformed or unreadable means hidden). `?v2=0` is a local
  read-source selector, **not a kill switch** (F125). Rich optimistic-
  state guards (`_calReorderOptimistic` 12 s, recent-save windows, save-in-flight queues).
- **Roles.** Client: Review tab targets Client-Approval→Approved, may approve/comment/drag (drag only
  when collab_mode on), status labels renamed. SMM: multi-select archive/caption/link, bulk set-all,
  collab/title toggles, bulk Linear link, bulk caption, thumbnail resolve. Kasper shares the write
  plumbing but mostly lives on its own surface.
- **Failure/fallback.** Cache-primed paint → 20 s dual-timeout; failure with cards on screen shows a
  small "busy/failed" chip, not a blank. **v2 REST failure transparently falls back to n8n** (a
  Supabase outage never blanks the calendar). **Single-card upsert has NO EF→n8n fallback** — it
  errors the card (rollback of structural fields, free text kept, retry chip); only *reorder* and the
  *flag read* fall back to n8n. On current `main`, Linear pushes queue to the localStorage outbox
  (retry on load/focus/60 s, parked after 6 attempts). For a reroute-enrolled client,
  status/comment instead await the authenticated gateway before source persistence and create no
  new v1 queue entry; ambiguous results require the principal-bound `reconcile_only` receipt above.
  Caption jobs are poller-authoritative with 45 s/3 min/12 min
  watchdogs. Realtime subscribe failure degrades to fetch-on-focus.
- **Lifecycle/cross-client gaps (F170/F171; CONTROLLED SYNTHETIC BROWSER at `86fe60c`).**
  The primary Calendar read, post-load Linear reconcile/meta reads, realtime channel/timers,
  loader state and deferred render do not share one surface generation through terminal
  settlement. No-load exits/pagehide/BFCache can leave ownership alive. A held client-A v1
  reconcile released after a visible switch to B reproduced mutation of B plus an intercepted
  Calendar write enqueue under B. Draft #891 candidate `02105e9` adds the proposed
  generation-owned abort/realtime/exit/BFCache guards, but it is unmerged. Exact-head source
  continued review found F175/F176 and F178–F184. Pre-split candidate `c9a79ef` passed local
  `npm test` 150/150 and actual visible boot 23/23 with the earlier F179/F184 blockers locally
  remediated, while its cloud review found the additional `qa/overnight_runner.sh` F176 occurrence.
  The owner later parked that containment in #908 as non-blocking. Final #891 exact-head cloud review
  completed at `babbb2d`; both Calendar rows remain OPEN only through owner merge.
- **Retirement warning (F104).** The former Phase-4 checklist is quarantined: it falsely treated the
  opt-out and fallback branches as unreachable and would also remove the v2 metadata reader's
  `LINEAR_STATUSES_URL`. No flag, fallback, helper, workflow, or Sheet is retired without measured
  usage, replacement recovery, whole-repo consumer proof, full cross-surface tests, and F60.
  `LINEAR_STATUSES_URL` itself was retired on 2026-09-22 under exactly that bar and not by that
  checklist — measurement in OPEN_REPAIRS 233, the three-part consumer proof in 235. The quarantine
  stands for everything else the checklist named.
- **Notable / corrections.** (2026-09-29: the four dead or superseded Calendar constants are now deleted.) Delete is an archive-upsert. `linear-tweak-comments` is **not** a
  calendar endpoint (it's Workload's). The URGENT-marker write bypasses the routing flag, so an EF
  outage breaks sent-state persistence even for n8n-routed clients.
- **Track B.** #850 merged the Part-2 callers and current Pages serves them dark. At the last
  allowlist read (2026-07-17), `write_ui_reroute_clients` contained only the private TEST client;
  its status/comments awaited the authenticated `production-write` gateway and no real client was
  then enrolled. Do not infer the current cohort from that dated read: read the flag fresh before
  any enrollment or rollback decision. Unlisted clients select the exact legacy lane. Pinned run
  `29601466479` historically deployed `linear-outbound` v33 before `production-write` v24 with both
  source fingerprints passing; the 2026-08-02 F27 provider readback supersedes that closure with
  ACTIVE `linear-outbound` v35 and `production-write` v27. Neither deployment receipt proves the
  current reroute cohort or runtime-flag value. Continuous
  `*_deliverable_id` linkage remains the native target. At each
  B4 team flip: four link-predicate families re-point, name-sync activates, and deliverable comments
  use the normalized `production_comments` issue thread; caption/title-only notes with no
  deliverable remain card-local. B5: link columns inert.

**Notify client (Calendar and Samples toolbars).** Admins and SMMs can send one general "ready for your
review" alert to a client's private Slack channel. The page calls the staff-only `client-review-alert` EF with
only the client and the surface; the EF looks up `client_profiles.slack_channel_id` (never the creative channel)
and the review link, records every attempt in `client_review_alerts`, and posts through the Slack bot. An admin
preview posts the exact message to the owner's DM only. Sending to clients stays off until
`CLIENT_REVIEW_ALERT_LIVE=1` (`docs/ops/NOTIFY_CLIENT.md`).

### 4.3 Native intake — Submit tab and Calendar Create Post

- **Submit entry.** The visible top-nav label is **Submit** (`navLinear`), while the intentionally unchanged
  internal nav key and hash are `linear` / `#linear`. `?intake=1` hard-locks the whole SPA to this
  form (no password, chrome hidden, `navTo` coerced to `linear`). Existing bookmarks stay valid.
- **Reads.** Submit no longer reads the n8n Linear projects webhook (retired 2026-09-24: it read
  Linear with the revoked key, failed 401 and raised an n8n alert on every open), so the legacy
  dropdown list holds only what the page already had. Only clients in `write_ui_reroute_clients` overlay that list from the
  literal `clients` REST projection (`slug`, `display_name`, `kind`, `active`); a pending native
  intake may load its registry row for recovery without exposing its display name after
  de-enrollment. Staff-gated `filming-plans` EF GET resolves the read-only plan link and has no raw
  filming-plan REST, Sheets, or anonymous-realtime fallback. Post-
  submit link poll reads `workload_issues` REST (Workload v2 default) → n8n `linear-issues` fallback.
  Calendar-upsert and #850 cohort routing flags are read. Before an edited submit reuses a restored
  saved submission's request id (Submit and Create Post), the page reads the literal `batches` and
  `deliverables` REST tables (`select=id`) for the ids the gateway derives from that request id; any
  row means the saved request already committed and the edit is refused, and a failed read refuses too.
- **Writes.** Submit uses the authenticated native path in the #850 overlay below. Routing that
  cannot prove the native lane saves a visible hold; a pre-existing legacy receipt keeps its exact
  identity in that hold rather than being replayed through another transport. B1-2 removed the
  orphan browser sender for n8n `video-form` and `graphic-form`; `log-linear-submission` remains
  best-effort telemetry on the native path, not its durable acceptance receipt. Calendar cards are
  materialized from the native create response through the calendar's shared upsert fetch.
- **State.** `syncview_linear_form` (autosaved draft, cleared on submit), `syncview_last_link`,
  `syncview_calCardJobs_v1` (durable card-write jobs, resumed on boot, 3-min heartbeat prevents
  double-run, gives up after 48 h / 5 runs), `syncview_linearIssuesCache_v1` (5-min), `?wl2` /
  `syncview_workload_v2_off`. Kill switches: `calendar_upsert_ef_clients`,
  `write_ui_reroute_clients`, `?wl2=0`.
- **Roles.** Staff full; intake role = password-bypassed Linear-only lock; clients never reach it
  except via intake (which stays role `smm`). Kasper active → background card writes carry kasper
  headers.
- **Current caller-auth defect (F91).** The password-bypassed intake page sends no authenticated
  principal, and the active video/graphics n8n gates verify team direction only. The shared
  status/comment bridges have the same defect. Contain all four now with active immutable identity
  or an owner-ratified short-lived exact-client intake capability; native reroute is not permission
  to leave the transition route public.
- **Failure/fallback.** With no legacy projects read, the non-enrolled dropdown stays empty rather
  than substituting Supabase display names; a failed `clients` overlay preserves the exact legacy
  project list. Realtime de-enrollment restores the one exact legacy match or clears an ambiguous
  selection before legacy submit, and source reads retry on the next mount or cohort refresh. For a
  non-enrolled client,
  main's F44 legacy path keeps the draft and returns failure unless the workflow's durable receipt
  confirms the exact creation; it never restores the pre-F44 fire-and-forget fetch. The historical
  F44 incident remains the reason for that boundary: an early-200 run failed parent creation,
  produced no parent, and had no replayable input. Background card writer: durable job saved *before* the async
  work; 15 s wait then ≤20 polls × 5 s to find + link sub-issues; shortfall → "Calendar sync
  incomplete" pointing at calendar's Import-from-Linear. Resume skipped under `?prod=1`.
- **Single-team component defect (F101).** Advanced Video-only/Thumbnail-only sends only the chosen
  team and leaves the sibling link blank, but the card writer initializes both creative statuses to
  `In Progress`. Overall/client-ready logic includes the absent sibling while its pill is disabled
  and bulk actions skip it. The #850 native cohort preserves the same contradiction. Enforce the
  locked paired model or implement explicit active/N/A component semantics before reroute.
- **Notable / corrections.** `linear-subissues` was a **read** used by Calendar/SXR, not a Linear-tab
  write; retired from the browser 2026-09-23 (B2). The durable card-job system exists because of a real data-loss incident (tab closed during
  the pre-write window). Due dates are computed client-side in 5-working-day batches.
- **Track B.** Unlisted clients still create in Linear and mirror in. The Part 2
  backend implements authenticated native-first mixed-team intake, server-owned project mapping /
  auto-assignment, native-id responses, and an allowlisted targeted parity create lane while a
  team remains Linear-authoritative. PR #850 / `9968bd9` merged the SPA cohort routing that
  superseded #813; pinned run `29601466479` deployed the provider/gateway from `main@9d76df6`.
  The lane remains dark outside its allowlist (enrollment is the FULL active roster since wave 3
  on 2026-08-14; `docs/truth/LINEAR.md` owns the measured count. "Last verified TEST-only" was
  stale and is corrected here 2026-09-08), and real enrollment is
  owner-gated. **Merged-caller defects (F133/F134):** that cohort path
  commits generic deliverable titles and later edits only the card, while committed card-materialization
  recovery is actor-bound localStorage with no server job/admin reassignment. Both are pre-enrollment gates.
  B5: `linear-subissues` + family retired.

#### #850 merged dark-cohort overlay (`e3aa028` implementation; landed via `9968bd9`)

- **Entry and scope.** Signed-in Admin/SMM may create from Submit or from a selected client's
  Calendar. Calendar keeps client scope implicit, defaults to that client's latest active batch,
  and offers an explicit new-batch path; the client-link Suggest-a-post flow remains Calendar-only.
- **Cohort boundary.** `write_ui_reroute_clients` selects the native status/comment/intake lane and
  carries the FULL active roster since wave 3 on 2026-08-14 (`docs/truth/LINEAR.md` owns the
  measured count; "seeded for TEST only" was stale and is corrected here 2026-09-08). Unlisted
  clients keep the exact legacy request/card-job path. A missing, malformed, or unreadable cohort
  flag no longer fails dark to legacy: since 2026-09-07 (OPEN_REPAIRS 175) it routes ROUTING
  NATIVE, because after 2026-09-15 legacy is a dead URL that drops writes silently while the
  gateway refuses out loud. It still never partially reroutes, and the allowlist still answers
  factually for the outbox drain.
- **Client-comment front door (2026-08-14).** `client_comment_gateway_enabled` gates the SECOND
  routing condition for CLIENT-principal comments specifically: since the 2026-08-13
  `comment_forbidden` incident (PR #1064) a client link's comments go legacy regardless of
  enrollment, and they now take the gateway only when this flag is the exact operator value
  `{"enabled": true}` AND the tab can build a verified gateway context
  (`_prodClientCommentGatewayContext`: verified client-entry capability, matching mounted slug,
  card-named deliverable id, and a crosswalk that proves the widened server contract —
  `clientCommentFrontDoorTargetAllowed` — will accept the row). Missing/malformed/unreadable is
  OFF and fails dark to legacy; primed by the same fetch and realtime subscription as
  `write_ui_reroute_clients`.
- **Native write.** Enrolled Submit and Calendar use the authenticated `production-write`
  `intake_create` operation. Calendar new-batch and existing-batch append use the paired Video +
  Graphics builder; Submit still permits Advanced Video-only or Thumbnail-only intake, so F101
  remains open. Calendar append carries batch CAS and fails closed unless the active same-client
  batch, both team project mappings, and both parent routes validate. No card materializes before
  a committed native response; `log-linear-submission` remains post-commit telemetry only.
- **Durability.** A mandatory cross-tab Web Lock covers creation, response/card checkpoints, purge,
  and completion deletion. The native response is stored before telemetry or cards, each card is
  checkpointed, and reload resumes only missing deterministic cards. Sign-out scrubs sensitive
  pending payload data while retaining only bounded routing recovery when a native commit exists.
- **Authorization and release.** TEST writes remain service-only: exact `B4_TEST_ONLY`, a service-
  role credential, and no browser staff key or client token. The merge changed no runtime flag or
  authority. Pinned run `29601466479` historically deployed provider `linear-outbound` v33 before
  `production-write` v24 from reviewed `main@9d76df6`; the current F27 closure was read back ACTIVE
  as outbound v35 / production v27 on 2026-08-02. A merge/push event still must not deploy either
  manually gated function.

### 4.4 Linear tab — authority-gated mirror (internal key `production`, route `#production`)

- **Entry.** The visible top-nav label is **SyncLinear** (`navProd`), while the intentionally unchanged
  internal nav key and hash are `production` / `#production`. It is mounted near the front for the
  normal signed-in staff audience. `?prod=1` remains the entry/deep-link alias (`_prodEnabled`);
  `init()` short-circuits to mount it and leaves essentials in the background. Existing bookmarks
  and deep links remain valid.
- **Reads.** Core rows use Supabase REST via the dynamic `'/rest/v1/'+table` pager (`_prodRestRows`): boot
  loads `clients`, `team_members`, `batches`, and a **lightweight** `deliverables` select (PR-#779
  shape — tombstone markers via `linear_raw->>…` JSON aliases, no `brief`/`linear_raw` body). Lazy:
  full `deliverables` row (brief + raw, on open), bulk brief hydration 6.5 s post-boot / on palette
  open. Issue-detail comments page through the protected `production-comments` Edge Function in
  50-row `{created_at,id}` cursor pages; it returns the normalized native thread, not the old
  actor/action activity summaries. The deployed F39 scope closure (from `1738ad3`, run
  `30129490033`, 2026-07-24) authorizes the exact deliverable/team/client
  before body access, applies principal/request budgets and durable non-secret read audit, and
  filters client-audience totals/pages. Issue detail calls
  `_prodLoadEventsFor` to derive its Properties
  status-history hover, but the reader pre-seeds/catches to empty and `_prodActivity` still has no
  render caller, so persisted native Activity is not shown and read failure is not distinguishable
  from no events (F138). F201 candidate source lazily calls the authenticated `production-write`
  `labels_read` action when issue labels are opened. It returns the real complete Linear label
  catalog plus the issue's complete selected set; for SyncView-authoritative rows, selected state
  comes from the native `linear_raw.issue.labels` relation rather than a foreign Linear round trip.
  The sole exception is the service-authenticated TEST drill, which may bootstrap an older TEST
  row's missing native selection from that same complete Linear snapshot; browser/staff rows cannot.
  F34/F53/F137 candidate source removes the four typed asset URLs from anonymous
  bootstrap, withholds only those columns through explicit grants, and calls
  `production-write` for the authenticated no-store four-slot asset/access read.
  Current non-asset browser columns and service reads remain available.
  Historical URLs embedded in `brief`/`linear_raw` are a separate inherited
  exposure, so this is not a blanket body-confidentiality claim. The tab also
  calls the new staff-only `production-archive` Edge Function for bounded,
  generation-scoped archive-repair list/detail pages. The archive reader
  repeats active-client and exact Admin/SMM or same-team Creative authorization,
  returns only certified private rescue links, and is deployed as of 2026-07-24
  (`1738ad3`, run `30129490033`) with its migration applied the same day; rescue
  configuration seed, inventory reconciliation, and retrieval drills remain a
  separate owner-approved window.
  The thumbnail title buttons (2026-10-23, OPEN_REPAIRS 481, for every signed-in staff member, no switch since 2026-10-29) post to
  the `thumbnail-titles` Edge Function with the staff key (admin/SMM only, SyncView-authoritative teams only): it
  runs on the server, reads the filming plan, and writes a description only by compare and set.
  An image pasted or dropped into a description (parent or sub-issue) posts
  its bytes to the staff-only `description-image-upload` Edge Function (2026-09-05,
  admin/SMM, one exact roster actor, declared type checked against the magic
  bytes, 4 MiB ceiling, hourly per-actor limit off the `description_images`
  ledger) and receives a public `syncview-description-images` URL, inserted as
  a markdown image the outbound mirror carries to Linear verbatim. The browser
  downscales to 1600px on the long edge first and never holds a storage key.
  Also fires the shared Sheets essentials in the background for app chrome. The tab reads the
  single `prod_authority` runtime-flag row to gate controls.
  Live updates (OPEN_REPAIRS 266): one realtime channel on `deliverables`, `batches` and
  `deliverable_events` triggers the existing delta/full refresh; the poll is 90 s while
  SUBSCRIBED and 30 s otherwise. The `prod_realtime` runtime flag (`{"enabled": false}`;
  missing/unreadable = on) or localStorage `syncview.prodRealtime=off` turns the live path off.
- **Writes.** Status, comment, due date, assignee, F201 candidate labels, and F202 candidate
  descriptions use the authenticated `production-write` Edge Function. The browser supplies the
  native deliverable ID, a bounded idempotency key, and CAS for scalar changes; label changes submit
  the complete selected label-ID set, while descriptions preserve the exact Markdown source string.
  Slice 3 candidate source adds exactly one other browser surface to this gateway:
  `surface=workload` is valid only for `operation=due`, requires the native deliverable
  `expected_updated_at`, and retains every existing authority/role/audit/outbox guard.
  Verified staff headers
  come from the shared role-key identity path. Browser controls are normally enabled only when the
  target team's authority is `syncview`; the active TEST fixture still exposes the pre-flip boundary,
  but browser staff credentials cannot enter TEST scope and the gateway rejects that override.
  A committing pre-flip TEST drill remains service-role-only. The browser never requests legacy
  parity, changes flags, calls an n8n mutation, or writes Linear directly. Project moves, creates,
  deletes, and the remaining artifact affordances stay read-only except for F203's
  Production parent/sub-issue create path (RPCs applied and gateway deployed 2026-07-24; the TEST
  creation drill is still owed). That path accepts only the issue fields,
  persists one manual native hierarchy plus one private create intent atomically, and contains no
  Calendar/Samples/card/link input or writer.
  F53/F137 candidate source adds a guarded Graphics `attachment` operation,
  transactional exact-card projection, typed source/delivery assets, a stable
  request/source clock across ambiguous retry, file-only canonical validation,
  revision-safe Linear attachment mirroring, and a server-side SMM Approval
  artifact gate whose client authorization precedes provider probing. F34 adds
  a private, occurrence-complete, capability- and byte-readback-certified
  rescue sidecar; its migration was applied 2026-07-24 and its functions
  deployed from `1738ad3`, while inventory reconciliation and the rescue itself
  remain pending the dedicated owner window.
  F43 adds canonical add/reply/edit/delete/resolve/reopen for Production,
  Calendar, and Samples through the same gateway, with safe attachments, CAS/idempotency receipts,
  audit, refresh, second-device draft rebase, and ordered existing-`comment` outbox dependencies.
  F2 `off`/outage pauses applicable debt rather than retiring it. Its migration was applied
  2026-07-24, its functions deployed from `1738ad3` (run `30129490033`), and the F42 linked-cohort
  import executed 2026-07-25; the TEST drill is still owed.
- **Current hard gaps (F50/F53/F54/F94/F136–F138/F200–F205).** A successful deliverable status write does **not** project to
  the linked Calendar/Samples card, whose component status remains a separate downstream truth.
  The canonical Graphics artifact/archive-rescue migration and functions are applied/deployed as
  of 2026-07-24 (`1738ad3`, run `30129490033`), but the rescue configuration, inventory
  reconciliation, and TEST attachment drill are not yet run, so F34/F53/F137 keep those remaining
  rollout gates. Inactive clients are loaded into ordinary queues, and
  neither browser staff gating nor server staff-key writes enforce `clients.active` for
  status/comment/due/assignee. Manual assignment also offers/accepts any active same-team roster row,
  without compatible-role or usable-Linear-mapping enforcement before the native commit (F94).
  Creative authorization also lacks current-status/assignee input, so same-team creatives can regress
  reviewer/terminal work or cancel/duplicate it unless a separate owner policy is enforced (F136).
  Slice 5 candidate source closes F37/F94/F136 and F95 — one eligible-assignee projection shared by
  the picker, the create form and the commit; one role × current × next × team × assignee state
  machine mirrored by the picker; an identity-bound personal queue; and a bounded foreground delta
  refresh sitting on a keyset read path — but it is **unmerged and undeployed**, so everything
  described above is still the live truth.
  Video's four typed resources collapse into one priority-selected URL always labelled Delivered file
  (F137), and native activity events are read only for a failure-collapsed status-history hover,
  never rendered as Activity (F138).
  Production work data also has no realtime/bounded foreground refresh or ordinary manual refresh;
  only authority polls, so an all-day foreground creative tab can remain stale indefinitely (F95).
  Its due picker also freezes a browser-local “today” at script load while overdue compares a fresh
  UTC day; no Production timezone contract reconciles them (F99). Mouse due choices/cells also
  discard the selected year, while keyboard Enter preserves it, and stored `MM/DD` cannot seed the
  correct picker month/selection (F100).
  Slice 3 candidate source remedies those two date defects without changing deployed state:
  canonical `YYYY-MM-DD` owns every due value, and all current-day/overdue behavior uses the existing
  `America/Guatemala` policy day on demand with policy-midnight and return invalidation. Workload's
  shared calendar control is explicitly policy-bound, so Today, highlighting, and the initial month
  use that same day rather than the viewer's local date.
  The 2026-07-23 read-only full-day audit adds the remaining current gaps without changing runtime:
  72 of 4,600 mirror rows require complete roster-owned attribution or explicit internal/TEST
  classification (F200). F200 candidate source now removes Linear-derived client insertion, exposes
  repair/provisional/conflict states, rechecks hierarchy/revision, and supplies a private-manifest,
  exact-72 guarded repair path; it performs no live classification here. F201 label display/write and
  native Workload metadata plus F202 root/child description editing/mirroring are live-applied and
  deployed as of 2026-07-24 (migrations ~22:00Z; `production-write` from `1738ad3`, run
  `30129490033`); their real service-only TEST drills remain gated. F203 adds guarded
  parent/sub-issue creation, deterministic
  IDs, exact replay receipts, validated parent dependency/batch reuse, and zero implicit
  Calendar/Samples linkage; its additive RPCs are applied and its gateway deployed the same way,
  while its TEST creation drill likewise remains gated.
  shared views/manual board ordering await owner scope (F204);
  and project detail/pickers can replace the card's real status/lead/target with defaults because
  they read a slimmer project object (F205). See
  `docs/audits/2026-07-23-production-tab-graphics-gap-audit.md`.
  These are pre-flip build/authorization gates, not polish.
- **State.** `syncview_prod_display_v1` (groupBy/orderBy/showSubIssues), shared `syncview_nav` /
  `syncview_auth_v1`. Deep-link params: `group`, `order`, `subs`, `team`, `view`, `issues`,
  `pdetails`, `client`, `d`, `batch` (`ptab` is dead). In-memory `_prodState` (rows + adapter, events
  Map, linearRaw Map, and F201 per-issue complete label state) plus a memory-only paged comment cache.
  Reopening an issue and the normal
  Production refresh both revalidate the newest comment page; stable-ID merge keeps already-loaded
  older pages and request tokens drop stale pagination races. Comment drafts, per-operation pending
  state, retry idempotency keys, and second-device rebase cursors are memory-only; comment bodies
  never enter localStorage. F42's durable composite card/comment links,
  import-run provenance, and lifecycle receipts are live for the linked cohort: the migration was
  applied 2026-07-24 and the manifest-bound two-surface import executed 2026-07-25 (615 applied /
  6,032 deferred / 35 link defects; run `30138142140`).
  Authority is fail-closed and re-read on normal refresh/focus plus a 30-second foreground timer.
- **Roles.** Every verified staff role can use the mounted nav item. Comment reads additionally
  re-check the role key plus one active role-compatible roster identity server-side; direct
  `?prod=1` diagnostics without that identity show a comment sign-in state. The
  unchanged route guard accepts a valid staff identity or direct `?prod=1` diagnostics. Admin/SMM
  may use all five operations, including full-set labels. Creative **writes** are limited to
  same-team status/comment, not labels or own-assignment, and status policy does not validate
  current state (F37/F136). The
  cross-team comment-read hole is **CLOSED**: the `production-comments` deployed 2026-07-24 from
  `1738ad3` (run `30129490033`) includes the F39 scope closure — exact target/team/client checks
  before body access, non-enumerating
  denials, audit, and budgets — so a creative key can no longer read another team's protected
  thread by deliverable ID. Direct
  diagnostics without a verified identity remain read-only. "My issues" is a hardcoded heuristic
  (member matching a specific name, else first active assignee), not a real identity (F37). At
  ≤900px the sidebar containing My issues and the only visible palette trigger is hidden; the
  touch-visible top bar has no personal/team queue switch (F96).
- **Failure/fallback.** REST per-page fetch: 3 attempts, retry only network/429/5xx. Boot-load failure →
  full-tab error screen + Retry; silent refresh failure → `console.warn`, stale kept. Pagination-cap
  overflow is a hard error (never silent truncation). Comment read failures are isolated to explicit
  sign-in/error/retry states; older-page failure keeps already loaded rows. Freshness is only a
  silent refresh on visibility/focus/pageshow, throttled 30 s; the repeating foreground timer reads
  authority, not operational data, and the normal UI has no manual Refresh (F95). A stale-tab server authority rejection
  refreshes the stance immediately; a CAS conflict applies the returned current row and asks the
  user to retry. Label catalog/selected-state incompleteness fails closed without changing labels;
  a failed label write refreshes the authoritative selected set. UI state changes only after
  `native_committed=true`. A protected-write 401 is only
  converted to toast copy; it does not clear/reverify the session, open sign-in, preserve intent, or
  retry after fresh authorization (F10).
- **Notable.** `?c=…&prod=1` reaches the current read-only client mirror without the password (see §3);
  the private active TEST fixture can use #812's bounded service-only write lane. This is the
  **only** user of the dynamic REST call site; its five tables are absent from the literal-table
  inventory by design. The underlying comment store and body-bearing ledger snapshots are
  service-only; this deliberately avoids extending the existing anon-readable mirror policy to
  internal comment text. Deleted/archived issues are filtered client-side from tombstone JSON, not
  server-side.
- **Track B.** The mirror has the Part 2 status/comment/due/assignee caller plus the F201 label
  and F202 description callers (backend deployed from `1738ad3`, 2026-07-24), but both production
  teams remain read-only while their authority is `linear`; no flag flip is implied. D-28
  can enable Graphics first, then Video, by owner-controlled flag changes with no code change. B5:
  the only production surface.

### 4.5 Samples New (SXR) — `sample_reviews`

- **Entry.** Team tab `#sample-reviews[/<slug>/<id>]`; client portal `?sxr=1&c=…&v=sample-reviews&t=…`;
  Kasper "samples" subtab. Module **default ON** since GA 2026-07-02 (`syncview_sxr_on`; `?sxr=0`
  sticky opt-out) — the in-code "default-OFF" comment is stale.
- **Read from the client's Calendar link** (2026-12-24): with no post left to review, the review page counts that client's waiting rows (three status columns) and links to this surface.
- **Reads.** Per-client `sample_reviews` REST (Archived excluded server-side) with no n8n fallback (one retry, then the saved copy); realtime `sxr-<slug>`. Kasper queue: **unscoped cross-client**
  `sample_reviews` REST (no client filter, **no webhook fallback**) + unfiltered `kasper-sxr`
  realtime. (n8n `linear-subissues` link-adopt retired 2026-09-23, B2.) Runtime-flag read (sample-review key).
  Shared: SMM-directory CSV, client-token-verify EF, bounded ID-only
  `thumbnail-revision-read` availability checks, and exact-card protected comparison URLs.
- **Writes.** (n8n exit PR 4, 2026-09-29) `sample-review-upsert` and `sample-review-reorder` are EF only, after a fresh, bounded read of `sample_review_ef_clients` (an unreadable flag HOLDS the write, an unlisted client is PAUSED, never n8n). A client link's approve and request-changes always go to the function with the link token (step K, 2026-10-01), and only a staff repair already pinned `webhook` replays to the n8n upsert.
  native urgent dispatch, `send-urgent-kasper-slack`, `thumbnail-folder-resolve` (all shared). URGENT marker
  → `sample-review-upsert` EF through the same guarded step (fresh flag read).
  For a client enrolled in the #850 reroute cohort, status/comments use authenticated
  `production-write`. The Linear legs (`linear-set-status`, `linear-add-comment`) that unlisted
  clients fell back to were retired 2026-09-22 (OPEN_REPAIRS 239); that fallback now saves the
  card and the source row and sends nothing outbound.
- **Thumbnail refresh/comparison.** SXR shares Calendar's final Drive host, persisted server
  `thumb_rev`, realtime node advancement, private snapshot store, bounded history-availability
  projection, and exact-card protected Previous/Current dialog. Folder/media-less cards and cards
  without a confirmed pair have no comparison action; direct media writes can still refresh the
  current image even when no captured pair exists.
- **State (current plus #850 merged dark-cohort overlay).** `syncview_sxr_on`/`_off`, `syncview_sxr_prefs_v1`, `syncview_sxr_cache_v1_<slug>`,
  `syncview_sxr_archived_v1_<slug>` (60 s-grace ledger), `syncview_sxr_kasper_seen_v1`,
  `syncview_sxr_linear_outbox_v1` (identified legacy retries plus pre-upgrade quarantine),
  `sxr-skip-setall-confirm-<status>`; shares
  `syncview_calendar_pins` + `syncview_notes_seen_v1`, `syncview_write_ui_queue_diag_v1`, and
  `syncview_write_ui_legacy_quarantine_v1` (owner-reviewed disposition required). Source-repair
  metadata is read-back verified in `syncview_write_ui_source_repairs_v1` before gateway I/O, with
  secondary v2/shared-Kasper cache checkpoints; it is bound to the initiating principal and
  survives the Kasper display TTL. After an attempted status/comment loses its server response, the
  same authenticated principal obtains the gateway's read-only `committed_exact|absent|conflict`
  receipt before any resend or source apply. Exact adopts the current public row/canonical comment;
  absent status stays held unless newer native status supersedes it, while an absent append-only
  comment may reissue through the current lane; conflict stays quarantined. Cache-only checkpoints
  never auto-apply. sessionStorage:
  `sv_sxrNoteDraft_<pid>`. Kill
  switch: `sample_review_ef_clients`.
- **Roles.** SMM: full edit, SMM-review flow, share-link kebab, media-less cards excluded. Kasper:
  works only the cross-client queue (never the `#sample-reviews` route); internal-only comments; each
  card persists with its own slug. Client: review-limited (approve/request-change/comment, not
  organizer/general editing), embedded Review+Sheet shell, sees only client-ready components,
  Kasper authorship stripped.
- **Failure/fallback.** Per-client read: REST → n8n → cached cards + "couldn't refresh" notice.
  Kasper read: no fallback → keeps items, "try again" only when empty. Upsert: per-card retry chip,
  no n8n fallback. Reorder: flagged EF failure is visible/fail-closed; unflagged clients retain the
  legacy n8n route. Archive: optimistic + ledger, restore on failure. Current `main` retries Linear
  status/comment through the v1 outbox. For a #850 cohort client, those intents instead await the
  authenticated gateway, accept a native ID without a Linear URL, and create no new browser queue
  row; ambiguous responses use the same principal-bound receipt lifecycle as Calendar. Token verify
  fail-open on network error.
- **Notable / corrections.** v1's "courier" and "filming-tabs stub" attributions are wrong — no
  `courier` symbol exists; filming-tabs belongs to Kasper. `comments_base_at` is hardwired `''`
  (server merge effectively off; merge is client-side). The unscoped Kasper read answers v1's open
  question about who reads `sample_reviews` globally.
- **Track B.** Same §9.2 re-point story as Calendar (including the samples twins gates). Part 2 adds
  `peekSxrLinearOutbox` plus aggregate active/quarantine/native-intake diagnostics. A
  scheduled/posted clamp remains a tolerated divergence.

### 4.6 Samples Old — Phase-1 retired staff route; retained client/backend compatibility

**Corrected 2026-09-24:** Phase 2 removed the legacy Samples page's browser code (renderer, state,
`samples-*` webhooks, `content_samples` read, its styles). Only the route resolver remains, so old
`#samples[/...]` links still land on Sample reviews. Statements below about the legacy module being
present are history; its n8n workflows, Sheet tabs and `content_samples` rows still exist.

- **Entry/status.** The staff nav was removed and `#samples[/...]` now resolves to
  `#sample-reviews`; the legacy staff renderer does not mount. **The legacy client portal is not
  intact (F117):** `?c=…&v=samples&t=…` verifies that client/token, then the retirement redirect
  mounts generic SXR without carrying the verified client. Generic pins/preferences and **Add
  client** can select another client while client-link controls remain enabled. The legacy module,
  browser state, endpoints, table, and rows remain present, but the shipped redirect is neither a
  safe old portal nor a token-bound SXR migration.
- **Reads.** `content_samples` REST is the dormant renderer's default read (Supabase since Phase 3,
  2026-06-15); n8n `samples-get` is the automatic fallback and primary under sticky `?sv2=0`.
  Neither mode currently mounts through the shipped staff/client routes. Realtime `sm-<slug>`.
- **Writes.** **n8n only** — `samples-upsert` (whole-row: fields + approval + JSON-stringified
  comments; n8n fans out Sheet + Supabase), `samples-reorder`, archive via a `status:Archived`
  upsert. Both write graphs continue after a Sheet error and respond only after the Supabase branch;
  success therefore does not prove the Sheet fallback contains the write. No Edge-Function write,
  transaction, coupled recovery, or server kill switch exists for this surface.
- **State.** `syncview_samplesCache_v1:<slug>` (7-day, also the offline write fallback),
  `syncview_samples_prefs_v1`, `syncview_samplesSeen_v1`, `syncview_samples_v2`/`_v2_off`; shares
  `syncview_calendar_pins`. `?sv2=0` changes only the read source; it is not a kill or safe rollback.
- **Roles.** The dormant old client renderer was review-limited, with approval/request-change/comment
  actions but no organizer editing. The current legacy URL instead reaches generic SXR in client
  mode without an exact-client binding (F117); do not treat the old renderer's restrictions as a
  current route boundary. The dormant team renderer remains a full editor, including the Kasper
  approval *stage* (a stage here, not a role — any password-holder could click it from a stale tab).
- **Failure/fallback.** Cache-first → REST → n8n; both fail + nothing cached → "offline, saved on this
  device" banner; both fail + cache → stale board, silent. **Writes have no outbox/retry** — a failed
  save shows a *green* "Saved on device" and only retries when that card is edited again. Delete/
  reorder are fire-and-forget with empty catches. A Sheet-branch failure with a successful Supabase
  branch returns success, so sticky-off/automatic-fallback readers can immediately lose sight of it.
- **Notable.** Whole-row last-write-wins hazard (realtime only suppresses self-echo, doesn't merge).
  Browser token checks still attempt a nonexistent public-Sheet `client_review_token`; protected
  tokens in `client_access` are not wired into the four link builders (F03/F33). `setSmMode` preview
  toggle is dead code.
- **Track B.** D4 kept this path unchanged during Track A; Phase-1 staff-route retirement has now
  shipped, but F117 blocks calling its client-link behavior compatible. Fail the old URL closed or
  restore a token-bound portal before any Phase-2 deletion/redirect decision. Retained backends stay
  outside §13.4 teardown until the owner approves `SAMPLES_LEGACY_REMOVAL_MAP.md` Phase 2. Do not
  reactivate the old staff route accidentally, and do not advertise `?sv2=0` as writable recovery.

### 4.7 Kasper mode (`#kasper` / `?Kasper=1`)

- **Entry.** `?Kasper=1` sets sessionStorage `syncview_kasper_unlocked` and reveals the nav button
  (legacy localStorage unlock is actively deleted at boot). Subtabs: review, samples (only if SXR
  enabled), replies/messages, editors, filming, sales-intake, hiring-process, onboarding, quiz-leads,
  client-credentials, ad-performance, and time-off (only when `pto_v1` is on) — hash
  `#kasper/<subtab>`, persisted in `syncview_kasper_subtab_v1`. Review, Samples, Messages, and
  Filming Plans stay in the priority row. More groups Editors/Time Off under **Team**, Sales
  Intake/Hiring Process/Onboarding/Quiz Leads/Client Credentials under **Pipeline & Admin**, and
  Ad Performance under **Analytics**; a selected overflow destination replaces the generic More
  label. Quiz Leads and Hiring Process are separately gated by the admin-only `quiz-leads` and
  `hiring` staff capabilities, respectively — not open to every unlocked Kasper session like Ad
  Performance.
- **Reads.** Review queue: `calendar_posts` REST (paginated, one retry) → per-client `calendar_posts` reads (5 workers, one retry each);
  no n8n fallback since step F (2026-10).
  Cross-client `sample_reviews` REST (samples subtab). `deliverable_events` REST (editors — the
  n8n `editors-week` webhook was retired 2026-09-07, LX-C / OPEN_REPAIRS 171). Staff-gated
  `filming-plans` EF + `filming-plan-tabs` EF or n8n `filming-plan-tabs` (filming, per `filming_plan_tabs_source`). `onboarding-full` EF (full sensitive inbox,
  shared/legacy-key-gated; active-admin binding and read audit are missing under F85). `client-
  credentials` EF (list/history). `pto` EF overview (pending queue plus protected team balances;
  candidate source also projects future approved leave, recent terminal history, and separated
  granted/approved/adjustment balance components for Admin).
  SMM-directory CSV. Admin-only `projects-hub-read` EF (Projects Hub page, read only over three locked tables the owner's agent writes); Admin-only `kasper-ad-performance-read` EF (ad-performance): daily
  `kasper_ad_performance_daily` rows plus a server-computed summary (CPC, landing-page-view rate,
  conversion rate, cost-per-booking with/without cancelled bookings) for Kasper's own Meta prospecting
  campaign; the table has no browser PostgREST access, only this EF reads it, and it is
  deliberate-manual (no CI deploy path, matching `workload-plan`'s first release) and not yet live.
  Pipeline & Admin also links **Leads**, its own page (`/leads`, admin-only `leads` capability), which
  reads and writes only through the admin-only `crm-leads` EF; its `crm_*` tables have no browser
  access. Source only, held until `supabase/migrations/20261026120000_crm_leads.sql` is applied
  (`docs/features/CRM_LEADS.md`).
  The Quiz Leads panel (and its admin-only quiz-leads EF read) was retired on 2026-12-16, with
  the Save problems panel; Filming Plans and Editors were switched off the same day. Candidate source also calls the admin-only
  `hiring-applications` EF for a compact review queue and selected-application detail. Its private
  sidecar and the server-to-server `hiring-automation` bridge are deployed. The active capture
  workflow accepts only complete/fresh application snapshots, versions every accepted refresh, and
  sends the reviewer alert. The dedicated interview callback binds by stable iClosed contact ID
  rather than email and is isolated from sales by a strict early branch. The invitation flag remains
  false and the dispatcher inactive, so candidate email is not continuously enabled. Realtime
  `kasper-cal`, `kasper-sxr`,
  `client-credentials-rev-kasper`, plus shared flag channels.
- **Writes.** Approvals/tweaks/comments/finish-close stamps via the shared calendar & sample upsert
  fetches (flag-routed), field-level patches diffed against a per-card base. The Linear tweak legs
  (`linear-set-status` / `linear-add-comment`) were retired 2026-09-22 (OPEN_REPAIRS 239).
  native urgent dispatch / `send-urgent-kasper-slack` +
  direct EF urgent markers (bypass flags). n8n `sales-intake-submit`. `client-credentials` EF
  (upsert/delete/reassign/bulk_import/log_reveal). Admin-only `pto` decisions, adjustments, and
  member start-date/enabled-state updates; candidate source adds lifecycle-bounded cancellation of
  future approved leave while preserving the original decision record. Hiring Process can queue one
  durable interview-invite job only after the separate default-off flag is explicitly enabled; the
  current flag is false. The deployed but inactive dispatcher obtains a one-shot, claim-scoped
  authorization immediately before provider send and sets `invited` only after a provider receipt.
  A stale claim becomes `delivery_uncertain` with no automatic resend; only an explicit Admin retry
  may retry a confirmed pre-send failure. There is no continuously enabled outbound email path.
- **State.** sessionStorage `syncview_kasper_unlocked`; localStorage `syncview_kasper_subtab_v1`,
  `syncview_kasper_review_cache_v1` (24 h), `syncview_kasper_cal_<slug>_v1` (5 min),
  `syncview_kasper_approved_log_v1`, `syncview_kasper_editors_v2`, `syncview_kasper_filming_v1` (30
  min), seen ledgers, both Linear outboxes, `syncview_staff_identity_v1` (verified roster member +
  role key, shared by staff EFs), `syncview_sales_intake_draft_v1`. Kill switches: the calendar
  & sample flags plus fail-closed `pto_v1` visibility for Time Off. `?v2=0` changes Calendar
  reads/realtime only and is unsafe for writes (F125). Hiring Process data remains memory-only and
  is purged when the verified staff identity is revoked; it adds no localStorage state or badge poll.
  Its source snapshot and invite actions carry a server-side state version, so stale staff views
  cannot overwrite a later source refresh, delivery result, or booking.
- **Roles.** Hidden staff role, **no password for the queue itself** — only the URL param / session
  flag. Kasper comments are role `kasper` + audience `internal`, stripped from client views.
  Sensitive subtabs add a **real** role gate: admin can open onboarding, credentials, ad-performance,
  and hiring-process; SMM can open credentials; creative/editor/designer can open neither. Ad Performance
  is admin-only because it exposes real spend; Hiring Process is also admin-only, including its sole
  explicit retry path for a confirmed pre-send failure. Both return 403 for a valid-but-disallowed SMM/creative
  key, 401 for no/wrong key. Time Off administrative controls require
  admin, while ordinary staff PTO overview/request calls use any recognized staff role. The role is
  derived from the matching secret, never a caller-supplied role header.
- **Failure/fallback.** Queue 3-tier as above; cached ≤24 h snapshot keeps painting. Stored staff
  identity changes are synchronized across tabs; sign-out purges the sensitive caches everywhere.
  Cold Review/Messages share one load, but a rejection targets only the Review body; Messages stays
  on its loading skeleton, while Review's error renders no retry control (F130).
  Persist failures
  revert + per-card error; finish/close failures swallow (local flag hides the card, next write
  reconciles). Linear outbox retry. 401 on key-gated subtabs → clear the shared identity, purge
  sensitive UI/cache state, then show the one staff sign-in form. A recognized but unauthorized
  role gets 403 and keeps its valid staff session. Realtime failure →
  visibility/focus refresh only (no poll despite a stale 30 s comment).
  PTO errors stay inside that subtab with retry; there is no direct-table or n8n fallback. Hiring
  errors stay inline with no browser send, raw-table/n8n fallback, or automatic resend.
- **Notable / corrections.** "SMM reports" is **not** a Kasper subtab (it's a separate top-level
  route, §4.14). The n8n `kasper-queue` fallback was retired in step F (2026-10). The role-header quirk
  (§3) misattributes writes made from `#kasper/<subtab>` as `smm`. The Kasper unlock has no
  password; the verified role key is the sensitive-subtab credential. The priority + More
  navigation is viewport-contained at 390/768 px, exposes visible focus and menu-button keyboard
  behavior, keeps the active overflow destination explicit, and canonicalizes denied sensitive
  routes to Review in memory, storage, and the hash. Subtab routing still uses `replaceState`, so
  Back does not traverse subtab changes; that product/history decision remains open under F121.
- **Track B.** The queue-visibility gates are one of the §9.2 predicate families — missed at flip,
  new thumbnails silently vanish from review. The Messages inbox keeps working on card threads.

### 4.8 Workload

*The v1 "Workload exact feeder" item. Answer: Supabase `workload_issues` is the default feeder; n8n
`linear-issues` is the automatic fallback.*

- **Entry.** Team tab / `#workload`. The Editors weekly view is a Kasper-only subtab (`#kasper/editors`).
- **Reads.** `workload_issues` REST (`active=eq.true`, paged 1000, **default ON** since 2026-06-17)
  → n8n `linear-issues` fallback on error / 0 rows / `?wl2=0`. The `workload_issues` **realtime
  channel is DEAD CODE** (`WL_V2_REALTIME` hardcoded false — the reconcile rewrites every row and
  would flood boards). The mirror is the fast default read; forced manual, visibility, and post-create
  refreshes bypass it and call the existing `linear-issues` reader with `no-store`. A foreground
  60-second newest-`synced_at` poll triggers the existing skeleton refresh only when the mirror
  watermark advances. This removes the browser's extra cache delay but does not accelerate the
  upstream scheduled mirror reconcile, so a newly created issue can still wait for that producer. The
  Tweak-Needed popover reads `production-comments` only; its n8n `linear-tweak-comments` read was
  retired 2026-09-23 (B2), and a row with no native binding shows a "not shown here" notice. The `editors-week` webhook (**one** browser
  fetch site, but a publicly callable arbitrary-range endpoint) returned issue histories; it was
  RETIRED 2026-09-07 and the panel now reads `deliverable_events` directly. All report
  metrics are still computed client-side by the unchanged `_ked*` functions. The editable path additionally reads internal plan dates
  through staff-authenticated EF `workload-plan`; candidate source allows Admin/SMM/Creative to list
  the same global projection and never reads the sidecar through PostgREST.
  Candidate metadata source first reads exact per-team `prod_authority`. Bounded active issue-ID
  batches stay on `workload-linear` for Linear-authoritative teams; SyncView-authoritative IDs read
  `deliverables.due_date`, deliverable ID/`updated_at`, plus the complete native
  `linear_raw.issue.labels` relation directly. Authority fingerprint, native deliverable CAS cursor,
  and the base mirror `synced_at` watermark remain separate state components. Mixed-authority
  partitions settle independently: a failed Linear read disables only its unproven routes and
  cannot discard a complete native due/label snapshot; a failed native partition clears its own
  retained foreign values rather than falling back.
  Missing, ambiguous, malformed, or incompletely paged native metadata fails closed and never falls
  back to Linear. This F201/F40 seam is staff-authenticated and source-only; Workload no longer
  reads `deliverables.priority`.
- **Writes.** Workload no longer exposes or calls the former n8n `content-ready` client-email
  action; the button, modal, constant, and browser sender are absent. The app writes or clears one
  internal `plan_date` through `workload-plan`, keyed by the exact sub-issue id. It never writes Linear
  `due_date`, and there is no n8n fallback. Candidate Admin/SMM due edits follow current metadata
  authority: Linear-owned issues use `workload-linear`; SyncView-owned issues use the closed
  `production-write` Workload/due operation with native ID and CAS. Creative remains read-only.
  Immediately before a Linear mutation, `workload-linear` validates the target issue's team and
  re-reads that team's exact current `prod_authority`; a stale pre-flip browser route fails with
  `409 team_is_syncview_authoritative` rather than writing Linear after SyncView owns the team.
  A confirmed Linear commit is followed by a bounded best-effort update of the existing mirror row;
  an exact native receipt advances only the native cursor and converges the in-memory Production and
  Workload projections without the inactive fast bridge. Collapsed client-group drag reuses that same action as
  sequential one-row writes; there is no batch action or new server route. Successful items remain
  moved, each failed item restores its prior plan value, and the browser emits one aggregate result.
- **State.** `syncview_linearIssuesCache_v1` (5 min, both feeders), `syncview_workload_v2_off`
  (`syncview_workload_v2` is write-only / vestigial), `syncview_workloadView_v1`,
  `syncview_workloadSections_v1` (non-sensitive expanded/collapsed exception preferences),
  `syncview_workloadDeadlineOverlay_v1` (non-sensitive, display-only **Plan only** / **Plan + Due
  Date** preference; absent defaults to **Plan only**, while **Plan + Due Date** forces Week),
  `syncview_kasper_editors_v2` (week-rollover-invalidated). Kill switches: `?wl2=0`, the compile-time
  `WL_V2_REALTIME=false`. The plan-date path has no runtime switch; F201 metadata reads the existing
  `prod_authority` flag only to select its owning truth per team. Plan and exact workload-label
  state are held as issue-id maps in the running page and are not browser-cached. A first private
  plan/metadata read and every manual, visibility, or watermark
  refresh holds the calendar on the shared animated day/editor/client-chip skeleton.
- **Roles.** Candidate plan projection/list access is Admin/SMM/Creative after verified role-key
  authentication; per-issue plan-date writes remain Admin/SMM-only. The browser gives Creative the
  same saved plan snapshot, Linear metadata, placement indicators, and visibly read-only due-date
  control, with no drag handles, while both functions reject Creative mutations. Automatic placement is
  floored against the shared `America/Guatemala` policy day instead of each viewer's local day. This list widening requires the exact candidate
  function source to be manually deployed after merge. Editors view remains further gated behind
  the Kasper unlock.
- **Failure/fallback.** REST error / non-array / 0 rows → automatic n8n fallback (no user signal).
  Both fail + cache → stale board (error only set when no cache); no cache → red error card.
  Plan-list failure retains last-good overrides when available; without one, the UI
  explicitly labels a deadline-fallback degraded view, does not call the placement automatic, and
  disables plan edits. Metadata failure may retain the last exact weight only for an issue that is
  still Linear-authoritative. An authority-read failure clears affected active deadlines/weights;
  a SyncView-native read failure clears that native partition, warns that capacity may be
  understated, and pauses due-date editing. Native metadata never falls through to the foreign
  reader; incomplete metadata never claims success. A plan write succeeds
  only when the function reports exactly one row actually written; any short count/error reverts
  the optimistic move and notifies instead of leaving a false local date.
  A Linear due write requires the immediate current-authority guard plus an exact issue/date
  acknowledgement; a native due write requires an exact native commit/authority/row/date/`updated_at`
  receipt. A pre-commit failure, including a stale-route `409`, reverts and notifies; a native CAS
  conflict adopts the current authoritative row and cursor. After a confirmed Linear commit, a missed mirror update returns
  `mirror_pending`, keeps the new date, and warns instead of fabricating a rollback.
  Editors fail → error card, older week cache still usable. **F48 REMAINS OPEN. The browser no
  longer calls `editors-week`, but the exposure F48 tracks is the DEPLOYED WEBHOOK, and it is still
  deployed** (corrected 2026-09-08, LX-C / OPEN_REPAIRS 171; an earlier revision of this line said
  "CLOSED by retirement … and it is gone", which was false). Removing the constant and the browser
  caller retires SyncView's *use* of the endpoint; it does not deactivate the n8n workflow behind
  it. `webhook/editors-week` is unauthenticated, accepts an arbitrary historical range, and returns
  confidential people/client/work metadata to anyone who calls it — exactly as it did before this
  lane, and it will keep doing so after 2026-09-15, when it stops being *our* dependency but does
  not stop answering. Closing F48 needs an evidenced deactivation of that workflow (owner
  authorisation in-request, workflow JSON exported to the private Drive backup first, and a
  public-safe status stub committed to `n8n-backups/`), not a merged diff. `B4_READINESS.md` and
  `GO_LIVE_CHECKLIST.md` both still carry it as open and are correct.
  On COMPLETENESS, which is the other half of F48 and is genuinely improved here: its issue
  connection paged 50 at a time but silently
  stopped after 30 pages / 1,500 issues, with each issue history unpaged at `first:250`; the native
  replacement pages every read to exhaustion, so it is strictly MORE complete. Attribution of past
  transitions to the CURRENT assignee is unchanged — the retired endpoint did the same, so the
  native rebuild carries that caveat forward rather than introducing it. The one genuine
  discontinuity is that pre-cutover Linear-only issues were never written to `deliverable_events`.
- **Notable / corrections.** v1's "3 call sites" for `editors-week` is wrong — one fetch site (the
  others are the constant + comments). The realtime channel is dormant. The former `content-ready`
  browser caller has been removed. `loadLinearIssues` is also the Calendar bulk-create link poll's
  data source (shared feeder + cache). Placement is manual `plan_date` first; otherwise, when the
  private plan snapshot is authoritative, the automatic day is one working day before the Linear
  deadline floored to today. **Use automatic plan** is available in the popover for every manually
  planned sub-issue; it clears the sidecar override and reveals that
  automatic day. This is item-local derivation, not queue packing: adding urgent work cannot reflow
  peers, capacity never spills work, and overload remains visible. Tweak cards remain exclusive
  from the calendar. The calendar renders date → editor → collapsed client chip → sub-issue, with
  per-editor overload warnings and title-only expanded labels. Client chips within an editor/day are
  ordered by closest signed plan-to-due buffer, with missing deadlines last. Expanded sub-issues
  retain complete native mirror order when available, otherwise identifier-number order; moves
  never store display order. Video capacity is four weighted units: exact `2× Workload` and
  `3× Workload` labels consume two or three units, default one; graphics remains 15 items. Only
  each editor's capacity pill turns red; the day cell keeps normal styling and every item remains visible.
  Past-due assigned non-tweak work without a manual plan is excluded from the calendar and appears
  in Overdue. A manually pinned past-due item stays on its exact work day and also appears in
  Overdue; a past-due In-progress item also remains in In progress now. Tweaks remains exclusive.
  One line-light editor matrix combines capacity with Overdue, In progress, and Tweaks cells; counts
  stay visible while each status header persists whether its client chips are expanded. A centered
  Work-day calendar heading and the complete period/filter toolbar live inside one static calendar
  box, with no helper legend or freshness timestamp. Undated work follows the calendar and
  unassigned lane at the bottom. Client chips and issue rows
  expose quiet sparkle/pin auto/manual icons, compact color-dot deadline proximity measured from
  displayed plan day to due day (red when planned on/after due, orange at one to two days, green at
  three or more), plus compact exact per-item workload-weight badges. Native Linear Priority is
  neither displayed nor used by Workload. A collapsed group replaces repeated `2×` / `3×` counts
  with one stacked some/all extra-work icon whose branded tooltip preserves the exact composition.
  The tone belongs to
  each sub-issue and reaches a collapsed group only when every represented deadline shares one band;
  that single dot leads the client name without a proximity-colored chip edge. Mixed or missing
  deadlines render no group-level marker. The red, orange, and green signals use matched vivid
  eight-pixel Workload-local circles in both themes, independent of the selectable app status-palette
  preference. Expanded due/buffer copy is unboxed text with no
  colored row edge, and an open client group uses a decorative pointer-safe thread to connect its
  sub-issues without changing interaction. Workload emits no native `title` hovers; its compact
  placement, proximity, weight, and drag cues use the shared branded `data-tip` tooltip.
  The persistent **Plan only** / **Plan + Due
  Date** segmented control sits beside the client filter. Week is a Monday-anchored five-column
  Monday-Friday range; manual plan days and deadlines on the weekend remain discoverable, with their
  exact dates, through a compact calendar notice/tray and are never silently moved. **Plan + Due
  Date** is Week-only and gives each subtle editor swimlane a compact sticky, team-accented rail at
  the left while the five day cells remain aligned beside it. Today uses a weekday-header marker and
  faint day-column wash instead of a large outline, and the wash never sits behind the editor rail.
  Each planned editor/client group occupies one aligned row with a continuous visible connector
  line that ends immediately before its outlined due endpoint. Different deadlines split into
  separate endpoints; when plan and due share a day, the solid plan chip carries **Due here** and its
  proximity dot instead of rendering a duplicate endpoint. Due endpoints are display-only and
  excluded from capacity; the solid plan source is the only counted copy. Admin/SMM drag starts only from the dedicated six-dot handle
  on a plan group or expanded issue; the rest of the row remains clickable and non-draggable.
  Shared popovers link to Linear, keep title-row proximity, and use one compact authority-routed
  branded due-date row; any manual sub-issue exposes the automatic-plan reset. Tweaks retains its comment
  layout. The plan migration, EF, and original plan-date browser behavior are
  live; the historical private TEST release drill proved save/reload/clear, pre-write `409` rollback,
  Creative `403` list/set under the 2026-07-20 deployment, and exact
  cleanup. PR #889's hierarchy/group-drag path changes only `index.html` and tests/docs and is
  served by current-main Pages run `29752646229`; it reuses sequential one-row writes and adds no
  backend boundary. PR #892 / merge `07d123d` likewise changes only `index.html` and tests/docs; it
  removes the day-level overload styling, substitutes the shared loading skeleton, relocates the
  intact toolbar, and closes F148's weak same-chain source guard plus reused-F141 test-label
  cleanup. The current weighted-planning/deadline follow-up adds only the isolated
  `workload-linear` Linear-due writer described above; it adds no queue scheduler, schema, migration,
  runtime flag, n8n path, shared writer, or frozen-writer mutation. #884's
  server-atomic batch contract remains open, and F147 retains the exact migration-correction
  provenance gap.
- **Track B.** F40 remains partially addressed: F201's source-only due/label metadata seam reads
  flipped-team `deliverables` without a foreign round trip, and Slice 3 adds authority-routed native
  due writes/local convergence with an independent native cursor. The base issue set
  still unconditionally comes from `workload_issues`/n8n with realtime off and Linear links. The
  broader adapter still needs `deliverables + batches + clients + team_members`, mixed-authority set
  composition, native links/realtime/catch-up, and an explicit sub-issue/top-level policy. B5 may
  retire the Workload reconciler/feed only after this native path and the `editors-week` query pass
  parity gates.

### 4.9 Client links (`?c=<name>&t=<token>`, no-login)

- **Entry.** `?c=` in the query. Four portals by `?v`: analytics profile (default), embedded Calendar
  (`?v=calendar`), old Samples (`?v=samples`), Sample-Reviews (`?sxr=1&v=sample-reviews`). Boot adds
  `boot-client`, bypasses the password, hides staff chrome.
- **Reads/Writes.** All shared with the owning surfaces (§4.1/4.2/4.6/4.5), scoped to the one client;
  the exclusive read gate is **`client-token-verify` EF**. Staff share actions obtain the current
  exact-client bearer token from the staff-only **`client-review-link` EF**; tokens no longer come
  from the Clients Info sheet. Current Calendar/Samples client
  approvals/change-requests for non-enrolled clients no longer reach any Linear bridge: the
  legacy `linear-set-status` / `linear-add-comment` legs and the browser-local Linear retry
  queues were retired 2026-09-22 (OPEN_REPAIRS 239), and those writes now land on the card and
  the source row alone. Allowlisted #850 cohort clients use the authenticated native gateway. The native route requires a valid protected token (F03/F33).
- **State.** The per-surface caches/flags of whichever portal loads, plus sessionStorage
  `syncview_client_token_verify_v1` (per `slug|token` verdict cache). `X-Syncview-Client-Token` is
  attached **only** to EF URLs.
- **Roles.** `role='client'` wins over `#kasper`/`?Kasper=1`. **Can:** approve, request changes with
  a note, comment, and (collab_mode ON) edit/drag/suggest. **Cannot:** set statuses directly,
  archive, multi-select, tag colours/platforms, link Linear, generate captions, bulk ops, URGENT
  ping, credentials, brief regeneration, copy/share kebabs. Sees only client-ready cards; Kasper
  authorship always hidden; status labels renamed.
- **Failure/fallback.** A nonempty legacy Sheet token mismatch would show the static "isn't valid"
  screen, but that column does not exist, so the local comparison is always unguarded. The server
  verifier blocks only on 401/410/`mode:enforced`, permits verifier errors in the current path, and
  positively session-caches verdicts without TTL/revision (F38). A tokenless link can therefore
  continue reading in permissive mode while the native write gateway rejects the missing protected
  token. Read/write fallbacks otherwise inherit each portal's behavior.
- **Notable / corrections.** v1's `client-links-refresh` **does not exist** — the nearest code is a
  purely client-side "open profiles" dropdown (zero backend). An **unknown `?c=` slug** falls past the
  token gate to the staff home dashboard without a password. Old-samples client writes carry **no
  role/token headers** (indistinguishable from SMM at the webhook).
- **Track B.** Tokens are minted/rotated, the verifier is live in permissive mode, and the secure
  copy-time issuer v2 is already live. #850's merged callers reuse that issuer from all four
  copy-link surfaces; no `client-review-link` deploy belongs to this release unless its source
  changes. Remaining: formally verify every caller, re-issue links per client, then complete the
  separately owner-gated fail-open → fail-closed transition. Untouched by `prod_authority` flips.

### 4.10 Filming Plans

> **P1 CONFIDENTIALITY BLOCKER (F82).** Live read-only proof found that both the Edge GET and direct
> anon REST returned the complete client/document-link roster. The staff-gated Edge GET is now live
> and denies missing/wrong keys with `401`. The SPA now reads via that staff EF, with raw REST/
> realtime/Sheets fallback paths removed and the narrow F88 anon-SELECT revoke applied (2026-07-15,
> post-#836): the raw `filming_plans` table anon-SELECT is revoked and direct REST returns 401/42501. The blocker remains open pending intended-role
> browser proof, direct-table denial, and public-seed/Google-sharing review.

- **Entry.** Team tab `#filming-plans`; Kasper "filming" subtab (read-only). Shared consumers:
  Templates profile card, Linear form's read-only plan field.
- **Reads.** Staff-gated `filming-plans` GET (all verified staff roles) through the shared,
  server-reverified identity. There is no browser PostgREST, anonymous realtime, or Sheets fallback.
  Kasper's per-Doc coverage probe reads each client's Doc tabs from the `filming-plan-tabs` EF in
  one bulk request when the runtime flag `filming_plan_tabs_source` says `{"mode":"function"}`
  (default `{"mode":"n8n"}`, read afresh at every Filming load and Refresh and before any cached rows are reused,
  in memory or in the 30-minute browser copy, which remembers the source that built it; 2 s limit, any failure
  means n8n), and from the n8n `filming-plan-tabs` webhook otherwise or for any Doc the function
  cannot answer (concurrency 5). The route only reads Doc tab titles, so reverting to n8n reopens
  no write path. Kasper runway reuses Calendar reads.
- **Writes.** The app uses `filming-plans` POST for upsert. Writes remain admin-only; SMM and
  creative keys can read but cannot write. The old `ONBOARDING_STAFF_KEY` remains backend-only
  transition compatibility and `CREDENTIALS_STAFF_KEY` remains rejected.
- **State.** `syncview_staff_identity_v1`, `syncview_kasper_filming_v1` (30-min, identity-gated and
  cleared on plan save/sign-out), in-memory `filmingPlansData` + `_linearPlanMap` (also purged on
  sign-out). Kill switch for the tab source only: `filming_plan_tabs_source` (above); the plan
  list itself has none.
- **Roles.** Reads require a verified admin, SMM, or creative/editor/designer staff key. Writes
  require admin. A missing/wrong key is 401; a recognized but write-disallowed role is 403.
- **Failure/fallback.** EF read/save 401 clears the shared identity and offers the staff sign-in form
  once. Other failures stay inline and fail closed: **no raw REST, Sheet, retry queue, or stale-cache
  anonymous fallback**. Runway fetch failure can still paint a client falsely "red".
- **Notable / corrections.** Batch filming links in the Production surface come from the `batches`
  table's own `filming_doc_url` column — a **separate store** from `filming_plans`; they never sync.
  Templates prefers the `filming_plans` row over the legacy template field.
- **Track B.** No impact — filming/footage/delivery links ride `batches`; the n8n read stays baseline.

### 4.11 Templates + Caption prompts

*The v1 "caption-prompts read path" item. Caption prompts: n8n is the live mandatory base; the
Supabase REST read is a flag-gated OVERLAY, not a fallback. Templates: Supabase only since
2026-09-24 (the n8n sheet lane is retired; `settings_ef_clients` no longer affects Templates).*

- **Entry.** Staff-only tab `#templates[/<client>]`; the caption-prompts half is entered from the
  Calendar (prompts load on every calendar mount; the edit modal opens from the card kebab).
- **Reads.** Templates: `templates` REST only (every client, no flag gate) + realtime
  `syncview-templates`, now used only for the working links. Client facts (fonts, colours, notes,
  voice, identity, relationship) come from the private Synchro Brain via the `brain` EF
  (`action: read`, staff key only; the page never holds the brain token), laid out generically,
  with `spec:` facts pinned as a quick-look strip. When the client has a generated `brief.md`, the EF also returns it parsed and the page shows that Editor brief first (each line can show its source facts or send a change), with all facts folded under "All facts, with sources". Recent Frame folder / Raw footage links come from the same EF (`action: folders`, service-role read of `batches`, newest first, de-duplicated, 8 each). The n8n `templates-get` sheet base was retired 2026-09-24 once every row
  was confirmed in Supabase. Prompts: `caption_prompts` REST read first, then a browser last-known-good copy, then
  n8n `caption-prompts-get` only on error (no realtime channel for prompts). Runtime-flag read (settings key). Shared: filming-plans
  store, onboarding slug-index EFs (gate the profile's Onboarding button).
- **Writes.** Templates links: always the `templates-save` EF (n8n twin retired 2026-09-24).
  "Send a change" posts to the `brain` EF (`action: change`), which saves the text word for word as
  a new file under the brain's `inputs/syncview-changes/`; the brain processes it. No fact is
  edited from SyncView.
  `caption-prompts-save` — EF only, after a fresh bounded read of `settings_ef_clients` (paused or held on failure, never the n8n twin). Debounced autosave; **writes always claim role `smm`**
  even in Kasper mode, and never attach a client token.
- **State.** `syncview_tpl_pinned_clients`, `syncview_tpl_recent_searches`, in-memory
  `templatesData` + prompt cache + `_settingsEfClients`. History-state carries the client + Reels/
  Thumbnails tab. Kill switch: `settings_ef_clients` gates caption prompts only. Templates has
  **no flag kill switch and no n8n fallback**; containment is reverting the Templates change.
- **Roles.** Main-team-only by chrome (nav hidden for client/intake/onboarding); Kasper is the same
  staff session. Prompt *read* fires for all roles incl. client links; the edit modal is SMM-only.
- **Failure/fallback.** Templates: `templates` REST fail → last saved browser copy if any, else error
  banner; no n8n fallback. Prompts: n8n base fail → whole load fails, overlay never attempted, error
  banner, no retry until a full refresh. Prompt overlay/flag failures → silent, keep n8n base. Save fail → persistent "Save failed" indicator, re-sends only on
  next edit. Prompt use sites fall back to the default prompt string.
- **Notable / corrections.** Prompts are overlay-over-base, not "REST live, n8n fallback".
  `settings_ef_clients` gates exactly caption-prompts now (not templates, not credentials). Multi-link
  fields persist a JSON sibling column plus a mirrored legacy single column (2–3 patches per edit).
  The templates/settings realtime channels are deliberately never torn down.
  A [2026-09-26 source-only review](../audits/2026-09-26-templates-realtime-catchup-source-review.md)
  found that Templates did not check channel connection state or catch up after a missed event.
  The source fix in OPEN_REPAIRS 274 tracks subscribe status, reads once on reconnect,
  and reads at most once per minute while the visible Templates view is disconnected.
  Catch-up uses the normal REST read and preserves queued or in-flight local edits.
  This is offline-tested source behavior; hosted reconnect has not been observed.
- **Track B.** Low. All active clients on the A4 EFs. Only Track-B touch: §6 role-key enforcement on
  the two save EFs at the auth flip. No B4/B5 mechanics.

### 4.12 TikTok Upload (+ hidden TikTok Pilot)

**Corrected 2026-09-24:** the TikTok Pilot was abandoned after TikTok rejected the app. Its browser
code, `#tiktok-pilot` route, nav button, `?ttpilot=1` unlock and `TTP_*` constants were removed; the
Pilot statements below are kept as history. Its backend (the `ttp-*` n8n workflows, the status cron,
the token refresh and the `tiktok_accounts` / `tiktok_oauth_state` / `tiktok_pilot_posts` tables) still
exists; what to do with it is the owner's call. TikTok Upload is unchanged.

*The v1 "TikTok Upload backend" item. Answer: production posts via n8n → Post-For-Me; the Pilot is a
separate hidden first-party Direct-Post surface.*

- **Entry.** **Upload:** always-visible team tab / `#tiktok-upload` (a fast tab). **Pilot:** hidden
  tab unlocked by `?ttpilot=1` → sessionStorage `syncview_ttpilot_unlocked`; `#tiktok-pilot` routes
  only while unlocked; OAuth returns via `?connect=ok|error`.
- **Reads.** Upload: n8n `tiktok-uploads-list` (queue; adaptive poll, visibility-paused). Pilot: n8n
  `ttp-accounts-list`, `ttp-creator-info` (drives privacy options), `ttp-list` (queue + sole status
  source; 5 s poll while processing).
- **Writes.** Upload: n8n `tiktok-upload` (multipart XHR → Post-For-Me; legacy lane, files ≤ the
  Cloudflare body ceiling, video only), and since #1085 the direct-to-storage lane for large
  files: `tiktok-upload-url` (GET; mints a one-time Post-For-Me upload URL) → browser PUTs the
  video straight to Post-For-Me storage → `tiktok-upload-direct` (POST; metadata + media URL
  only). This exists because n8n Cloud sits behind Cloudflare, which rejects request bodies over
  100 MB before they reach the workflow. Since 2026-09-08, photo carousel posts (1-35 images)
  always use this same direct lane regardless of size — one mint+PUT per image, then a single
  `tiktok-upload-direct` call with `mediaUrls` (a JSON array) instead of the singular `mediaUrl`,
  which the workflow maps to a multi-item Post For Me `media[]` array. Cancel is NOT n8n since
  2026-10-07 (OPEN_REPAIRS 361): the `tiktok-upload-cancel` Edge Function deletes the post in Post For
  Me, proves it is gone, then marks the TikTokUpload row cancelled (the n8n `tiktok-upload-cancel`
  webhook only marked the row, so the post still went out). **Off n8n and the Sheet (2026-10-07, OPEN_REPAIRS 362):** while
  `syncview_runtime_flags.tiktok_upload_source` reads `{"source":"supabase"}`, the `tiktok-upload` Edge
  Function does mint, create, list, status and retry with the queue in the `tiktok_uploads` table, every
  video goes direct to storage, and none of the n8n TikTok webhooks is called; Cancel then reads the table
  first. Otherwise the n8n path below is unchanged. Also
  `tiktok-upload-status` (**used only for the failed-row Retry** — `?id&retry=1`, not polling). Pilot:
  n8n `ttp-auth-init` (full-page OAuth redirect), `ttp-submit` (Direct Post). Current unaudited
  compose source automatically assigns `SELF_ONLY` and disables its selector; it also lacks the
  required pre-submit Music Usage Confirmation (F119).
  **Instagram side (2026-09-30, OPEN_REPAIRS 301):** the tab has a TikTok / Instagram switch. The
  Instagram side runs on the `instagram-upload` Edge Function, not n8n: `mint` (one-time Post For Me
  storage URL) → browser PUT → `create`, plus `list`, `status` and `cancel`; the queue is the
  `instagram_uploads` table, read only through the function. Staff role key required; the client's
  Instagram account comes from Clients Info `postforme_instagram_account_id`.
  **From a card (2026-11-03, P1, OPEN_REPAIRS 651; switch `post_sources_v1`, read with the review-stage switches):**
  on both sides, picking a card calls the `post-source` Edge Function (staff key), which copies the card's video and
  thumbnail from Frame.io into Post for Me storage on the server; the page then posts that address through
  `instagram-upload` or `tiktok-upload` as above. Frame's small copy for the preview is read from `frameio-view`.
  `post-source` writes no table.
- **State.** Upload: `syncview_tiktokUploadForm_v1`, `syncview_pendingTiktokUploads_v1` (optimistic,
  5-min TTL), `syncview_hiddenTiktokUploads_v1`. Pilot: `syncview_ttpilotForm_v1`,
  `syncview_pendingTtpilot_v1`, `syncview_hiddenTtpilot_v1`, sessionStorage
  `syncview_ttpilot_unlocked`. **No Supabase at all** — no REST, no EF, no realtime, no runtime-flag
  switch (TikTok side; the Instagram side uses the `instagram-upload` EF above); the only gate is the compile-time `TTP_APP_AUDITED=false`.
- **Roles.** Both team-only behind the password; Pilot needs the extra `?ttpilot=1` unlock; no per-
  user roles beyond that. Clients/intake never reach either.
- **Failure/fallback.** Submits show inline errors, keep the draft/file, **no auto-retry / fallback /
  queue**. Queue list: 20 s timeout. A [2026-09-26 source-only review](../audits/2026-09-26-tiktok-upload-false-empty-source-review.md)
  found that the first fetch failure's error card is suppressed after the queue paints, and an empty
  queue schedules no retry; a tab return or remount does refetch. The adaptive poll (30 s in-flight /
  120 s scheduled / stop when idle) replaced a fixed loop that cost ~2.5k empty executions/week.
  Draft file can't persist across reload (only fileMeta → "re-attach" hint).
- **Notable / corrections.** `ttp-status` is a **dead constant** (never fetched — matches the live-
  n8n "not-found"); `tiktok-upload-status` is a retry trigger, not a poller. Pilot is a deliberate
  clean room sharing no webhooks/state with production. Idempotency key doubles as the optimistic row
  id. `TikTok Pilot` also has backend-only webhooks (`ttp-auth-callback`, status cron, token refresh)
  not in the client inventory. F119 blocks review/posting until privacy has no default, the music/
  commercial declarations are implemented and tested, and product/legal records provider-backed
  eligibility for agency staff posting to connected client accounts.
- **Track B.** No impact — TikTok stays in back-office n8n by owner decision D1; never referenced in
  the Track-B spec.

### 4.13 Onboarding + Sales intake

- **Entry.** Public onboarding form: `?onboarding` / `?onboarding=ai` / `/onboarding_form` /
  `/ai_onboarding_form` (each hard-locks nav to `onboarding`, forces its own dark theme). Viewer:
  `?onboarding_view=<slug>` (standalone route, but its reader now requires verified Admin auth) + a
  Kasper "onboarding" inbox subtab. Sales
  intake is **not** a URL form — it is a Kasper subtab only.
- **Reads / P0 (F77).** Viewer/index: `onboarding-list`, `ai-onboarding-list`, and
  `legacy-onboarding-list` are live behind the same pre-service-client gate as `onboarding-full`;
  missing/wrong keys return `401`. Candidate callers fetch the role key only after verified Admin
  sign-in and never hardcode it; existing Pages list screens therefore fail closed until merge.
  F85 remains: shared admin/legacy-secret compatibility does not bind an active member or audit reads,
  and `onboarding-full` can return the unstripped corpus including retained credential arrays.
  Same-origin media assets (audio/video/thumbnail-style previews). The public tree serves 43 such
  files; the existing implementation record describes many as client-source derivatives and gives
  no rights/provenance classification for others (F118).
- **Writes.** Onboarding submit is a **never-lose-a-submission chain**: primary n8n `onboarding-
  submit` (or `ai-onboarding-submit`) with one retry → `onboarding-capture` EF → n8n `onboarding-
  fallback` (also the `sendBeacon` target on tab-hide). Sales intake: n8n `sales-intake-submit`
  (preview/create contract + invoice email; **no auth header** — only the client-side Kasper unlock).
- **Privileged provisioning / P0 (F128).** The public primary submit graphs accept caller-created
  identity/email and, after intake insert, dispatch an unawaited shared workflow that can create
  Drive/CRM/Slack objects and invoke vault import. It has no invitation/verified-sale correlation,
  authenticated staff approval, provider sandbox, durable per-step job, or captured inverse. Do not
  run a fake-client drill: even fictional input mutates real providers and cannot be proved removed.
- **Credential egress / P0 (F129).** The shared “full brief” currently includes account-access and
  backup/recovery-code answers in the workspace-public creative channel, or a fallback DM, despite
  the form/lifecycle/workflow description saying securely stored/excluded. No message was inspected;
  occurrence is unknown. Structurally exclude secret-class fields before any message/log and perform
  private history/rotation review.
- **Public-capture abuse gap (F81).** `onboarding-capture` accepts caller-selected IDs and unbounded
  payload/note upserts without nonce, rate, strict size/schema/kind, or conditional ownership; its
  fallback action can relay caller text to alerts and every upsert resets creation chronology.
- **State.** `syncview_onboarding_draft_v1` / `syncview_ai_onboarding_draft_v1` (separate keys),
  `syncview_*_subid_v1` (stable dedupe id across retries/fallbacks, cleared on success),
  `syncview_sales_intake_draft_v1`, shared `syncview_staff_identity_v1` (verified roster member +
  role key). No kill switches.
- **Roles.** Both submission forms are intentionally public intake; `onboarding-capture` has no
  stored-data read path. All list/view readers require Admin staff auth (with a temporary legacy
  onboarding-secret compatibility path); current Pages readers fail closed until their key plumbing
  merges. The full Kasper inbox needs the unlock **and** an Admin staff identity. Sales intake needs
  only the Kasper unlock; its webhook itself carries no auth.
- **Failure/fallback.** Submit chain: any leg's success shows the thank-you (a fallback capture counts
  as delivered); total failure → banner + "Download my answers" JSON + mailto escape hatch, no auto-
  retry. Draft sync is silent-fail with a 25 s throttle; pagehide uses a preflight-free `sendBeacon`.
  Viewer partial-list failure shows a warn banner; a standalone-viewer total failure is
  indistinguishable from "no record on file". The Kasper full inbox is one unpaged snapshot of only
  the three primary tables: it omits fallback/dead-letter rows, does not show returned status, and
  has no acknowledge/complete/retry/archive action, polling, or realtime (F110/F111). Its stale n8n-
  activation recovery copy was removed under F120. Sales intake: single attempt, no retry/fallback,
  draft retained.
- **Notable / corrections.** `?intake=1` is **NOT** this surface (it's the client Linear-submission
  mode — the code comment literally warns "the key is sales-intake, never intake"). `sales-intake-
  submit` triggers real contracts/emails with only a client-side gate. A dead `SC_THUMB` constant
  remains. Current operator placement is Kasper → Onboarding; the historical Templates/n8n-list
  guidance is not a recovery path (F120).
- **Track B.** Low — the funnel stays n8n (D1); the onboarding-capture fallback is unchanged. §9.1's
  "intake" means the Linear-tab batch intake, not these forms.

### 4.14 SMM Weekly Reports (new row)

- **Entry.** Hash-only, no nav button: `#smm-weekly-report` (SMM form) and `#smm-weekly-reports`
  (viewer, labeled "Kasper view"). Viewer filters (`week/smm/client/status`) live in the hash query.
  Both hide all chrome and `syncview_nav` is deliberately never set to these routes. The staff
  caller (merged with #836, 2026-07-15) requires a freshly verified staff identity/key before every
  API call, so current Pages sends that header and the route is served with auth rather than exposed
  anonymously.
- **Reads.** Staff-gated `smm-weekly-reports` EF — `?action=options` (roster + current week) and
  `?action=reports` (submitted reports). Client roster for the picker comes from the background
  analytics fetch. Anonymous GET now returns `401`.
- **Writes.** `smm-weekly-reports` EF POST `{action:'submit', report}` (13 fields required; server
  dedupes via 409 `already_submitted`).
- **State.** In-memory `_srpState`, plus (viewer only, 2026-09-24) a saved copy in `localStorage`
  `syncview_smmWeeklyReportsCache_v1`: the last reports answer per week+SMM filter (at most 8, 7 days,
  900 KB) and the roster, bound to the verified staff member and role (never the key), read only
  after the `weekly-report-manage` identity is required, never on client links, dropped on sign-out
  by `_srpPurgeSensitiveState`. The viewer paints it at once and refreshes behind; the roster is
  read once per page load (Refresh re-reads it). Shared theme/palette. No kill switch.
- **Roles / P0 (F76).** The active anonymous disclosure/deactivation paths are closed: the EF denies
  anonymous reads and `sync_managers` with `401`, the existing signed n8n caller reaches its
  authenticated branch, and anon SELECT on both underlying tables is revoked. Admin/SMM may use the
  intended form/report actions; roster sync is Admin-only. Candidate browser key plumbing still must
  merge, and shared-key/per-human identity plus incident review remain open.
- **Failure/fallback.** Options fail → in-card error, Submit disabled. Submit 409 → "already
  submitted"; other errors → inline, no retry/queue. Reports fail with no saved copy → viewer replaced by an error
  empty-state; with a saved copy on screen → the saved cards stay, under a notice naming when they
  were saved and that the refresh failed.
- **Notable.** The `smm-weekly-reports` EF is the only inventory endpoint using GET-query + POST-JSON
  on one URL. Do not restore anonymous access to recover UI availability while the protected Pages
  caller is pending.
- **Track B.** The data model is outside Linear replacement, but F76 is a global go-live security
  blocker: individual SMM submit, Kasper/admin reads, signed service roster sync, and revoked anon
  table access must land before the cutover can claim enforced staff authorization.

### 4.15 Client Credentials (new row)

- **Entry.** (a) Kasper "client-credentials" subtab (`#kasper/client-credentials`), Kasper-unlock
  gated; (b) per-client SMM modal from the Calendar card kebab (only when a client tab is open and not
  a client link).
- **P1 security blocker (F84).** A valid shared/legacy key bulk-downloads plaintext passwords before
  masking; direct extraction has no reveal event; actor is caller metadata; password edits would
  retain old/new plaintext in returned history. Require individual sessions, metadata-only list,
  one-secret synchronous audited reveal, and no plaintext history.
- **Reads.** `client-credentials` EF — `action=list` (full store for Kasper, one `client_slug` for
  the SMM modal), `action=history`, `action=bulk_import&dry_run=true`. Realtime
  `client-credentials-rev-kasper` / `-<slug>` are **ping-only** (payload discarded; a change just
  schedules a debounced re-list through the EF, so the passphrase requirement is preserved). SMM-
  directory CSV for the identity dropdown.
- **Writes.** `client-credentials` EF — `upsert`, `delete` (soft), `reassign` (Kasper only),
  `bulk_import`, `log_reveal` (fire-and-forget password-reveal audit).
- **State.** shared `syncview_staff_identity_v1` (verified roster member + secret-derived role key),
  in-memory `_ccState` (plaintext passwords live in JS memory), reveal/expand Sets, a 4.5 s
  self-echo window. **No `syncview_runtime_flags` switch**; CC realtime is gated only by the shared
  `_calV2Ready()` (so `?v2=0` silently disables live refresh here too).
- **Roles.** Three UI tiers remain: **Kasper** (full store, reassign, bulk import, history), **SMM**
  (per-client modal), **client links** fully excluded. Server authorization allows admin + SMM role
  keys and denies creative/editor/designer; the matched secret, not `X-Syncview-Role`, owns the gate.
- **Failure/fallback.** Any API 401 → clear the shared identity, close/purge sensitive credential
  state, show the staff sign-in form, and retry once. List fail → inline error +
  manual Refresh. A 403 explains the required role without signing the user out. Mutations → toast
  + button re-enable, no queue. `log_reveal` failure ignored.
  Realtime failure → console.warn, no resubscribe (silent live-off).
- **Notable.** v1's `credentials-identity-persist` is **not an endpoint** — it's a source-guard test
  file. Thumbnail history now has two distinct endpoints elsewhere in the map:
  `thumbnail-revision-scan` remains backend-only, while Calendar/SXR call protected
  `thumbnail-revision-read`. The live migration revokes raw revision-table reads; browser-table and
  unsigned-object denials plus authorized/cross-client reader scope were proved, closing F83 on
  2026-07-14. Passwords arrive in plaintext with `list` and sit in JS memory;
  masking is visual only; even reveal auditing is caller-invoked/fire-and-forget and direct
  extraction or copies can be unlogged (F84).
- **Track B.** `client-credentials`, `onboarding-full`, and filming-plan writes now consume the same
  role-key identity as §6. Both old surface keys remain server-side compatibility until the separate
  owner-approved retirement gate.

### 4.15b Clients (admin; new row 2026-09-25, editing added the same day)

- **Entry.** Kasper › More › Pipeline & Admin › Clients (`#kasper/clients`), admin role only
  (`clients-admin` capability); no header button.
- **Reads.** `analytics-read` EF, `action=list_client_profiles`: every `client_profiles` row (active
  and archived) plus the `client_profiles_authority` flag. The EF checks the ADMIN role key; smm,
  creative and client link tokens are refused. `client_profiles` grants the browser nothing.
- **Onboarding sections (step 2.4, 2026-10-02; fragment `324-client-onboarding-panel`).** Under a client's
  details, admin only: `client-onboarding` EF, `action=get` (the 27-step checklist, resource presence, stored
  HubSpot sales state) and `action=set_step` (admin role key AND an active admin `team_members` id; version
  checked; the database function records who changed it). The page no longer calls `client-hubspot-sync`
  (retired from the page when the Sales band moved to the linked lead in Leads; the function still exists
  server side and its daily sweep runs from the database timer). Neither table set is readable by the browser.
- **Writes.** `client-profile-write` EF, `action=update_client_profile` (admin role key AND an active
  admin `team_members` id). While `client_profiles_authority` is "sheet" it writes ONLY the changed
  cells to the Clients Info Sheet first, refusing if that Sheet row no longer matches what the editor
  loaded, then calls `client_profile_admin_edit()` (one transaction: the row with `source='syncview'`
  plus one `client_profile_edits` history row per changed field). `refresh_from_sheet` reloads one
  row from the Sheet after a conflict. Needs the `CLIENTS_INFO_SHEET_ID` secret and Editor access
  for the Google service account. The service account's Google Cloud project (syncview-501919) must
  have the Google Sheets API enabled, or every save fails even with Editor access. Roam channel is
  not shown or editable.

### 4.16 Time Off / PTO (**LIVE**)

- **Entry.** Staff route `#time-off`, reached from the consolidated top-right account menu rather
  than the crowded main nav; admin queue and member tools at `#kasper/time-off`. Both entries are
  hidden and direct staff navigation returns home unless `pto_v1={"mode":"on"}`. The base migration
  seeded off; the value-free go-live receipt records the later owner-authorized change/readback to
  on plus Admin/non-admin and disposable TEST browser proof.
- **Reads.** Staff-key-authenticated `pto?action=overview` plus identity-bound `quote` range checks.
  The overview response projects the caller's
  wellness/sick/floating-holiday/leave-year detail and request history, approved absences and fixed
  holidays for the team calendar, plus a minimal all-member summary. The Kasper admin view uses the
  same protected boundary for pending requests and balance rows. Candidate source minimizes each
  general team-calendar absence to rendered member name + date range; Admin additionally receives
  future approved requests, recent terminal history, and separated granted/approved/adjustment
  balance components. The SPA never reads `pto_members`, `pto_requests`, or `pto_adjustments`
  through PostgREST.
- **Writes.** `pto` actions `request` and `cancel` for ordinary staff; admin-only `decide`, `adjust`,
  and `set_start_date`. The server recomputes request weekdays excluding weekends and observed fixed
  holidays, rejects paid leave-year-spanning ranges, owns calendar-year accrual/balance math, and
  serializes approval through a per-member state-version snapshot/finalize RPC. Candidate source
  uses the `America/Guatemala` policy day, lets Admin cancel future pending or approved leave without
  erasing the approval actor/time, and rejects a start-date change once history exists. The separate
  cancellation actor/time columns are an additive source-only migration until value-free apply/
  readback evidence exists. A partial unique index reserves one pending/approved floating holiday
  per member/calendar year. There is no n8n, Sheet, Linear, or public-REST writer and no realtime
  publication.
- **State.** In-memory PTO overview/request/month-calendar state plus the browser-read
  `syncview_runtime_flags.pto_v1` gate. Data refetches on mount and successful actions; there is no
  polling, local HR cache, or PTO data-table realtime channel. A separate flag-only subscription,
  bounded resume/entry reads, and monotonic response generations propagate the off switch. The
  theme/palette preferences remain the shared shell state.
- **Roles/security.** The secret-matched role wins over actor/role headers; admin remains required
  for the detailed cross-member table and all administrative mutations. The three current role keys
  are shared and `key-verify` accepts a caller-selected same-role roster member, so the current
  member/actor value is not an immutable person principal and cannot prevent same-role visibility/
  impersonation. Owner decision D-36 explicitly accepts that risk for launch. Individually revocable
  server sessions remain post-launch hardening, not a prerequisite. The live additive tables enable
  RLS with no anon/authenticated policies and grant service role only; `pto_enabled` defaults false. Since
  2026-12-25 `staff-sign-in` (switch `staff_google_sign_in`) gives a person their own pass instead of a role key; with a pass the name is
  the person's own ([STAFF_SIGN_IN.md](../ops/STAFF_SIGN_IN.md)).
  Personal roster/seed data stays outside this public repository and value-free logs.
- **Failure/rollback.** Unknown key 401 clears/re-prompts identity and retries once; known but
  insufficient role 403 preserves the valid identity. Other failures remain visible and fail
  closed—there is no legacy fallback. The one-step user-facing/approval behavior kill is to
  set/read back `pto_v1={"mode":"off"}`: entry points retire and overview/quote/request/decide/cancel
  return `503 feature_disabled`, including from stale tabs. The two admin-only direct setup actions
  intentionally remain available while off; source reverts and workflow disablement are secondary.
- **Notable.** Wellness and sick both reset Jan 1 for the whole team (2026-08-11 Kasper ruling,
  superseding the original per-hire-anniversary design); floating-holiday scope has always been the
  separate calendar-year v1 default. Negative seeded wellness balances are valid display state and
  block further wellness requests rather than crashing or being coerced to zero. Candidate UI uses
  branded, keyboard-operable select/calendar/stepper controls and hover/focus help on both staff and
  Kasper views; Kasper adds future-approved cancellation and collapsed decision/cancellation history.
- **Track B.** None. This is a separate staff/HR feature and must not change the Production/Linear-
  mirror route, authority, data model, or rollout controls.

## 5. What changes, when (Track B) + auth

**Corrected 2026-09-21:** The Linear-as-tracker, mirror and outbound topology in this section is pre-cutoff history. Since 2026-09-20 production work is native, with outbound and parity off. Retained route names and historical receipts do not establish current provider authority.

Current phase: **B4 outbound staging (dark), with the Part 2 gateway, #812 Production caller, and
#850 Calendar/Samples/Submit cohort callers live** — B3 evaluation mirror remains live and Linear
stays authoritative for both teams. PR #850 / `9968bd9` carried `e3aa028` into `main` behind the
required D-32 cohort boundary; pinned run `29601466479` deployed its gateway/provider from
`main@9d76df6`. The last verified cohort was TEST-only, and no real-client enrollment is authorized.
`prod_authority = {video: linear, graphics: linear}`, `linear_inbound_enabled = {enabled: true}`
(flip 15, 2026-07-07), `auth_enforcement = permissive`; the three Track-A `*_ef_clients` flags carry
the full active roster (Track A closed 2026-07-10). Mirror at full parity (~4.3k deliverables /
~1.0k batches; diff / repair / linkage all 0, 2026-07-11).

**F97:** permissive is the current pre-enforcement state, not a phase that may survive into real
parity. GO_LIVE Phase 0.75 now connects the owner F5 CAS to exact current-token evidence,
stale-verdict/session invalidation, readback, and fail-closed TEST proof before any real cohort.

- **B4 (in progress; owner gates remain).** The additive outbox, write wrappers, outbound drainer,
  strict echo suppression, TEST-only harness, two-way reconciler lane, and pager coverage are staged
  behind `linear_outbound_enabled=off`; real authority remains Linear. D-25's full-roster exercise
  proved the pipe; D-28 now requires a green soak and Graphics-first human cutover before Video.
  F27/F58 supersede D-26's direct pause: stop new team mutations and disable the involved outbound
  lane(s), both normal F2 and parity F4 if unknown/mixed, for immediate
  containment; return authority to `linear` only after audited team intent resolution and a
  machine-read zero. The unsafe #894 design remains historical evidence;
  the real 2026-08-01 attempt also remains recorded with its successful Section 7 recovery. A
  separate attempt on 2026-08-02 installed the corrective generation-fenced contract from exact
  release `968a895108beb2a2c41e86bb8b788115e35b14a0`. Section 4 run `30763278795` deployed/read
  back outbound v35, production v27, deliverable v26, and batch v26; the reserved drill returned
  `F27_DRILL_RUNNER_OK`, and final production verification returned
  `F27_FINAL_VERIFICATION_OK` with PASS across all 17 enumerated assertions. The installed
  per-team begin/finalize path provides the guarded authority reversal after immutable snapshot,
  audited classification/replay, and machine-read zero; it does not make blind authority reversal
  safe. The exact executed install and source-exact defective-release recovery procedure is
  `docs/ops/F27_INSTALL_RUNBOOK.md`. The #812 Linear-mirror caller is live on Pages but stays read-only under current authority; card
  predicates, Workload, and intake remain on their current paths until their separate
  owner-approved handoff.
  **F98 forward-order correction:** for the first handoff, F2 normal outbound must be live/read back
  with correlated terminal drainer/credential receipts plus an observer outside n8n, zero normal
  writes, and exact both-team normal-lane zero before
  Graphics F1 opens native authority. Parity writes are classified separately; authority-paused
  residue is not released. The former F1→F2 order exposed a native-committed/Linear-stale window.
- **Part 2 gateway backend + #812 Production caller (live, authority-locked):** `production-write` is the single
  browser write boundary. It authenticates staff role keys or client tokens with secret-decides semantics,
  resolves an authorized claimed roster/client principal, enforces per-team authority + CAS/idempotency, and writes
  through service-only ledger RPCs. Normal Production writes require team authority=`syncview`;
  F31 still blocks calling a shared-key/caller-selected roster name immutable human attribution.
  The active TEST client has a bounded service-only override. #850 merged the Calendar/SXR
  status+comment and Submit create callers behind D-32's TEST-default per-client allowlist; the
  lane remains unsafe for real enrollment until every open gate closes. F55 (closed 2026-07-28,
  source and live) removed the legacy `supabase` alias that several backend consumers used to
  accept; every consumer now accepts only canonical `linear`/`syncview`, including the deployed
  `track_b_f27_write_authorization`, which was re-applied the same day. D-28 requires cohort soak before a Graphics-first flip; a D-29 data incident is contained
  per F27 and cannot use a blind authority reversal. The historical disposable two-team TEST drill
  completed 18 operations, observed zero unexpected echoes, reconciled `0/0/0`, cleaned up, and
  proved the pre-existing runtime flags unchanged; it did not exercise F27 generation or the
  reserved-drill contract. The separate 2026-08-02 reserved production drill did exercise that
  contract and retained its audit, but it performed no real-team reversal and does not close the
  owed full TEST cutover/recovery rehearsal.
- **F201 labels (live-applied + deployed 2026-07-24):** the same gateway adds a protected complete
  catalog/selected
  read and Admin/SMM full-set label write, while inbound/outbound preserve exact label sets and
  native Workload metadata consumes flipped-team labels directly. Its strict-superset outbox CHECK
  migration was applied ~22:00Z and `production-write` deployed from `1738ad3` (run `30129490033`);
  the real service-only TEST labels drill remains a
  separate owner-approved window. No authority/flag change occurred in that 2026-07-24 window;
  F27 was installed separately on 2026-08-02.
- **F203 creation (live-applied + deployed 2026-07-24):** `production-write` permits `operation=create` only on
  Production for Admin/SMM or the bounded service-only TEST principal. It validates active roster
  client, exact authority/project/team/state/assignee/full-label scope, then atomically writes either
  one structural root batch plus one manual deliverable or one validated child reusing the root
  batch. A deterministic Linear UUID, redacted public audit, private exact outbox envelope, and
  immutable replay receipt recover response loss. Post-ack linkage row-locks and patches only
  Linear ID/identifier/URL, preserving later native edits and later pending intent state. No
  Calendar/Samples/card/link field is accepted or written. The additive RPCs were applied and the
  gateway deployed from `1738ad3`; the
  real TEST creation drill remains a separate owner-approved window.
- **B5 (after clean batch cycles per team).** Linear frozen → archived; the `linear-*` n8n family and
  legacy card-write webhooks retired; Workload reconciler + `workload_issues` retired; SyncView is
  the whole production system.

**Auth (authorization tiers locked by D6; credential/session mechanism still blocked by F31).**
Admin / SMM / creative remain the three tiers, and client links stay no-login with minted,
server-verified tokens. Current staff requests use a shared tier key plus roster-picked
`X-Syncview-Actor`; that cannot individually revoke a departed holder or prove immutable human
attribution. Built: B0 tables, `client-token-verify` + `key-verify`, roster-backed staff sign-in,
verified EF header plumbing, and the flag-flip trigger. Credentials allow admin + SMM; onboarding
list/full reads and filming-plan writes allow admin only. Weekly reports and four of six Track-A
writers now have live fail-closed gates; the two upsert deployments wait for their merged scheduled
callers. Historical surface keys are still accepted while `auth_enforcement=permissive`; the
unauthenticated Track-A n8n writers are a separate F67 escape. The Part 2 gateway rejects missing/
garbage credentials and keeps low-level wrappers
service-only, but F31 still blocks calling a claimed actor trustworthy attribution. F87 adds uniform
denials, request controls, bounded audit retention, and explicit verifier/audit-outage behavior.
F89 proves current client telemetry records access-allowed as `ok`, not credential validity: the
seven-day live window has zero valid-token evidence and cannot authorize enforcement. F88 proves
tokens are not a direct-read confidentiality boundary while raw anon policies remain. Remaining
work includes individually revocable immutable sessions (or explicit time-boxed owner risk acceptance),
validity/revision-bound telemetry, closure of every fail-open/public-read path, and the owner enforcement action. After
enforcement, a global return to permissive is a security incident—not routine rollback (F70).
**Auth precedes any real write phase.**

## 6. What v2 resolved from v1's verify list

- **Analytics data sources** → §4.1: entirely Google Sheets `gviz` CSV (six tabs); no Supabase/n8n in
  the metric path.
- **TikTok Upload backend** → §4.12: production is n8n → Post-For-Me; the Pilot is a separate hidden
  first-party Direct-Post surface; `ttp-status` is dead.
- **Workload feeder** → §4.8: `workload_issues` REST (default) with n8n `linear-issues` fallback; the
  realtime channel is dormant.
- **caption-prompts read path** → §4.11: `caption_prompts` REST read first; n8n `caption-prompts-get`
  is the error-only fallback. Templates is Supabase-only since 2026-09-24.
- **Per-surface state / logic depth** → §4 (every surface's localStorage keys, kill switches, caches,
  URL params, roles, failure paths).
- **The mechanical sync test** → §7 + §8 (`test/system-map-sync.js`, wired into `npm test`).

Also folded in: two surfaces v1 hid (SMM Weekly Reports §4.14, Client Credentials §4.15), plus the
live flag-gated Time Off surface (§4.16); the five
deployed-but-uncalled Edge Functions (§2); and corrections to stale v1 claims (dead
`calendar-append/delete-post`, `kasper-queue` demoted to middle fallback, `editors-week` single fetch
site, SXR default-ON, non-existent `client-links-refresh`, `linear-tweak-comments` re-homed, and
the former Workload `content-ready` browser caller retired).

## 7. Endpoint inventory (machine-checked)

This section is the mechanical freshness contract. `test/system-map-sync.js` (part of `npm test`,
so it runs on every push) re-derives every list below from `index.html` and fails the build when
they drift — in either direction, including the counts. When it fails: update the owning surface's
section in §4 **and** the list here, in the same change that touched `index.html`.

- **n8n webhooks (20, after n8n exit PRs 2, 3, 4, the caption job page switch and step F removed eleven, TikTok Cancel moved to an Edge Function, and the page's generate-caption fallback was removed 2026-10-16):** `add-hook-to-library` · `ai-onboarding-submit` · `calendar-upsert-post` · `caption-prompts-get` · `filming-plan-tabs` · `generate-content-summary` · `generate-tab-summary` · `linear-issues` · `log-linear-submission` · `onboarding-fallback` · `onboarding-submit` · `sales-intake-submit` · `sample-review-upsert` · `send-urgent-kasper-slack` · `tiktok-upload` · `tiktok-upload-direct` · `tiktok-upload-status` · `tiktok-upload-url` · `tiktok-uploads-list` · `weekly-slack-top-reel`
- **Edge functions (53):** `ai-onboarding-list` · `analytics-read` · `brain` · `calendar-card-write` · `calendar-placeholder-write` · `calendar-reorder` · `calendar-upsert` · `caption-generate` · `caption-jobs` · `caption-prompts-save` · `client-credentials` · `client-onboarding` · `client-profile-write` · `client-review-alert` · `client-review-link` · `client-token-verify` · `crm-leads` · `description-image-upload` · `filming-plan-tabs` · `filming-plans` · `frame-notes` · `frameio-view` · `hiring-applications` · `instagram-upload` · `kasper-ad-performance-read` · `key-verify` · `legacy-onboarding-list` · `note-reactions` · `onboarding-capture` · `onboarding-full` · `onboarding-list` · `post-source` · `production-archive` · `production-comments` · `production-write` · `pto` · `sample-review-reorder` · `sample-review-upsert` · `smm-weekly-reports` · `staff-sign-in` · `staff-usage` · `templates-save` · `thumbnail-folder-resolve` · `thumbnail-revision-read` · `thumbnail-title-prompts` · `thumbnail-titles` · `tiktok-upload` · `tiktok-upload-cancel` · `trial-reels` · `trial-request` · `workload-linear` · `workload-plan` · `write-diagnostics`
- **Not counted above:** 26 of the 30 are referenced literally as `functions/v1/<name>`; 4 are composed onto the onboarding edge base constant. `description-image-upload` (2026-09-05) is app-called candidate source with a path-triggered deploy lane (`.github/workflows/deploy-description-image-upload.yml`) and is not live until that lane's first run on `main` plus the owner-applied `migrations/2026-09-05-description-images.sql`. Seven more are represented in `supabase/functions/` but are never called by the current app: `linear-inbound`, `linear-outbound`, `deliverable-write`, `batch-write`, `thumbnail-revision-scan`, `quiz-capture` (called from the separate `synchrosocial` repo's `/quiz` page, not from this app), and the private n8n bridge `hiring-automation`. `workload-plan` is app-called and live; `production-archive` is app-called and live since its 2026-07-24 exact-SHA deploy (`1738ad3`, run `30129490033`); `workload-linear` is app-called candidate source but is not live until its exact-SHA owner-gated deploy. `kasper-ad-performance-read` is app-called candidate source, deliberate-manual (no CI deploy path, matching `workload-plan`'s first-release precedent) and not yet live. `hiring-applications` is app-called, admin-only, and deployed with its separate invitation flag false; the deployed `hiring-automation` bridge now captures the dedicated application, alerts Kasper, and records the dedicated interview booking without running sales nodes. Candidate email remains disabled until the flag is deliberately enabled and the inactive dispatcher is run. `note-reactions` (2026-12-22) is app-called from Notes and Messages: a staff member's emoji on a note. `staff-usage` (2026-12-21) is app-called from every signed-in staff page: pages and tabs opened, their times and where SMM approvals came from (`docs/ops/STAFF_USAGE.md`). `write-diagnostics` (2026-09-22, OPEN_REPAIRS 101/240) is app-called candidate source: the Calendar/Samples write path posts a fire-and-forget refusal claim to it when a write is refused in the browser. It is deliberate-manual (no CI deploy path, matching `workload-plan`'s first-release precedent), was deployed 2026-09-23 from `344006c511dcd03d668ee8bafec11e6f7c9218d6` with `WRITE_DIAGNOSTICS_ENABLED=true`, and its SQL owner `supabase/migrations/20260913044451_write_refusal_diagnostics_preparation.sql` is on the live project. Live.
- **Supabase REST tables, literal (15):** `batches` · `calendar_marks` · `calendar_placeholders` · `calendar_posts` · `caption_prompts` · `clients` · `deliverables` · `production_deliverables_browser_v1` · `rename_propagation_status_v1` · `rpc` · `sample_reviews` · `syncview_runtime_flags` · `team_members` · `templates` · `workload_issues` (rpc is the PostgREST function prefix, used only by the rename propagation poke and retry calls; see 4.2)
- **Supabase REST tables, dynamic:** the visible Linear mirror (internal `production` surface) pages through `'/rest/v1/' + table` (variable `table` in `_prodRestRows`) for `batches`, `deliverables`, `team_members`, `clients`, the one-row `syncview_runtime_flags` authority read, and issue-detail `deliverable_events`. The event read currently feeds only a status-history hover, collapses failure to empty, and has no visible Activity renderer call (F138). The editors-week panel pages through `'/rest/v1/' + path` (variable `path` in `_kedRestPage`, called from `_kedRestIn` and `_kedFetchNativeWeek`) for `deliverable_events` (last week's `status_change` rows), `deliverables`, `team_members` and `clients` — the native replacement for the retired `editors-week` webhook. SXR reads `'/rest/v1/' + SXR_TABLE` where `SXR_TABLE` = `sample_reviews`. Workload's `?wlnative=1` diagnostic reads `'/rest/v1/' + WL_NATIVE_VIEW` where `WL_NATIVE_VIEW` = `workload_issues_native_v1` — the native replacement source built in `migrations/2026-09-02-workload-native-view.sql` (step 1 of `docs/ops/WORKLOAD_NATIVE_SOURCE.md`). It is a DIAGNOSTIC, not a source: the board's own read (`_wlV2FetchIssues`) still goes to `workload_issues`, and this one only runs behind the non-sticky `?wlnative=1` flag, to print the difference between the two sources. Until the migration is applied it answers 404 and says so. The client link's head script (005, speed sweep 2026-10-17) starts the first page's read while the document still parses, through `'/rest/v1/' + clTable` (variable `clTable`) for `calendar_posts` (Calendar) or `sample_reviews` (the sample-reviews page), with the browser key; the app takes that answer only when its own read would be the same, else it reads as before.
- **Runtime kill-switch flags (14):** `analytics_mirror_read_enabled` · `calendar_card_write_clients` · `kasper_urgent_ping_enabled` / `calendar_upsert_ef_clients` · `client_comment_gateway_enabled` · `filming_plan_tabs_source` · `frame_viewer_clients` · `prod_authority` · `prod_realtime` · `pto_v1` · `sample_review_ef_clients` · `settings_ef_clients` · `tiktok_upload_source` · `write_ui_reroute_clients`
- **Flag semantics:** the three `*_ef_clients` values are per-client-slug allowlists; a listed client's writes go to Edge Functions, while an unlisted client currently selects an unauthenticated n8n writer. Flag-read and some EF failures can do the same, so this is F67 fail-open behavior and the flags are not safe auth-preserving rollback switches. All three carry the full active roster since 2026-07-07 (Track A closed 2026-07-10). `write_ui_reroute_clients` is the separate #850 status/comment/intake cohort: it carries the full active roster since wave 3 on 2026-08-14 (`docs/truth/LINEAR.md` owns the measured count), and since 2026-09-07 (OPEN_REPAIRS 175) missing/malformed/read-failed state selects the NATIVE lane for routing, not the legacy one — the reverse of what this line said until 2026-09-08, and unlike the `*_ef_clients` flags above it is therefore fail-CLOSED for routing while still answering factually for the outbox drain. `prod_authority` is the strict per-team Linear/SyncView write-authority map used by the Linear mirror; missing/malformed/unknown values keep controls read-only. `pto_v1` is a fail-closed off/on visibility and behavior gate; the base migration seeded off, the evidenced live state is on under D-36, and there is no n8n fallback. `client_comment_gateway_enabled` is the client-comment front-door rollout switch (2026-08-14): only the exact value `{"enabled": true}` routes a client link's comments to the authenticated gateway (and only when the tab can also build a verified gateway context); missing/malformed/unreadable is OFF and client comments stay on the legacy n8n lane, so the flag is a safe one-step rollback. Other plan-side flags remain backend-only.

## 8. Freshness contract

Update this file **in the same PR** whenever a surface gains or loses a backend — a new EF, a new n8n
webhook, a new REST table, a new runtime flag, or a retired path. Polish-level UI changes don't count.
Two enforcement layers:

1. **Mechanical (§7).** `test/system-map-sync.js` re-derives the four inventories from `index.html`
   with the same greps this map was built from and fails `npm test` when the map and the code drift —
   missing endpoints, stale endpoints, wrong counts, or an undocumented dynamic REST call site. The
   failure message names exactly what to add or remove. This mirrors the `repo-map-sync` pattern.
2. **Editorial (§4).** The per-surface prose (reads / writes / state / roles / failure paths) is not
   machine-checkable; keep it current by editing the owning surface's section alongside the code
   change. When you touch a surface's data flow, its §4 entry and the §7 inventory move together.
