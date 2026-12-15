# Linear — current truth

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. **Corrected 2026-11-06:** the inbound webhook no longer remains. `linear-inbound` and `linear-outbound` are not in the live Edge Function list (deleted 2026-09-24; source kept only as a frozen reference, no deploy path) and Linear is being cancelled; STEP 7 credential revocation is still owner-gated. Earlier Linear topology, provider-write and authority statements below are retained for provenance and are superseded by this cutoff state. Legacy symbols, IDs, stored rows and endpoint definitions may remain without being live work paths. This correction does not re-verify unrelated counts, versions or historical findings. See [cutoff record](../ops/LINEAR_CUTOFF_RUNBOOK.md).

> Last verified: 2026-12-15 @ c685a24 (Restamp only: the automated checks in test/truth-sync.js pass against this commit, the prose below was not re-read. Earlier stamp: 2026-11-06 @ db3bf24; GitHub commit 980b492; the history restarted on GitLab, and the snapshot db3bf24 of 13 Nov carries that commit's verified tree. Not re-verified on the restamp.) (re-verified this pass: the retirement state against the live Edge Function list (read-only, Supabase connector: `linear-inbound` and `linear-outbound` are not deployed; 72 functions live), the repository (no Linear deploy lane; both function folders remain as frozen source only), and the page, which no longer calls a Linear function. Drift corrected: the cutoff note's claim that the inbound webhook remains. Everything below the cutoff note is historical and was not re-read; the Linear team, label and state facts below are not re-checked against Linear itself and keep their original dates.) Earlier stamp: 2026-10-07 @ bce14f17 (retirement state re-confirmed in the repository: no Linear deploy lane, linear-inbound/linear-outbound deleted 2026-09-24; everything below the cutoff note is historical and was not re-read). Prior stamp: 2026-09-07 @ 4e57e744 — live re-read of the claims below that can be
> checked against Linear directly: team list, the 14-user count and the house identity, the
> exact `2× Workload` / `3× Workload` label names (unchanged by the owner's 2026-08-25 rename;
> the `×` is still U+00D7), and both teams' full state-name sets. ONE DRIFT FOUND and corrected
> in place: the VID `"Tweak Needed "` trailing space no longer exists. Counts marked
> "spot-verify" below were NOT re-counted in this pass and keep their original dates.
> Prior stamps retained: 2026-07-26 @ f3cf20e + scoped F27 verification 2026-08-02 @ 968a895 + Slice 5 live (assignment/transition gateway
> introduced in `production-write` v26 and now served by F27 closure v27, read-path view v2 applied, F95 refresh live;
> TEST drills owed) + Slice 4 live: the five F201/F202/F203/comment-lifecycle/
> F34-F53 migrations were applied to production 2026-07-24 ~22:00Z, the staff-sensitive functions
> (`linear-outbound`, `production-write`, `production-comments`, `production-archive`) were deployed
> from `1738ad3` (run `30129490033`), and the F42 linked-cohort comment import executed 2026-07-25
> (615 applied / 6,032 deferred / 35 link defects; run `30138142140`). Only the real TEST drills,
> the unlinked-cohort import, and the F34 rescue config seed / inventory reconciliation remain gated.
> F27's separate 2026-08-02 window established exact/fresh
> `linear-inbound` v40 and deployed/read back outbound v35, production v27,
> deliverable v26, and batch v26; the reserved drill and all 17 enumerated final
> production assertions returned PASS. F145 parent-link projection and the F200 roster/data
> correction remain live.
> Live-system facts below are from `docs/audits/2026-07-05-linear.md` +
> `2026-07-05-reaudit-summary.md` (verified 2026-07-05) and `2026-07-07-linear-state-map.md`
> unless noted. Spot-verify before relying on exact counts.

## Structure

- **Two live teams: VID and GRA.** `workload_issues` additionally carries CON/STR rows —
  any "2 teams" logic needs an explicit filter.
- **State-name hazards (char-exact, will break naive matching).** Re-read live
  2026-08-25 against both teams:
  - **The VID trailing space is GONE.** Both teams now return `"Tweak Needed"`
    with no trailing space. The old form is still asserted in
    `test/b4-linear-outbound-harness.js` and
    `test/workload-tweak-exclusive-bucket.js`, and those assertions still pass
    and should stay — every comparison normalises through `.trim().toLowerCase()`
    (`_kedNorm` in index.html), so the app never depended on which form arrived
    and does not now. Nothing to fix in code; this line was simply describing a
    hazard that no longer exists.
  - **The case difference is REAL and current:** VID `"For Client Approval"`
    (capital A) vs GRA `"For Client approval"` (lowercase a). Still the reason
    naive equality breaks.
  - GRA has no `Triage` state; VID does. State UUIDs stable since 2026-07-03.
- 14 users (re-counted live 2026-08-25); one house integration identity
  (`house@synchrosocial.com`) performs legacy bridge mutations. ~120 new issues/week.
- ~89 non-archived projects (~75 unique clients). Open issues at the 2026-07-05 count: 1,869
  (GRA 470 / VID 1,399), 841 of them backlog/triage outside cycles; ~44% of open issues are
  zombies older than 12 months (mostly 2023 VID backlog). That snapshot had 137 open issues with no
  project. The 2026-07-23 native-mirror audit recorded **72 of 4,600 render-eligible rows
  `unattributed`** before the owner-approved F200 remediation; it remains historical evidence, not a
  current unresolved count.
- `updatedAt` is unusable for cutoffs (bulk touches make ~95% look recent) — cut on
  `createdAt`/`completedAt`.
- **Priority IS used again** on current batches (Urgent/High/Medium), but Workload no longer reads or
  displays it. SMMs may apply the exact `2× Workload` / `3× Workload` labels to difficult videos;
  they remain two or three video-capacity units, while Graphics remains 15 unweighted items.
  F201 adds the real Linear catalog, complete native selected-label relation,
  searchable color/checkbox/description picker, guarded full-set write, and exact native Workload
  metadata path. Its migration was applied 2026-07-24 and its gateway deployed from `1738ad3`
  (run `30129490033`); the real service-only TEST labels drill is still owed.
- Batch mirroring is NOT universal: true GRA+VID mirrored pairs, VID-only, GRA-only, single
  parents with mixed-team children, and bidirectional cross-team parenting all exist.
  Archived history contains legacy states ("Tweak Applied"), ghost authors, and hard-deleted
  issue ids (QA probes delete).

## What syncs today (and what doesn't)

**Corrected 2026-09-21:** This section’s app-to-Linear status/comment/create paths and authoritative inbound mirror describe the earlier system. Since 2026-09-20 there is no normal outbound or parity delivery; native work does not wait for Linear. The retained inbound webhook does not make Linear the system of record.

- **Status:** RETIRED 2026-09-22 (OPEN_REPAIRS 239). The app no longer calls
  `webhook/linear-set-status` at all. Until then it did (n8n mapped app statuses to Linear
  states and bumped dueDate +2d whenever called on an overdue issue), and Calendar
  "Posted"/"Scheduled" were pushed while SXR rejected them. A status write now lands on the card
  and the source row only.
- **Status pills are Linear-link-locked** on both calendar and SXR cards — component status
  flow structurally depends on a linked Linear sub-issue today.
- **Legacy Calendar/Samples card comments:** RETIRED 2026-09-22 (OPEN_REPAIRS 239). The app no
  longer calls `webhook/linear-add-comment`; the comment's home was always the card array, and
  only the outbound copy (prefixed `**{Reviewer} (via SyncView):**`) is gone. Those card-local
  arrays do not receive a complete inbound comment/lifecycle projection; see F42/F43.
- **Canonical comment thread (F39/F42/F43; live for the linked cohort):** the deployed slice
  protects the exact canonical
  thread by team/client, requires a two-surface Calendar+SXR snapshot with independently supplied
  counts and stable hashes before import can certify complete, and routes add/reply/edit/delete/
  resolve/reopen through `production-write`. Existing `comment` outbox rows carry ordered
  dependencies so edit/delete cannot pass an unresolved add. F2 `off`/outage preserves applicable
  debt for later drain; a first live edit after shadow-only history materializes the current
  canonical body once, while deleting a never-materialized foreign comment is a terminal no-op.
  No new outbox operation or CHECK widening is used. This is now live for the linked cohort: the
  comment-lifecycle migration was applied 2026-07-24, the reader/writer functions deployed from
  `1738ad3`, and the F42 linked-cohort import executed 2026-07-25 (615 applied / 6,032 deferred /
  35 link defects). The TEST read/write/projection drills and the unlinked-cohort import remain
  gated.
- **Current caller-auth defect (F91):** `video-form` and `graphic-form` authenticate no incoming
  principal. `linear-set-status` and `linear-add-comment` shared the defect but no longer have an
  app caller (retired 2026-09-22, OPEN_REPAIRS 239). Their authority checks only choose whether a
  team may still write toward Linear; with both teams Linear-authoritative they permit the route.
  The `?intake=1` page deliberately bypasses staff sign-in. Contain now with an active immutable
  principal or an owner-ratified short-lived exact-client intake capability; do not wait for B5.
- **Native deliverable mirror:** the two active HMAC Edge Function webhooks subscribe to Issue +
  Comment. `linear-inbound` mirrors state, title, due date, assignee, priority, parent,
  archive/restore/delete/team linkage into native deliverables and normalizes comment lifecycle into
  `production_comments`. F201 candidate source also normalizes the complete selected label IDs/nodes,
  advances a dedicated label field clock, and echo-drops only an exact full-set receipt. F202
  candidate source preserves description strings exactly, advances a description field clock, and
  echo-drops only the exact intended description. That does
  **not** make the legacy card arrays, client links, or base Workload issue feed canonical. For F145,
  the visible Production tree projects the persisted
  `linear_raw.issue.parent.id` and resolves it through `linear_issue_uuid` across all live
  deliverables. Creation batch, team, client, and title are not parent-election boundaries;
  unresolved or malformed links remain visible roots. Parent-only webhook changes remain
  refresh-eventual through the existing B1/reconcile path rather than becoming a new n8n dependency.
- **Production native creation (F203):** parent and sub-issue create intents route
  through `production-write` and the existing outbound drainer. It validates the exact roster
  project/team/state/assignee/full-label scope, supplies one deterministic Linear UUID, and compares
  every original create field before accepting an already-existing Linear issue. A root owns one
  structural native batch; a child reuses its validated root batch and depends on the root create
  receipt when it is still pending. Acknowledgement patches only Linear ID/identifier/URL so later
  native field edits survive. No Calendar/Samples/card/link input or writer participates. The F203
  migration was applied 2026-07-24 and the gateway deployed from `1738ad3`; the real TEST creation
  drill is still owed.
- **Client-attribution correction (F200):** candidate source makes the active SyncView roster the
  sole client catalog. It resolves direct mapped project → nearest mapped ancestor → owner-approved
  explicit roster/internal/TEST classification, records a mapping revision, and exposes unresolved,
  unanimous-child provisional, and conflicting families as repair states. B1 has no client-insert
  path and uses no Linear name/title identity inference; webhook project/hierarchy changes invalidate
  stale attribution and scheduled reconciliation compares project, client, hierarchy, and revision.
  On 2026-07-24, an owner-approved private 87-row CAS plan applied three active-roster project-map
  additions, one roster-kind correction, 11 direct-project resolutions, and 76 explicit roster
  classifications. It made no schema, flag, n8n, Linear, or outbound changes. Two projectless TEST
  parents remain intentionally unresolved pending owner choice; the exact private plan and row data
  are not committed. The full post-apply reconciler measured 2 current `unattributed` rows, 25
  needs-attribution states, and 2 provisional child-family states.
- **Current live Workload deadlines remain one-way from Linear.** Candidate source retains the
  isolated Admin/SMM-only `workload-linear` due-date writer for Linear-authoritative teams; Creative
  receives the same metadata but remains read-only. F201/F40 candidate source partitions metadata by
  `prod_authority`: Linear IDs use that protected reader, while SyncView IDs read native
  `deliverables.due_date` plus the complete `linear_raw.issue.labels` relation and never fall back to
  Linear. It does not change the still-foreign base issue feed, realtime, links, n8n, or frozen writers.
- Internal scheduling remains separate in the live `workload_plan.plan_date` sidecar keyed by the
  stable sub-issue id; clearing that value restores the item-local automatic day derived from the
  Linear deadline. No workload weight or deadline override is stored in that sidecar.
  The sidecar migration and Admin/SMM-authenticated `workload-plan` writer are live; release
  readback proved the mirrored deadline byte-identical before/after the private TEST set/clear cycle.
  Candidate source widens only the function's global plan projection to Creative so every staff role
  sees the same saved plan after manual deployment; Admin/SMM remain the only plan-date writers.
- The legacy n8n inbound receiver `MJbMZ789B5ExZz9x` is **inactive/unpublished**
  (`activeVersionId=null`). Its saved graph has A1/A2 routing and authority gates, but it is not a
  current real-time producer.
- The card and sample status reconcilers (formerly linear-sync-reconcile.js and
  sample-linear-reconcile.js under scripts/, both dispatch-only with no cron, last run 2026-09-20)
  are **retired** — deleted along with their workflows 2026-09-22 ahead of the Linear
  credential revoke on 2026-09-27 (OPEN_REPAIRS 238). **F122**, the finding that they printed
  live roster/diff identifiers into public job summaries, is closed with their removal.
  `scripts/linear-deliverables-reconcile.js` remains (its workflow's cron is already commented
  out per the 2026-09-20 Linear cutoff; still hand-dispatchable).
  **What this leaves for Calendar/Samples status healing, corrected here rather than left
  contradicting itself:** `prod_authority` reads `{video: syncview, graphics: syncview}`
  live — both teams are SyncView-authoritative, so a status change lands in `deliverables`
  and reaches `calendar_posts`/`sample_reviews` through the native bridge trigger
  (`migrations/2026-09-18-native-calendar-status-bridge.sql`) and the v2 realtime
  subscription, never through Linear or either retired reconciler; `card-calendar-status-drift.yml`
  measures that path hourly (Linear-free). **If a team's authority is ever moved back to
  `linear`**, there is currently **no scheduled healing path** for it — the reconcilers that
  used to provide one are gone, and neither the n8n receiver above nor any replacement is
  live. That gap did not exist before this retirement; it is an open item, not yet filed as
  a numbered repair.
- Deliverables v2 currently has two independent callers: the unchanged repository `*/10` request
  (recently about 13 native deliveries/day) and an isolated hourly minute-0 n8n V2 branch. The qll
  shared trigger and its other lanes remain at 15 minutes. This branch-only relief is temporary until
  the source-only #1013 no-trigger reader is installed and its same-run legacy-versus-bounded counter
  equality gate passes; absolute baseline/current values are receipt evidence only. No database object
  from that candidate is live yet.
- A nightly due-date roller fires ~23:45 UTC but is **NOT in n8n** and has degraded; actor
  unknown (needs Linear admin audit log).

## Replacement program

Track B (in-app Linear replacement) spec: `docs/independence/TRACK_B_LINEAR_REPLACEMENT_SPEC.md`;
system-wide view: `docs/independence/SYSTEM_MAP.md`. The visible **SyncLinear** tab (internal
`production`, route `#production`, alias `?prod=1`) is the native mirror surface. #812 ships
authority-gated status/comment/due/assignee controls; F201 adds protected label
catalog reads and Admin/SMM full-selected-set label writes, and F202 adds
Admin/SMM exact-Markdown description writes for root and child deliverables. F203
adds Admin/SMM Production-only parent/sub-issue creation with deterministic replay and zero implicit
Calendar/Samples linkage (all three live-applied and deployed from `1738ad3` on 2026-07-24; their
real TEST drills remain gated). Real teams remain read-only while
authority is Linear; the bounded active-TEST drill stays service-only and is the sole path allowed
to seed a missing pre-F201 native selection from a complete Linear snapshot. The visible **Submit** tab retains internal key
`linear` and route `#linear`; its native reroute landed through PR #850 / `9968bd9` and is
gated behind `write_ui_reroute_clients` — measured 2026-09-07 as the FULL roster: 43 enrolled slugs
against 43 `active=true` clients, an exact 1:1 match with no unenrolled active client and no enrolled
slug lacking a `clients` row. A missing/unreadable flag no longer falls to the LEGACY lane for ROUTING
(owner decision 2026-09-07, LX-C / OPEN_REPAIRS 175): `_writeUiRerouteUseGatewayFailClosed` routes such
a write NATIVE, because after 2026-09-15 the legacy lane is a dead URL that fails silently while the
native lane can refuse out loud. The allowlist itself still answers factually for the outbox drain.
The serving legacy intake for non-enrolled clients remains caller-unauthenticated (F91).
