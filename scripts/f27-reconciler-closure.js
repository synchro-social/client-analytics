'use strict';

/*
 * Capture and verify the exact apply-capable Track-B reconciler closure used by
 * the F27 rollback manifest.
 *
 * Capture is repository-read-only and writes one deterministic sealed bundle
 * to an explicit private path outside every Git worktree:
 *
 *   node scripts/f27-reconciler-closure.js capture \
 *     --release-sha=<exact current origin/main SHA> \
 *     --bundle=<absolute new private bundle>
 *
 * verify-disabled is repository/GitHub-read-only. It never disables, enables,
 * cancels, reruns, or dispatches a workflow. The separately authorized
 * operator must first disable the workflow through the reviewed runbook:
 *
 *   node scripts/f27-reconciler-closure.js verify-disabled \
 *     --release-sha=<same exact SHA> \
 *     --bundle=<absolute private bundle> \
 *     --expected-bundle-sha256=<capture receipt> \
 *     --expected-bundle-byte-length=<capture receipt> \
 *     --expected-closure-sha256=<capture receipt>
 *
 * Both success and failure print exactly one bounded, public-safe JSON object.
 * Source bytes, paths outside the public repository, GitHub run identifiers,
 * credentials, and provider responses are never printed.
 */

const crypto = require('crypto');
const fs = require('fs');
const moduleApi = require('module');
const path = require('path');
const { spawnSync } = require('child_process');

const WORKFLOW_PATH = '.github/workflows/linear-deliverables-reconcile.yml';
const WORKFLOW_API_ID = 'linear-deliverables-reconcile.yml';
const GITHUB_REPOSITORY = 'sidney-afk/client-analytics';
const ROLLBACK_ACTION = 'keep_apply_disabled';
const BUNDLE_SCHEMA = 'syncview-f27-reconciler-closure-v1';
const MAGIC = Buffer.from('SYNCVIEW_F27_RECONCILER_CLOSURE_V1\n', 'ascii');
const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;
const MAX_WORKFLOW_RUN_INVENTORY = 100000;
const NONTERMINAL_STATUSES = Object.freeze([
  'queued',
  'in_progress',
  'waiting',
  'pending',
  'requested',
]);
const EXPECTED_WORKFLOW_ENTRYPOINTS = Object.freeze([
  'scripts/linear-deliverables-reconcile.js',
  'scripts/linear-reconcile-inbound-pager.js',
  // Added 2026-08-04. The reconcile workflow now also records this lane's
  // heartbeat and runs the dead-man's-switch check, so the workflow genuinely
  // runs a third entrypoint and the pinned inventory has to say so. It is
  // read/alert only: it never reconciles, never applies, and never touches a
  // runtime flag or authority value. Suppressing this drift by hosting the
  // heartbeat somewhere else would leave the reconciler lane unable to report
  // its own liveness, which is the failure this whole change exists to close.
  'scripts/monitoring-watchdog.js',
]);
const EXPECTED_CLOSURE_PATHS = Object.freeze([
  WORKFLOW_PATH,
  'package.json',
  'scripts/b3-linkage-backfill.js',
  'scripts/f200-attribution-plan.js',
  'scripts/f200-attribution.js',
  'scripts/linear-deliverables-reconcile-lib.js',
  'scripts/linear-deliverables-reconcile.js',
  'scripts/linear-reconcile-inbound-pager.js',
  // Entered the closure 2026-08-04: the pager now delivers through the shared
  // alert-relay client instead of its own `postSlack`. Reviewed as part of
  // that change — it performs no filesystem, process or child-process work,
  // reads only alert-relay environment variables, and its only side effect is
  // the outbound page it was always making inline.
  'scripts/monitoring-alert-relay.js',
  // Entered the closure 2026-08-04 with the heartbeat / dead-man's-switch
  // steps. Reads `deliverable_events` and writes only `_system` heartbeat and
  // latch rows; it holds no reconcile, apply, flag or authority path.
  'scripts/monitoring-watchdog.js',
  'scripts/prod-authority-guard.js',
  // Entered the closure 2026-10-09 (OPEN_REPAIRS 388). The watchdog's lane
  // table, decision and check pass, and the relay's payload contract and POST,
  // MOVED out of the two scripts above into these shared modules so the
  // database-timer Edge Function runs the same code. They are the same
  // read/alert-only logic as before: no filesystem, process or child-process
  // work, no environment reads, no reconcile, apply, flag or authority path.
  // The scripts load them with a literal relative require().
  'supabase/functions/_shared/monitoring-alert-relay-core.mjs',
  'supabase/functions/_shared/monitoring-watchdog-core.mjs',
].sort());
const REVIEWED_BLOB_SHA256 = Object.freeze({
  // Re-pinned 2026-09-21 for the index.html modularization Step 0: ONE blob,
  // `package.json`, gained two npm aliases (`build:index`, `check:index`) and
  // nothing else. Closure membership UNCHANGED: no file entered or left, no
  // new dependency, no new entrypoint, no reconcile/apply/flag/authority path
  // touched. Hash comes from `git show HEAD:package.json | sha256sum` on the
  // commit that made the change, never typed by hand. (Previous pin:
  // 3f0e7d8d...)
  //
  // Re-pinned 2026-09-20 for the Linear cutoff's STEP 6, exactly the double drift
  // the `NOTE for whoever retires reconciler_pager` below predicted. Two blobs
  // moved and nothing else: WORKFLOW_PATH lost its `cron:` block (commented out,
  // workflow_dispatch kept), and `scripts/monitoring-watchdog.js` retired the
  // `reconciler_pager`, `b1_incremental_refresh` and `production_shadow_audit`
  // lanes. Closure membership UNCHANGED: no file entered or left, no new
  // dependency, no new entrypoint, no reconcile/apply/flag/authority path
  // touched. Both hashes come from `git show HEAD:<path> | sha256sum` on the
  // commit that made the change, never typed by hand. (Previous pins:
  // f68282ca... for the workflow, 81861068... for the watchdog.)
  //
  // Re-pinned again 2026-09-20, same lane, ONE blob: the owner's decision to retire
  // `production_write_drill` as well moved `scripts/monitoring-watchdog.js` a
  // second time. WORKFLOW_PATH did not move again, so its pin is unchanged, and
  // production-write-drill.yml is not a closure file. Membership UNCHANGED.
  // (Previous pin: 590e88a7...)
  // Re-pinned 2026-08-04 with the monitoring-readiness change: the workflow
  // gained the heartbeat/dead-man steps and the n8n key for delivery receipts;
  // the pager moved to the shared relay client. Both blobs are re-reviewed.
  //
  // Re-pinned again 2026-08-05 for the attribution claim/provenance split. The
  // membership of the closure is UNCHANGED -- no file entered or left, no new
  // dependency, no new entrypoint. Three existing blobs moved:
  //   linear-deliverables-reconcile-lib.js  the comparison itself
  //   linear-deliverables-reconcile.js      the staleness banner + counters
  //   linear-reconcile-inbound-pager.js     the counter as context, not a class
  //
  // Re-pinned 2026-09-03, THIRD round on the same defect. The deleted-issue
  // tolerance had been measured against a shape the wire does not produce:
  // `issue(id:)` is non-nullable, so one unresolvable id nulls the whole query
  // root and the chunk arrives as `{data: null, errors: [...]}`. The transport
  // no longer requires `data`, and the loader re-asks for the surviving ids
  // without the dead alias -- tolerating alone would have read 1 of 35 and
  // called the gap divergence. One blob moved:
  //   linear-deliverables-reconcile.js
  // OPEN_REPAIRS 128.
  // Verify with, for each path:
  //   git show HEAD:<path> | sha256sum
  '.github/workflows/linear-deliverables-reconcile.yml':
    'c906a47ca54a4e35092ddc7886402da0a78804b8e2bbaf0ffcf6414bc3ba23f8',
  'package.json':
    '2ecb2fb69d4ec39a64a7051cd19c0b706de465e946d80a5ad942e2854109ca84',
  // Re-pinned 2026-08-17: the linkage backfill's authority guard was split so
  // that filling a card's NULL deliverable slot is allowed under SyncView
  // authority (it only resolves a link the card already carries) while archive
  // promotion still requires Linear, and the strict precondition is scoped to the
  // slots the run writes instead of every slot in the system. Blob re-reviewed;
  // closure membership
  // unchanged. (Previous pin: 377b7d9c...)
  'scripts/b3-linkage-backfill.js':
    'ed4df320272307417be4705530f3773794114e45113a5b5729a41abd04cda67d',
  'scripts/f200-attribution-plan.js':
    'e7fa796b0ae9c8826740b9460b7d99c26f330146c26725c386e418d526e8717d',
  // Re-pinned 2026-08-24 for the mixed-family ruling. The resolver now shares
  // the predicate `linear-inbound` (2026-08-23) and the browser (2026-08-24)
  // already used: a row that settled its own client from its OWN project, or
  // from an explicit classification, neither catches a relative's conflict nor
  // conflicts with one. A child with no project of its own is unchanged — it
  // still reads its client from the family and still conflicts. Closure
  // membership UNCHANGED: no file entered or left, no new dependency, no new
  // entrypoint, and the blob adds no I/O, process, or network path — it is a
  // pure classification change inside the existing fixpoint.
  // Reviewed effect on THIS lane: the reconciler stops proposing that 27 live
  // rows move to the unresolved sentinel slug, which was the drift the daily
  // shadow audit had been reporting. (Previous pin: b4854caa...)
  //
  // Re-pinned 2026-08-27: former clients attribute (owner ruling — "attribute
  // former clients too, that way we have a clean database"). buildProjectIndex
  // now includes INACTIVE roster mappings under strict precedence: active
  // beats inactive for the same project, two active owners still throw, two
  // former owners map a project to nobody while a live claimant can take it,
  // storage sentinels are excluded by name, and explicit classifications
  // still require a LIVE owner. Closure membership UNCHANGED: no file entered
  // or left, no new dependency, no new entrypoint, no new I/O, process, or
  // network path — a pure graph-construction change.
  // Reviewed effect on THIS lane: recomputation resolves ~84 formerly-stuck
  // former/test-client rows whose stored stamps still say needs_attribution,
  // so the first run reports that many attribution_claim_mismatch INBOUND
  // diffs (pre-registered in PRE_FLIP_HEALTH_CHECK.md; non-gating) until an
  // owner-reviewed apply heals the stamps. (Previous pin: d1f98d9b...)
  'scripts/f200-attribution.js':
    '6b1b65d394a0276387740c462074c7900956c39c374f9efa1d8c0930dbee2035',
  'scripts/linear-deliverables-reconcile-lib.js':
    '82217dc7ff03775493e7ac1a187c58a19a6c81ebc63e402272ffac9404359cb6',
  // Re-pinned 2026-09-03 for the deleted-issue tolerance (OPEN_REPAIRS 119), and
  // AGAIN the same day for the two review findings on it. Membership UNCHANGED
  // throughout -- no file entered or left the closure.
  //
  // What is in this blob and was reviewed: an `isEntityNotFoundError` predicate
  // that requires a TOP-LEVEL alias path and a missing ISSUE specifically (a
  // nested miss nulls the whole alias, and tolerating it would mark a LIVE issue
  // deleted); an opt-in `tolerateNotFound` branch in `linear()` taken by exactly
  // one call site, which still throws unless every error passes that predicate;
  // and the orphan handling -- rows naming a deleted issue leave the plan before
  // `attributionFamilyComplete` is computed, so a deletion can no longer disable
  // child-family inference globally and inflate `outbound_diff_count`, the
  // counter the health check pages on.
  //
  // Still untouched, and deliberately: every reconcile, apply, flag and
  // authority path, and the F200 apply preflight's cohort guard. The relaxation
  // is in the READ only.
  //
  // Re-pinned 2026-09-03 for the second half of that same relaxation, which
  // review on PR #1242 was right to challenge. The rows whose Linear issue was
  // deleted now STAY in the plan and only their ids leave the completeness
  // computation; dropping the rows themselves bypassed the `!issue` branch of
  // classifyOutboundDeliverable, so `outbound_issue_missing` and its
  // `native_create_context_missing` repair stopped being raised for exactly the
  // rows that need re-creating. Membership of the closure is UNCHANGED and one
  // blob moved.
  //
  // Re-pinned 2026-09-03 (later) because the item-119 tolerance never matched
  // the wire: Linear labels a deleted issue `extensions.type: "invalid input"`,
  // and the gate accepted only `entitynotfound`. Membership unchanged, one
  // blob moved, and the closure is re-derived from `git show HEAD:<path>`.
  'scripts/linear-deliverables-reconcile.js':
    // Re-pinned again the same day: the tolerance is capped (PR #1244 review).
    '7619b30d29522e1766f753b1b674c8ed68688980970077ff1aa39353d3af3c98',
  'scripts/linear-reconcile-inbound-pager.js':
    '3113e68ab9aa63f150818bd86e1c20c3d53b061989c1efa438f146755b121e81',
  // Re-pinned 2026-10-09 (OPEN_REPAIRS 388): its pure half (payload contract,
  // public-safety screen, POST) moved verbatim into
  // supabase/functions/_shared/monitoring-alert-relay-core.mjs, which this file
  // now require()s; delivery confirmation stays here. Closure MEMBERSHIP grew by
  // that one file (listed above). Hash from
  // `git show HEAD:scripts/monitoring-alert-relay.js | sha256sum` on the
  // committed file, never typed by hand. (Previous pin: dd35e38e...)
  'scripts/monitoring-alert-relay.js':
    '3a63808d0c6e3aa9b6c826ec16f22006392e2e69c4376962c5e94b77151ce112',
  // Re-pinned twice on 2026-08-07. First for `production_shadow_audit` joining
  // LANES; then for the "ran and failed" incident -- the watchdog now also pages
  // when a lane's newest FRESH heartbeat carries ok:false, latched separately
  // from staleness so the two cannot suppress each other.
  //
  // Membership of the closure is UNCHANGED across both: no file entered or
  // left, no new dependency, no new entrypoint, exactly one blob moved each
  // time. The watchdog still only READS heartbeat and latch rows and sends
  // pages; it reconciles nothing, applies nothing, and touches no runtime flag
  // or authority value -- exactly as much as before, which is not at all. The
  // only rows it writes remain its own heartbeat and its own latch records.
  //
  // Re-pin in the SAME commit as the change. This suite reads the closure from
  // git HEAD, not the working tree, so a pin fixed afterwards passes locally
  // and fails CI on identical code -- which is exactly how the first of these
  // two re-pins was discovered.
  // Re-pinned again 2026-08-08: the two nightly E2E lanes joined LANES (their
  // own webhook alarm had delivered zero pages across 42 red nights). One blob
  // moved, membership unchanged, and — per the rule two entries up — the pin
  // moves in the SAME commit as the change.
  // Re-pinned 2026-08-23: `assurance_ledger` joined LANES, by owner request, so
  // the assurance ledger going stale pages the same way a dead monitor does.
  // One blob moved and closure membership is UNCHANGED -- no file entered or
  // left, no new dependency, no new entrypoint. The watchdog still only READS
  // heartbeat and latch rows and sends pages; the ledger's own gate lives in
  // scripts/assurance-ledger-freshness.js and this file never reads it.
  // Re-pinned 2026-08-17: the watchdog's heartbeat read moved from one shared
  // row window to one bounded request per lane. The old read bounded by ROWS
  // (LANES.length * 25) while staleness is judged in TIME, so the three
  // ~15-minute lanes filled the window in ~15h and every DAILY lane was
  // reported "never checked in" — which also suppressed the ran-and-FAILED
  // page for two nightly lanes for three consecutive nights. Closure
  // membership is UNCHANGED: no file entered or left, no new dependency.
  // Re-pinned 2026-09-07 for the Linear exit (OPEN_REPAIRS 174). Four of the
  // eight monitored lanes — this one's `reconciler_pager` among them — are
  // hosted by workflows that require LINEAR_API_KEY and would beat `ok:false`
  // forever once the credential dies. Lanes now declare their host workflows
  // and whether they retire with Linear, `--check` reports its watched and
  // retired sets, and a retired lane can no longer write a heartbeat.
  //
  // Reviewed effect on THIS lane: none today. Nothing is retired in this
  // change, so `activeLanes()` returns all eight and every read, page, latch
  // and heartbeat behaves exactly as before; the reconciler's own
  // `--heartbeat=reconciler_pager` and `--check` steps are untouched. The blob
  // adds no filesystem, process, child-process or network path — the new code
  // is two array filters, a string helper, and two extra keys in the JSON the
  // check already printed. Closure membership UNCHANGED: no file entered or
  // left, no new dependency, no new entrypoint.
  //
  // NOTE for whoever retires `reconciler_pager`: the cutoff also unschedules
  // WORKFLOW_PATH itself, which moves the workflow blob and drifts this pin a
  // second time. Both re-pins are this lane's, not a surprise. (Previous pin:
  // 5df8340c...)
  //
  // Re-pinned 2026-09-08 for BOTH changes, because two lanes moved this file and
  // neither side's pin describes the merged content.
  //
  // 1. THIS branch REGISTERED two lanes — `workload_source_freshness` and
  //    `outbox_debt_census` — both Linear-free, both hosted by new scheduled
  //    workflows that exit non-zero and beat under `if: always()`.
  // 2. `main` (PR #1363) moved the `monitoring_watchdog` lane's own
  //    `max_age_minutes` 180 -> 360, because the 15- and 20-minute crons its two
  //    hosts declare are not delivered by GitHub (measured: the combined
  //    heartbeat arrives every 46-274 minutes), so at 180 the switch paged about
  //    ITSELF on five of its last eight runs, every one false.
  //
  // Reviewed effect on THIS lane: none, from either change. Registration adds
  // two entries to the LANES array, read by `--check` exactly as the existing
  // eight are; the threshold change is one integer and one cadence string. The
  // reconciler's own `--heartbeat=reconciler_pager` and `--check` steps are
  // untouched by both. Closure membership UNCHANGED: no file entered or left,
  // no new dependency, no new entrypoint, and no filesystem, process,
  // child-process or network path is added.
  //
  // Stating the THRESHOLD and the DETECTION TIME separately, keeping main's
  // distinction because conflating them is the error that change had to correct
  // twice: the staleness threshold for `monitoring_watchdog` moves 180 -> 360.
  // Detection time is a different number — freshness is evaluated only when a
  // host runs, so detection is the threshold PLUS the observation interval, near
  // 634 minutes against roughly 454 before — an estimate from the worst observed
  // host gap, not a bound, since best-effort scheduling can drop firings for
  // longer than anything measured. No other lane's threshold changes, and no
  // lane's detection path does.
  //
  // Re-pinned 2026-09-09 after the reviewed retirement repair registered one
  // additional dormant-safe census lane. That entry only extends the LANES
  // data consumed by the existing watchdog check; it adds no import, command,
  // network adapter or reconciler entrypoint. Closure membership remains the
  // same eleven files. This pin records those source bytes and does not approve
  // retirement activation, which remains a separate held operation.
  // (Previous pins: c2cc93ab... after the two changes above, 4a884593... this
  // branch, c1a773a3... main, cc2b4324... before both.)
  // Re-reviewed 2026-09-09: add the intake worker/checker and notification
  // worker/checker lane declarations. All four use the existing heartbeat
  // reader/relay, with provisional 360-minute freshness; no new dependency,
  // network adapter, or reconciler mutation path enters this closure.
  //
  // Re-reviewed 2026-09-19: register one lane, `card_calendar_drift`, for the
  // card-vs-calendar drift check (`card-calendar-status-drift.yml`, hourly at
  // :27, 240-minute freshness). Registered WITH its workflow rather than after
  // an audit found the lane dark, which is how `production_shadow_audit` came
  // to be here.
  //
  // Reviewed effect on THIS lane: none. The change is one entry appended to the
  // LANES array and a comment — data consumed by the existing `--check` reader
  // exactly as the other entries are. It adds no import, no command, no network
  // adapter, no filesystem or child-process work, and no reconciler entrypoint
  // or mutation path. Closure MEMBERSHIP is unchanged: no file entered or left,
  // and no new dependency is reachable. The lane is deliberately not
  // `retires_with: 'linear'` — the calendar bridge it watches exists because
  // the Linear round trip stopped carrying native writes, so it outlives the
  // exit rather than dying with it. This pin records those source bytes and
  // approves nothing else. (Previous pin: b193214e...)
  //
  // Re-pinned 2026-09-26: the `workload_source_freshness` lane changed only
  // its `retired` field from null to a dated reason, and its host workflow was
  // unscheduled in the same commit. No import, command, entrypoint or mutation
  // path moved; closure membership is unchanged. Hash from
  // `git show HEAD:scripts/monitoring-watchdog.js | sha256sum` on the retiring
  // commit, never typed by hand. (Previous pin: a94d1cb8...)
  //
  // Re-pinned 2026-09-29: the `outbox_debt_census` and `syncview_retirement_census`
  // lanes changed only their `retired` field from null to a dated reason, with
  // comments, and their two host workflows were deleted in the same commit. No
  // import, command, entrypoint or mutation path moved; closure membership is
  // unchanged. Hash from `git show HEAD:scripts/monitoring-watchdog.js | sha256sum`
  // on the retiring commit, never typed by hand. (Previous pin: a5465ab2...)
  // Re-pinned 2026-10-02: one lane (`alert_digest`, the combined problem
  // message, step 29c) was ADDED to the lane list, with a comment. No import,
  // command, entrypoint or mutation path moved; closure membership is
  // unchanged. Hash from `git show HEAD:scripts/monitoring-watchdog.js | sha256sum`
  // on the committed file, never typed by hand. (Previous pin: 6cebc1b4...)
  // Re-pinned 2026-10-09 (OPEN_REPAIRS 388): the lane table, the decision and
  // the --check pass moved verbatim into
  // supabase/functions/_shared/monitoring-watchdog-core.mjs, which this file now
  // require()s, so the database-timer host runs the same code; this file keeps
  // only the GitHub transport and CLI. Closure MEMBERSHIP grew by that one file
  // (listed above). Still read/alert only. Hash from
  // `git show HEAD:scripts/monitoring-watchdog.js | sha256sum` on the committed
  // file, never typed by hand. (Previous pin: d0290cb9...)
  // Re-pinned 2026-10-11 (OPEN_REPAIRS 407): the GitHub host's io also passes
  // GITHUB_REF_NAME, so each heartbeat records the branch it came from, and the
  // export list gained the confirmed-failure constants, PRODUCTION_REF and
  // productionRuns.
  // Still read/alert only: no import, command, entrypoint, or
  // reconcile/apply/flag/authority path; closure membership unchanged. Hash
  // from `git show HEAD:<path> | sha256sum` on the committed file, never typed
  // by hand. (Previous pin: b2d1c28f...)
  'scripts/monitoring-watchdog.js':
    '18ee22545844fd9b0425e23ba4771e2fa87ccfffa5daadc23d3a59bb887683e3',
  'scripts/prod-authority-guard.js':
    '29c52944d4a88c0c7714c59e9cf1bb1781ad476129150512724a48a99a6cbaf6',
  // Both entered 2026-10-09 (OPEN_REPAIRS 388), see the membership note above.
  // Hashes from `git show HEAD:<path> | sha256sum` on the committed files.
  'supabase/functions/_shared/monitoring-alert-relay-core.mjs':
    'bb849ff825b1445f780167038af50b03617a85da76a14f1f692fcb2897e95edf',
  // Re-pinned 2026-10-10 (OPEN_REPAIRS 403): the --check pass gained the
  // counts-only thumbnail titles census (reads the switch, the title queue and
  // recent empty thumbnails; pages and latches under its own event action; never
  // fails the pass). Still read/alert only: no import, command, entrypoint,
  // environment read, or reconcile/apply/flag/authority path; closure membership
  // unchanged. Hash from `git show HEAD:<path> | sha256sum` on the committed
  // file, never typed by hand. (Previous pin: d6068810...)
  // Re-pinned 2026-10-11 (OPEN_REPAIRS 407): the "ran and failed" page needs a
  // confirmed failure (two production runs in a row); a second per-lane
  // heartbeat read returns the production history; a heartbeat records the
  // host's branch when given. Still read/alert only; closure membership unchanged. Hash from
  // `git show HEAD:<path> | sha256sum` on the committed file, never typed by
  // hand. (Previous pin: 093d4848...)
  // Re-pinned 2026-12-14: lane card_calendar_drift moved to a pg_cron host (hosts [] plus timer_hosts, no
  // workflow); nothing else in the file changed. (Previous pin: cf3663a2...)
  'supabase/functions/_shared/monitoring-watchdog-core.mjs':
    '1ad3f4068a98a78af4e1fff6005deef7007a2092a76b121acdcdae7b74c1d5b9',
});
const HASH_ALGORITHM =
  'sha256(path-byte-length:path\\ncontent-byte-length:raw-git-blob-bytes\\n) over sorted paths';
const SHA_RE = /^[0-9a-f]{40}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const SAFE_REPOSITORY_PATH_RE = /^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
const BUILTINS = new Set(moduleApi.builtinModules.flatMap(name => [
  name,
  name.startsWith('node:') ? name.slice(5) : `node:${name}`,
]));
const DYNAMIC_CODE_BUILTINS = new Set([
  'child_process',
  'module',
  'vm',
  'worker_threads',
  'node:child_process',
  'node:module',
  'node:vm',
  'node:worker_threads',
]);

class ReconcilerClosureError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ReconcilerClosureError';
    this.code = code;
  }
}

function fail(code) {
  throw new ReconcilerClosureError(code);
}

function clean(value) {
  return String(value == null ? '' : value).trim();
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [
      key,
      canonicalValue(value[key]),
    ]));
  }
  return value;
}

function canonicalJson(value) {
  return `${JSON.stringify(canonicalValue(value), null, 2)}\n`;
}

function uint32(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
    fail('BUNDLE_LENGTH_INVALID');
  }
  const output = Buffer.alloc(4);
  output.writeUInt32BE(value, 0);
  return output;
}

function uint64(value) {
  if (!Number.isSafeInteger(value) || value < 0) fail('BUNDLE_LENGTH_INVALID');
  const output = Buffer.alloc(8);
  output.writeBigUInt64BE(BigInt(value), 0);
  return output;
}

function readUint32(bytes, cursor) {
  if (cursor.offset + 4 > bytes.length) fail('BUNDLE_FORMAT_INVALID');
  const value = bytes.readUInt32BE(cursor.offset);
  cursor.offset += 4;
  return value;
}

function readUint64(bytes, cursor) {
  if (cursor.offset + 8 > bytes.length) fail('BUNDLE_FORMAT_INVALID');
  const value = bytes.readBigUInt64BE(cursor.offset);
  cursor.offset += 8;
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail('BUNDLE_LENGTH_INVALID');
  return Number(value);
}

function readSlice(bytes, cursor, length) {
  if (!Number.isSafeInteger(length) || length < 0 || cursor.offset + length > bytes.length) {
    fail('BUNDLE_FORMAT_INVALID');
  }
  const value = bytes.subarray(cursor.offset, cursor.offset + length);
  cursor.offset += length;
  return value;
}

function normalizedFsPath(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative === ''
    || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function runProcess(executable, args, options = {}) {
  const result = spawnSync(executable, args, {
    cwd: options.cwd,
    encoding: null,
    env: options.env || process.env,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return result;
}

function gitChildEnvironment(baseEnv = process.env) {
  const output = {};
  const allowed = new Set([
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'ComSpec',
    'COMSPEC',
    'PATHEXT',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
  ]);
  for (const [key, value] of Object.entries(baseEnv || {})) {
    if (allowed.has(key) && value != null) output[key] = String(value);
  }
  output.GIT_OPTIONAL_LOCKS = '0';
  output.GIT_TERMINAL_PROMPT = '0';
  output.GIT_PAGER = 'cat';
  output.GIT_CONFIG_NOSYSTEM = '1';
  output.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
  return output;
}

function defaultGitAdapter(repoRoot) {
  const root = path.resolve(repoRoot);
  function invoke(args, optional = false) {
    const result = runProcess('git', args, {
      cwd: root,
      env: gitChildEnvironment(),
    });
    if (result.error || result.signal || result.status !== 0) {
      if (optional) return null;
      fail('GIT_COMMAND_FAILED');
    }
    return Buffer.from(result.stdout || Buffer.alloc(0));
  }
  return {
    text(args, optional = false) {
      const bytes = invoke(args, optional);
      return bytes === null ? null : bytes.toString('utf8').trim();
    },
    bytes(args, optional = false) {
      return invoke(args, optional);
    },
  };
}

function releaseProof(options) {
  const releaseSha = clean(options.releaseSha);
  if (!SHA_RE.test(releaseSha)) fail('RELEASE_SHA_INVALID');
  const git = options.gitAdapter || defaultGitAdapter(options.repoRoot);
  const head = clean(git.text(['rev-parse', 'HEAD']));
  if (head !== releaseSha) fail('RELEASE_HEAD_MISMATCH');
  const originMain = clean(git.text(['rev-parse', 'refs/remotes/origin/main']));
  if (originMain !== releaseSha) fail('RELEASE_ORIGIN_MAIN_MISMATCH');
  const type = clean(git.text(['cat-file', '-t', `${releaseSha}^{commit}`]));
  if (type !== 'commit') fail('RELEASE_COMMIT_INVALID');
  const dirty = git.text(['status', '--porcelain=v1', '--untracked-files=all']);
  if (dirty !== '') fail('RELEASE_WORKTREE_DIRTY');
  return { releaseSha, git };
}

function safeRepositoryPath(value) {
  const candidate = clean(value).replace(/\\/g, '/');
  if (!candidate
      || candidate.startsWith('/')
      || /^[A-Za-z]:/.test(candidate)
      || candidate.split('/').some(part => part === '' || part === '.' || part === '..')
      || !SAFE_REPOSITORY_PATH_RE.test(candidate)) {
    fail('REPOSITORY_PATH_INVALID');
  }
  return candidate;
}

function gitBlob(git, releaseSha, repositoryPath, optional = false) {
  const file = safeRepositoryPath(repositoryPath);
  const tree = git.text(['ls-tree', releaseSha, '--', file], optional);
  if (tree === null || tree === '') {
    if (optional) return null;
    fail('GIT_BLOB_MISSING');
  }
  const match = tree.match(/^([0-9]{6})\s+(\S+)\s+([0-9a-f]+)\t(.+)$/);
  if (!match || match[2] !== 'blob' || !['100644', '100755'].includes(match[1])
      || match[4].replace(/\\/g, '/') !== file) {
    fail('GIT_BLOB_TYPE_INVALID');
  }
  const bytes = git.bytes(['show', `${releaseSha}:${file}`], optional);
  if (bytes === null) {
    if (optional) return null;
    fail('GIT_BLOB_MISSING');
  }
  return Buffer.from(bytes);
}

function workflowContract(bytes) {
  const source = Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/, '');
  const applyBlock = source.match(
    /^ {6}apply:\s*\r?\n((?:^ {8,}.*\r?\n?)*)/m,
  );
  if (!applyBlock
      || !/^ {8}type:\s*boolean\s*$/m.test(applyBlock[1])
      || !/^ {8}default:\s*false\s*$/m.test(applyBlock[1])
      || /^ {8}default:\s*true\s*$/m.test(applyBlock[1])) {
    fail('WORKFLOW_APPLY_CONTRACT_MISMATCH');
  }
  if (!/^ {6}APPLY:\s*\$\{\{\s*github\.event\.inputs\.apply\s*==\s*['"]true['"]\s*\}\}\s*$/m
    .test(source)) {
    fail('WORKFLOW_APPLY_CONTRACT_MISMATCH');
  }
  if (!/^\s+node-version:\s*['"]?22['"]?\s*$/m.test(source)) {
    fail('WORKFLOW_NODE_RUNTIME_MISMATCH');
  }
  if (/^\s+uses:\s*\.\//m.test(source)) fail('WORKFLOW_LOCAL_ACTION_UNSUPPORTED');

  const entrypoints = new Set();
  const nodeTokens = [...source.matchAll(/\bnode[ \t]+([^\s]+)/g)];
  if (!nodeTokens.length) fail('WORKFLOW_ENTRYPOINT_MISSING');
  for (const match of nodeTokens) {
    const token = String(match[1] || '').replace(/^['"]|['"]$/g, '');
    if (!/^scripts\/[A-Za-z0-9._/-]+\.js$/.test(token)) {
      fail('WORKFLOW_DYNAMIC_ENTRYPOINT_UNSUPPORTED');
    }
    entrypoints.add(safeRepositoryPath(token));
  }
  const actual = [...entrypoints].sort();
  if (JSON.stringify(actual) !== JSON.stringify([...EXPECTED_WORKFLOW_ENTRYPOINTS].sort())) {
    fail('WORKFLOW_ENTRYPOINT_INVENTORY_DRIFT');
  }
  return {
    applyDefaultFalse: true,
    nodeMajor: '22',
    entrypoints: actual,
  };
}

function packageContract(bytes) {
  let manifest;
  try {
    manifest = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch (_) {
    fail('PACKAGE_MANIFEST_INVALID');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    fail('PACKAGE_MANIFEST_INVALID');
  }
  if (manifest.type !== undefined && manifest.type !== 'commonjs') {
    fail('PACKAGE_MODULE_MODE_MISMATCH');
  }
  return { moduleMode: 'commonjs' };
}

function maskCommentsAndStrings(source) {
  const output = [...source];
  for (let index = 0; index < source.length;) {
    const character = source[index];
    const next = source[index + 1];
    if (character === '/' && next === '/') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 2;
      while (index < source.length && source[index] !== '\n' && source[index] !== '\r') {
        output[index] = ' ';
        index += 1;
      }
      continue;
    }
    if (character === '/' && next === '*') {
      output[index] = ' ';
      output[index + 1] = ' ';
      index += 2;
      let closed = false;
      while (index < source.length) {
        if (source[index] === '*' && source[index + 1] === '/') {
          output[index] = ' ';
          output[index + 1] = ' ';
          index += 2;
          closed = true;
          break;
        }
        if (source[index] !== '\n' && source[index] !== '\r') output[index] = ' ';
        index += 1;
      }
      if (!closed) fail('DYNAMIC_MODULE_SPECIFIER');
      continue;
    }
    if (character === "'" || character === '"') {
      const quote = character;
      output[index] = ' ';
      index += 1;
      let closed = false;
      while (index < source.length) {
        const value = source[index];
        if (value === '\\') {
          output[index] = ' ';
          if (index + 1 < source.length
              && source[index + 1] !== '\n' && source[index + 1] !== '\r') {
            output[index + 1] = ' ';
          }
          index += 2;
          continue;
        }
        if (value === quote) {
          output[index] = ' ';
          index += 1;
          closed = true;
          break;
        }
        if (value !== '\n' && value !== '\r') output[index] = ' ';
        index += 1;
      }
      if (!closed) fail('DYNAMIC_MODULE_SPECIFIER');
      continue;
    }
    if (character === '`') {
      const start = index;
      output[index] = ' ';
      index += 1;
      let closed = false;
      while (index < source.length) {
        const value = source[index];
        if (value === '\\') {
          output[index] = ' ';
          if (index + 1 < source.length
              && source[index + 1] !== '\n' && source[index + 1] !== '\r') {
            output[index + 1] = ' ';
          }
          index += 2;
          continue;
        }
        if (value === '`') {
          output[index] = ' ';
          index += 1;
          closed = true;
          break;
        }
        if (value !== '\n' && value !== '\r') output[index] = ' ';
        index += 1;
      }
      if (!closed
          || /\b(?:require|import|createRequire|getBuiltinModule|eval|Function)\b/
            .test(source.slice(start, index))) {
        fail('DYNAMIC_MODULE_SPECIFIER');
      }
      continue;
    }
    index += 1;
  }
  return output.join('');
}

function literalCallSpecifiers(source, code, callee) {
  const specifiers = [];
  const invocationCount = [...code.matchAll(new RegExp(`\\b${callee}\\s*\\(`, 'g'))].length;
  const pattern = new RegExp(`\\b${callee}\\s*\\(([^()\\r\\n]*)\\)`, 'g');
  let match;
  while ((match = pattern.exec(source))) {
    const expression = clean(match[1]);
    const literal = expression.match(/^(['"])([^'"]+)\1$/);
    if (!literal) fail('DYNAMIC_MODULE_SPECIFIER');
    specifiers.push(literal[2]);
  }
  if (specifiers.length !== invocationCount) fail('DYNAMIC_MODULE_SPECIFIER');
  return specifiers;
}

function moduleSpecifiers(bytes) {
  const source = Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/, '');
  const code = maskCommentsAndStrings(source);
  if (/[A-Za-z_$][A-Za-z0-9_$]*\\u(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]+\})/
      .test(code)
      || /\b(?:createRequire|getBuiltinModule|eval|Function)\b/.test(code)
      || /\bprocess\s*\.\s*mainModule\b/.test(code)
      || /\.\s*constructor\b/.test(code)
      || /\bprocess\s*\.\s*(?:binding|_linkedBinding|dlopen|getBuiltinModule)\b/.test(code)
      || /\bReflect\s*\.\s*(?:get|apply)\b/.test(code)
      || /\b_?load\b/.test(code)
      || /\b(?:global|globalThis|module|process|require\s*\.\s*main)\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\r\n]*(?:\r?\n|$)|\s)*\[/
        .test(source)
      || /\[(?:\/\*[\s\S]*?\*\/|\/\/[^\r\n]*(?:\r?\n|$)|\s)*(['"])require\1(?:\/\*[\s\S]*?\*\/|\/\/[^\r\n]*(?:\r?\n|$)|\s)*\]/
        .test(source)) {
    fail('DYNAMIC_MODULE_SPECIFIER');
  }
  const requireSpecifiers = literalCallSpecifiers(source, code, 'require');
  const importSpecifiers = literalCallSpecifiers(source, code, 'import');
  const requireTokens = [...code.matchAll(/\brequire\b/g)].length;
  const requireMainGuards =
    [...code.matchAll(/\brequire\s*\.\s*main\s*===\s*module\b/g)].length;
  const importTokens = [...code.matchAll(/\bimport\b/g)].length;
  const moduleTokens = [...code.matchAll(/\bmodule\b/g)].length;
  const moduleExportAssignments =
    [...code.matchAll(/\bmodule\s*\.\s*exports\s*=/g)].length;
  const globalTokens = [...code.matchAll(/\bglobal\b/g)].length;
  const globalFetchTokens = [...code.matchAll(/\bglobal\s*\.\s*fetch\b/g)].length;
  const globalThisTokens = [...code.matchAll(/\bglobalThis\b/g)].length;
  const commonJsArgumentsTokens = [...code.matchAll(/\barguments\b/g)].length;
  const processTokens = [...code.matchAll(/\bprocess\b/g)].length;
  const reviewedProcessPropertyTokens =
    [...code.matchAll(/\bprocess\s*\.\s*(?:argv|env|exit|stdout|pid)\b/g)].length;
  if (requireTokens !== requireSpecifiers.length + requireMainGuards
      || importTokens !== importSpecifiers.length
      || moduleTokens !== moduleExportAssignments + requireMainGuards
      || globalTokens !== globalFetchTokens
      || globalThisTokens !== 0
      || commonJsArgumentsTokens !== 0
      || processTokens !== reviewedProcessPropertyTokens) {
    fail('DYNAMIC_MODULE_SPECIFIER');
  }
  const specifiers = [...requireSpecifiers, ...importSpecifiers];

  for (const specifier of specifiers) {
    if (DYNAMIC_CODE_BUILTINS.has(specifier)) {
      fail('DYNAMIC_MODULE_SPECIFIER');
    }
    if (!specifier.startsWith('.') && !BUILTINS.has(specifier)) {
      fail('EXTERNAL_RUNTIME_DEPENDENCY_UNSEALED');
    }
  }
  return [...new Set(specifiers)];
}

function resolveLocalSpecifier(git, releaseSha, importer, rawSpecifier) {
  const specifier = clean(rawSpecifier).split(/[?#]/, 1)[0].replace(/\\/g, '/');
  if (!specifier.startsWith('.')) return null;
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier));
  if (!joined || joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) {
    fail('LOCAL_MODULE_PATH_ESCAPE');
  }
  const candidates = path.posix.extname(joined)
    ? [joined]
    : [`${joined}.js`, `${joined}/index.js`];
  for (const candidate of candidates) {
    const safe = safeRepositoryPath(candidate);
    if (gitBlob(git, releaseSha, safe, true) !== null) return safe;
  }
  fail('GIT_BLOB_MISSING');
}

function closureFingerprint(files) {
  const hash = crypto.createHash('sha256');
  for (const [file, content] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const bytes = Buffer.from(content);
    hash.update(`${Buffer.byteLength(file, 'utf8')}:`);
    hash.update(file, 'utf8');
    hash.update(`\n${bytes.length}:`);
    hash.update(bytes);
    hash.update('\n');
  }
  return hash.digest('hex');
}

function exactClosure(options) {
  const proof = releaseProof(options);
  const workflowBytes = gitBlob(proof.git, proof.releaseSha, WORKFLOW_PATH);
  const packageBytes = gitBlob(proof.git, proof.releaseSha, 'package.json');
  const workflow = workflowContract(workflowBytes);
  const packageInfo = packageContract(packageBytes);
  const files = new Map([
    [WORKFLOW_PATH, workflowBytes],
    ['package.json', packageBytes],
  ]);
  const pending = [...workflow.entrypoints];
  while (pending.length) {
    const current = pending.shift();
    if (files.has(current)) continue;
    const bytes = gitBlob(proof.git, proof.releaseSha, current);
    files.set(current, bytes);
    for (const specifier of moduleSpecifiers(bytes)) {
      const dependency = resolveLocalSpecifier(
        proof.git,
        proof.releaseSha,
        current,
        specifier,
      );
      if (dependency && !files.has(dependency) && !pending.includes(dependency)) {
        pending.push(dependency);
      }
    }
  }
  const inventory = [...files.keys()].sort();
  if (JSON.stringify(inventory) !== JSON.stringify(EXPECTED_CLOSURE_PATHS)) {
    fail('CLOSURE_INVENTORY_DRIFT');
  }
  for (const file of inventory) {
    if (sha256(files.get(file)) !== REVIEWED_BLOB_SHA256[file]) {
      fail('REVIEWED_CLOSURE_BLOB_DRIFT');
    }
  }
  const closureSha256 = closureFingerprint(files);
  const fileRows = inventory.map(file => {
    const bytes = files.get(file);
    return {
      path: file,
      byte_length: bytes.length,
      sha256: sha256(bytes),
    };
  });
  return {
    releaseSha: proof.releaseSha,
    git: proof.git,
    files,
    fileRows,
    closureSha256,
    workflow,
    packageInfo,
  };
}

function discoverWorktrees(git) {
  const output = git.bytes(['worktree', 'list', '--porcelain', '-z']).toString('utf8');
  const roots = [];
  for (const token of output.split('\0')) {
    if (token.startsWith('worktree ')) roots.push(path.resolve(token.slice('worktree '.length)));
  }
  if (!roots.length) fail('WORKTREE_DISCOVERY_FAILED');
  return roots;
}

function assertPrivateBundleTarget(bundlePath, worktreeRoots, operation) {
  const value = clean(bundlePath);
  if (!value || !path.isAbsolute(value)) fail('BUNDLE_PATH_MUST_BE_ABSOLUTE');
  const target = path.resolve(value);
  const parent = path.dirname(target);
  let parentStat;
  try {
    parentStat = fs.lstatSync(parent);
  } catch (_) {
    fail('BUNDLE_PARENT_MISSING');
  }
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {
    fail('BUNDLE_PARENT_INVALID');
  }
  let realParent;
  try {
    realParent = fs.realpathSync(parent);
  } catch (_) {
    fail('BUNDLE_PARENT_INVALID');
  }
  if (normalizedFsPath(realParent) !== normalizedFsPath(parent)) {
    fail('BUNDLE_PARENT_SYMLINK');
  }
  const canonical = path.join(realParent, path.basename(target));
  for (const root of worktreeRoots) {
    let realRoot;
    try {
      realRoot = fs.realpathSync(root);
    } catch (_) {
      fail('WORKTREE_DISCOVERY_FAILED');
    }
    if (isInside(normalizedFsPath(realRoot), normalizedFsPath(canonical))) {
      fail('BUNDLE_INSIDE_WORKTREE');
    }
  }
  if (operation === 'capture') {
    if (fs.existsSync(canonical)) fail('BUNDLE_DESTINATION_EXISTS');
  } else {
    let stat;
    try {
      stat = fs.lstatSync(canonical);
    } catch (_) {
      fail('BUNDLE_MISSING');
    }
    if (!stat.isFile() || stat.isSymbolicLink()) fail('BUNDLE_FILE_INVALID');
  }
  return canonical;
}

function manifestForClosure(closure) {
  return {
    schema: BUNDLE_SCHEMA,
    artifact_kind: 'f27-apply-capable-reconciler-closure',
    prior_reconciler_sha: closure.releaseSha,
    workflow_path: WORKFLOW_PATH,
    workflow_apply_default_false: true,
    node_major: closure.workflow.nodeMajor,
    package_module_mode: closure.packageInfo.moduleMode,
    rollback_action: ROLLBACK_ACTION,
    closure_algorithm: HASH_ALGORITHM,
    prior_reconciler_closure_sha256: closure.closureSha256,
    file_count: closure.fileRows.length,
    files: closure.fileRows,
  };
}

function packBundle(manifest, files) {
  const manifestBytes = Buffer.from(canonicalJson(manifest), 'utf8');
  const entries = [...files.entries()].sort(([a], [b]) => a.localeCompare(b));
  const chunks = [
    MAGIC,
    uint64(manifestBytes.length),
    manifestBytes,
    uint32(entries.length),
  ];
  for (const [file, content] of entries) {
    const fileBytes = Buffer.from(file, 'utf8');
    const sourceBytes = Buffer.from(content);
    chunks.push(
      uint32(fileBytes.length),
      fileBytes,
      uint64(sourceBytes.length),
      sourceBytes,
    );
  }
  const bundle = Buffer.concat(chunks);
  if (bundle.length > MAX_BUNDLE_BYTES) fail('BUNDLE_TOO_LARGE');
  return bundle;
}

function unpackBundle(bundleBytes) {
  const bytes = Buffer.from(bundleBytes);
  if (bytes.length > MAX_BUNDLE_BYTES || bytes.length < MAGIC.length + 12) {
    fail('BUNDLE_FORMAT_INVALID');
  }
  if (!bytes.subarray(0, MAGIC.length).equals(MAGIC)) fail('BUNDLE_FORMAT_INVALID');
  const cursor = { offset: MAGIC.length };
  const manifestLength = readUint64(bytes, cursor);
  const manifestBytes = readSlice(bytes, cursor, manifestLength);
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'));
  } catch (_) {
    fail('BUNDLE_MANIFEST_INVALID');
  }
  if (!Buffer.from(canonicalJson(manifest), 'utf8').equals(manifestBytes)) {
    fail('BUNDLE_MANIFEST_NOT_CANONICAL');
  }
  const count = readUint32(bytes, cursor);
  const files = new Map();
  for (let index = 0; index < count; index += 1) {
    const fileLength = readUint32(bytes, cursor);
    const file = readSlice(bytes, cursor, fileLength).toString('utf8');
    const safe = safeRepositoryPath(file);
    if (safe !== file || files.has(file)) fail('BUNDLE_FILE_INVENTORY_INVALID');
    const sourceLength = readUint64(bytes, cursor);
    files.set(file, Buffer.from(readSlice(bytes, cursor, sourceLength)));
  }
  if (cursor.offset !== bytes.length) fail('BUNDLE_TRAILING_BYTES');
  validateBundleManifest(manifest, files);
  return { manifest, files, manifestBytes };
}

function validateBundleManifest(manifest, files) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)
      || manifest.schema !== BUNDLE_SCHEMA
      || manifest.artifact_kind !== 'f27-apply-capable-reconciler-closure'
      || !SHA_RE.test(clean(manifest.prior_reconciler_sha))
      || manifest.workflow_path !== WORKFLOW_PATH
      || manifest.workflow_apply_default_false !== true
      || manifest.node_major !== '22'
      || manifest.package_module_mode !== 'commonjs'
      || manifest.rollback_action !== ROLLBACK_ACTION
      || manifest.closure_algorithm !== HASH_ALGORITHM
      || !HASH_RE.test(clean(manifest.prior_reconciler_closure_sha256))
      || manifest.file_count !== EXPECTED_CLOSURE_PATHS.length
      || !Array.isArray(manifest.files)
      || manifest.files.length !== EXPECTED_CLOSURE_PATHS.length
      || files.size !== EXPECTED_CLOSURE_PATHS.length) {
    fail('BUNDLE_MANIFEST_INVALID');
  }
  const paths = [...files.keys()].sort();
  if (JSON.stringify(paths) !== JSON.stringify(EXPECTED_CLOSURE_PATHS)) {
    fail('BUNDLE_FILE_INVENTORY_INVALID');
  }
  const manifestPaths = manifest.files.map(row => row && row.path);
  if (JSON.stringify(manifestPaths) !== JSON.stringify(EXPECTED_CLOSURE_PATHS)) {
    fail('BUNDLE_FILE_INVENTORY_INVALID');
  }
  for (let index = 0; index < EXPECTED_CLOSURE_PATHS.length; index++) {
    const file = EXPECTED_CLOSURE_PATHS[index];
    const row = manifest.files[index];
    const content = files.get(file);
    if (!row
        || row.path !== file
        || row.byte_length !== content.length
        || row.sha256 !== sha256(content)) {
      fail('BUNDLE_FILE_HASH_MISMATCH');
    }
  }
  if (closureFingerprint(files) !== manifest.prior_reconciler_closure_sha256) {
    fail('BUNDLE_CLOSURE_HASH_MISMATCH');
  }
  workflowContract(files.get(WORKFLOW_PATH));
  packageContract(files.get('package.json'));
}

function expectedHash(value, code) {
  const hash = clean(value);
  if (!HASH_RE.test(hash)) fail(code);
  return hash;
}

function expectedLength(value) {
  const text = clean(value);
  if (!/^[1-9][0-9]{0,8}$/.test(text)) fail('EXPECTED_BUNDLE_BYTE_LENGTH_INVALID');
  const length = Number(text);
  if (!Number.isSafeInteger(length) || length > MAX_BUNDLE_BYTES) {
    fail('EXPECTED_BUNDLE_BYTE_LENGTH_INVALID');
  }
  return length;
}

function readAndVerifyBundle(options, git) {
  const roots = discoverWorktrees(git);
  const bundlePath = assertPrivateBundleTarget(options.bundlePath, roots, 'read');
  const expectedBundleHash = expectedHash(
    options.expectedBundleSha256,
    'EXPECTED_BUNDLE_SHA256_INVALID',
  );
  const expectedBundleLength = expectedLength(options.expectedBundleByteLength);
  let first;
  let second;
  try {
    first = fs.readFileSync(bundlePath);
    second = fs.readFileSync(bundlePath);
  } catch (_) {
    fail('BUNDLE_READ_FAILED');
  }
  if (!first.equals(second)) fail('BUNDLE_PRIVATE_READBACK_MISMATCH');
  if (first.length !== expectedBundleLength) fail('BUNDLE_BYTE_LENGTH_MISMATCH');
  if (sha256(first) !== expectedBundleHash) fail('BUNDLE_SHA256_MISMATCH');
  const unpacked = unpackBundle(first);
  return {
    ...unpacked,
    bundleSha256: expectedBundleHash,
    bundleByteLength: expectedBundleLength,
  };
}

function capture(options) {
  const closure = exactClosure(options);
  const roots = discoverWorktrees(closure.git);
  const destination = assertPrivateBundleTarget(options.bundlePath, roots, 'capture');
  const manifest = manifestForClosure(closure);
  const bundleBytes = packBundle(manifest, closure.files);
  try {
    fs.writeFileSync(destination, bundleBytes, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error && error.code === 'EEXIST') fail('BUNDLE_DESTINATION_EXISTS');
    fail('BUNDLE_WRITE_FAILED');
  }
  const bundleSha256 = sha256(bundleBytes);
  const verified = readAndVerifyBundle({
    bundlePath: destination,
    expectedBundleSha256: bundleSha256,
    expectedBundleByteLength: bundleBytes.length,
  }, closure.git);
  if (verified.manifest.prior_reconciler_sha !== closure.releaseSha
      || verified.manifest.prior_reconciler_closure_sha256 !== closure.closureSha256) {
    fail('BUNDLE_PRIVATE_READBACK_MISMATCH');
  }
  return {
    status: 'PASS',
    operation: 'capture',
    prior_reconciler_sha: closure.releaseSha,
    prior_reconciler_closure_sha256: closure.closureSha256,
    sealed_bundle_sha256: bundleSha256,
    sealed_bundle_byte_length: bundleBytes.length,
    reconciler_file_count: closure.fileRows.length,
    rollback_action: ROLLBACK_ACTION,
    workflow_apply_default_false: 'PASS',
    local_private_readback: 'PASS',
  };
}

function resolveGhExecutable() {
  return process.platform === 'win32'
    ? ['gh.exe']
    : ['gh'];
}

function githubChildEnvironment(baseEnv = process.env) {
  const output = {};
  const allowed = new Set([
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'ComSpec',
    'COMSPEC',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
  ]);
  for (const [key, value] of Object.entries(baseEnv || {})) {
    if (allowed.has(key) && value != null) output[key] = String(value);
  }
  output.GH_PAGER = 'cat';
  output.PAGER = 'cat';
  output.NO_COLOR = '1';
  return output;
}

function ghJson(args) {
  let result = null;
  for (const executable of resolveGhExecutable()) {
    result = runProcess(executable, args, {
      env: githubChildEnvironment(),
    });
    if (!(result.error && result.error.code === 'ENOENT')) break;
  }
  if (!result || result.error || result.signal || result.status !== 0) {
    fail('GITHUB_READ_FAILED');
  }
  try {
    return JSON.parse(Buffer.from(result.stdout || Buffer.alloc(0)).toString('utf8'));
  } catch (_) {
    fail('GITHUB_RESPONSE_INVALID');
  }
}

function defaultGitHubAdapter() {
  return {
    async readWorkflow() {
      return ghJson([
        'api',
        `repos/${GITHUB_REPOSITORY}/actions/workflows/${WORKFLOW_API_ID}`,
      ]);
    },
    async scanNonterminal() {
      const counts = {};
      for (const status of NONTERMINAL_STATUSES) {
        const response = ghJson([
          'api',
          `repos/${GITHUB_REPOSITORY}/actions/workflows/${WORKFLOW_API_ID}`
            + `/runs?status=${status}&per_page=1`,
        ]);
        counts[status] = response && response.total_count;
      }
      return counts;
    },
    async readRecentRunWindow() {
      const workflowRuns = [];
      let totalCount = null;
      for (let page = 1; page <= 1000; page += 1) {
        const response = ghJson([
          'api',
          `repos/${GITHUB_REPOSITORY}/actions/workflows/${WORKFLOW_API_ID}`
            + `/runs?per_page=100&page=${page}`,
        ]);
        if (!response || !Number.isSafeInteger(response.total_count)
            || response.total_count < 0
            || response.total_count > MAX_WORKFLOW_RUN_INVENTORY
            || !Array.isArray(response.workflow_runs)
            || response.workflow_runs.length > 100
            || (totalCount !== null && response.total_count !== totalCount)) {
          fail('GITHUB_RUN_WINDOW_INVALID');
        }
        totalCount = response.total_count;
        workflowRuns.push(...response.workflow_runs);
        if (workflowRuns.length >= totalCount) break;
        if (response.workflow_runs.length !== 100) fail('GITHUB_RUN_WINDOW_INVALID');
      }
      if (totalCount === null || workflowRuns.length !== totalCount) {
        fail('GITHUB_RUN_WINDOW_INVALID');
      }
      return { total_count: totalCount, workflow_runs: workflowRuns };
    },
    async betweenScans() {
      await new Promise(resolve => setTimeout(resolve, 2000));
    },
  };
}

function validateRunScan(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify([...NONTERMINAL_STATUSES].sort())) {
    fail('GITHUB_RUN_SCAN_INVALID');
  }
  let total = 0;
  for (const status of NONTERMINAL_STATUSES) {
    const count = value[status];
    if (!Number.isSafeInteger(count) || count < 0) fail('GITHUB_RUN_SCAN_INVALID');
    total += count;
  }
  if (!Number.isSafeInteger(total)) fail('GITHUB_RUN_SCAN_INVALID');
  return total;
}

function validateRecentRunWindow(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || !Number.isSafeInteger(value.total_count) || value.total_count < 0
      || value.total_count > MAX_WORKFLOW_RUN_INVENTORY
      || !Array.isArray(value.workflow_runs)
      || value.workflow_runs.length !== value.total_count) {
    fail('GITHUB_RUN_WINDOW_INVALID');
  }
  const seen = new Set();
  const rows = value.workflow_runs.map(run => {
    const id = clean(run && run.id);
    const status = clean(run && run.status);
    const conclusion = clean(run && run.conclusion);
    const createdAt = clean(run && run.created_at);
    const updatedAt = clean(run && run.updated_at);
    if (!/^[1-9][0-9]*$/.test(id) || seen.has(id)
        || status !== 'completed' || !conclusion
        || !/^\d{4}-\d{2}-\d{2}T/.test(createdAt)
        || !/^\d{4}-\d{2}-\d{2}T/.test(updatedAt)) {
      fail('GITHUB_RUN_WINDOW_NOT_QUIESCENT');
    }
    seen.add(id);
    return { id, status, conclusion, created_at: createdAt, updated_at: updatedAt };
  });
  return rows;
}

async function verifyDisabled(options) {
  const closure = exactClosure(options);
  const expectedClosure = expectedHash(
    options.expectedClosureSha256,
    'EXPECTED_CLOSURE_SHA256_INVALID',
  );
  if (closure.closureSha256 !== expectedClosure) fail('EXPECTED_CLOSURE_SHA256_MISMATCH');
  const bundle = readAndVerifyBundle(options, closure.git);
  if (bundle.manifest.prior_reconciler_sha !== closure.releaseSha
      || bundle.manifest.prior_reconciler_closure_sha256 !== closure.closureSha256
      || bundle.manifest.rollback_action !== ROLLBACK_ACTION
      || bundle.manifest.workflow_apply_default_false !== true) {
    fail('BUNDLE_RELEASE_BINDING_MISMATCH');
  }

  const github = options.githubAdapter || defaultGitHubAdapter();
  if (!github
      || typeof github.readWorkflow !== 'function'
      || typeof github.scanNonterminal !== 'function'
      || typeof github.readRecentRunWindow !== 'function') {
    fail('GITHUB_ADAPTER_INVALID');
  }
  let workflowBefore;
  let workflowAfter;
  try {
    workflowBefore = await github.readWorkflow();
  } catch (error) {
    if (error instanceof ReconcilerClosureError) throw error;
    fail('GITHUB_READ_FAILED');
  }
  if (!workflowBefore || typeof workflowBefore !== 'object' || Array.isArray(workflowBefore)
      || workflowBefore.path !== WORKFLOW_PATH
      || workflowBefore.state !== 'disabled_manually') {
    fail('WORKFLOW_NOT_DISABLED');
  }

  let first;
  let second;
  let recentBefore;
  let recentAfter;
  try {
    recentBefore = validateRecentRunWindow(await github.readRecentRunWindow());
    first = await github.scanNonterminal();
    if (typeof github.betweenScans === 'function') await github.betweenScans();
    second = await github.scanNonterminal();
    recentAfter = validateRecentRunWindow(await github.readRecentRunWindow());
    workflowAfter = await github.readWorkflow();
  } catch (error) {
    if (error instanceof ReconcilerClosureError) throw error;
    fail('GITHUB_READ_FAILED');
  }
  const firstTotal = validateRunScan(first);
  const secondTotal = validateRunScan(second);
  if (firstTotal !== 0 || secondTotal !== 0) fail('RECONCILER_RUN_ACTIVE');
  if (JSON.stringify(recentBefore) !== JSON.stringify(recentAfter)) {
    fail('GITHUB_RUN_WINDOW_NOT_QUIESCENT');
  }
  if (!workflowAfter || typeof workflowAfter !== 'object' || Array.isArray(workflowAfter)
      || workflowAfter.path !== WORKFLOW_PATH
      || workflowAfter.state !== 'disabled_manually') {
    fail('WORKFLOW_NOT_DISABLED');
  }

  return {
    status: 'PASS',
    operation: 'verify-disabled',
    prior_reconciler_sha: closure.releaseSha,
    prior_reconciler_closure_sha256: closure.closureSha256,
    sealed_bundle_sha256: bundle.bundleSha256,
    sealed_bundle_byte_length: bundle.bundleByteLength,
    reconciler_file_count: closure.fileRows.length,
    rollback_action: ROLLBACK_ACTION,
    workflow_apply_default_false: 'PASS',
    workflow_state: 'disabled_manually',
    nonterminal_scan_count: 2,
    nonterminal_run_count: 0,
    reconciler_apply_posture: 'DISABLED',
    local_private_readback: 'PASS',
  };
}

function parseArgs(argv) {
  if (!Array.isArray(argv) || !argv.length) fail('OPERATION_REQUIRED');
  const operation = clean(argv[0]);
  if (!['capture', 'verify-disabled'].includes(operation)) fail('OPERATION_INVALID');
  const args = {};
  for (let index = 1; index < argv.length; index++) {
    const token = clean(argv[index]);
    const match = token.match(/^--([a-z0-9-]+)=(.*)$/);
    if (!match) fail('ARGUMENT_INVALID');
    if (Object.prototype.hasOwnProperty.call(args, match[1])) fail('ARGUMENT_DUPLICATED');
    args[match[1]] = match[2];
  }
  const required = operation === 'capture'
    ? ['release-sha', 'bundle']
    : [
      'release-sha',
      'bundle',
      'expected-bundle-sha256',
      'expected-bundle-byte-length',
      'expected-closure-sha256',
    ];
  const allowed = new Set(required);
  if (Object.keys(args).some(key => !allowed.has(key))
      || required.some(key => !Object.prototype.hasOwnProperty.call(args, key))) {
    fail('ARGUMENT_SET_INVALID');
  }
  return {
    operation,
    options: {
      repoRoot: process.cwd(),
      releaseSha: args['release-sha'],
      bundlePath: args.bundle,
      expectedBundleSha256: args['expected-bundle-sha256'],
      expectedBundleByteLength: args['expected-bundle-byte-length'],
      expectedClosureSha256: args['expected-closure-sha256'],
    },
  };
}

function publicFailure(operation, error) {
  return {
    status: 'FAIL',
    operation: ['capture', 'verify-disabled'].includes(operation) ? operation : 'unknown',
    code: error instanceof ReconcilerClosureError && /^[A-Z0-9_]+$/.test(clean(error.code))
      ? error.code
      : 'F27_RECONCILER_CLOSURE_FAILED',
  };
}

async function main() {
  let operation = 'unknown';
  let receipt;
  try {
    const parsed = parseArgs(process.argv.slice(2));
    operation = parsed.operation;
    receipt = operation === 'capture'
      ? capture(parsed.options)
      : await verifyDisabled(parsed.options);
  } catch (error) {
    receipt = publicFailure(operation, error);
    process.exitCode = 1;
  }
  process.stdout.write(`${JSON.stringify(receipt)}\n`);
}

if (require.main === module) {
  main();
} else {
  module.exports = {
    BUNDLE_SCHEMA,
    EXPECTED_CLOSURE_PATHS,
    EXPECTED_WORKFLOW_ENTRYPOINTS,
    GITHUB_REPOSITORY,
    HASH_ALGORITHM,
    NONTERMINAL_STATUSES,
    REVIEWED_BLOB_SHA256,
    ROLLBACK_ACTION,
    WORKFLOW_PATH,
    WORKFLOW_API_ID,
    ReconcilerClosureError,
    canonicalJson,
    capture,
    closureFingerprint,
    exactClosure,
    gitChildEnvironment,
    githubChildEnvironment,
    manifestForClosure,
    packBundle,
    parseArgs,
    publicFailure,
    unpackBundle,
    validateRecentRunWindow,
    validateRunScan,
    verifyDisabled,
    workflowContract,
  };
}
