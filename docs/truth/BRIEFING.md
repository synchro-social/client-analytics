# Session briefing — read this first

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. The inbound webhook was switched off on 2026-09-23 (`linear_inbound_enabled` = false, re-read live 2026-09-24), and STEP 7 credential revocation is still owner-gated. Earlier Linear topology, provider-write and authority statements below are retained for provenance and are superseded by this cutoff state. Legacy symbols, IDs, stored rows and endpoint definitions may remain without being live work paths. This correction does not re-verify unrelated counts, versions or historical findings. See [cutoff record](../ops/LINEAR_CUTOFF_RUNBOOK.md).

> Last verified: 2026-12-15 @ c685a24 (Restamp only: the automated checks in test/truth-sync.js pass against this commit, the prose below was not re-read. Earlier stamp: 2026-10-24 @ db3bf24; GitHub commit 9f69fe44b344876babeccb9052fa1611eb0c45f7; the history restarted on GitLab, and the snapshot db3bf24 of 13 Nov carries that commit's verified tree. Not re-verified on the restamp.) — a LIVE read-only re-read (Supabase: every
> `syncview_runtime_flags` row this document names, the deployed Edge Function list and versions,
> the four client allowlist counts; plus the built `index.html` and `src/index/` size at that
> commit) of the same current-state claims the 2026-09-24 pass covered. FOUR DRIFTS FOUND AND
> CORRECTED IN PLACE, each marked `Corrected 2026-10-24`: the `linear_inbound_enabled` row no longer
> exists and neither do the `linear-inbound` / `linear-outbound` functions (deleted 2026-09-24); the
> three Track-A allowlists and the reroute roster are 36 each (not 43); the Section 4 function
> versions; and the app size (scripts now split out of `index.html`). Every other flag value named
> under Live-system safety matched. The historical narrative was NOT re-derived and keeps its
> original stamps. Nothing here was re-stamped without a read.
> Previous stamp: 2026-09-24 @ 69e1d82c95102a369f05f055760ad2f8706a2d27 — a LIVE read-only re-read (Supabase Management API: every
> `syncview_runtime_flags` row, every deployed Edge Function version, roster counts; plus `index.html`
> line count at that commit) of the same current-state claims the 2026-08-25 pass covered. FIVE DRIFTS
> FOUND AND CORRECTED IN PLACE, one in the dangerous direction: `linear_inbound_enabled` is now
> `{"enabled":false}` (since 2026-09-23 14:02Z) while this document still said the inbound webhook was
> on. Also corrected: the three Track-A allowlists and the reroute roster are 43 each (not 38/41); the
> Section 4 function versions; the `index.html` size; and the flags added since (listed in Live-system
> safety). The historical narrative was NOT re-derived in this pass and keeps its original stamps.
> Previous stamp: 2026-08-25 @ 61a1d5f6 — a LIVE re-read of this document's current-state claims
> (runtime flags, deployed Edge Function versions, roster membership, index.html size, which teams
> are writable). FOUR DRIFTS FOUND AND CORRECTED IN PLACE, one in the dangerous direction: the
> flag section still described authority as Linear/Linear with outbound OFF and the reroute
> allowlist as TEST-only, none of which has been true since the 2026-08-16 graphics flip and the
> 2026-08-14 wave-3 enrollment. The historical narrative below (Slice 4/5, F27 install, the audit
> series) was NOT re-derived in this pass and keeps its original stamps.
> Prior stamps retained: 2026-07-26 @ f3cf20e + scoped F27 verification 2026-08-02 @ 968a895 (Slice 4 live since 2026-07-24 — five migrations applied,
> four staff-sensitive functions deployed from `1738ad3`/run `30129490033`, F42 linked-cohort
> import run `30138142140`: 615 applied / 6,032 deferred / 35 link defects; PR #937's client
> canonical-where-linked surface live. **Slice 5 live since the 2026-07-26 window**: the
> read-path view v2 + `deliverables_updated_at_idx` applied ~23:45Z and Slice 5 introduced through
> `production-write` v26/run `30226070558`; its current F27 closure is v27 — measured 1,273→392 ms/page; the §3
> TEST drills of `docs/ops/SLICE5_APPLY_WINDOW.md` remain OWED, so F37/F94/F95/F136 are
> live-capable, not proven. The canonical comment gate was hardened Pages-live across PRs
> #945/#947/#948: crosswalk-valid linkage required, multiset provenance coverage before any
> legacy replacement, hidden/tombstone refusals, client-never-sees-less guarantee. Track-B backup
> freshness verified restored 2026-07-26 after a 28-run failure streak, via PR #943.) +
> F27 installed and production-verified 2026-08-02 (attempt 2 entered from the
> retained 2026-08-01 Section 7 boundary; migration/self-probe, four closure
> readbacks, reserved drill, and final production verifier all PASS) + Phase-3 reconciliation, the
> public-safe boot/refresh/history audits ending at F199, and the read-only Production/Graphics gap
> audit through F205. The owner split F176/F179 overnight-runner containment into parked draft #908
> for later review; it is not a blocker, must not be expanded or reopened, and was outside both
> audits. Client-token verifier v28 and the matching #891 browser are live. F186–F199 remain an
> unremediated staff punch list, with one BLOCKER at F186. F200 is live as a bounded roster/data
> correction: three active project mappings, one active personal-brand `internal`→`client` correction,
> and 87 owner-ratified CAS attribution repairs. The register now splits: **F201/F202/F203 and the
> F34/F53 attachment slice are live-applied and deployed** (their real TEST drills, the F42
> unlinked-cohort import, and the F34 rescue config seed / inventory reconciliation remain gated),
> while **F204/F205 remain unremediated** Production/Graphics
> findings. F200 added no schema, migration, runtime flag, n8n workflow, Edge Function, frozen writer,
> deployment, or outbound/Linear mutation; runtime flags were also unchanged by the Slice 4 window
> (authority Linear/Linear, outbound off, inbound enabled, auth permissive). Workload background
> refresh is on
> `main`, while its deliberate-manual function boundaries remain unchanged. Coverage state lives in
> `docs/testing/ASSURANCE_LEDGER.md`.

> **Scoped F27 update:** attempt-2 owner/window receipts on 2026-08-02 establish
> the installed contract, exact active function versions, restored parity, and
> ACTIVE monitor-only reconciler posture described below. They do not refresh
> unrelated system facts retained from earlier evidence.

You are working on **SyncView**, the internal production app for a social-media agency
(Synchro Social). Read this once and you can skip an hour of re-discovery.

## What the system is (60 seconds)

**Corrected 2026-09-21:** Linear is no longer the team’s issue tracker or a live two-way mirror. SMMs work in Content Calendar and creatives in Sync; native receipts, not Linear delivery, establish completion. The inbound webhook endpoint is still deployed but switched off (`linear_inbound_enabled` false since 2026-09-23T14:02Z); it and STEP 7 are covered in the cutoff record.

- **The entire app is `index.html`** — a single-file SPA. **Corrected 2026-10-24:** it is built
  from `src/index/` fragments (~119.1k lines) and the built page is ~14.9k lines with its scripts
  split into `js/sv-*.js`; earlier sizes (~86.4k lines as of 2026-09-24, ~70.4k on 2026-08-25; it was ~45.8k at the original checkpoint), served by GitHub Pages
  from `main` at `syncview.synchrosocial.com`. **Merging to `main` deploys immediately.**
- Backends: **Supabase** (Postgres REST + Edge Functions), **n8n** (webhook workflows),
  **Google Sheets** (roster/config via unauthenticated gviz CSV), **Linear** (the team's
  issue tracker, being replaced in-app by Track B).
- `thumbnails/` is a self-contained sister app; nothing in SyncView references it.
- Surfaces: content calendar, Samples/SXR (plus a retained legacy client/backend compatibility
  path whose staff route is Phase-1 retired), three review flows (client / Kasper /
  SMM), onboarding funnel, sales intake, filming plans, thumbnail tools, SMM weekly reports,
  and the visible **SyncLinear** tab (`#production`, `?prod=1`; internal key `production`) — an in-app
  mirror with authority-gated status/comment/due/assignee controls — and the visible **Submit**
  form (`#linear`; internal key `linear`).
  **UPDATED 2026-08-28 — BOTH teams write natively.** The graphics flip (F1/F2) EXECUTED
  2026-08-16 and the video flip (F1) EXECUTED 2026-08-28, so BOTH teams are
  SyncView-authoritative: status/comment/due/assignee writes are live through the gateway for
  every team, and a Linear edit to any issue is recorded and discarded (detect-only inbound).
  The 2026-08-25 wording — *"VIDEO is still Linear-authoritative and still read-only in that
  sense"* — and the original pre-flip sentence before it are superseded here rather than
  deleted, because both are quoted elsewhere.

## Read order for any task

1. `REPO_MAP.md` — where everything lives (CI-enforced, trustworthy).
2. This file.
3. The `docs/truth/` doc for your area (see `docs/truth/README.md` for the index) — these are
   living docs, updated in place, partially CI-enforced.
4. Feature specs in `docs/features/`, program state in `docs/independence/`
   (`INDEPENDENCE_PLAN.md`, `SYSTEM_MAP.md`).
5. Dated evidence in `docs/audits/` **only if** you need the raw proof behind a truth-doc
   claim. Do not start here.

## The don't-re-audit rule

Before exploring the codebase or live systems to answer a question, check whether a
`docs/truth/` doc already answers it. If it does and the freshness stamp is recent, **trust
it**. If the stamp is old and the claim is load-bearing for your task, verify **that one
claim**, correct the doc, bump the stamp. Full re-audits are a last resort, not a ritual.

## Laws and enforced invariants

- **`ROLLBACK.md` is law**: every forward change needs a one-step behavior kill plus a rehearsed,
  evidence-bearing complete recovery. The unsafe #894 design and the real 2026-08-01 failed
  attempt/Section 7 recovery remain historical evidence. A separate attempt on
  2026-08-02 installed F27 from exact release
  `968a895108beb2a2c41e86bb8b788115e35b14a0`: migration/self-probe PASS,
  Section 4 run `30763278795` success, reserved drill `F27_DRILL_RUNNER_OK`, and final production
  verifier `F27_FINAL_VERIFICATION_OK` with PASS across all 17 enumerated assertions. The installed
  finalizer is the one-statement authority reversal, but it still refuses until the operator has
  stopped F2/F4, begun the team rollback, classified every captured intent, receipted every replay,
  and proved team zero. Before any forward mutation, the operator must still seal the exact
  reconciler workflow/runtime closure, prove APPLY disabled/quiescent, and capture the packaged
  comparison baseline required by the applicable go-live gate. F51 records that historical
  transitive graphs are unrecoverable; rollback instead redeploys the exact captured provider source/
  JWT closure and requires independent deployed-source/JWT hash equality. Log every deploy,
  flag flip, migration, backup, recovery, and incident in `EXECUTION_LOG.md`.
- `npm test` runs every `test/*.js` offline — including `test/repo-map-sync.js` (repo layout
  vs `REPO_MAP.md`) and `test/truth-sync.js` (truth docs vs code). CI runs it on every push.
- Production-tab / design-kit changes must pass `npm run test:prod-polish`.
- `docs/CLIENT_LIFECYCLE_MAP.md` is **byte-identical mirrored** to the `synchrosocial` repo —
  change both together, never move it.
- Line endings are LF-normalized (unit tests string-extract from `index.html`).
- Additive-only SQL in `migrations/` (baseline-plus-deltas; no auto-runner).

## Live-system safety

- Runtime kill-switches live in Supabase `syncview_runtime_flags`.
  **RE-READ LIVE 2026-08-25 — the text that stood here described the pre-flip world, and was
  wrong in the dangerous direction: it said writes were off when they are on. UPDATED again
  2026-08-28 at the video flip.** Current values:
  - `prod_authority` = `{"video":"syncview","graphics":"syncview"}` — NOTHING is
    Linear-authoritative any more (video half flipped 2026-08-28; the previous
    `{"video":"linear","graphics":"syncview"}` is now the video ROLLBACK signature).
  - `linear_outbound_enabled` = `{"mode":"off"}` since 2026-09-20T17:26:22.363379Z.
  - `write_ui_reroute_clients` = the **full roster**, stamped
    `owner-enrollment-wave-3-full-roster` — NOT "TEST client only". Wave 3 executed 2026-08-14;
    membership tracks the `*_ef_clients` rosters by equality (41 at the video flip, 43 when
    re-read live 2026-09-24; **Corrected 2026-10-24:** 36, re-read live; the count moves with
    onboarding and offboarding).
    **Its fail direction CHANGED on 2026-09-07** (owner decision, LX-C / OPEN_REPAIRS 175), and
    this bullet said the opposite until 2026-09-08: for ROUTING a live write, a read that failed
    — or that succeeded and returned no USABLE roster (absent key, empty list, or members that are
    not strings, so no member normalises to a slug) — now routes NATIVE, not legacy.
    `_writeUiRerouteUseGatewayFailClosed` is the predicate. The reason is the calendar: after
    2026-09-15 the legacy lane is a dead URL that accepts a write and drops it, while the native
    lane can refuse out loud. The allowlist itself still answers FACTUALLY for the outbox drain,
    which is why the two are tracked separately. This makes it the SAME direction as the Track-A
    allowlists, not the opposite one.
  - `auth_enforcement` = `{"mode":"permissive"}` — unchanged.
  - `linear_inbound_enabled` = `{"enabled":false}` since 2026-09-23T14:02Z (**was true**; re-read
    live 2026-09-24). **Corrected 2026-10-24:** the row no longer exists, and the `linear-inbound`
    and `linear-outbound` functions are no longer deployed. `client_comment_gateway_enabled` =
    `{"enabled":true}`.
  - `rename_propagation` = `{"card_to_subissue":true,"subissue_to_card":true,"samples":true}` since
    2026-09-23T22:24Z (all three directions live).
  - Added since 2026-08-25 and live (re-read 2026-09-24): `native_intake_epochs` (video + graphics
    enabled), `native_assignment_epochs`, `production_native_ordinary_receipts`,
    `production_native_identifier_mint`, `production_native_label_catalog` (all `native`),
    `native_brief_media` (`required`), `native_card_materialization` (`hold`),
    `hiring_invites_enabled`, `hiring_practical_tests_enabled`, `description_image_upload_enabled`,
    `kasper_urgent_ping_enabled` (all enabled).
  - `linear_legacy_parity_enabled` = `{"enabled":false}` since 2026-09-20T17:35:54.465602Z (was `{"enabled":true}`, armed 2026-07-28; rollback is the same write with `{"enabled":true}`, read back before trusting it).
  - `public_intake_enabled` = `{"enabled":true}` since 2026-08-25 03:22Z, turned on by the owner
    after the `production-write` deploy that made the public intake path safe to admit.
  - `pto_v1` (staff PTO tracker) live ON since 2026-07-15 under owner decision D-36.
  The three Track-A client allowlists carry the full active roster (**Corrected 2026-10-24:** 36
  each, re-read live; 43 on 2026-09-24; 38 on 2026-08-25). The exact TEST fixture identity stays in private operator
  config; `ROLLBACK.md` has the public-safe live-state table, and
  `docs/ops/PRE_FLIP_HEALTH_CHECK.md` item 4 is the authority on expected flag values.
- F27 is installed. The 2026-08-02 migration applied exactly once from
  `968a895108beb2a2c41e86bb8b788115e35b14a0` with transaction/self-probe PASS;
  verify-after preserved all 661 queue rows with zero probe residue and zero
  flag-flip delta. P.3 established exact/fresh `linear-inbound` v40. Section 4
  run `30763278795` deployed and read back `linear-outbound` v35,
  `production-write` v27, `deliverable-write` v26, and `batch-write` v26 with
  4 PASS / 0 FAIL / 0 ERROR and exact-four aggregate SHA-256
  `33cc19f9f91aea9a288230f1979abd6ee1afbcc14cf905f5a406b9e12258868f`.
  **Those four versions are HISTORICAL.** The same lane ran again 2026-08-25 (run
  `32804779008`, from `61a1d5f6`) and the live versions are now `linear-outbound` v45,
  `production-write` v51, `deliverable-write` v33, `batch-write` v33 — `EXECUTION_LOG.md`
  carries that run's full readback. **Those are historical too:** re-read live 2026-09-24,
  `linear-outbound` v56, `production-write` v85, `deliverable-write` v43, `batch-write` v43
  (and `linear-inbound` v54). **Corrected 2026-10-24, re-read live:** `production-write` v128,
  `deliverable-write` v81, `batch-write` v81; `linear-outbound` and `linear-inbound` are no longer
  deployed.
  The reserved drill retained its audit and changed no real outbox/fence/flag
  state. Final production verification passed every one of its 17 enumerated
  assertions; at close, parity was restored enabled and the reconciler was
  ACTIVE, quiescent, and monitor-only with default `apply=false`. The
  2026-08-01 failed attempt remains recorded separately and was the exact
  retained entry boundary adopted by attempt 2.
- Permissive auth is a pre-enforcement posture only. GO_LIVE Phase 0.75 must execute and prove the
  F5 forward CAS before any real-client parity cohort; the old canonical sequence omitted it (F97).
- The first human authority handoff uses fail-safe F2→F1 order: normal outbound is armed/read back
  and proves correlated terminal drainer/credential receipts plus an observer outside n8n, zero
  normal writes, and exact both-team normal-lane zero while both teams remain Linear, then Graphics
  authority opens. Immediately before F2, the manual hard pre-flight binds the exact passing pre
  receipt/binder/current-main release, verifies current Linear/Linear + F2-off state, requires a fresh
  later successful schedule with exhaustive latest-attempt clear air, and proves zero real
  `pending|failed|shadow_ok` rows across every team and both parity lanes without attempt/retry
  filtering. A fresh pager timestamp is not health (F131/F132). Any parity writes are separately classified;
  paused normal residue is not green. The former F1→F2 sequence could strand work (F98).
- Production writes are mixed: full-roster Calendar/SXR/settings writes use Edge Functions with
  dormant n8n fallback, while many unmigrated surfaces still use n8n. Snapshot any workflow
  privately plus a public-safe `n8n-backups/` stub before touching it (rollback rule 2). Every live
  write drill uses only the private TEST fixture.
- The Workload internal-plan caller, locked sidecar, and exact-source `workload-plan` v2 are live.
  Candidate source separates list from write authorization so Creative can read the same global plan
  snapshot while Admin/SMM retain all set/clear authority; that widening is not live until the exact
  function source is manually deployed and changes no schema, grant, flag, or frozen writer. The
  historical private TEST release proved pre-write `409` rollback, Creative `403` list/set under the
  2026-07-20 deployment, save/reload/clear,
  due-date preservation, and exact cleanup with all 13 flags unchanged. Candidate source adds a
  separate deliberate-manual `workload-linear` function: all staff may read exact deadline and
  `2×`/`3× Workload` metadata, Admin/SMM may edit the Linear due date, and Creative remains
  read-only. It adds no migration, mirror column, n8n change, flag, or frozen-writer dependency and
  is not live until an exact-SHA deploy/readback/TEST drill. The visible board uses four weighted
  video units, retains the item-local no-reflow automatic plan, orders client pills by closest
  plan-to-due buffer, makes forced refreshes bypass the mirror, and reacts when a 60-second mirror-
  watermark poll advances. The upstream scheduled producer is unchanged, so the poll removes only
  the browser-side portion of mirror delay. This docs
  pass performed no live action. PR #889's grouping/group drag continues to reuse sequential
  one-row plan writes; #884's server-atomic batch contract remains open. F147 keeps the exact
  migration-correction artifact provenance open; #892 closed F148's same-chain guard/test-label gap.
- Green Linear-reader executions are not completeness proof: F29 covers partial multi-source/status
  snapshots and deterministic 100-ID starvation; F126 covers unpaged child/comment expansion that
  can drive Calendar import/link/status writes. Require complete receipts and zero mutation on any
  partial source before merge, flip or B5.
- The update banner is not stale-caller retirement (F127): direct Production has no check,
  onboarding aliases probe 404, and cached old code can baseline/dismiss a new ETag while continuing.
  Require an embedded build/auth-authority epoch, server `upgrade_required` before mutation, and
  privacy-safe population evidence for every mandatory release.
- Public onboarding must not be treated as a safe fake-client harness (F128/F129): its primary
  path can launch real provider/CRM work without invitation/sale/staff approval and can place raw
  account-access answers in Slack. Separate/authorize the durable job, structurally exclude secrets,
  and require provider sandboxes plus captured inverses before any live drill.
- Kasper mobile/recovery is not complete: all eight subtabs require contained accessible navigation
  at 390/768 px (F121), and Review/Messages need active-tab-aware failure plus visible retry rather
  than an indefinite skeleton/dead-end error (F130).
- Monitoring quiet is not terminal health: B1's event/cursor can advance after failed or partial work
  (F131), while the combined pager can stop before later lanes or suppress alerts behind pending/
  malformed state (F132). Require success-only checkpoints, correlated terminal receipts, lane
  isolation, authenticated relay sources, and an observer outside n8n.
- The bounded SMM/editor walks remain blocked: native Create Post can split title truth and strand
  browser-owned recovery (F133/F134); Calendar/Samples reorder has no touch/keyboard path (F135);
  creatives can regress reviewer/terminal work (F136); Video assets collapse into one mislabeled
  link (F137); and persisted native activity is requested only for status-history derivation, then
  failure-collapsed and never shown as Activity (F138).
- F145 is merged on `main` via #885 without a schema, n8n, writer, flag, or live-data change: Production
  projects each deliverable's persisted Linear parent UUID and resolves it globally to the live
  native parent row. Batch/title similarity no longer invents hierarchy; missing or malformed
  parents leave work visible as roots. Parent-only webhook changes retain the existing
  refresh-eventual convergence contract. Pages run `29713997171` deployed the merge, and read-only
  live HTML confirms the resolver/raw-parent path with `batchParent` absent. Exact-head run
  `29711105120` attempt 2 passed all four F145 lanes before merge; current-main run `29713997723`
  later failed fast + interaction while heavy/review-packet passed. The PR-head and merge trees are
  identical, so the red run is not evidence of an F145 code delta, but current-main test health
  remains open.
- The 2026-07-23 findings-only Production/Graphics audit adds F200–F205 and authorizes no fix or live
  change. Of 4,600 mirror rows, 72 render-eligible nonterminal rows are `unattributed`: 70
  missing-project ambiguous and two hierarchy-attribution failures; zero are proven deliberate
  internal/TEST. F200 makes the active SyncView roster the sole client catalog and keeps F145 DONE.
  Owner-ratified full-day target gaps are labels/Workload round-trip (F201), parent/sub-issue
  description writes (F202), and native issue/sub-issue creation with no implicit Calendar linkage
  (F203). F204 owns saved/shared views and manual board ordering; F205 records project board/detail
  status/lead/target disagreement. Existing bridge, comments, assets, freshness, mobile, due,
  Activity, and navigation defects retain their prior F owners.
  F203 implements the guarded Production-only creation contract with
  deterministic replay receipts and validated parent reuse; its additive RPCs were applied and its
  gateway deployed 2026-07-24 (`1738ad3`, run `30129490033`), while the real service-only TEST
  creation drill remains gated.
- The public-safe boot/refresh/history/read-truth audit owns F149–F185. Client entry remains first:
  F102/F117 plus the Calendar/Brief wrong-shell refresh in F149. Browser-proven silent read failures
  and indefinite boot states are F151/F152/F158; staff data, Back/Forward and deep-link continuity
  are F150/F153/F154; F155–F161 cover lower-severity route consistency. Publication-time
  **source-only targeted recon** adds Brief synthesis (F163), Samples Review fallback (F164),
  Filming (F165), Onboarding (F166), Weekly Reports (F167), Credentials/history (F168), and Editors
  (F169), while expanding existing Workload F29, Linear picker F45, Kasper Review/Messages F130,
  Production Activity F138, and deadline F152 ownership. No new browser proof is claimed for those
  source-only paths. Remediation-phase controlled synthetic-browser evidence adds Calendar
  primary/ancillary/realtime lifetime ownership in F170 and a P0 held client-A → client-B
  continuation/write boundary in F171. Draft #891 candidate `02105e9` proposes generation-owned
  abort/realtime/exit/BFCache guards, but it is unmerged. F172 is a
  separately labelled **source-only** staff Analytics document/BFCache lease gap; no staff browser
  reproduction or runtime frequency is claimed, and the client-only draft does not close it.
  Initial exact-head source review added F173/F174; `02105e9` carries their source corrections.
  Completed exact-head review of candidate `02105e9` with audit companion `3189203` then found
  seven further P1 release-control gaps: direct shared-SXR curl argv/error exposure (F175),
  job-wide TEST-token export (F176), static-server and Playwright navigation error/log disclosure
  (F178), manual-dispatch shell injection in credential-bearing steps (F179), and private
  shell/file transports in the full-quota probe, EF auxiliary checks, and optional vision API
  path (F180–F182). F177 records and resolves the stale APP/SYSTEM_MAP wording that still
  described review as pending. Evidence is source-only except for isolated local synthetic
  Python/Playwright proof of F178 and inert, no-payload-execution substitution proof of F179; no
  real token/staff/API key, external network, backend/API, live data or writer was used.
  Post-F182 cloud source review at PR #891 `59022d` found that `run-probes` still reattaches the
  staff issuer key to every manually selected probe, including non-client probes (expanded F176),
  and that valid selector components can mask empty/unknown components before the scenario runner
  (expanded F179). It also added F183: client Brief purge clears polling/summary state without
  first cancelling the retained intervals/controllers, so late pagehide/BFCache work can mutate
  cache, state or visible output after capability revocation. Source inspection reconfirmed F183
  at then-current candidate `93fc297`. Candidate `13c042b` passed local `npm test` 149/149 and both
  direct and master visible boot lanes 22/22, but exact-head cloud source review (review
  `4741233371`; comments `3619424490`, `3619424493`) expanded F176 to the omitted workflow-direct
  `sxr_client_persist_guard.js` issuer consumer and expanded F179 to the one-selector/two-catalog
  defect.
  A prior cloud source review at `adb1bca`, reconfirmed unchanged at `13c042b`, added F184: the
  unconditional legacy-queue startup plus focus/pageshow/online/visible/timer triggers can read or
  replay residual staff/session Calendar, Samples, Linear and intake debt on any client-link
  document before strict verification settles. Pre-split candidate `c9a79ef` locally closed
  the previously known F176 probe-registry omission and remediates F179/F184; it passed 150/150
  unit suites plus 23/23 actual visible boot groups.
  Its registry contains the exact 39 registered probe consumers (37 manifest, one workflow-direct, one
  temporal); selector validation uses the real flat/tree/visual union; and the F184 lane drives the
  actual retry timeout, held finalizer lock, pagehide/BFCache cancellation and same-slug foreign
  principal exclusion. Exact-head cloud source review of `c9a79ef` (review `4741601566`; comment
  `3619744849`) returned one further P1 occurrence under existing F176, not a new row: when an
  operator supplies `SYNCVIEW_STAFF_KEY`, `qa/overnight_runner.sh` retains it across its direct
  process tree before probe classification. Follow-up local source tracing found the transitive
  `qa/overnight_cron_chunk.sh` pass-through, unrelated helper inheritance and no declared broker
  boundary for the legitimate scenario/master consumers.
  The cloud review returned no separate F179/F184 thread. Those F176/F179/F183/F184 source reviews
  used no browser, backend, credential value, live data or write. On 2026-07-22 the owner split the
  completed F176/F179 overnight-runner containment into parked, unmerged draft #908 for later review.
  It remains recorded and OPEN/parked, did not block #891, and must not be expanded or reopened.
  Final #891 exact-head cloud review completed at `babbb2d` with no new findings, and the owner
  subsequently merged #891; its browser and verifier boundary are live. F185 stays separately
  deferred.
  Every remediation must satisfy F162 with a browser guard that observes the
  actual visible sequence from document start through visible failure, keyboard/touch Retry, and
  recovery. Calendar guards must also hold and release real primary/ancillary/realtime work across
  no-load exit, A → B replacement, pagehide and persisted pageshow. The Brief guard must hold its
  poll and tab-summary responses across actual pagehide/persisted BFCache, release them late, and
  prove zero stale mutation/cache/paint plus exactly one fresh owner. The historical F176/F179
  containment requirements remain in their register rows and dated evidence, with their complete
  work retained only in parked #908. They are not rerun or extended as part of #891. Preserve the
  product branch's F184 matching-A/foreign-B/unknown/staff-only
  synthetic debt, real lifecycle triggers, held-lock, timeout/pagehide cancellation, byte-identity
  and fresh-owner assertions. The verifier is live at v28 and must not be redeployed; the
  owner-selected hard cutover does
  not wait for link confirmations, and old links intentionally use the existing updated-link screen.
  An earlier exact-head cloud review at `f91aba17` (review `4759712636`, comment `3634666109`)
  registered deferred F185: the visible-boot workflow restores cached Chromium binaries without
  reinstalling Linux system dependencies on the cache-hit path. The exact hosted lane still passed
  23/23, so this is a runner-portability risk, not a reproduced product boot failure. By the owner's
  scope-frozen rule it is non-blocking for #891 and belongs in a separate follow-up PR; do not fix it
  here or reopen F176/F179.
  A settled-page assertion or
  source check does not close a boot finding.
- The public-safe staff-facing Round 2 audit at `a479cd0` registers F186–F199. F186 is the only
  BLOCKER: protected weekly-report state is outside the shared identity-loss/BFCache purge owner.
  Production route replacement and async ownership are F187/F188; Workload reload/BFCache
  freshness is F189/F190; weekly filter request ownership is F191; uploader read truth/readiness/
  selection ownership is F192–F194; caption prompt readiness and Submit/intake draft isolation are
  F195/F196; admin More notifications and BFCache freshness are F197/F198; Hook Library receipt
  truth is F199. A controlled fictional browser observation expanded existing F155 for the
  password-to-deep-link wrong-shell handoff; all new numbered rows are source-only and make no
  production-frequency claim. This audit changed documentation only and built no fix or harness.
  The owner questions in `docs/audits/2026-07-22-staff-boot-refresh-history-audit.md` are the
  remediation boundary.
- F140 is owner-ratified and fixed on the review branch: Samples matches Calendar, so Kasper may
  stack change requests and then Finish hands the card to the SMM. The strict Finish gate remains;
  the fix prevents a fresh status companion from being mistaken for recovery debt before its first
  send/source save. Branch run `29629528360` passed the exact owner-ratified tree leaf 8/8. The
  independent drag-reorder loss (F141) remains open. A stored UUID-form
  Linear link also poisons the shared status batch and intermittently fails the 15-min calendar
  reconcile (F139; repo-side fix staged). Check `docs/testing/ASSURANCE_LEDGER.md` — the per-surface
  proof ledger — before trusting any "surface X works" claim.
- Known standing hazard: several credentials remain exposed (per-SMM Linear API keys in a
  publicly readable sheet tab and the house Linear key in legacy n8n). F52 reverified one
  reachable Graphics title-generation workflow carrying a plaintext provider key across all 50
  retained versions; the complete wider workflow/export/backup population remains unverified.
  Rotation is owed; never add secrets to Sheets, workflow code, docs, or logs.
