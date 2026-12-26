# App logic (`index.html`) — current truth

**Thumb phone source, 2026-10-14, pending review:** standalone staff Calendar and
Samples use a three-column Sheet grid with a persistent Grid/List switch,
native card detail/back navigation, a primary Review action, and grouped More
sections. Existing writers, permission gates, client links and desktop layouts
are preserved. See [the source/evidence boundary](../audits/2026-10-14-thumb-calendar-samples/README.md).
Phone Workload implementation is prepared for review in the Thumb branch: [scope and fixture evidence](../audits/2026-10-15-thumb-workload/README.md). This is not a deployment claim.
Phone Messages is prepared for review after the merged page rebuild: [Thumb scope and fictional evidence](../audits/2026-10-15-thumb-messages/README.md). This is not a deployment claim.


**Pocket phone source, 2026-10-04, not deployed:** staff Samples Review and Sheet
use full Expanded sections below 768px in light and dark, with title/Tabs/More,
native Tools and setup controls. Calendar and Samples selection actions sit at
the bottom on phones. Desktop controls restore their original positions.
Pending staff decisions stay visibly Saving until acknowledged. Existing
permissions and writers remain native. Fictional product screenshots, visible
TEST decision saves and desktop receipts are in
[the proof note](../syncview-design/proofs/staff-selection-samples-expanded/README.md).
Client layouts, other staff tabs and admin pages are outside this batch.

**Pocket phone source, 2026-10-05, not deployed:** standalone staff Calendar
Review, Sheet, Month and Week use Expanded cards below 768px in light and dark.
Tabs and More sit beside the title; native Organize, card size, setup, account
and client selection move into More. Permissions and writers stay native.
Pending decisions keep a Saving label until the acknowledgement. Desktop
positions are restored when the width changes. Fictional product screenshots,
visible-browser TEST saves and desktop comparison receipts are in
[the proof note](../syncview-design/proofs/staff-calendar-expanded/README.md).
This does not implement Selection, Samples, client links or admin layouts.

**Digger source repair, 2026-10-02:** Analytics' Sheets fallback now requires
successful Metrics and roster HTTP responses before consuming either body,
marking data fresh, replacing good rows or saving a cache. A failed fallback
therefore enters the existing error/Retry path. Offline actual-reader regression
and the split-page visible boot guard are recorded in
`docs/audits/2026-10-02-bug-archaeology.md`; no hosted or live proof is claimed.

**Corrected 2026-09-21:** Linear was retired as a work surface at the 2026-09-20 cutoff. Staff work in SyncView; normal outbound writes and legacy parity are off. The inbound webhook remains, and STEP 7 credential revocation is still owner-gated. Earlier Linear topology, provider-write and authority statements below are retained for provenance and are superseded by this cutoff state. Legacy symbols, IDs, stored rows and endpoint definitions may remain without being live work paths. This correction does not re-verify unrelated counts, versions or historical findings. See [cutoff record](../ops/LINEAR_CUTOFF_RUNBOOK.md).

**Source fix pending review, 2026-09-27:** A client approval can commit through the native status gateway while its Calendar card save is refused. When the pending source repair matches every field of that exact approval, the queue now says the approval was saved and the card is still syncing. A pre-commit refusal or a partly refused whole-post approval keeps the unsaved notice. The existing repair path remains. See the [partial-commit audit](../audits/2026-09-26-client-approval-partial-commit.md) for the original source finding. This is not a hosted or live verification.

Source-only draft addition (2026-09-05): SyncLinear's **Feedback & tweaks** view
keeps all canonical comments and adds staff-only read-only notes from the exact
mapped Calendar/Samples component. Missing or partial source coverage is explicit;
client permissions, writers and lifecycle ownership remain unchanged. Contract,
mixed-version behavior and proof limits: `docs/features/COMPONENT_FEEDBACK.md`.

> Last verified: 2026-12-15 @ c685a24 (Restamp only: the automated checks in test/truth-sync.js pass against this commit, the prose below was not re-read. Earlier stamp: 2026-10-23 @ db3bf24; GitHub commit 7065095; the history restarted on GitLab, and the snapshot db3bf24 of 13 Nov carries that commit's verified tree. Not re-verified on the restamp.) — a re-verification of this document's checkable
> current-state claims against the app source (`src/index/` fragments after `npm run build:index`),
> with the backend facts it leans on re-read from Supabase and n8n (read-only, see the other two
> truth docs). **One claim had drifted and is corrected in place, marked `Corrected 2026-10-23`:**
> the size and shape of the source (73 fragments, ~118.7k lines, scripts split out of
> `index.html`). The endpoint inventory is held to `index.html` by `test/truth-sync.js` and the
> n8n and Supabase facts that matter to the app (Calendar, Caption and TikTok lanes now run on
> Edge Functions with their old n8n lanes switched off; flags and Production authority on
> SyncView) match `N8N.md` and `SUPABASE.md` as re-read today. NOT re-verified this pass: the
> "Release and stale callers" section and its F172–F185 findings, the client-entry boot candidate
> section, every deploy receipt, the measured timings, the dead-code scan in F1, and the
> behavioural Workload rules (covered by their own test suites). Nothing here was re-stamped
> without a read.
>
> Earlier stamp, retained for provenance: 2026-09-23 @ 344006c5 — a re-verification of the same
> kinds of claims; its five corrections stay in place below.
>
> Earlier stamp, retained for provenance: 2026-08-24 @ c7f088a + scoped Kasper Ad Performance panel v2 addition (see below)
> + scoped F27 verification 2026-08-02 @ 968a895 + Slice 5 LIVE (F37/F94/F136 assignment and transition
> policy introduced in `production-write` v26 and now served by F27 closure v27; F95
> foreground refresh live in the browser; the read-path migration applied 2026-07-26 ~23:45Z,
> measured 1,273→392 ms per page; the §3 TEST drills of `docs/ops/SLICE5_APPLY_WINDOW.md` remain
> OWED, so these are live-capable, not proven), plus the #945/#947/#948 canonical-comment gate
> hardening (crosswalk-valid linkage, multiset provenance coverage, hidden/tombstone refusals,
> client-never-sees-less), F200 live data repair and the
> live-applied/deployed Slice 4
> (F201/F202/F203/F39-F42-F43/F34-F53 migrations applied 2026-07-24, functions deployed from
> `1738ad3`, F42 linked-cohort import executed 2026-07-25; TEST drills still owed), integrated
> boot-audit vault
> through F199, and Production/Graphics audit through F205. The F176/F179 overnight-runner containment is isolated in parked draft
> #908 by owner decision and does not block the client-entry product fix; do not expand or reopen
> that containment scope here. The client verifier v28 and matching #891 browser are live. The
> Workload Creative/list-write candidates retain their deliberate-manual/no-live-change boundary.
> F27 was installed and production-verified on 2026-08-02 from exact release
> `968a895108beb2a2c41e86bb8b788115e35b14a0`; the final receipt read inbound v40,
> outbound v35, production v27, deliverable v26, and batch v26 ACTIVE and returned
> `F27_FINAL_VERIFICATION_OK` with PASS across all 17 enumerated assertions.
> Seeded from the 2026-07-05 logic audits (`docs/audits/2026-07-05-logic-*.md`); grown in
> place by the ongoing deep audit. Symbols named here are drift-checked by
> `test/truth-sync.js`.

> **Scoped Kasper Ad Performance addition (2026-08-24, v1 merged via #1127):** adds an
> `ad-performance` subtab to `KASPER_SUBTABS`, a new `Analytics` group to `KASPER_MORE_GROUPS`, and
> the read-only `_kasperRenderAdPerformance()` panel (`_kadLoad()`/`_kadPaint()`/`_kadRenderChart()`),
> calling the admin-gated `kasper-ad-performance-read` Edge Function. It reads only; it never writes
> any of its tables.

> **Scoped Kasper Ad Performance v2 addition (2026-08-24, merged to `main` via PR #1131,
> commit `e1eaf9a`, deployed and live-HTML-verified):** adds a client-side date-range toggle
> (`_kadSetRange()`/`_kadRangeCutoff()`/`_kadRowsInRange()`, mirroring the Edge Function's
> `summarize()` math in `_kadSummarizeRows()` so switching ranges needs no extra fetch), a per-ad
> table (`_kadByAdInRange()`/`_kadByAdTableHtml()`, reading the Edge Function's `by_ad` field), and
> a per-lead list (`_kadLeadsInRange()`/`_kadLeadsListHtml()`/`_kadLeadStatusHtml()`, reading the
> `leads` field — real PII, name + email, admin-gated same as the rest of the panel). Still
> read-only. Merging required resolving a real conflict against #1129's same-day CSS class rename
> (the panel's card chrome had been decoupled from borrowed PTO/Time-Off class names to fix a
> leave-evidence CI false-positive); v2's new sections were rewritten onto the same dedicated
> `kad-card`/`kad-section-title`/`kad-table-*` classes rather than reintroducing the borrowed names.

> **Scoped Kasper Ad Performance v3 addition (2026-08-24, merged to `main` via PR #1137,
> n8n workflow credential-wired/proven/published 2026-08-25):** adds an "Unfinished leads"
> section below "Booked leads" —
> `_kadUnfinishedLeadsInRange()`/`_kadUnfinishedLeadStatusHtml()`/`_kadUnfinishedLeadFollowUpHtml()`/
> `_kadUnfinishedLeadsListHtml()`, reading the Edge Function's new `unfinished_leads` field (real
> PII — name/email/phone, admin-gated same as the rest of the panel). Shows people who started the
> iClosed booking flow but never finished it (`iclosed_status` potential/qualified; disqualified
> excluded upstream), and whether n8n's existing recovery-email automation has actually emailed
> them yet (`email_sent_at`/`sms_sent_at`). Still read-only. Kept as a separate table from "Booked
> leads" rather than merged in — the two carry different columns. This scoped note does not refresh
> unrelated App-logic facts retained from earlier dated evidence.

> **Kasper Quiz Leads (added 2026-08-24, removed 2026-12-16):** the read-only Quiz Leads panel under
> More > Pipeline & Admin was removed on Sidney's word (never used), together with the Save problems panel.
> Editors and Filming Plans were switched off the same day (their `KASPER_SUBTABS` entries are commented out;
> the code is kept). The `quiz-leads` staff capability remains in the staff rules but nothing in the tab uses it.

> **Scoped Hiring Process operating baseline (2026-08-25; capture/review live, invitation delivery
> default-off):** adds the admin-only `hiring-process` destination to `KASPER_SUBTABS` /
> `KASPER_MORE_GROUPS` and renders it through `_kasperRenderHiringProcess()` plus the memory-only
> `_hpCall()` client. The browser calls only the staff-authenticated `hiring-applications` Edge
> Function; it never calls iClosed, Gmail, n8n, or PostgREST directly. The private migration and
> both hiring functions are deployed. n8n now captures the dedicated iClosed application event and
> alerts Kasper, while the dedicated interview booking takes a strict early branch in the existing
> iClosed booked-call receiver and cannot enter sales nodes. `hiring_invites_enabled=false` and the
> dispatcher is inactive, so no candidate email is sent automatically. The source contract rejects
> incomplete/stale capture snapshots, advances state version on an accepted refresh, and never treats
> a queued/claimed job as an invitation: only a one-shot, claim-scoped authorization immediately
> before delivery may release the email envelope, and only a provider receipt may set `invited`;
> stale delivery becomes `delivery_uncertain` with no automatic resend. A later interview booking
> binds to the stable iClosed contact ID, not email.

## Shape

**Corrected 2026-09-21:** The external Linear dependency described below is retired. Workload and Production/Sync use native data and native write paths after the 2026-09-20 cutoff; legacy names and read-only guard branches may remain in source.

One single-file SPA. **Corrected 2026-10-23: the editable source is ~118.7k lines across 73 `.part` fragments in `src/index/`** (counted with `wc -l` after `npm run build:index`); the built `index.html` itself is now only ~14.9k lines because the scripts are split out into `js/sv-*.js`, so a line count of `index.html` alone no longer measures the app. **Corrected 2026-09-23: it was ~85.7k lines, not "~45.8k"** — the file has
roughly doubled since that figure was written, so do not size any piece of work against the old
number. Note also that `index.html` is a BUILD OUTPUT: the editable truth is the 73 ordered
fragments in `src/index/`, assembled by `npm run build:index`. Major surfaces: content calendar, samples (SXR + legacy),
three review flows (client / Kasper / SMM), the visible Linear mirror/work surface (internal
`production`, `#production`, `?prod=1`), the visible Submit form (internal `linear`, `#linear`),
onboarding funnel, sales intake, filming plans, thumbnails tooling, SMM weekly reports, TikTok upload.
**Corrected 2026-09-24:** the TikTok pilot (`#tiktok-pilot`, `?ttpilot=1`) was removed from the app after
TikTok rejected it; TikTok posting is the TikTok Upload tab (Post For Me) only.

## Release and stale callers

- **Owner final-integration boundary (2026-07-22).** The client verifier is already live at v28
  and must not be redeployed in this integration. The owner selected a hard browser cutover: no
  active-link confirmation wait is required, and an old link is expected to reach the existing
  fresh-link-required screen after the browser merge. F176/F179 overnight-runner containment was
  split intact into parked, unmerged draft #908 for later review. It remains recorded but is not a
  #891 merge blocker; do not expand or reopen that scope here. Final exact-head cloud review of
  `babbb2d` completed with no new findings; only the owner merge remains for the product branch.
- **Deferred final-review portability finding (F185).** Exact-head cloud review at `f91aba17`
  found that the client-entry visible-boot workflow installs Chromium system dependencies only on a
  browser-cache miss. The hosted 23/23 lane passed, but a fresh cache-hit runner may lack those Linux
  packages. The owner scope freezes this as a non-blocking, separate follow-up; #891 does not change
  the workflow for F185.
- The current app-update banner is advisory, not a caller-expiry control (F127). Direct `?prod=1`
  skips it; clean onboarding aliases probe a 404 path; a cached old document can adopt the first
  newer ETag/Last-Modified response as its baseline; and dismissal keeps that old code running.
- The page embeds no immutable running build/auth-authority epoch, protected requests carry none,
  and servers do not return `upgrade_required` before mutation. Build-population telemetry is absent.
  Go-live therefore requires a fixed same-origin manifest plus server minimum-build/epoch enforcement,
  with owner-defined optional versus mandatory release behavior and draft/queue-safe reauthentication.
- Since 2026-12-16 (OPEN_REPAIRS 813) the page carries its build's name and the site publishes the newest one in
  `version.json`; on a host that sends no ETag or Last-Modified with the page (the host today) the banner compares
  the two, so a cached old document is found stale on its first check. It is still advisory: requests carry no
  build name and no server refuses an old page.
- F172 is a **source-only** staff Analytics lifetime gap: current-main `fetchAll()` has no
  document/BFCache run or abort lease. Draft #891 `02105e9` passes its new run only for client links and its
  suspension owner exits for staff, so the unmerged candidate does not close the staff path. No
  staff browser reproduction or runtime frequency is claimed; the staff-flow phase must add the
  actual visible pagehide/BFCache/late-completion guard.
- Client-entry release-harness review is complete on draft #891 `02105e9` with audit companion
  `3189203`; it is not pending. It found F175/F176 and F178–F182: protected URLs/headers and keys
  still reach direct shell argv/errors, the TEST token is exported job-wide, token-bearing client
  targets can reach static-server/Playwright failure output, manual dispatch text is shell-injected
  into credential-bearing steps, and the p94/EF auxiliary/vision paths retain private shell/file
  transports. Evidence is source-only except for isolated local synthetic Python/Playwright proof
  of F178 and inert, no-payload-execution substitution proof of F179; no real token/staff/API key,
  external network, backend/API, live data or writer was used. F175/F176 and F178–F182 were merge
  blockers at that reviewed head pending remediation and post-remediation exact-head review. F177 is the docs-only
  correction of the former stale review-status wording. Continued cloud source review at PR #891
  `59022d` expanded F176/F179: `run-probes` still reconstructs the staff issuer key into every
  manually selected probe, including non-client probes, and selector handling lets a valid
  component mask empty/unknown components instead of rejecting the complete value. Then-current
  candidate `93fc297` began remediation. Candidate `13c042b` passed local `npm test` 149/149, but
  exact-head cloud source review (review `4741233371`; comments `3619424490`, `3619424493`)
  returned two P1 blockers. F176's registry/census omitted workflow-direct
  `sxr_client_persist_guard.js`; that scheduled Samples probe calls `sxr_courier_lib.client()` but
  receives no staff issuer key. F179 passes the same `scn` to the flat and tree runners, while each
  runner independently requires every term in its own catalog; a legitimate catalog-specific
  selector therefore fails the sibling lane. Validate once against the union, run only each lane's
  exact matches, let a no-match sibling skip cleanly, and reject a truly unknown selector before
  loading the live harness. No credential, browser, backend or live scenario was used for those
  source findings. Pre-split candidate `c9a79ef` locally expanded the immutable registry and
  census to all 39 registered probe consumers, applies the F179 union-catalog selection contract, applies
  the F184 persisted-debt owner/finalizer/retry guard, and passes local `npm test` 150/150 plus
  actual visible boot 23/23. Its exact-head cloud source review is nevertheless not clean: review
  `4741601566`, comment `3619744849` at `qa/overnight_runner.sh` line 109, found an additional F176
  occurrence: the direct process tree inherits `SYNCVIEW_STAFF_KEY` before the 39-probe registry can
  classify probe children. Follow-up local source tracing found the transitive
  `qa/overnight_cron_chunk.sh` pass-through, unrelated helper inheritance and no declared broker
  boundary for legitimate scenario/master consumers. Both shell entries must capture then unset
  before any child; only a registry-approved probe or declared scenario/master broker may restore
  the staff issuer to the final operative Node process, never the legacy token or a timeout/wrapper
  argv/log/output. Neither source pass used a credential, data, browser, backend or write. The later
  owner split moved the F176/F179 containment work intact to parked #908 and made it non-blocking for
  #891. Product-owned rows stay OPEN only through owner merge; final exact-head cloud review completed
  at `babbb2d`, with F185 separately deferred.
- F183 is the client Brief async-lifetime boundary found by the same post-F182 cloud source review
  at `59022d` and reconfirmed at then-current `93fc297`. `_syncviewPurgeClientEntrySurface` zeroed
  `briefPollingState` and `tabSummaryCache` without first clearing retained polling intervals or
  aborting tab-summary controllers. After pagehide/BFCache capability revocation, detached work can
  therefore complete into global Brief state, local cache and render paths. Pre-split candidate `c9a79ef`
  locally generation-owns and cancels polling, delayed/active summaries and both Brief-sheet reads
  before state reset. Actual visible boot passed 23/23; the real pagehide /
  `pageshow.persisted` held-response guard proved zero late global/cache/localStorage/render mutation
  and one fresh generation. That is synthetic local evidence, not cloud review. Final #891
  exact-head cloud review completed at `babbb2d`; F183 remains OPEN only through owner merge, and
  parked #908 is not its blocker. No
  browser, backend, token, live data or write was used for the original finding.
- F184 is an additional P1 from exact-head cloud source review at `adb1bca`, reconfirmed unchanged
  at then-current `13c042b`. `_writeUiResumeLegacyQueues('startup')` and its focus/pageshow/online/
  visible/timer triggers run on every client-link document before strict verification settles, so
  persisted same-origin Calendar/Samples/Linear/intake debt from a prior staff/session context can
  be read or replayed before an invalid/rotated client link reaches terminal UI. This is distinct
  from F171's held client-A continuation. Gate every resume owner behind an exact current principal
  generation: inspect no queue before strict client verification; after verification, permit only
  matching-slug/client-principal Calendar or Samples rows, leaving foreign/unknown/staff debt and
  every staff-only job/repair/intake queue untouched. Staff-wide recovery requires a currently
  verified identity/session. Pre-split candidate `c9a79ef` locally implemented that exact owner,
  source-gate-principal, in-lock finalizer and scheduled-retry cancellation boundary and passes the
  actual visible lifecycle guard 23/23. Final #891 exact-head cloud review completed at `babbb2d`;
  F184 stays OPEN only through owner merge, and the owner-parked #908 containment does not block it. The finding is source-only; no browser,
  backend, token, live data or write was used.

## Client-entry boot boundary (review candidate)

- A query containing the `c` key is client-owned from the head prepaint onward. Before staff auth,
  cache hydration, data loading, or routing, the browser accepts only the exact `c`/`t`/supported
  `v` envelope and requires the strict `syncview-client-entry-v1` verifier response for one active
  client, its current token, exact view, and that client's slug and display name. `c` must name the
  client by that slug or by the display name they have now; from there on the page goes by the slug
  (a renamed client's name no longer spells it, 2026-12-22, OPEN_REPAIRS 850). An older/permissive
  verifier response fails closed.
- Missing, malformed, duplicated, unknown, inactive, or mismatched credentials; unsupported views;
  mixed staff history/hash/Production state; and canonical-name mismatch all end on one client-safe
  invalid-link surface with no client-data request or staff fallback. Network, timeout, rate-limit,
  and verifier 5xx failures show a distinct retry surface and never fake an empty dataset.
- A verified client link shows exactly two tabs, Analytics and Content Calendar, serialized in the
  query/history envelope rather than a staff hash. Brief is staff-only: a legacy client `v=brief`
  link (or a stale `clientTab: 'brief'` history entry) is accepted, the verifier is asked for
  `calendar`, and the URL is canonicalized in place to `v=calendar` with no error surface. Staff
  client profiles keep Brief. While slower extras stream, Analytics owns a loader until required
  responses succeed, a failed required response shows a keyboard-operable retry instead of
  fake-empty data, and an explicit retry fetches only extras before repainting the still-active
  route. Legacy `v=samples` is verified
  first, then replaced in place with `v=sample-reviews&sxr=1` and mounted directly for the exact
  verified client. Staff Samples preferences, pins, and sticky opt-out neither rebind nor mutate.
- Verification grants only an in-memory capability. Every client analytics continuation is leased
  to its generation, canonical URL, slug, capability, and abort signal; client Calendar and Samples
  keep their active transport controller under the same lifecycle boundary. Calendar additionally
  leases realtime creation/callbacks to an epoch, connected surface, exact slug, and client-entry
  run, so a teardown during lazy client creation cannot reopen a channel. Its v1 Linear reconcile
  and metadata continuations retain the same exact controller/surface owner through every await and
  may not join a user-owned save bucket. Replacement loads, profile exits, invalidation, teardown,
  and `pagehide` revoke and abort reads before clearing the capability. Staff Calendar `pagehide`
  flushes writers first, retires read/realtime ownership and visible pending state, and a persisted
  `pageshow` starts exactly one fresh owned read despite ordinary return throttles. Even a
  synthetic transport that ignores abort cannot apply rows, recreate cache, repaint, or restart a
  staff-only caption job after revocation. Client documents also skip staff-only template, pending
  brief, PTO-flag, caption-prompt, and residual caption-job startup work.
- `qa/boot/client-entry-sequence.js` guards the actual visible sequence by streaming the document,
  painting the static frame, and recording animation-frame states through verify, route loader,
  settle, reload, Back/Forward, and real `pageshow.persisted` BFCache returns. Its 23 groups include
  verifier 408 and 500 responses that visibly offer keyboard-operable retry and recover without a document reload,
  rotated-token denial, deliberately late analytics, Calendar, and Samples responses after capability revocation,
  a legacy `v=brief` client link landing on Content Calendar as `v=calendar` with no Brief tab,
  Calendar → Analytics transport and realtime retirement, a held Calendar-to-Analytics extras loader →
  visible retry → loader → mounted Analytics sequence, Analytics BFCache tab-summary retirement, A → B visible-loader ownership, stale realtime-factory denial,
  held v1 reconcile/metadata denial after client replacement, pending/settled staff BFCache recovery,
  the exact-client legacy queue resume lease,
  and legacy Samples exact-client migration/traversal with generic/wrong-client frames forbidden. It
  is fully synthetic/intercepted, makes one attempt per navigation, and is registered as the `boot`
  QA lane plus the dedicated client-entry pull-request check.
- This section describes reviewed candidate behavior, not a live-deployment claim. Because
  `client-token-verify` has no CI deploy path, release must deploy and read back the exact reviewed
  verifier source and pass a TEST-client strict-protocol drill before serving the matching browser
  caller. Reversing the order remains confidentiality-safe because the browser fails closed, but
  would make valid links visibly unavailable. Rollback is the inverse: restore and read back the
  prior browser first (the v1 verifier remains backward-compatible with non-strict callers), then
  roll back the verifier only if still required. No runtime flag changes in this release.

## Staff phone layout (Today, Templates, Filming Plans, Submit)

- **Source checkpoint pending review, 2026-10-05:** on phones (below 768px) these four staff
  screens use the Pocket Expanded layout: one title row with Tabs and More, single-column cards,
  44px targets, 16px fields, one date format ("Sat, 3 Oct 2026"). Tabs and More only press the
  existing header controls, so tabs, permissions and handlers are unchanged. Desktop is
  untouched: every style is in the `STAFF-PHONE` block under `body:has(.pocket-staff-bar)`
  (guard: `test/staff-phone-css-scope.js`), and the bar (`src/index/099-staff-phone-bar.js.part`)
  exists only on a phone-width screen showing one of the four tabs. This is not deployed proof.
  Pictures, measurements and the list of differences from the mock-up:
  [staff phone checkpoint](../syncview-design/proofs/staff-phone-templates-filming-submit-today/README.md).

## Calendar

- **Source checkpoint pending review, 2026-10-03:** client Calendar has a Pocket
  Expanded phone presentation for Review, Sheet, Month and Week, scoped below
  768px. Existing review writers and permission rules remain; desktop uses the
  original presentation. This is not deployed proof. Screenshots, real test-client
  save receipts, desktop equality results and known red checks:
  [client Calendar phone checkpoint](../syncview-design/proofs/client-calendar-expanded/README.md).
- End-to-end logic map: `docs/audits/2026-07-05-logic-calendar.md` (evidence);
  write path + contract: `docs/truth/SUPABASE.md`.
- **Corrected 2026-09-23: status pushes to Linear no longer happen.** This line used to read
  "status pushes to Linear go through `_calPushStatusToLinear()` — no guard on Posted/Scheduled
  (they ARE pushed)". The function still exists and still has no Posted/Scheduled guard, but as of
  the 2026-09-22 legacy-transport retirement its legacy branch has no destination: it returns
  `{skipped: true, source_only: true, legacy_transport_retired: true}` without sending or queuing a
  retry (`src/index/140-calendar-legacy-outbox.js.part`, OPEN_REPAIRS 239). Enrolled clients were
  already going through the gateway. So the absent guard is no longer a live behaviour — but do not
  delete it on that basis, because it is what the function would do if a destination ever returned.
- `linear-set-status` and `linear-add-comment` **have no caller in the app** since 2026-09-22:
  the legacy Calendar and Samples write transports and their Linear retry queues were retired
  ahead of the endpoints' 2026-09-27 revoke (OPEN_REPAIRS 239). The F91 caller-auth defect is
  therefore no longer reachable from this app through these two bridges; the endpoints themselves
  still authenticate no incoming principal until they are revoked.
- Status pills require a linked Linear sub-issue ("Link a Linear sub-issue first") — **legacy-lane
  invariant**: it holds for clients NOT in `write_ui_reroute_clients`. Enrolled clients route
  status/comments/Create Post through the authenticated `production-write` gateway, which accepts
  native deliverable IDs without Linear URLs. **"TEST-only today" was stale and is corrected here
  2026-09-08**: enrollment has been the FULL active roster since wave 3 on 2026-08-14 (the measured
  1:1 count lives in `docs/truth/LINEAR.md`, which owns it), so the legacy-lane invariant now
  describes almost nobody. Since 2026-09-07 an unreadable or unusable roster read also routes
  NATIVE rather than legacy — see OPEN_REPAIRS 175.
- `?v2=0` is **not writable rollback** (F125): it selects Sheet reads while full-roster
  upsert/reorder routing still targets Supabase-only Edge Functions. Normal Supabase-read failure
  automatically selects the same Sheet fallback. Either state must remain read-only until one
  coupled recovery authority exists.
- Drive-file thumbnails are rendered from the final `lh3.googleusercontent.com/d/<id>` host, with
  persisted `thumb_rev` in the actual browser cache key. Calendar adopts a newer server revision
  across cache/LWW guards and advances existing image nodes on realtime without waiting for a hard
  refresh or a focused-field repaint.
- **Realtime freshness contract (2026-09-03).** A staff tab subscribes to
  `calendar_posts` filtered to the client on screen and reloads the WHOLE client on
  each event. Three windows govern how often that happens:
  `CAL_V2_RT_DEBOUNCE_MS` **350 ms** trailing debounce; `CAL_RT_SELF_ECHO_MS`
  **4 s**, which defers the echo of a write THIS TAB made; and
  `CAL_V2_RT_MIN_RELOAD_MS` **1.8 s** (was 8 s until 2026-10-06), a floor between
  realtime-triggered reloads that a FOREIGN burst re-arms against, rising to
  `CAL_V2_RT_STORM_RELOAD_MS` **8 s** only while 5 or more foreign events land
  inside 15 s (`CAL_V2_RT_STORM_EVENTS` / `CAL_V2_RT_STORM_WINDOW_MS`). So
  another writer's change normally appears **within about 2 s** even right after
  another change (8 s at most during a storm), and the first event after a quiet
  period still lands on the 350 ms debounce. A channel that reports
  CHANNEL_ERROR or TIMED_OUT is replaced with backoff (1 s doubling to 30 s) and
  at once on the browser's `online` event (OPEN_REPAIRS 357). The floor exists because backend writers
  (the reconcilers that still apply Linear → card, OPEN_REPAIRS 76) update rows
  one at a time over seconds: measured 2026-09-03, 200 row writes in an hour
  across 9 clients, 56 on the busiest. Before the floor the self-echo window was
  the only coalescing and it keyed off `_calLastLocalWriteAt`, so foreign writes
  got none and every 350 ms window containing one row write became its own full
  reload — the owner saw ten to fifteen refreshes in a row. Pinned by
  `test/calendar-realtime-burst-coalesces.js` (real handler, virtual clock, with
  a mutant run); OPEN_REPAIRS 129.
- F170/F171: the current Calendar primary read, post-load Linear/meta continuations, realtime
  channel/timers, loader state and deferred render do not share one document/surface generation.
  Controlled synthetic-browser evidence held client A's v1 reconcile, switched visibly to B, and
  reproduced an intercepted stale write enqueued against B. Draft #891 candidate `02105e9` adds the
  proposed generation/abort/realtime/exit/BFCache guard, but it is unmerged. Exact-head source
  continued review found F175/F176 and F178–F184. Pre-split candidate `c9a79ef` passed local
  `npm test` 150/150 and actual visible boot 23/23 with the earlier F179/F184 blockers locally
  remediated, while its cloud review found the additional `qa/overnight_runner.sh` F176 occurrence.
  The owner later parked that containment in #908 as non-blocking. Final #891 exact-head cloud review
  completed at `babbb2d`; both Calendar rows remain OPEN only through owner merge.
- Cards with a single Drive-file thumbnail group their IDs into authenticated, bounded (maximum 50)
  availability calls to `thumbnail-revision-read`. That projection returns only the IDs with a real
  Previous/Current pair, so the **Compare** icon stays absent otherwise; it returns no signed URLs or
  history metadata. Clicking a visible icon calls the same function for one exact
  surface/client/card and receives the signed snapshots. Staff without a verified roster identity
  are sent through the existing secure sign-in first; client links use their scoped review token.

## Samples (SXR + legacy)

- Source-only Expanded client phone presentation: verified links below 768px
  use a title with Tabs and More, comfortable separate Sheet/Review cards and
  full component sections. Native decision/comment/media/Notes handlers and
  client field permissions are kept; card size moves into More. Client Analytics
  uses the same phone header, moves its existing tabs and About control into the
  menus, and keeps native metrics, charts, saved copies, loading and retry.
  Controls and their original contents are restored at desktop widths. All new
  styles are capped at 767px and scoped to client links. Source checks pass;
  final visible-browser, real test-save and desktop proof is pending. See the
  [client phone batch note](../syncview-design/proofs/client-links-expanded/README.md).

- Logic map: `docs/audits/2026-07-05-logic-samples.md`.
- Source-only finding (2026-09-26): an existing-card Samples Retry with no
  retained edits copied the local whole row, including untouched statuses,
  without a scalar freshness base. The page fix retains failed edit fields and
  retries existing cards as field-level patches; a failed first creation still
  sends the full card. An older failed card without retained fields refuses
  Retry with a refresh-and-edit message instead of claiming an ID-only save.
  `test/samples-retry-stale-status.js` passed offline after failing on the
  original source. No live reproduction or merge is claimed. See
  `docs/audits/2026-09-26-samples-retry-status-source-review.md`.
- SXR rejects pushing Scheduled/Posted to Linear (unlike calendar).
- `_sxrReassertLinearStatus` was **defined but never called** (dead drift-protection) and was
  DELETED 2026-09-21 with `_sxrLinearReassertAt` and `SXR_LINEAR_REASSERT_MS`, as roadmap phase
  B1's first deletion. The Calendar twin `_calReassertLinearStatus` is live and untouched.
  **Corrected 2026-09-23: "Samples reconciliation is currently on twice … remove one cadence, not
  both" is out of date and reads as an instruction that would now be wrong.** Both cadences are
  already off: the `*/10` cron in `sample-linear-reconcile.yml` was commented out by the
  2026-09-20 cutoff, and the n8n pager `qllIDZPkdNAPRj0b` that supplied the other dispatch was
  deactivated the same day (verified `active: false`, live read 2026-09-23). Samples
  reconciliation therefore runs only on a manual dispatch, and such a dispatch still writes unless
  `dry_run` is left on. `docs/truth/N8N.md` has the mechanism and why the order mattered.
  The browser also has a 5-minute local-fresh merge guard.
- SXR writes `kasper_finish_log` which is silently dropped server-side
  (see `docs/truth/SUPABASE.md`).
- Calendar and Samples reorder only through HTML5 mouse drag events; no touch/pointer or keyboard
  fallback exists (F135).
- SXR shares Calendar's server-authoritative `thumb_rev`, final-host Drive URL, realtime image
  advancement, bounded ID-only availability check, and exact-card signed Previous/Current reader.
  The comparison action appears only after a real pair is confirmed for a single rendered
  thumbnail; Drive folders and media-less cards do not advertise a pair.

## Reviews (client / Kasper / SMM)

- The three flows as state machines + transition table:
  `docs/audits/2026-07-05-logic-reviews.md`.
- Linear comments are written prefixed `**{Reviewer} (via SyncView):**`.
  That display name is cosmetic on the legacy bridge and does not establish the caller (F91).
- Comment truth is now canonical **where linked** (F43): the F39/F42/F43 slice adds exact
  team/client-scoped canonical reads; a manifest-bound import of
  both Calendar and Samples/SXR arrays; and one create/reply/edit/delete/resolve/reopen lifecycle
  across Production, Calendar, and Samples. Its migration was applied 2026-07-24, its functions
  deployed from `1738ad3` (run `30129490033`), and the F42 linked-cohort import executed 2026-07-25
  (615 applied / 6,032 deferred / 35 link defects). PR #937 (`96d87bc`) made the client comment
  surface canonical-where-linked, legacy-where-not, and is live. Client links read the canonical
  thread with the verified token and exact SXR card/component/deliverable identity, project only
  client-audience rows, and never use endpoint self-attestation to unlock staff Client-visible;
  the tokened TEST drill is still owed before client-visible controls widen further.
  Canonical persistence precedes every
  Linear/mirror side effect; F2 `off`/outage pauses applicable comment debt rather than retiring it,
  and ordered dependencies preserve add/edit/delete handoff. Unlinked cards (the 6,032 deferred
  rows) remain on legacy card-JSON truth until the linkage brick lands.
- **Expanded phone presentation (branch proof; not deployed):** below 768px, the review dashboard
  and its admin tools use a page title with Tabs and More beside it, comfortable stacked cards, full
  sections and the existing actions next to their content. Tabs moves the original permitted navigation
  into a modal sheet; More keeps the original destinations, pending counts and account controls.
  Staff light/dark tokens, branded date controls, loading skeletons and saved drafts are retained.
  Desktop screenshots and computed styles must stay identical. Public fixtures and limits:
  `docs/syncview-design/proofs/kasper-admin-expanded/README.md`.
- Kasper keeps Review Session, Messages, and Filming Plans in a stable priority row. Samples waiting
  for Kasper are listed inside Review Session beside calendar cards (each still saved by the samples
  saver); there is no separate Samples tab, and old #kasper/samples or /kasper/samples links
  (including urgent pings already sent) resolve to Review through `_kasperResolveSubtab`. Editors
  and Time Off sit under **Team** in an accessible More menu; Sales Intake, Hiring Process, Onboarding,
  and Client Credentials sit under **Pipeline & Admin**. The active More destination replaces the generic label,
  pending Time Off requests and onboarding submissions newer than this browser's last-opened
  Onboarding cursor show counts on their rows, and their combined count cues the collapsed More
  trigger. Opening Onboarding advances only its local seen cursor; pending Time Off remains actionable.
  responsive grids contain the navigation at 390/768 px and 200% text scaling, and denied staff-only
  routes canonicalize both the saved tab and URL (F121 is partially corrected; Back/history policy
  remains unchanged). A failed shared Review/Messages cold load leaves Messages on an indefinite
  skeleton, and Review renders no Retry (F130).
- Calendar/SXR review cards use the same persisted revision cache key as the editing strips, so a
  server or scanner bump replaces collapsed thumbnails, graphic previews, and backdrop images even
  while a comment field defers the full card rebuild. The comparison dialog is modal, Escape/focus
  managed, desktop side-by-side, and narrow-screen stacked.

## Workload

**Corrected 2026-09-21:** The external Linear dependency described below is retired. Workload and Production/Sync use native data and native write paths after the 2026-09-20 cutoff; legacy names and read-only guard branches may remain in source.

- **Normal Workload loading is native.** `loadLinearIssues()` returns `wlFetchNativeSnapshot()` for
  boot, explicit Refresh and snapshot adoption. The snapshot comes from the `workload-plan` Edge
  Function and carries native rows plus rows explicitly marked `legacy`. The legacy rows are the
  ones still sourced from the Linear-backed `workload_issues` mirror. Three Linear dependencies
  remain on this page: (1) **post-create discovery**: `wlDiscoverProviderIssues()` reads the
  `linear-issues` webhook, used only by the legacy Calendar post-create linker and its persisted
  resume path; (2) **feedback for legacy rows**: `wlFetchTweakComments()` reads native rows' Tweak
  Needed feedback from `production-comments` but legacy rows' from the `linear-tweak-comments`
  webhook; (3) **metadata for Linear-authoritative rows**: due dates and labels, and due-date
  writes, go through the `workload-linear` Edge Function, as described next.
  **Corrected 2026-09-23 — the reconcile behind those three dependencies has STOPPED.** This bullet
  used to end "a background n8n reconcile keeps rebuilding `workload_issues` from Linear; it
  supplies the legacy rows and must not stop until nothing depends on them." It stopped anyway: the
  n8n workflow was deactivated 2026-09-21 at ~14:57Z, and the mirror's newest `synced_at` is
  `2026-09-21 14:50:16Z` and has not moved (live read 2026-09-23). Two consequences worth stating
  plainly, because neither is visible on the page: the legacy rows Workload still renders are a
  frozen snapshot of that moment, and the warm-entry/visibility/60-second poll described below reads
  exactly that `synced_at` watermark — a watermark that can no longer advance — so the poll now
  performs no snapshot fetch or repaint, forever, and looks identical to a healthy quiet system.
  **Corrected again 2026-09-23 (supervisor, same day): both consequences above are wrong, and the
  Workload board is NOT frozen.** The mirror table is frozen; the board no longer reads it. A live
  call of `workload_native_snapshot_v1()` returns 6,734 rows, every one `source: native`, and
  `legacy_teams: []`, so no row on the board comes from `workload_issues`. The poll wired to the
  timer and the visibility/warm-entry hooks is `_wlV2CheckWatermark`, which reads no watermark and
  calls `wlRefetchSilent()` every time; the watermark reader described above is
  `_wlLegacyCheckWatermark`, which nothing calls. What still reads the frozen table: the
  `?wlnative=1` diagnostic diff, the unreachable `_wlLegacyLoadLinearIssues` path, and
  `requireWritableIssue` in `workload-plan`. Those are cleanup, not a live-data problem.
  Exit plan: `docs/ops/LINEAR_EXIT_STEP26_NATIVE_WORKLOAD.md`.
- F201/F40 candidate source partitions deadline/label metadata by the exact `prod_authority` team value:
  Linear-authoritative IDs use the isolated `workload-linear` reader, while SyncView-authoritative
  IDs read `deliverables.due_date`, native deliverable identity/`updated_at`, and the complete
  native selected-label relation. The candidate retains the authority fingerprint and native CAS
  cursor in dedicated issue-id maps; neither replaces the base mirror's `workload_issues.synced_at`.
  The two authority partitions settle independently: a Linear outage cannot discard a proven native
  due/label snapshot or its write route. Missing, ambiguous, or incomplete native metadata fails
  closed for that native partition and never falls back to Linear; its retained deadline/weight
  values are cleared rather than carrying foreign metadata across the authority change. The broader
  F40 issue adapter, native links, realtime/catch-up, and top-level policy remain open.
- Dated work without a saved manual override gets a deterministic **ideal** automatic work day:
  one working day before its Linear deadline, floored to today (`wlAutoPlanDate()`). A saved manual
  `plan_date` always wins and is never moved.
- **Automatic placement is capacity-aware and EARLIEST-FIT** (owner ruling 2026-09-14: automatic
  planning should always be as soon as possible, with capacity as the only brake. It replaced the
  2026-08-10 late-as-possible pass, which itself replaced the strictly item-local rule).
  `wlComputeAutoPlacements()` runs once per snapshot inside `wlApplyData()`, over the UNFILTERED
  planned set, and applies four rules in order: manual pins reserve their units first and are
  absolute; every remaining item starts at the first WORKING day from today and walks FORWARD over
  working days to the first day where that editor still has room; the walk never goes past the
  ideal day; and when nothing between today and the ideal day has room, the item lands on its ideal
  day and the editor/day keeps the red over-capacity badge. The guaranteed bound is **never later
  than the ideal day**, which is not the same as "always before the deadline": the ideal day is
  floored to today, so an item due today, due tomorrow, or already overdue is planned ON today,
  exactly as under the previous rule. On a Saturday or Sunday, work due on the coming working day or later
  is planned on that working day instead: the board opens on the coming week, so nobody saw it on the weekend.
- There is ONE automatic placement mode (owner ruling 2026-09-14). A second mode, `shifted`, used to
  mark an automatic card not sitting on its ideal day; under the late-as-possible rule that meant
  capacity had pushed it off the day it should have had. Under earliest-fit every automatic card
  takes the earliest day with room, so the mode only separated "the earliest day with room happened
  to BE the last possible day" from "it was earlier" — a fact nobody acts on, shown as two different
  icons. `wlPlacementMode` returns `auto` for every automatic card, and the per-item detail
  (`wlAutoPlacementTip`) names the day it is on and the latest day it could have sat on. `manual`
  stays distinct, because a pin does mean something.
- When first fit fails, a **bounded last-resort reshuffle** runs before the item falls back to its
  ideal day (owner ruling 2026-09-14). It exists because first fit alone can manufacture an overload
  a different order would have avoided — pins of 1/2/2 units on Mon/Tue/Wed, a 2× due Wednesday and
  a 3× due Thursday end 5/4 on Wednesday, although 3× Monday + 2× Tuesday fits both exactly. The
  owner's condition was that a settled board must not churn as new sub-issues arrive, so the repair
  is bounded on every side: it runs ONLY when the item would otherwise land over capacity; only
  automatic items already placed inside that item's own window and under the same capacity key
  (same editor, same team) are candidates; a manual pin is never a candidate; an evicted item must
  re-place inside ITS OWN window, so nothing is pushed past its own deadline; it is one level deep,
  so an evicted item re-places by ordinary first fit and may not evict anyone in turn; the smallest
  displacement that works wins; and a day that does not work is rolled back exactly. Candidates are
  tried as SETS (smallest first, bounded by `WL_RESHUFFLE_MAX_CANDIDATES` and
  `WL_RESHUFFLE_MAX_EVICTIONS`), not one at a time cheapest-first, which spends the relocation room
  a heavier card needed. When the search finds no rearrangement the item keeps its ideal day
  and the over-capacity badge. **What that badge means:** no arrangement THIS BOUNDED PASS could
  find — a superset of genuine oversubscription, not a proof that the week is full. The repair is
  local by construction: candidates come only from the day being freed, so two cards on DIFFERENT
  days can never exchange places (pins 3 on Wednesday, automatics 1 ideal Mon / 2 ideal Tue / 2 and
  3 ideal Wed ends 5/4 on Wednesday, although 1+3 Monday and 2+2 Tuesday fits every window). This is
  bin packing: each further level of search — pairwise cross-day swaps, then 3-cycles — reaches
  deeper with no natural stopping point, and a more aggressive global search would also make
  placements more sensitive to small input changes, which is the churn the anchor above exists to
  prevent. The bound is therefore deliberate, and the badge is described here as what it is.
- **Incumbents anchor.** Because every placement is re-derived per snapshot, "nothing moves unless
  it clears an overload" is not enough on its own: a newcomer sorted ahead of settled work (heavier
  first within one ideal day) would rearrange the board without the reshuffle ever running. So the
  day an item held in the LAST pass is a SOFT PIN — reserved before any new item is placed, if it
  is still inside that item's window and still fits. It is soft: the reshuffle may still evict it as
  a last resort, and an anchor that stops fitting (a new manual pin took the room, the day fell
  behind today, the deadline moved) is dropped and that item re-placed like any other. On a first
  load there are no anchors and the pass is pure earliest-fit. The record
  (`wlState.autoPlacementSettled`) is in-memory only, never persisted or read back from a server,
  and is purged with the pins it derives from.
- Two rules keep the anchor from holding too hard, both from owner reports on 2026-09-14. **Freed
  room is reclaimed in the same pass:** after placement, each card may move EARLIER into room that
  is genuinely free — it fills a gap and never evicts, so pinning a card away lets the next card
  move up without a reload, while arriving work still cannot displace anybody. **An anchor never
  renders a worse board than a reload:** when the anchored attempt leaves work above capacity, a
  clean anchor-free pass is computed and adopted if it overflows less. That is the mirror case —
  "use automatic planning" on a pinned card left the day at 5/4 because the other cards were
  anchored to the days they held while the pin was away, and only a refresh (which has no anchors)
  showed the clean 4/4. Bounded at one retry and only reached when the anchored attempt actually
  overflows. The invariant is swept in `workload-capacity-placement.js` over 24 shapes rather than
  pinned to one fixture.
  Nothing is written: `workload_plan` still stores deliberate manual overrides only. The moves are
  computed once per snapshot into `wlState.autoPlacementByIssueId` (inside `wlApplyData()`, not per
  render) and only read while rendering, so `wlAutoPlacementDate()` re-applies the same today floor
  `wlAutoPlanDate()` applies on every read — without it, a tab left open across midnight would paint
  a stored move on a past day and drop the card out of the visible Mon–Fri week, since
  `wlBackgroundBusinessFingerprint()` watches issues/plans/metadata but not the clock. A stale entry
  is ignored and the card falls back to its re-floored ideal day. The map is dropped by
  `wlPurgePlanSensitiveState()` with the pins it is derived from. Placement is withheld entirely
  until the authoritative plan snapshot proves which items are pinned, so the fast first paint and a
  plan-read failure both keep the unmoved ideal placement; the bounded settle animation covers the
  cards that move when the snapshot lands. Every automatic card reports the single `auto` placement
  mode with one icon (the second mode, `shifted`, retired 2026-09-14 — see above); its per-item
  tooltip (`wlAutoPlacementTip`) names the day it is on and the latest day it could sit on, so a day
  that is not "deadline − 1" is never unexplained.
- Capacity is 4 video workload units / 15 graphics items per editor per day: a hard input to
  automatic placement, and a warning wherever it still cannot be met.
  An exact authoritative `2× Workload` or `3× Workload` label makes that video consume two or three
  units; an unlabeled video consumes one. If both exact labels exist, three wins. Label weights
  affect capacity/overload, automatic placement, and workload ranking, and never move a manual pin.
  Within one ideal day the heavier item claims its slot first, because a 3-unit item needs a bigger
  hole than three 1-unit items. Each editor block owns the only red over-capacity signal. The date
  keeps its normal background, border, number color, and shadow, and every item remains available
  instead of hiding.
- Calendar hierarchy is date → editor → client → sub-issue. Editor blocks remain primary, each
  client starts as one collapsed `Client · N` chip, and only that client's sub-issues expand on
  click. Expanded rows use the sub-issue title while the identifier stays in the accessible item
  label and opened Linear context. Workload never emits native `title` hovers; placement, proximity,
  workload-weight, and drag icons use the shared branded `data-tip` tooltip instead.
  Within each editor/day, client chips are ordered by the closest signed plan-to-deadline buffer,
  with missing deadlines last and client name as the deterministic tie-breaker, so the most
  time-sensitive group appears first.
  Within a client, render order uses native mirror sort order only when the whole group carries it;
  otherwise it derives identifier-number order. The order is never persisted.
- Each editor block also carries the three exception queues as pills on their own row between the
  editor name and the client chips, reading worst first: **overdue → tweaks → in progress**. The
  Team workload matrix keeps its own headed column order (overdue / in progress / tweaks) because
  those columns are scanned vertically; the pills are unlabeled and scanned left to right. Counts,
  source lists, and the team/editor/client filter predicate are shared with that matrix
  (`WL_STATUS_QUEUES` / `wlEditorStatusCounts`), so a pill can never disagree with the editor's row
  above it. A pill carries the same rollup attributes as the matrix total and deliberately no
  `data-wl-date` — the queue is editor-wide, not scoped to the day it is drawn on — so clicking it
  opens the identical popover. An empty queue renders no pill; there is no `Clear` placeholder in a
  calendar cell. Because these are live states rather than work planned for a date, the day grid
  shows them on **today only**; in Plan + Due Date the per-editor banner carries them for the whole
  week. Pills use the existing overdue/tweaks/in-progress accent, border, and label tokens, outlined
  rather than filled so the filled treatment stays unique to the over-capacity badge.
- Assigned active work with neither an internal work day nor a due date stays off the calendar and
  appears in **Needs a work day or deadline**. An undated issue with an explicit plan day does enter
  the calendar. Past-due assigned work without a manual plan stays off the calendar and enters
  **Overdue**. A manually pinned past-due issue stays on its exact work day and also appears in
  **Overdue**; past-due In-progress work also remains visible in **In progress now**. `Tweak Needed`
  / `Tweaks Needed` remains an exclusive strip and never enters the calendar or either overlapping
  status strip, even when it retains a due date or saved plan override.
- The top summary is one line-light editor matrix: editor identity and capacity lead each row,
  followed by compact **Overdue**, **In progress**, and **Tweaks** cells. Counts remain visible;
  each status header expands or collapses only its client chips and remembers that browser
  preference. The centered **Work-day calendar** heading, period navigation, Week/Month controls,
  team/editor/client filters, and Plan/Due Date control share one static calendar box. Only the
  weekday/calendar body is replaced during rendering. **Needs a work day or deadline** remains at
  the bottom, after the calendar and **Needs assignment**.
- The animated Workload skeleton is limited to a cold first load, explicit manual **Refresh**, and
  forced post-create discovery. Re-entering a warm Workload route paints its existing in-memory
  calendar synchronously; internal navigation and browser visibility return never blank it and
  never call n8n. Explicit Refresh and post-create discovery retain the direct no-cache Linear path.
  After a successful explicit Refresh, Workload consumes only the current mirror watermark before
  background polling resumes, so an older mirror snapshot cannot replace the newer direct truth.
- Warm entry, visibility return, and the 60-second poll read only the newest Supabase
  `workload_issues.synced_at` watermark. An unchanged cursor performs no snapshot fetch or repaint.
  An advanced cursor fetches the issue mirror directly from Supabase plus saved plans and exact
  label/deadline metadata through their staff Edge readers. The complete result publishes atomically,
  metadata ids derive from that fresh issue set, and normalized comparisons ignore reconciliation and
  audit timestamps. A successful no-diff comparison still consumes the new cursor; actual issue,
  plan, or metadata changes trigger one deferred-safe repaint. A failed background read leaves the
  last good calendar visible with a freshness warning and a retryable cursor. Realtime remains
  intentionally disabled. The calendar does not render a freshness timestamp. Because an unchanged
  mirror cursor intentionally performs no projection reads, a plan-only change
  made on another device converges after the scheduled mirror sweep next advances that cursor; an
  immediate plan-side signal would require a separate backend contract.
- Plan dates and workload-label metadata remain in memory only: identity replacement, sign-out, and
  an expired-key `401` purge both maps and invalidate their in-flight reads without removing the warm
  non-sensitive issue calendar. A newly verified identity rehydrates those sensitive maps in the
  background against the retained issue snapshot, without a mirror or n8n read. The only Workload
  browser persistence remains the existing issue cache, expanded/collapsed section preference, and
  display-only **Plan only** / **Plan + Due Date** preference.
- The live editable-plan path adds a separate
  internal work day. A saved `plan_date` is keyed by the sub-issue's stable id in the service-role
  `workload_plan` sidecar and overrides the automatic day. Dragging an individual issue or using the
  drag handle updates only that internal date. **Use automatic plan** appears for every manually
  planned sub-issue in its popover; it clears that override and reveals the deterministic automatic
  day. The branded date control follows the current team authority: Linear-owned issues keep the
  isolated `workload-linear` writer, while SyncView-owned issues use the guarded
  `production-write` `surface=workload` due operation with the native deliverable ID and
  `updated_at` CAS cursor. Changing that deadline rederives only an automatic work day, while an
  explicit manual pin stays unchanged. Creative sees the same value in a disabled control.
- Calendar chips and expanded issue rows use quiet sparkle/pin icons for automatic/manual placement,
  plus a sparkle-with-back-arrow for an automatic card the capacity pass moved earlier;
  mixed groups show icon counts instead of text badges. Deadline proximity is a compact color dot,
  remains visible without opening a popover, and measures the buffer from that issue's displayed
  plan day to its due day:
  the plan day or later is red, one to two days is orange, and three or more days is green. Each
  expanded sub-issue owns its exact tone. A collapsed client group inherits a tone only when every
  represented item has a deadline in the same band; that single dot leads the client name and no
  proximity-colored edge is repeated on the chip. Mixed or missing deadlines show no group-level
  marker. All three tones use Workload-local, matched, vivid eight-pixel circles so their
  red/orange/green meaning stays stable and distinct in either theme, independent of the selectable
  app status-palette preference. Expanded due/buffer copy is plain text with the same dot rather than a
  bordered pill or colored row edge. Opening a client group reveals its sub-issues on a quiet
  threaded branch; the thread is decorative and does not change click, focus, or drag behavior.
  Native Linear Priority is not shown or used by Workload. Exact `2× Workload` / `3× Workload`
  labels appear as compact badges on the affected videos. A collapsed group shows one stacked
  some/all extra-work icon instead of repeated weight counts; its branded tooltip carries the exact
  `2×` / `3×` composition and capacity meaning.
- The persistent **Plan only** / **Plan + Due Date** segmented control sits beside the client
  filter and defaults to **Plan only**. Due-date mode is Week-only: enabling **Plan + Due Date**
  switches to Week and disables Month until **Plan only** is restored. Week is always the
  Monday-anchored five-column Monday-Friday range. Manual plan days and deadlines on Saturday or
  Sunday are never moved or hidden from truth: a compact weekend notice beside the calendar opens a
  tray with the affected items and dates. A compact, team-accented editor rail stays at the left of
  each subtle editor swimlane while its five daily capacity totals and relationship rows remain
  aligned to the calendar. Today is marked in the weekday header and by a faint column wash, with no
  large selection outline and no wash behind the editor rail. Each editor/client plan group stays in
  one aligned row, with a continuous visible connector line ending in the gap immediately before
  its outlined due-date endpoint instead of disappearing beneath that card. Different
  deadlines split into separate endpoints; work due on its planned day stays on the solid plan chip
  with a same-day **Due here** marker and the same proximity dot rather than a duplicate. Due
  endpoints are display-only references and never add to capacity.
- Shared issue popovers link to **Open Linear**, keep deadline proximity beside the sub-issue title,
  and place the authority-routed branded due-date picker plus optional automatic-plan reset on one compact
  row. Tweaks popovers retain their existing
  comment and Frame reminder layout.
- Workload no longer renders or calls the former `content-ready` client-email action. Its button,
  modal, webhook constant, and browser sender are absent, so Workload cannot be used to trigger
  repeated client revision emails.
- Dragging a collapsed client chip moves that exact date/editor/client group optimistically, then
  sends single-issue writes through the existing `workload-plan` contract, six at a time; leaving the
  page sends the ones still waiting (2026-12-26, one after the other lost them). Successful
  items stay moved; each failed item returns to its prior day, with one aggregate result notice.
  Dropping onto an existing matching editor/client group derives one merged chip. Expanded
  single-issue drag remains independent. Admin/SMM users start either drag only from the dedicated
  six-dot handle; the rest of each chip or issue row remains clickable and is not draggable.
- The staff-authenticated `workload-plan` Edge Function is the only browser projection and writer
  for the sidecar. Candidate source separates that access: Admin/SMM/Creative may list the same
  global saved-plan snapshot, while Admin/SMM remain the only roles allowed to set or clear a plan
  date. Creative therefore receives the same calendar placement and automatic/manual indicators
  after the exact function source is manually deployed. Its due-date control remains visibly
  read-only, drag handles are absent, and both servers still reject Creative mutations. Automatic
  placement uses the shared America/Guatemala policy day so the due-minus-one-working-day floor
  cannot vary with each viewer's browser time zone. A write is accepted
  only when
  the response reports exactly one row actually written; a short count reverts the optimistic move
  and notifies the user. A non-writable issue is rejected with `409 issue_not_writable` before any
  sidecar write and follows the same browser revert/notify path. A plan-list failure retains
  last-good data when available, otherwise shows
  an explicit due-date-only degraded state with editing disabled rather than silently treating
  overrides as absent. Authentication or authorization denial instead purges the private projection
  immediately. Reads and writes are bounded, and only the newest overlapping refresh may publish
  plan state.
- Candidate `workload-linear` uses the shared browser-write authenticator and the existing
  `LINEAR_MIRROR_API_KEY`; it has no n8n, frozen-writer, runtime-flag, schema, or `workload-plan`
  fallback. Metadata requests contain at most 100 unique active sub-issue ids and use bounded
  20-alias Linear batches. Missing aliases, GraphQL errors, truncated/malformed label connections,
  or omitted deadline fields cannot claim a complete metadata result. Due writes validate the exact
  active issue/client and validated Video/Graphics team, then re-read that team's exact current
  `prod_authority` immediately before Linear mutation. A stale browser route therefore fails with
  `409 team_is_syncview_authoritative` after a flip instead of writing the former owner. Permitted
  writes require an exact issue/date acknowledgement and then make a 2.5-second best-effort mirror
  update. A pre-commit failure reverts and notifies; once Linear has confirmed the commit, a
  zero-row/timed-out mirror update stays successful with
  `mirror_pending=true`, keeps the new date in the browser, and warns that Workload is catching up.
- F201's metadata adapter leaves that Linear boundary intact only for Linear-authoritative issue
  IDs. SyncView-authoritative IDs use the native due/label relation directly; an exact `2× Workload`
  or `3× Workload` label written through Production therefore reaches Video capacity math without
  waiting for outbound Linear reflection. Graphics may display the same labels but remains 15
  unweighted items. Slice 3 candidate source also routes native due edits through
  `production-write` with CAS, advances only the independent native cursor, and applies an exact
  gateway receipt to the in-memory Production and Workload projections. Linear-owned due edits
  remain on `workload-linear`; the inactive fast bridge is not part of either decision.
- **Deployment boundary:** effective live table/grant readback matches the locked 2026-07-19
  sidecar contract, and `workload-plan` v2 remains a deliberate-manual deployment. This candidate
  retains the deliberate-manual `workload-linear` function/browser caller alongside F201's
  CHECK-superset migration plus label gateway/mirror/native-consumer source. It changes
  no table/column data shape, table grant, runtime flag, n8n workflow, frozen writer, or real data.
  Slice 3 adds only the closed Workload/due gateway surface and browser/date source; it needs no
  migration.
  The `workload-linear` function remains not live until its own exact-SHA manual
  deployment/readback/TEST drill; F201's CHECK migration was applied to production 2026-07-24 and
  `production-write` was deployed from `1738ad3` (run `30129490033`) the same day.
  A Pages-only revert removes the caller and restores the prior Workload display without changing
  saved plan data or Linear. If the function was deployed, retiring it is a separate captured
  operation. F201's remaining owner-approved gate is the real service-only TEST labels
  drill. F147 keeps the exact plan-sidecar revoke-correction artifact provenance open, and
  #884's server-atomic batch contract remains open.

## Linear sync surface

**Corrected 2026-09-21:** The external Linear dependency described below is retired. Workload and Production/Sync use native data and native write paths after the 2026-09-20 cutoff; legacy names and read-only guard branches may remain in source.

- Every consistency surface (status/assignee/due/name/comments), outboxes, flags:
  `docs/audits/2026-07-05-logic-sync.md`; current sync reality: `docs/truth/LINEAR.md`.
- The password-bypassed `?intake=1` page and both live intake webhooks likewise carry no caller
  identity (F91). Containment/authentication is a current gate, not deferred B5 cleanup.

### The Linear link slot is SEALED on a SyncView-authoritative component (2026-08-25)

A card's `linear_issue_id` / `graphic_linear_issue_id` slot can no longer be SET by hand once that
component's team is SyncView-authoritative. The rule is keyed on authority, never on a team name:

- `_writeUiLinkSlotSealed(component)` — synchronous, from `_writeUiAuthoritySnapshot()`. Render-side
  only, and **fails OPEN** while authority is unknown, so a slow first paint never hides a control
  that works.
- `_writeUiLinkSlotSealedLive(component)` — the deciding gate, on a live `prod_authority` read.
  **Fails CLOSED**, returning `{sealed: true, reason: 'authority_unavailable'}` when the flag cannot
  be read — the same posture `_writeUiGatewayPost` takes.

**Why it exists.** While a team is Linear-authoritative `_writeUiGatewayPost` takes the legacy-parity
lane and the URL *is* the write target, so pasting one connects the card. After that team flips to
SyncView the write needs `intent.nativeId` (the card's `*_deliverable_id`), the paste still writes
only the URL column, and `makePayload` throws `native_link_required` on every later status change.
Measured after the 2026-08-16 graphics flip: 352 graphic `link_set` events, 3 real cards left
half-linked — one of them pasted by the SMM who reported the failure the next morning.

**What is sealed, and what deliberately is not:**

| action | sealed component | Linear-authoritative component |
|---|---|---|
| paste / change a link | refused, with a notice | allowed |
| **clear** an existing link | **allowed** | allowed |
| open the linked issue | allowed | allowed |
| bulk "match cards to sub-issues" | retired 2026-09-23 (B2): the flow and its dialog were removed with Import from Linear | retired |
| "Move it here" conflict resolution | refused | allowed |

Clearing is exempt because it is the **repair** for every half-linked card the old behaviour
produced; sealing it would trap exactly the rows the seal exists to stop creating. A sealed slot that
already holds a link therefore renders the open-anchor **plus a remove (✕) button**
(`_calLinearClear` / `_sxrLinearClear`), which routes an empty value through the ordinary
`_calLinearCommit` / `_sxrLinearCommit` so there is still only one writer for the field. An empty
sealed slot renders nothing at all — under SyncView authority an unlinked Linear slot is the correct
state, not a missing chore, and `_calProdSlotHtml` already links to where the work lives.

Gated on both surfaces and at every writer, not just the button that usually calls it: the
single-card commit, the move path, and the sample-review twin. (The bulk writer `_calBulkLinkApply` was removed on 2026-09-23 along with Import from Linear, B2.) The
deliverable→card direction (`_calAdoptDeliverableLinks` / `_sxrAdoptDeliverableLinks`) is untouched —
it fills an empty slot FROM the deliverable, which is the safe direction and the one that replaces
the paste.

Executed by `test/write-ui-link-slot-seal.js` against the shipped functions; the live-fleet count is
reported by `scripts/calendar-native-link-gap-check.js`.

## Linear mirror tab (internal `production`; `#production`; `?prod=1`)

**Corrected 2026-09-21:** The external Linear dependency described below is retired. Workload and Production/Sync use native data and native write paths after the 2026-09-20 cutoff; legacy names and read-only guard branches may remain in source.

- Visible top-nav label is **SyncLinear** (renamed from **Linear** 2026-08-21); the internal module/key remains `production`. #812's
  status/comment/due/assignee controls are deployed through `production-write`. F201 candidate source
  adds a lazy protected real Linear label catalog, selected color chips, searchable checkbox picker,
  description tooltips, and an Admin/SMM guarded full-selected-set label operation with CAS and
  idempotency. Real-team writes remain authority-gated; the pre-flip TEST drill remains service-only.
  Only that service-authenticated TEST drill may bootstrap an older TEST row's missing native
  selection from the same complete Linear snapshot; normal SyncView rows remain strictly native.
  F202 candidate source adds exact-Markdown description source/preview editing for root and child
  deliverables through the same gateway, with CAS/idempotency, audit/outbox mirror intent,
  authoritative refresh, read-failure recovery, and dirty-draft conflict preservation. Both slices
  are now live-applied and deployed: the F201/F202 migrations were applied 2026-07-24 and
  `production-write` was deployed from `1738ad3` (run `30129490033`); their real service-only TEST
  drills are still owed.
- Slice 3 candidate source makes every Production due choice/cell carry canonical `YYYY-MM-DD`,
  seeds month and selection from `dueRaw`, and gives mouse, keyboard, typed, and multi-select paths
  the same converter. Current day, relative input, highlighting, full-date display, and overdue
  math all use the already-ratified America/Guatemala policy day on demand. Workload also binds the
  shared calendar's Today action, highlight, and initial month to that on-demand policy day. A timer
  targets the next policy midnight, and focus/visibility/pageshow return rechecks it. This source
  and the closed `production-write` Workload-due surface are deployed as of the 2026-07-24
  `1738ad3` release (run `30129490033`).
- F203 candidate source adds Admin/SMM parent and sub-issue creation through `production-write`.
  The form uses active roster clients, the selected Video/Graphics team, exact Markdown, native
  full-year dates, active same-team assignees, and the complete real label catalog. Deterministic
  native/Linear IDs plus an exact session draft and durable redacted-audit/private-outbox receipt
  recover an ambiguous response without duplicating work. Root creation commits one structural
  batch and one deliverable; child creation validates a current top-level same-client/team/project
  parent, reuses its batch, and waits on its create intent when needed. The closed request schema
  accepts no Calendar/Samples/card/link field, and created rows are manual `kind=other` work with
  `card_id=null`. The additive service-only RPCs were applied 2026-07-24 and the gateway deployed
  from `1738ad3`; the real TEST creation drill is still owed.
- A protected-write 401 becomes toast copy only: Production does not clear/reverify the staff session,
  open sign-in, preserve/replay the action after fresh authorization, or otherwise recover (F10).
- F94: manual assignment was not eligibility-safe: the picker and server accepted any active
  same-team roster row and did not preflight compatible creative role plus usable Linear mapping
  before the native commit. Slice 5 candidate source closes it with one server-authoritative
  eligible-assignee projection (`assigneeEligibility` / `eligibleAssigneeProjection` in
  `supabase/functions/production-write/policy.mjs`) enforced at commit by `assertEligibleAssignee` for both the manual
  and create lanes, consumed by the picker through the new protected `assignee_options` action, and
  requiring active native member + exact per-team creative role (`video`=`editor`,
  `graphics`=`designer`) + a Linear mapping the provider confirms active. A missing or malformed
  `production_assignee_eligibility` flag stays strictest; only the exact
  `{"provider_mapping_required": false}` value drops the provider requirement at retirement. A
  read-only aggregate audit of 863 live non-terminal assignments found 777 already eligible, 79
  pointing at inactive members and 7 cross-team, and zero unmapped — the strict role default
  excludes nobody who is currently eligible, because every admin/SMM roster row carries no team.
  Candidate source only; not merged and dark behind team authority.
- F95: operational data loaded at mount and on focus/visibility/pageshow return; the repeating timer
  refreshed only authority, so a continuously foreground Production tab could remain stale
  indefinitely with no last-success age, degraded state, or Refresh control. Slice 5 candidate
  source adds a bounded foreground loop that reads a `updated_at` delta rather than re-pulling,
  refreshes the open comment thread on the same tick, invalidates scoped reads only for rows that
  actually changed (open drafts are preserved and marked stale), backs off exponentially on
  failure, runs a slower full reconcile so hard deletions converge, and exposes a live-region
  last-success age plus a keyboard/touch-reachable Refresh.
- The Production read path is the reason F95 needed a fix first, not just a timer. A 2026-07-25
  read-only anon timing probe (`qa/probes/prod_read_path_timing.js`) measured
  `production_deliverables_browser_v1` at ~1.2-1.5 s upstream per 1000-row page over 4,612 rows.
  The cost is neither the sort (two columns under the same `ORDER BY`: 24 ms) nor the Workload
  label lateral (pruned when unselected) — it is the 24 separate `linear_raw` extractions in the
  view, one detoast each: 0/1/24 raw columns under the same order cost 16/224/1216 ms. Because
  `ORDER BY` forces every page to project the whole relation, an offset walk of the projection costs
  ~5.9-6.0 s of upstream time, and the shipped browser issued four of those pages concurrently.
  Under that burst each page inflates to 2.1-2.5 s (three observed bursts, 0/12 failures in this
  window; the reported 15/15 `57014`/HTTP 500 reproduction is a threshold effect at higher baseline
  load, not contradicted here). Slice 5 candidate source replaces offset paging with a sequential
  primary-key keyset walk (measured 5.94 s -> 3.40 s of upstream time, no concurrent burst), and a
  source-only migration (`migrations/2026-07-25-slice5-production-read-path.sql`) rebuilds the view
  so each row detoasts once (offline PostgreSQL 16, 4,626 rows: 951.8 ms -> 312.5 ms per page,
  3.0x, output proven byte-identical in both directions of `EXCEPT ALL` including 14 adversarial
  `linear_raw` shapes). A composite index on `deliverables(team, status, due_date)` was measured and
  rejected: the planner keeps the sequential scan and the page still costs ~1.28 s.
- F96: at touch-mobile widths the sidebar is hidden, taking My issues and the visible palette
  trigger with it. The mobile top bar has no personal/team queue switch; `?view=my` works only when
  supplied directly or reached through a hardware-keyboard shortcut.
- Boot does a lightweight parallel select of `clients`/`team_members`/`batches`/`deliverables`.
  F145's hierarchy projection reads only `linear_issue_uuid` plus
  `linear_raw.issue.parent.id`: `_prodAdapter()` resolves the real Linear parent globally across
  creation batches/teams/clients. It never elects a parent from batch membership or title; an
  unavailable, ambiguous, self, cyclic, or archived target leaves the row visible as a root.
  Native events are written. Issue detail invokes the event loader for the Properties status-history
  hover, but the loader collapses failure to an empty array and the Activity renderer still has no
  render caller; detail shows Comments only (F138).
- Creative policy was same-team-wide and checked next status without current status or assignee, so
  it could regress reviewer/terminal work or mutate peer work after a flip (F37/F136). Slice 5
  (live: browser merged via #944; gateway v26 was deployed 2026-07-26 via run `30226070558`, and
  the current F27 closure is `production-write` v27 per the 2026-08-02 provider readback; the §3
  TEST drills remain owed) replaces that flat allowlist with one server-owned role × current × next × team ×
  assignee state machine (`CREATIVE_STATUS_TRANSITIONS` in `supabase/functions/production-write/policy.mjs`, mirrored
  byte-for-byte by `PROD_CREATIVE_STATUS_TRANSITIONS` in `index.html` and drift-guarded by
  `test/production-assignment-transition-policy.js`). It is a strict subset of what shipped: the
  work loop plus the SMM handoff, nothing out of `smm_approval`/`kasper_approval`/`client_approval`/
  `approved`/`scheduled`/`posted`/`canceled`/`duplicate`, no creative cancel or duplicate, and
  `status`/`attachment` bound to the row's current assignee while `comment` stays same-team-wide.
  An omitted current-state context denies rather than defaulting open. "My issues" and "Assigned to
  me" now resolve from the member id staff sign-in verified — the shipped name heuristic
  (a specially named assignee if present, else the first active assignee) is gone, and a
  signed-out, off-roster or deactivated session gets an explicit no-personal-queue state instead of
  someone else's work. Live since the 2026-07-26 window; drills owed.
- Video delivery/source data is collapsed from four typed fields to one priority winner labelled
  “Delivered file”; filming plan/raw footage can be hidden or mislabeled (F137).
- The 2026-07-23 full-day audit remains immutable findings evidence. F200's owner-approved roster/data
  correction applied on 2026-07-24. F39/F42/F43 and F201/F202/F203 advanced the same day: their five
  migrations were applied to production ~22:00Z, the staff-sensitive functions deployed from
  `1738ad3` (run `30129490033`), and the F42 linked-cohort import executed 2026-07-25 (615 applied /
  6,032 deferred / 35 link defects). Their remaining open gates are the real TEST drills and the
  unlinked-cohort import. F203 creation
  performs no implicit Calendar/Samples create, choose, or link action;
  explicit linkage remains later work under F112.
- F200 is distinct from F145: the native parent link remains the hierarchy owner, while candidate
  attribution now derives client identity only from active-roster project IDs or an owner-approved
  explicit roster/internal/TEST classification. B1 never inserts Linear-derived clients. Production
  renders `needs_attribution`, provisional unanimous-child family, and conflict states visibly
  instead of trusting a stale `client_slug`; inbound and scheduled reconciliation invalidate or
  compare project/client/hierarchy plus mapping revision. The live F200 private-manifest operation
  applied 87 attribution-only CAS patches after exact preflight/readback; two projectless TEST parents
  remain visible repair work, pending an owner decision.
- F204 owns the unresolved saved/shared-view and manual-board-order scope. F205 is a current
  wrong-data bug: board cards read client status/lead/target from `CLIENTS`, while project detail and
  its pickers read the slimmer `PROJECTS` object and can substitute In Progress/No lead/No target.
  F187/F154 additionally own stale Production scope on Back/Forward and invalid detail URLs after a
  refresh proves the entity absent.
- Current Production contracts are `docs/syncview-design/WIRED-PARITY.md`, `ADAPTER.md`, and the
  wired suites; `SyncView.html`/tokens are frozen visual evidence, while the old handoff/loop files
  are non-operative tombstones under F56/F64. UI changes must pass `npm run test:prod-polish`.
  Deep-links: `?prod=1`, `team`, `view`, `client`, `d` params.
- The Production polish visual lanes remain sensitive under F122, but public distribution is
  contained: the workflow was re-enabled after #836, retained named bundles remain deleted, and
  current source uploads no screenshots/review packets or Argos payloads while keeping detailed
  output runner-local. The first post-merge run proved no public visual/Argos delivery;
  fictional interception and exact-archive privacy tests remain the longer-term gate.
- Foundation audit evidence: `docs/audits/2026-07-09-production-foundation-audit.md`.

## Deep-audit findings ledger (Phase 2, 2026-07-11 →)

Living section — findings land here with status tags: `[open]`, `[fixed <commit>]`,
`[wontfix <reason>]`.

### F1 `[open]` — defined-but-unreferenced functions (dead-code candidates)

**Corrected 2026-09-23.** The heading used to say "35". Re-running the same name-occurrence scan
over the 34 names still listed below shows **30 are still unreferenced and 4 have since gained a
real caller**: `_prodById`, `_sxrSetAllSettable`, `wlAddDays` and `wlWeekMondayISO`. They are left
in the table because the table is the audit record, but they are NOT deletion candidates any more —
which is exactly why the instruction to re-verify each name at removal time sits below. The full
scan was NOT re-derived from scratch this pass, so **this is not a current count of dead code in
the file**; names that became dead since 2026-07-11 are not here.

Found 2026-07-11 by an automated scan (`function foo(` / `const foo = (…)=>` definitions whose
name appears exactly once in `index.html`, cross-checked against `onclick=""` strings and
`scripts/`+`supabase/` for `grabFunc` extraction). `appUpdateNudge` was a 36th hit but is
referenced by `test/app-update-nudge.js`, so it is NOT dead and is excluded.

**Do not bulk-delete.** Several are likely staged-but-unwired feature work, not cruft — triage
per group before removing anything. Verify each is still unreferenced at removal time (this is a
fast-moving file). The confirmed-dead example this list used to cite, `_sxrReassertLinearStatus`,
was deleted 2026-09-21 and is no longer a candidate. Note for later deletions: a truth doc writes a
symbol with `()` only while it still exists, because `test/truth-sync.js` reads that form as a claim
that the code contains it (OPEN_REPAIRS 228).

| Group | Candidates |
|---|---|
| Calendar | `_calClientPossessive` `_calCommentTotal` `_calLinkLabel` `_calOnTextareaInput` `_calOnUrlInput` `_calOpenUrlField` `_calStatusChip` `_calZoomHintHtml` |
| Linear mirror (internal `production`; `?prod=1`) — **check active prod sprint before touching** | `_prodById` `_prodClientEmoji` `_prodOpenBatch` `_prodSetFocusCard` `_prodSetTeam` |
| Samples/SXR | `_sxrSetAllSettable` (`_sxrReassertLinearStatus` deleted 2026-09-21; `_sxrReorderUrlForClient` deleted 2026-09-29, n8n exit PR 4) |
| Onboarding | `_obAddCreatorRow` `_obToggle` `_obvToggle` |
| Market-research tab (looks unwired) | `_mrHookBadge` `renderMRTab_landscape` `renderMRTab_topics` |
| Client credentials | `_ccKnownClientOptions` `_ccOpenBulkImport` |
| SMM | `_smApprovalSummary` `setSmMode` |
| Workload | `wlAddDays` `wlWeekMondayISO` |
| Misc | `_filmsParseSheet` `_kasperIsReviewMounted` `_tplViewLink` `generateBrief` `mBlockDiff` `setGainMode` |

Repro: a name-occurrence scan (count `\bNAME\b` matches in `index.html`; flag names appearing
once). Next audit chunks: duplicate literals,
`console.log` left in prod paths, inconsistent status-string handling, and large inline handlers.
