'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const workflowPath = path.join(ROOT, '.github', 'workflows', 'deploy-f27-section4-closures.yml');
const inboundWorkflowPath = path.join(ROOT, '.github', 'workflows', 'deploy-f27-linear-inbound.yml');
const workflow = fs.readFileSync(workflowPath, 'utf8');
const rollbackLibrary = fs.readFileSync(path.join(ROOT, 'scripts', 'f27-edge-source-rollback-lib.js'), 'utf8');
const manifestGenerator = fs.readFileSync(path.join(ROOT, 'scripts', 'ef-deploy-manifest.js'), 'utf8');
const manifest = fs.readFileSync(path.join(ROOT, 'docs', 'ops', 'EF_DEPLOY_MANIFEST.md'), 'utf8');
const runbook = fs.readFileSync(path.join(ROOT, 'docs', 'ops', 'F27_INSTALL_RUNBOOK.md'), 'utf8');

const EXACT_SLUGS = [
  'production-write',
  'deliverable-write',
  'batch-write',
];
// B2 Slice 8 (2026-09-24): linear-outbound is deleted live, so the PRIOR set
// (the sealed capture and the restore) is the same three as the RELEASE set.
const PRIOR_SLUGS = EXACT_SLUGS;
const CANDIDATES = new Map([
  ['batch-write', {
    source: '86f9f187b39e187512886c0d33f4702ce3a766ee0cb4b0777d665917b3d83d6a',
    entrypoint: '15a369f856a363f5c2926b3f251b1e154da805d5489d31432d07bfde145e8cf5',
    files: 2,
  }],
  ['deliverable-write', {
    source: '78df060b7dd5b611e77b5427d7ab9a6cab1d0a18664f2e15562e098880074575',
    entrypoint: '74da8449a9f753a09cdf00326449df31664d18449c866b81923725aa6bad1e68',
    files: 2,
  }],
  // Re-pinned 2026-08-19 (ninth release): the mirror stops vetoing its own
  // writes. The stale guard read the issue clock our OWN just-delivered
  // comment had bumped as "a human edited Linear" and dropped the paired
  // status row -- 81/81 audited drops carried a veto clock byte-identical to
  // an own written row's acknowledged updated_at receipt, and Kasper's
  // GRA-6808 tweak was stranded in Linear for 20 hours. decideConflict now
  // discounts an issue clock at or before our own latest acknowledged write
  // to the same issue (context.own_write_clocks, receipts the drainer already
  // records); per-field webhook clocks and genuinely newer issue clocks veto
  // exactly as before, and no receipts means the old guard byte-for-byte.
  //
  // Supersedes the 2026-08-18 eighth release (ONE PARENT PER CARD, carrying
  // the seventh's exact team-parent resolution and terminal parent-conflict
  // receipt). Entrypoint hash is unchanged because it hashes the PATH, not
  // the file, and the file count is unchanged because no file entered or left
  // the closure. The other three are untouched and deploy byte-identical.
  // Re-pinned 2026-09-02 (this release): TWO WRITES LINEAR CAN NEVER ACCEPT stop
  // being retried. A native `duplicate` status maps to Linear's Duplicate state,
  // which Linear refuses without the relation naming the duplicated issue -- a
  // relation SyncView does not record. And `Entity not found: Issue` means the
  // target was DELETED in Linear while the native row still holds its uuid.
  // Both burned all eight attempts and then parked where the drainer will not
  // touch them but oldest-pending keeps ageing them, which is how three rows
  // became a permanent GATING alarm on the drain lane. Both now skip. Only
  // index.ts moved, so the file count is unchanged and the entrypoint hash --
  // sha256 of the PATH, not the content -- is unchanged too. The other three
  // functions are untouched and deploy byte-identical.
  // Amended before merge for the two Codex P1s on #1219, both the same shape --
  // a guard that reads correctly and never runs. readRows drops every row at
  // MAX_ATTEMPTS before the loop, and all three live rows were already at 8, so
  // the two skips above applied only to FUTURE writes while the rows that
  // raised the alarm went on ageing. isUnsendableRow now admits exactly those
  // two measured shapes past the ceiling so they reach the guards that
  // terminalize them, and nothing is admitted merely for being old. The second:
  // the duplicate guard lacked the `!f27Replay` check the deleted-issue branch
  // already had, so an owner-classified rollback could be terminalized here with
  // an unbound linear_result. Still index.ts only -- file count 5, entrypoint
  // hash unchanged.
  // Re-pinned 2026-09-15: Linear's markdown ESCAPING stops orphaning our own
  // issues. Post-create verification byte-compared the description we sent
  // against the one Linear kept, and Linear escapes markdown-significant
  // punctuation on store -- so the app's own "[SyncView] FILMING PLAN MISSING"
  // template came back backslashed, read as a foreign edit, and terminalized
  // the row as an idempotency conflict with the issue already live in Linear
  // and linked to nothing. The 2026-08-07 auto-link orphan one rewrite later,
  // firing on the FIRST attempt rather than on a retry, on every batch created
  // without a filming plan. mapping.mjs only -- file count 5, entrypoint hash
  // unchanged (it hashes the PATH, not the file). Re-pinned again the same
  // day after Codex review made the unescape directional rather than
  // symmetric -- same file, same closure, different bytes.
  // Re-pinned 2026-08-18 (eleventh release): a graphics creative may attach or
  // replace the canonical file on any GRAPHICS row -- `attachment` left the
  // assignee-bound set by owner ruling after the designer could not repair her
  // own mis-attach. Staff-only, graphics-only and same-team all still hold.
  //
  // Re-pinned 2026-08-18 (tenth release): ONE PARENT PER CARD -- the gateway
  // plans a single primary-team parent per card and points every child at it,
  // records the served-team list so the drain can link it for both, and keeps
  // a legacy split batch on its own distinct parent when appending.
  //
  // Re-pinned 2026-08-17 (ninth release): no AI-written thumbnail brief, and
  // the graphics child is titled `Thumbnail N` instead of `Video N`. Owner
  // ruling after his test post produced an invented brief about a real client.
  // Permission/content change only; no authority or write-path change.
  //
  // Re-pinned 2026-08-17 (eighth release): the owner retired F136's creative
  // status state machine -- every current status now offers every status, in
  // policy.mjs and in the browser table that mirrors it. Permission widening
  // only; no write-path, authority or artifact-gate change.
  // (Previous pin: 034704bc... -- next.frame.io on the asset host allowlist.)
  //
  // Re-pinned 2026-08-17 (seventh release): next.frame.io added to the asset
  // host allowlist. An f.io/<id> short link 302s there, so without the host the
  // probe's redirect allowlist refused the hop and EVERY Frame.io artifact
  // resolved 'unavailable' — the sixth release's widening was inert for the
  // exact case it was built for. Proved live against the owner's card link.
  // (Previous pin: 5bbde691… — folders/Frame.io accepted + the card fallback.)
  //
  // Re-pinned 2026-08-19 (eighth release): samples titles. The intake title
  // prefix ('Sample ' on the sxr lane) rides intakePurpose in the row builder,
  // and the append planner takes the BATCH's purpose. Pairs with owner-run
  // migrations/2026-08-19-production-intake-append-v6.sql -- apply it BEFORE
  // this deploy, or samples appends will compose 'Sample Video N' titles the
  // live v5 RPC refuses as invalid_intake_append_order. Calendar appends are
  // unaffected in either order.
  // (Previous pin: 3471be0c… -- the seventh release, samples lanes 1-3.)
  //
  // Re-pinned 2026-08-19 (seventh release): samples native create, layers 1-2.
  // The sxr lane admits intake_create, and the intake derives ONE value from
  // the surface that drives both the batch's `purpose` and every row's
  // `origin`. Legacy parity is deliberately NOT widened alongside it, so a
  // samples intake writes the native leg only.
  //
  // Pairs with two owner-run migrations: 2026-08-19-samples-batch-purpose.sql
  // (the column) and 2026-08-19-samples-batch-write-purpose.sql (batch_write
  // inserts through an explicit column list, so without it `purpose` is
  // dropped silently and every samples batch lands as 'calendar'). Apply BOTH
  // before this deploy; the gateway stamping a column nothing persists is the
  // failure mode this ordering exists to avoid.
  // (Previous pin: 18735baf… — the sixth release, Graphics approval artifact.)
  //
  // Re-pinned 2026-08-16 (sixth release): production-write's Graphics approval
  // gate stops demanding one concrete FILE with fetchable media bytes, and
  // stops looking only at deliverables.file_url. Measured on flip day, that
  // strict reading would have refused SMM approval to essentially the whole
  // Deploy #14: batch appends never worked — the Jul 13 intake-append
  // migration was never applied (500 on a missing function), the planner
  // hard-required pairs (blocking the 2026-08-17 single modes), and titles
  // predated the Thumbnail ruling. The gateway half ships here; the owner
  // runs migrations/2026-08-18-production-intake-append-v2.sql alongside.
  // Either order is safe. The other three deploy byte-identical.
  // (Previous pin: fdf03014… — the graphics canonical-file front door.)
  // Re-pinned 2026-08-20 (ninth release): submit-tab thumbnail text restored,
  // narrowed. The unconditional generator retired on 2026-08-17 is deleted;
  // submissionThumbnailText replaces it behind eight gates -- submit surface
  // only, new batches only, graphics children with no human brief, a
  // server-resolved AND substantive filming plan, output grounded in that
  // plan's own words, a thumbnail-length cap, and no throw path, so it can
  // never fail a submission. The parent issue and the video child are
  // structurally unreachable from the expression that consumes it.
  // (Previous pin: f91973ee... -- the eighth release, samples titles.)
  //
  // Re-pinned 2026-08-21 (twelfth release): interrupted intake submissions
  // converge on retry instead of dead-ending. When the B1 mirror wins the
  // race against a crashed submission and materializes the missing rows from
  // Linear under its own batch, both the planning pre-check and
  // ensureDeliverable now treat that drift as the resume case for rows
  // authored by linear-backfill only: the rows are adopted back into the
  // deterministic batch and the mirror's emptied shell is archived, never
  // deleted. Identity (client/team/title/card linkage) still hard-conflicts
  // for everyone; no authority, role, or artifact gate changes. Second
  // review round: replay suppresses only the duplicate CREATE, never the
  // filing repair (the outbox intent predates the row write, so the real
  // incident retry arrives as a replay), repaired via a narrow direct
  // update with no event and no outbox. Entrypoint hash is unchanged
  // because it hashes the PATH, and the file count is unchanged because no
  // file entered or left the closure.
  // (Previous pin: 721028df... -- the eleventh release, graphics attach.)
  // Re-pinned 2026-08-24 (tenth release): the Production tab creates nothing.
  // Owner ruling -- neither top-level nor sub-issue creation happens there,
  // because the create insert hardcodes card_id: null for BOTH modes, so
  // nothing born in that dialog is on anyone's calendar. handleProductionCreate
  // now throws 403 production_create_closed, placed AFTER productionCreateReplay
  // so a create that already committed is still returned to its author.
  // File count is unchanged at 5 -- no file entered or left the closure -- and
  // the entrypoint hash is unchanged because it hashes the PATH, not the file.
  // The other three deploy byte-identical. Re-pinned in the SAME commit as the
  // change: this suite reads the closure from git HEAD, not the working tree,
  // so a pin fixed afterwards passes locally and fails CI on identical code.
  //
  // Re-pinned 2026-08-24 (eleventh release): the Submit link works for people
  // who are not staff. Owner decision -- clients and videographers send footage
  // through ?intake=1 and are not staff, and since the 2026-08-14 full-roster
  // enrollment none of them could submit at all. `intake_create` on the
  // `submission` surface now accepts a caller with NO credentials, and nothing
  // else on the gateway does: the public principal is minted at that one call
  // site rather than inside authenticate(), so every other handler stays
  // closed, and a caller who DID present a credential is judged on it and can
  // never fall through. Bounded by a default-OFF runtime flag that fails closed
  // on a missing/unreadable/malformed value, a lower item cap than an
  // authenticated caller gets, and per-client plus overall rate limits counted
  // from the service-role-only public_intake_log. Accepted rows are stamped
  // created_by = 'public-intake'.
  //
  // SHIPS INERT. The flag is seeded off by
  // migrations/2026-08-24-public-intake-log.sql, so deploying this changes no
  // behaviour until the owner turns it on (docs/ops/PUBLIC_SUBMIT_LINK.md).
  // Apply that migration before enabling; deploying first is safe either way.
  //
  // File count is unchanged at 5 -- no file entered or left the closure -- and
  // the entrypoint hash is unchanged because it hashes the PATH, not the file.
  // The other three deploy byte-identical.
  //
  // AND THE SAME-COMMIT RULE ABOVE WAS BROKEN GETTING HERE. The gateway change
  // was committed first and this pin followed in the next commit, so CI went
  // red on the in-between SHA -- exactly the failure the tenth release wrote
  // that rule to prevent, on the very next release. The rule is not about
  // tidiness: a red intermediate commit is indistinguishable at a glance from
  // a real closure drift, which is the one signal this pin exists to give.
  // Pin and source belong in ONE commit.
  //
  // Re-pinned 2026-08-24 (twelfth release, SAME COMMIT this time): new work can
  // no longer be created already started, enforced on the server. #1073 fixed
  // four browser call sites on 2026-08-17 and its own comment promised the
  // gateway's matching `|| "in_progress"` default would be corrected "on the
  // next deploy"; three deploys later it had not been, and a second person
  // reported the identical symptom -- 30 rows born In Progress from a tab
  // holding pre-#1073 code. A client-side default is a suggestion; this app is
  // one 4.6 MB index.html that people leave open for days, so the invariant now
  // lives where it cannot be out of date. Started statuses at create are
  // NORMALISED to todo rather than refused (owner decision -- a submission is
  // often someone's whole shoot) and every correction is counted back in the
  // response so a stale client stays visible. The TEST drill keeps its
  // deliberate started state, gated on the authenticated principal.
  // File count unchanged at 5; entrypoint hash unchanged (it hashes the PATH).
  //
  // Amended in review: an idempotent retry that committed under the PREVIOUS
  // gateway holds in_progress while the new plan says todo, and
  // intakeExistingRowConflict compares status -- so a retry across this exact
  // deploy boundary would have returned 409 intake_id_conflict, reporting a
  // failed submission for work that already exists. The plan now ADOPTS a
  // stored started status instead of planning over it. Adopting rather than
  // correcting is deliberate: the plan is written to the row, so correcting
  // would drag a genuinely started deliverable back to To Do on any retry.
  //
  // Re-pinned 2026-08-27 (seventeenth release): the sixteenth release's parent
  // read asked the deliverables TABLE for raw_issue_parent_id, a column that
  // exists only on the production_deliverables_browser_v1 VIEW. PostgREST
  // answers 42703, and because that read degrades to an empty parent set BY
  // DESIGN, the freest-editor correction attested live as v55 was silently
  // inert -- every count ran uncorrected while the deploy readback said PASS.
  // Found when the SAME wrong column killed the B1 import lane, which does not
  // degrade. The read now goes to the view; the degradation path is unchanged
  // and still covered by test/editor-count-excludes-parents. One identifier
  // changed plus the comment recording this, no new import, file count
  // unchanged at 5.
  // (Previous pin: 77a00199... -- the sixteenth release, the freest-editor
  // parent exclusion.)
  //
  // Re-pinned 2026-08-27 (sixteenth release): the freest-editor count stops
  // charging editors for batch parents. 75 of 535 open rows were parent
  // containers, ~30 assigned, so the suggestion drifted toward whoever held
  // fewer BRIEFS. A row is a parent when another row names its issue as
  // raw_issue_parent_id; a failed parent read degrades to the uncorrected
  // count. Browser half counts identically (test/editor-count-excludes-parents).
  // One extra bounded read, no new import, file count unchanged at 5.
  // (Previous pin: 52d0f156... -- the fifteenth release, the team veto removal.)
  //
  // Re-pinned 2026-08-26 (fifteenth release): the batch team veto is gone. A
  // batch's `team` column describes its existing CHILDREN, not the teams it can
  // file, so `batch_team_mismatch` refused appends whose parents resolve
  // perfectly -- 143 of 397 active batches, two SMM reports in one day. What
  // decides now is the parent route, which was always the thing that knew.
  // Paired with migrations/2026-08-26-production-intake-append-v7.sql, which
  // must be applied BEFORE this closure is deployed. One condition removed, no
  // new import, so file count is unchanged at 5.
  // (Previous pin: e72ab6a2... -- the fourteenth release, the public item cap.)
  //
  // Re-pinned 2026-08-26 (fourteenth release): the public submission item cap.
  // MAX_PUBLIC_INTAKE_ITEMS moves 25 -> 50 after a videographer on the client
  // link was refused eleven times in 45 minutes by a limit that was 25 ITEMS
  // and therefore twelve videos, video+thumbnail sending two deliverables per
  // video. Owner instruction; still half the authenticated cap, with every
  // surrounding rate limit, the public-intake stamp and the ledger-before-work
  // ordering unchanged. Constant and comment only -- no new import, so file
  // count is unchanged at 5 and closure membership did not move.
  // (Previous pin: 0deb6b81... -- the thirteenth release, the Create Post editor picker.)
  // Re-pinned 2026-08-31 (eighteenth release): a VIDEO deliverable may carry a
  // canonical artifact -- both artifact guards test one shared ARTIFACT_TEAMS
  // set, the mirrored attachment title names the row's own team, and a creative
  // may attach on their OWN team with the confining team match untouched. Paired
  // with migrations/2026-08-30-artifact-video-projection.sql (applied
  // 2026-08-30), without which the widened guards roll every attach back on
  // artifact_card_projection_scope_invalid. No new import: file count unchanged
  // at 5, so closure membership did not move.
  //
  // This suite is the reason the miss was caught. PR #1182 moved the source
  // without moving either pin, and a pinned-closure lane that deploys an
  // unreviewed source is the one thing it exists to prevent -- so it went red on
  // main the moment the merge landed.
  // Re-pinned 2026-08-31 (nineteenth release): the `batch_asset` operation --
  // the first write path for batches.footage_folder_url and
  // delivery_folder_url. Paired with migrations/2026-08-31-batch-asset-write.sql,
  // whose absence makes the operation answer 500 write_failed. No new import:
  // file count unchanged at 5.
  // Re-pinned 2026-08-31 (twentieth release): the bound-card fallback in the
  // asset snapshot, and batch_files_read for the sub-issue file pills. Both
  // read-only, staff-only, scope-authenticated before id resolution. File count
  // unchanged at 5.
  // Re-pinned 2026-08-31 (twenty-first release): asset_access_read announces
  // ASSET_READ_CAPABILITIES so a page ahead of this deploy asks for nothing it
  // has not been offered. Read-only; file count unchanged at 5.
  // Re-pinned 2026-08-31 (twenty-second release): batch_files_read batches its
  // bound-card lookups into one query per surface. Read-only; file count
  // unchanged at 5.
  // Re-pinned 2026-08-31 (twenty-third release): the batch_asset event stops
  // carrying an `outbound` object. It never had a Linear mirror to enqueue --
  // ROLLBACK.md says so -- but that key IS the enqueue signal, so every batch
  // asset write requested a mirror intent with no authority fence and died on
  // f27_authority_generation_stale, answering 500 write_failed to three
  // separate people over two days. Fix is gateway-only: no migration, no
  // schema, no new import; file count unchanged at 5. (Shipped ahead of this
  // branch and merged as #1196; the pin below now covers it AND the release
  // beneath, which is why neither of their hashes appears here.)
  // Re-pinned 2026-08-31 (twenty-fourth release): the `component_fill`
  // operation -- the only write that can complete a card carrying half a post
  // (measured that day: 67 cards with a video and no thumbnail, 60 the
  // reverse). Allowed from the calendar and samples surfaces and refused from
  // `production`, so a component cannot be created anywhere it could be born
  // without a card. Paired with
  // migrations/2026-08-31-production-component-fill.sql, whose absence makes
  // the operation answer 500 native_write_failed. No new import: file count
  // unchanged at 5. Amended twice on the same branch before merge, for the two
  // Codex findings: the card is read and locked, and the parent route is
  // inherited from the sibling on a single-team batch. File count still 5.
  ['production-write', {
    // Re-pinned 2026-09-01 (twenty-fifth release): asset access opens across
    // teams -- staffAssetReadAllowed drops the creative team match, and
    // `attachment` moves above it beside `batch_asset`. See the workflow note
    // for the ruling and for why the filming plan is untouched. (Numbered
    // twenty-FOURTH when first written, colliding with the component_fill
    // release above; corrected so the sequence still counts releases.)
    // Amended before merge for the Codex P2: the comment above
    // CREATIVE_ASSIGNEE_BOUND_OPERATIONS still said attachment stays
    // team-bound, sitting directly above the set it describes. Comment-only
    // inside the closure, but it moves the hash, so the pin moves with it.
    // Re-pinned 2026-09-01 (twenty-sixth release): the filming plan slot falls
    // back to the CLIENT's plan when the batch column is empty -- which it is
    // for every batch not made through the intake path. Read-only, no
    // migration, and the filming plan stays unwritable at all three layers.
    // No new import: file count unchanged at 5.
    // Re-pinned 2026-09-01 (twenty-seventh release): the parent/child batch
    // borrow in assetSnapshot, and raw_footage / delivery_folder accepting a
    // file as well as a folder. Read-side plus one write-shape widening; no
    // migration, no new import, file count unchanged at 5.
    // Amended before merge for a review P1: the child lookup read the
    // deliverables TABLE for a column only the browser view derives, so it
    // would have deployed silently doing nothing. Repointed at the view.
    // Re-pinned 2026-09-02 (twenty-eighth release): the three
    // production_comments identifier lookups stop conflating "no such row"
    // with "two rows". `.or(id.eq.X,native_comment_id.eq.X).limit(2)` followed
    // by `length !== 1` reported a MISSING parent as 409
    // comment_parent_ambiguous, which index.html classes `reload` -- so the
    // live 2026-09-02 incident told a staff member to reload the page and
    // dropped the reply. Zero rows now answers 409 comment_parent_not_found;
    // two rows are resolved exact-primary-key-first, the same ordered fallback
    // production_comment_upsert already uses, and only a result still not one
    // row after that tie-break is ambiguous. The lifecycle lane keeps its
    // deliberately non-enumerating 403 comment_forbidden and gains only the
    // tie-break. One shared resolveCommentByRef replaces three copies. No
    // migration, no new import: file count unchanged at 5.
    // Re-pinned 2026-09-05 (twenty-ninth release): the two post-level asset
    // slots resolve across the POST rather than off one batch row, and the
    // Dropbox share decorations are accepted. The 2026-09-01 borrow this
    // replaces walked only downward and switched itself off as soon as the
    // reader's own batch carried any one of the three, so a frame folder saved
    // on a parent reached no sub-issue and the save itself blanked the parent's
    // raw footage. 44 of 1,138 posts measured span more than one batch row.
    // assetSnapshot now resolves the post from either direction, orders its
    // batch rows deterministically and answers per slot, and names the row a
    // post-level write should land on so the browser can aim at it. policy.mjs
    // accepts st / subfolder_nav_tracking / e / preview on dropbox.com only --
    // 19 of 171 live Dropbox links passed before, 171 after -- with the
    // credential guard unchanged and still running first. Read-side plus one
    // additive response field; no migration, no new import, file count
    // unchanged at 5.
    // Amended before deploy for two review P1s on #1287, both in the write
    // path: the write target is now named PER SLOT (a post's slots can sit on
    // different batch rows, so a panel-wide target aimed the Frame folder
    // editor at a row whose column is empty -- clearing the link on screen
    // would have written a blank over a blank and the value would have come
    // back), and a bucket carrying another post's work is never offered for an
    // empty slot (43 of 1,567 buckets hold more than one post; one holds
    // seven). One extra client-pinned read, asked only when the post spans
    // more than one bucket.
    // Re-pinned 2026-09-05 (thirtieth release; deployed as v68 the same day,
    // together with the thirty-first below): the exclusivity read treats a
    // result that came back at exactly its limit as UNKNOWN. Exclusivity is
    // decided by absence, so a truncated page could hide the row that makes a
    // bucket shared and the bucket would be offered as a write target for
    // another post -- the one degradation in that function that failed towards
    // "offer the wrong row" rather than "offer nothing". Unreachable on today's
    // data (largest bucket 60 rows, largest split post's candidates 33, limit
    // 800). One comparison; no new query, no new import, file count 5.
    // Re-pinned 2026-09-05 (thirty-first release; deployed as v68 the same
    // day, run 33991332628, together with the thirtieth): asset_access_read
    // reuses a verdict the
    // evidence ledger already holds for the same (slot, url_sha256) within
    // ASSET_EVIDENCE_MAX_AGE_MS in place of the live probe, and `recheck: true`
    // from the Refresh access button skips the ledger. One new read on
    // production_asset_access_checks per slot; no new import, file count 5.
    // Re-pinned 2026-09-07 (thirty-second release): post
    // names. `intake_create` composes a named sub-issue title from one place
    // (`intakeChildTitle` in policy.mjs) on both the create and the append
    // path, resolves one name per card_id rather than per team, and refuses an
    // over-long name with its own code instead of truncating it. The append
    // branch now trusts the title planAppendIntakeItems already composed
    // against the ordinal IT allocated, rather than recomposing from the
    // request surface. Two files in the closure moved (index.ts, policy.mjs);
    // no new import, file count 5, entrypoint unchanged. Requires
    // `migrations/2026-09-07-production-intake-append-v8.sql` to be applied
    // FIRST -- the deployed RPC refuses a named title until it is. Deployed as
    // v69 2026-09-07 (EXECUTION_LOG.md).
    //
    // Re-pinned 2026-09-08 (thirty-third release; NOT yet deployed): a
    // Submit-tab note written for the video editor can no longer suppress or
    // stand in for AI thumbnail-title generation. Gate 3 in
    // submissionThumbnailText used to treat ANY non-empty item.brief (which
    // index.html's _linearThumbnailBrief filled with the per-video note) as a
    // human override and skip generation outright, so an ordinary editing
    // note -- never authored as a graphics brief -- silently produced exactly
    // the "AI never wrote a title" symptom the owner reported on a real
    // client's batch. The generated line is prefixed with
    // THUMBNAIL_TEXT_AI_LABEL ("Thumbnail title (generated by AI): ") so it
    // can never be mistaken for a human-authored brief once it lands in a
    // description.
    //
    // Amended before merge, same day: the owner does not want the note
    // dropped to make room for a generated title either -- he wants the note
    // kept as a baseline the designer always sees, with a generated line
    // appended below it. Gate 3 now excludes an item only when a PRIOR
    // ATTEMPT already wrote its brief (idempotent-retry protection, not
    // human-override protection); a caller-supplied note no longer excludes
    // an item from generation. The brief expression composes
    // `existingBrief || [sourceBrief, generatedLine].filter(Boolean).join("\n")`
    // -- a prior attempt always wins outright, short of that the note and the
    // labelled generated line are additive, joined by one newline, neither
    // blocking nor replacing the other. index.html's _linearThumbnailBrief
    // reverted to forwarding the note (unchanged from before 2026-08-21).
    // Constant-and-expression change only: no new import, file count
    // unchanged at 5, entrypoint unchanged (it hashes the PATH, not the
    // file).
    //
    // Amended before merge for a Codex P2 on #1361: clean() only trims the
    // ends, so a provider title containing \r or \n survived length and
    // grounding untouched, and generatedLine's template literal labels only
    // the FIRST physical line -- every line after it would land in the
    // description looking like an unlabelled human note, defeating the
    // whole point of THUMBNAIL_TEXT_AI_LABEL. Gate 7 now also rejects any
    // title matching /[\r\n]/, same "drop it, stay honestly empty" shape as
    // the existing length/grounding rejections. Comment-only elsewhere; no
    // new import, file count unchanged at 5.
    // (Previous pin: ccbdd136f4... -- the thirty-second release, post names.)
    // Re-pinned 2026-09-09: a client re-sending the status her row already
    // holds is admitted as the no-op it is, rather than refused
    // 403 operation_forbidden with a message accusing her account of lacking
    // permission. Only policy.mjs moved (clientOperationAllowed) -- no
    // migration, no schema, no new import, file count unchanged at 5, and the
    // entrypoint hash is unchanged because it hashes the PATH.
    // Re-pinned 2026-09-14: autoAssigneeForIntake drops editors flagged
    // team_members.auto_assign_opt_out from the AUTOMATIC video pool. Reads one
    // more column on the existing roster select -- no migration beyond the
    // additive column, no schema, no new import, file count unchanged at 5, and
    // the entrypoint hash is unchanged because it hashes the PATH.
    //
    // Re-pinned AGAIN, same day, ON TOP of the above: the native write gateway
    // lift. Intake, append, component fill, assignee change and labels stop
    // routing through Linear, and the native urgent handoff lands with them.
    // BOTH changes are in this closure -- the thumbnail-title fix above and
    // the native lift -- and a pin that carries only one of them is wrong.
    // File count moves 5 -> SIX; _shared/native-brief-media.mjs is the new
    // import. Every native lane is behind a flag defaulting OFF, so the deploy
    // activates nothing: SQL first, dispatch second, flags last.
    // Re-pinned once more when the final attribution projection made intake
    // persist the validated native epoch; closure membership remains six.
    // Regenerated with scripts/ef-fingerprint.js, never by hand.
    // Integrated main client status no-op authorization and due-bump guard.
    // Prepared canonical archive-lifecycle notification repair.
    // Re-pinned 2026-09-18: the native label lane stops refusing the test
    // client, so the TEST lane can rehearse it before a real client does.
    // index.ts only -- closure membership stays at six and the entrypoint hash
    // is unchanged, because that one hashes the PATH, not the file.
    // Regenerated with scripts/ef-fingerprint.js, never by hand.
    // Re-pinned 2026-09-19: intake open work is counted by the database.
    // production_native_intake_open_load(text) returns one number per editor,
    // replacing two full reads whose parent half had reached 3,232 rows against
    // a 1,000-row API cap -- which is what greyed the Create Post Video editor
    // dropdown out. index.ts only: closure membership stays at six and the
    // entrypoint hash is unchanged, because that one hashes the PATH.
    // THE MIGRATION GOES IN FIRST. The gateway refuses when the count cannot be
    // established, so a database without the routine refuses intake picks
    // rather than degrading to a wrong load.
    // Re-pinned 2026-09-22 for the WR-101 refusal-receipt release (ledger 240).
    // The gateway writes a durable, server-side receipt when it refuses a
    // write: refusal context captured after the JSON parse, the verified
    // principal captured on each of authenticate()'s three success returns,
    // and one reportGatewayRefusal around the existing GatewayError response.
    // The refusal status and body are byte-identical to before; the only added
    // output is an x-write-diagnostic-status header. Recording waits at most
    // 500ms, never retries and never replaces the save error.
    // Closure grows to EIGHT: the new import is
    // _shared/write-refusal-diagnostics.mjs, which pulls
    // _shared/write-refusal-codes.mjs. The entrypoint hash is unchanged,
    // because that one hashes the PATH.
    // THE MIGRATION GOES IN FIRST:
    // supabase/migrations/20260913044451_write_refusal_diagnostics_preparation.sql.
    // Without it the receipt insert fails; the gateway fails soft and loses
    // only the receipt, but there is no reason to deploy into that state.
    // Regenerated with scripts/ef-fingerprint.js, never by hand.
    // B2 (2026-09-23): _shared/native-brief-media.mjs learned syncview-media: refs; re-pinned with ef-fingerprint.
    // Rename release 2 (2026-09-23): production-write gains `title` and imports
    // _shared/title-name-rule.mjs (8 -> 9 files); re-pinned with ef-fingerprint.
    // Card link (2026-09-25, OPEN_REPAIRS 254): production-write links the card
    // itself after a native create and imports ./card-link.mjs (9 -> 10 files);
    // re-pinned with ef-fingerprint. Comment round 0 (2026-10-08, OPEN_REPAIRS
    // 382): round 0 is saved as no round, never a 500; re-pinned with ef-fingerprint.
    // Note outbox (2026-10-15, OPEN_REPAIRS 421): the Slack sender wake runs
    // after the answer (waitUntil); re-pinned with ef-fingerprint.
    // Not assigned (2026-10-23, OPEN_REPAIRS 478): intake_create accepts
    // unassigned: true on video items; re-pinned with ef-fingerprint.
    // Client front-door delete (2026-11-03, OPEN_REPAIRS 690): a client's own
    // note delete may take its version from the row; re-pinned with ef-fingerprint.
    // Rocio Approval status and author-only comment edits (2026-12-08): re-pinned with ef-fingerprint.
    // Creatives reassign own-team sub-issues (2026-12-15): re-pinned with ef-fingerprint.
    source: 'dc9ba3684699ea406fb2b5457dad58551e97b57fe4b0288b1fc05b1f6f08ca2f',
    entrypoint: '7a3136a65709c21c4b07d9b18873f8eb6732766fdd9b5c5c0677a4f69f849de5',
    files: 10,
  }],
]);

let failures = 0;
function ok(condition, message) {
  if (condition) console.log(`  ok  ${message}`);
  else {
    failures += 1;
    console.error(`FAIL  ${message}`);
  }
}

function occurrences(source, pattern) {
  return [...source.matchAll(pattern)];
}

const trigger = workflow.slice(workflow.indexOf('on:'), workflow.indexOf('permissions:'));
ok(/^on:\n  workflow_dispatch:\n/m.test(trigger)
  && !/^\s{2}(?:push|pull_request|schedule):/m.test(trigger)
  && /commit_sha:[\s\S]*?required: true[\s\S]*?type: string/.test(trigger)
  && /operation:[\s\S]*?type: choice[\s\S]*?- deploy-reviewed-release\n\s*- restore-captured-prior-three/.test(trigger)
  && /confirm:[\s\S]*?required: true[\s\S]*?type: string/.test(trigger)
  && /rollback_bundle_sha256:[\s\S]*?required: true[\s\S]*?type: string/.test(trigger)
  && /rollback_bundle_byte_length:[\s\S]*?required: true[\s\S]*?type: string/.test(trigger),
'the Section 4 lane is dispatch-only with a bounded operation and mandatory reviewed-release/source-bundle inputs');

const validationAt = workflow.indexOf('- name: Validate the reviewed Section 4 release and operation');
const firstSecretAt = workflow.search(/secrets\./);
const privateFetchAt = workflow.indexOf('- name: Fetch and independently verify the sealed prior-three source');
const priorInspectAt = workflow.indexOf('- name: Inspect the exact sealed prior-three rollback set');
const releaseCheckoutAt = workflow.indexOf('- name: Check out exactly the reviewed release');
const dockerGateAt = workflow.indexOf('- name: Verify exact Supabase CLI and Docker bundler');
const providerGateAt = workflow.indexOf('- name: Bind the sealed restore provider target and CLI');
const importGateAt = workflow.indexOf('- name: Prove exact imports, lock applicability, and candidate closures');
const firstDeployAt = workflow.indexOf('supabase functions deploy production-write');
const restoreAt = workflow.indexOf('node scripts/f27-edge-source-rollback.js restore');
ok(validationAt >= 0
  && validationAt < firstSecretAt
  && validationAt < privateFetchAt
  && privateFetchAt < priorInspectAt
  && priorInspectAt < releaseCheckoutAt
  && releaseCheckoutAt < dockerGateAt
  && dockerGateAt < firstDeployAt
  && providerGateAt > dockerGateAt && providerGateAt < firstDeployAt
  && importGateAt < firstDeployAt
  && privateFetchAt < restoreAt && providerGateAt < restoreAt,
'trusted-main validation, private round-trip, exact prior-set inspection, CLI/Docker, and candidate gates all precede mutation');
const priorInspectBlock = workflow.slice(priorInspectAt, releaseCheckoutAt);
const forwardGateBlock = workflow.slice(importGateAt, firstDeployAt);
ok(priorInspectBlock.includes("typeof row.verify_jwt !== 'boolean'")
  && !priorInspectBlock.includes('row.verify_jwt !== false')
  && forwardGateBlock.includes('"$F27_PRIVATE_DIR/prior-inspect.json"')
  && forwardGateBlock.includes('row.verify_jwt !== false')
  && forwardGateBlock.includes('Captured forward JWT arguments: PASS (3 at `--no-verify-jwt`)'),
'the sealed capture retains arbitrary exact JWT booleans for restore while forward deploy binds all three captured arguments to --no-verify-jwt');
ok(workflow.includes('if [ "$GITHUB_SHA" != "$current_main_sha" ]')
  && workflow.includes('if [ "$DEPLOY_COMMIT" != "$GITHUB_SHA" ]')
  && workflow.includes('git -C operator merge-base --is-ancestor "$DEPLOY_COMMIT" "$GITHUB_SHA"')
  && workflow.indexOf('if [ "$DEPLOY_COMMIT" != "$GITHUB_SHA" ]')
    < workflow.indexOf("expected_confirmation='DEPLOY_REVIEWED_F27_SECTION4_CLOSURES'")
  && workflow.indexOf('git -C operator merge-base --is-ancestor')
    < workflow.indexOf("expected_confirmation='RESTORE_CAPTURED_F27_SECTION4_CLOSURES'")
  && workflow.includes('ref: ${{ github.sha }}')
  && workflow.includes('ref: ${{ inputs.commit_sha }}')
  && workflow.includes("expected_confirmation='DEPLOY_REVIEWED_F27_SECTION4_CLOSURES'")
  && workflow.includes("expected_confirmation='RESTORE_CAPTURED_F27_SECTION4_CLOSURES'"),
'forward is bound to the trusted current-main release, while restore accepts its recorded reviewed ancestor under current trusted operator code');
ok(workflow.includes('F27_PROJECT_REF=$project_ref')
  && workflow.includes('echo "::add-mask::$project_ref"')
  && workflow.includes('assertCaptureProviderContract')
  && rollbackLibrary.includes("provider.adapter !== 'supabase-management-readback-cli-docker-deploy'")
  && rollbackLibrary.includes("provider.restore_adapter !== 'local-docker-provider-source-redeploy'")
  && rollbackLibrary.includes('provider.project_ref !== expectedProjectRef')
  && rollbackLibrary.includes('provider.supabase_cli_version !== expectedCliVersion'),
'the sealed undo is privately bound to the masked reviewed project, exact CLI, and both approved adapters before either operation mutates');

const blockOf = name => { const at = workflow.indexOf(name); return at < 0 ? '' : workflow.slice(at, workflow.indexOf('\n      - name:', at + 1)); };
const captureSealBlock = blockOf('- name: Capture and seal the live prior three (read only)');
const captureStoreBlock = blockOf('- name: Store the sealed bundle in the F27 Shared Drive root (independent readback)');
const sqlPreflightAt = workflow.indexOf('- name: Assert compatible native SQL before the first forward deployment');
const sqlPreflightEnd = workflow.indexOf('\n      - name:', sqlPreflightAt + 1);
const sqlPreflightBlock = workflow.slice(sqlPreflightAt, sqlPreflightEnd);
const notifyPreflightAt = workflow.indexOf('- name: Require the compatible notification sender before the F27 gateway');
const notifyPreflightEnd = workflow.indexOf('\n      - name:', notifyPreflightAt + 1);
const notifyPreflightBlock = workflow.slice(notifyPreflightAt, notifyPreflightEnd);
ok(/^  deploy:\n(?:    [^\n]*\n)*    environment: production\n/m.test(workflow)
  && !/^    env:\n(?:      [^\n]*\n)*      (?:SUPABASE_ACCESS_TOKEN|F27_PRIVATE_SHARED_DRIVE_ROOT_ID|TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON):/m.test(workflow)
  && occurrences(workflow, /F27_PRIVATE_SHARED_DRIVE_ROOT_ID: \$\{\{ secrets\.F27_PRIVATE_SHARED_DRIVE_ROOT_ID \}\}/g).length === 1
  // Since 2026-10-16 the lane captures the prior three itself: one more token
  // use (the read-only capture step) and one more Drive credential use (the
  // store step), each step-scoped inside its own block and nowhere else.
  && occurrences(workflow, /TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON: \$\{\{ secrets\.TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON \}\}/g).length === 2
  && occurrences(captureStoreBlock, /TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON: \$\{\{ secrets\.TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON \}\}/g).length === 1
  && occurrences(workflow, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/g).length === 8
  && occurrences(captureSealBlock, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/g).length === 1
  && !/TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON|F27_PRIVATE_SHARED_DRIVE_ROOT_ID/.test(captureSealBlock)
  && !/SUPABASE_ACCESS_TOKEN/.test(captureStoreBlock)
  && validationAt < firstSecretAt
  && sqlPreflightAt > validationAt && sqlPreflightAt < firstDeployAt
  && /if: github\.event_name == 'workflow_dispatch' && inputs\.operation == 'deploy-reviewed-release'/.test(sqlPreflightBlock)
  && occurrences(sqlPreflightBlock, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/g).length === 1
  && !/F27_PRIVATE_SHARED_DRIVE_ROOT_ID|TRACK_B_BACKUP_GOOGLE_CREDENTIALS_JSON|restore-captured-prior-three/.test(sqlPreflightBlock),
'production credentials are protected-Environment and step-scoped, with separate forward-only SQL and notify proof boundaries');

ok(notifyPreflightAt > sqlPreflightAt && notifyPreflightAt < firstDeployAt
  && /if: github\.event_name == 'workflow_dispatch' && inputs\.operation == 'deploy-reviewed-release'/.test(notifyPreflightBlock)
  && occurrences(notifyPreflightBlock, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/g).length === 1
  && /--slugs=notify --format=json/.test(notifyPreflightBlock)
  && /x\.slug!=="notify"\|\|x\.result!=="PASS"\|\|x\.verify_jwt!==false/.test(notifyPreflightBlock)
  && !/restore-captured-prior-three/.test(notifyPreflightBlock),
'F27 forward deployment requires exact live notify source/JWT proof, while prior-three restore remains independent');

ok(/uses: supabase\/setup-cli@v1\n\s*with:\n\s*version: 2\.109\.0/.test(workflow)
  && workflow.includes('if [ "$cli_version" != "$EXPECTED_CLI_VERSION" ]')
  && workflow.includes("docker info --format '{{.ServerVersion}}'")
  && occurrences(workflow, /--use-docker --yes/g).length === 3
  && !/--use-api/.test(workflow),
'the lane pins Supabase CLI 2.109.0 and requires Docker for every forward deployment');

const deployMatches = occurrences(workflow, /\bsupabase functions deploy ([a-z0-9-]+) \\\n/g);
ok(deployMatches.map(match => match[1]).join(',') === EXACT_SLUGS.join(',')
  && deployMatches.length === 3
  && !workflow.includes('supabase functions deploy linear-outbound')
  && !/supabase functions deploy "\$/.test(workflow)
  && !/for\s+(?:fn|slug)\s+in\b/.test(workflow)
  && !/function_slug:|slugs?:\n\s*description:/i.test(trigger),
'exactly three literal deploy commands exist in the mandated order (linear-outbound is not deployed), with no arbitrary slug input or deployment loop');

let serialReadbacks = true;
for (let index = 0; index < EXACT_SLUGS.length; index += 1) {
  const slug = EXACT_SLUGS[index];
  const deploy = workflow.indexOf(`supabase functions deploy ${slug}`);
  const capture = workflow.indexOf(`--slugs=${slug} \\`, deploy);
  const fingerprint = workflow.indexOf(`--slugs=${slug} --format=json`, capture);
  const nextDeploy = index + 1 < EXACT_SLUGS.length
    ? workflow.indexOf(`supabase functions deploy ${EXACT_SLUGS[index + 1]}`)
    : workflow.indexOf('- name: Verify the final exact three-function release');
  serialReadbacks = serialReadbacks
    && deploy >= 0 && capture > deploy && fingerprint > capture && nextDeploy > fingerprint
    && workflow.slice(deploy, nextDeploy).includes(`row.slug === '${slug}'`)
    && workflow.slice(deploy, nextDeploy).includes('entrypoint_match !== true')
    && workflow.slice(deploy, nextDeploy).includes('verify_jwt !== false')
    && workflow.slice(deploy, nextDeploy).includes("status !== 'ACTIVE'")
    && workflow.slice(deploy, nextDeploy).includes("!/^[0-9]+$/.test(String(captureRow.captured_version))");
}
ok(serialReadbacks,
'each literal deploy is followed by source/entrypoint/JWT/status/version readback before the next deploy can start');

const finalForwardAt = workflow.indexOf('- name: Verify the final exact three-function release');
const finalRestoreCaptureAt = workflow.indexOf('final-restored-three-capture.json');
ok(finalForwardAt > firstDeployAt
  && workflow.indexOf('--bundle="$F27_PRIVATE_DIR/final-release-live.sourcebundle"', finalForwardAt) > finalForwardAt
  && workflow.slice(finalForwardAt, workflow.indexOf('- name: Restore the exact captured prior three')).includes('finalCapture.function_count !== 3')
  && !workflow.slice(finalForwardAt, workflow.indexOf('- name: Restore the exact captured prior three')).includes('linear-outbound')
  && workflow.includes('String(finalCaptured.captured_version) !== String(row.version)')
  && workflow.includes('String(stepCaptured.captured_version) !== String(row.version)')
  && workflow.includes('stepLive.bundle_fingerprint !== row.bundle_fingerprint')
  && finalRestoreCaptureAt > restoreAt
  && workflow.includes('String(finalRow.captured_version) !== String(row.restored_active_version)')
  && workflow.includes('finalRow.source_closure_sha256 !== captured.source_closure_sha256')
  && workflow.includes('finalRow.entrypoint_sha256 !== captured.entrypoint_sha256')
  && workflow.includes('finalRow.verify_jwt !== captured.verify_jwt'),
'the final forward receipt re-captures the three released and the restore receipt the three captured, binding versions, provider/source, entrypoint, and JWT to the serial receipts');

/*
 * F51: the forward receipt must say WHAT IS RUNNING, not merely that it passed.
 *
 * It used to end at "PASS" for all four while only the restore path printed
 * per-slug versions, so after a deploy nothing attested which version of each
 * function was live. On 2026-08-05 that cost two full diagnosis cycles: an
 * unfollowed 303 on the artifact probe and an attribution stamp that proved
 * ABSENT rather than partial were both investigated against source that was
 * not the source running.
 */
{
  const forward = workflow.slice(finalForwardAt, restoreAt);
  ok(/const attestation = rows\.map/.test(forward)
    && /syncview_f27_section4_deployed_versions_v1/.test(forward),
  'the forward receipt emits a machine-readable deployed-version attestation');
  ok(/active_version/.test(forward)
    && /source_closure_sha256/.test(forward)
    && /entrypoint_sha256/.test(forward)
    && /provider_bundle_sha256/.test(forward)
    && /verify_jwt/.test(forward),
  'and it records version, source closure, entrypoint, provider bundle and JWT posture per function');
  ok(/Deployed versions/.test(forward) && /EXECUTION_LOG/.test(forward),
    'and it tells the operator where the record has to land');
  ok(!/expected_fingerprint: *row\.live_fingerprint[\s\S]{0,200}client_slug/.test(forward),
    'and it carries no client identity');
}
{
  const log = fs.readFileSync(path.join(ROOT, 'EXECUTION_LOG.md'), 'utf8');
  ok(/syncview_f27_section4_deployed_versions_v1/.test(log),
    'EXECUTION_LOG.md holds the slot the attestation is pasted into');
}

const head = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: ROOT, encoding: 'utf8', timeout: 30_000,
});
const fingerprint = spawnSync(process.execPath, [
  path.join(ROOT, 'scripts', 'ef-fingerprint.js'),
  (head.stdout || '').trim(),
  `--slugs=${EXACT_SLUGS.join(',')}`,
  '--expected-only',
  '--format=json',
], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 });
let currentCandidatesMatch = head.status === 0 && fingerprint.status === 0;
if (currentCandidatesMatch) {
  const receipt = JSON.parse(fingerprint.stdout);
  currentCandidatesMatch = receipt.results.length === 3 && receipt.results.every(row => {
    const expected = CANDIDATES.get(row.slug);
    return expected
      && row.expected_fingerprint === expected.source
      && row.expected_files === expected.files
      && row.expected_entrypoint === `functions/${row.slug}/index.ts`
      && workflow.includes(expected.source)
      && workflow.includes(expected.entrypoint);
  });
}
ok(currentCandidatesMatch,
`the hardcoded candidate source/file/entrypoint contracts match the exact reviewed repository closure (${(fingerprint.stderr || '').trim()})`);

const exactImport = 'npm:@supabase/supabase-js@2.49.8';
const sourceFiles = [
  'supabase/functions/_shared/b4-write.ts',
  'supabase/functions/production-write/index.ts',
];
const actualImportSites = sourceFiles.flatMap(file => {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  return [...source.matchAll(/npm:@supabase\/supabase-js@[0-9A-Za-z.+-]+/g)]
    .map(match => [file, match[0]]);
});
const lockFiles = EXACT_SLUGS.flatMap(slug => ['deno.json', 'deno.lock']
  .map(name => path.join(ROOT, 'supabase', 'functions', slug, name)))
  .filter(file => fs.existsSync(file));
ok(JSON.stringify(actualImportSites) === JSON.stringify(sourceFiles.map(file => [file, exactImport]))
  && lockFiles.length === 0
  && workflow.includes('a Section 4 Deno config/lock appeared and needs a separately reviewed frozen-lock gate'),
'the exact 2.49.8 imports are proven and zero current lockfiles is an explicit fail-on-appearance contract');

ok(workflow.includes(`--slugs=${PRIOR_SLUGS.join(',')}`)
  && workflow.includes('F27_EDGE_ROLLBACK_CONFIRM: RESTORE_CAPTURED_SOURCE_SET:batch-write,deliverable-write,production-write')
  && !/--slugs=[^\n]*linear-outbound/.test(workflow)
  && !workflow.includes('restore-captured-prior-four')
  && workflow.includes('--expected-bundle-sha256="$ROLLBACK_BUNDLE_SHA256"')
  && workflow.includes('--apply')
  && rollbackLibrary.includes('for (const captured of capture.functions) functions.push(await restoreOne(adapter, captured));')
  && !/Promise\.all\s*\([^)]*restore/i.test(rollbackLibrary)
  && workflow.includes("row.entrypoint_sha256 !== captured.entrypoint_sha256")
  && workflow.includes("row.verify_jwt !== captured.verify_jwt")
  && workflow.includes("row.deployed_source_readback !== 'PASS'"),
'restore consumes the exact three-function sealed capture and performs serial source/entrypoint/JWT readback without workstation dependence');

ok(!/upload-artifact/.test(workflow)
  && !/\$\{\{ vars\./.test(workflow)
  && !/\bproject_ref:\s*[a-z0-9]{20}\b/.test(workflow)
  // The uploader reads its folder from TRACK_B_BACKUP_DRIVE_FOLDER_ID. In this
  // lane that name is bound ONCE, in the store step, to the F27 root secret
  // (never to the Track-B snapshot folder's own secret) and checked against
  // the pinned root hash before the upload.
  && occurrences(workflow, /TRACK_B_BACKUP_DRIVE_FOLDER_ID: /g).length === 1
  && captureStoreBlock.includes('TRACK_B_BACKUP_DRIVE_FOLDER_ID: ${{ secrets.F27_PRIVATE_SHARED_DRIVE_ROOT_ID }}')
  && captureStoreBlock.includes('[ "$root_hash" != "$EXPECTED_F27_SHARED_DRIVE_ROOT_ID_SHA256" ]')
  && !/secrets\.TRACK_B_BACKUP_DRIVE_FOLDER_ID/.test(workflow)
  && workflow.split('TRACK_B_BACKUP_DRIVE_FOLDER_ID').length - 1 === occurrences(captureStoreBlock, /TRACK_B_BACKUP_DRIVE_FOLDER_ID/g).length
  && occurrences(workflow, /if: always\(\)/g).length === 1
  && workflow.indexOf('- name: Delete private source and raw receipts') > firstDeployAt
  && workflow.indexOf('- name: Delete private source and raw receipts') > restoreAt,
'public receipts expose only safe aggregates/hashes/versions and private files have one bounded always-cleanup step');

ok(!workflow.includes('supabase functions deploy linear-inbound')
  && !workflow.includes('supabase functions deploy production-comments')
  && !workflow.includes('supabase functions deploy production-archive')
  && !/\bsupabase functions deploy (?:calendar-upsert|sample-review-upsert)\b/.test(workflow)
  && !fs.existsSync(inboundWorkflowPath),
'the new lane cannot deploy inbound, frozen writers, or comment/archive readers, and the retired inbound lane stays gone (B2 Slice 7)');

const reviewedOwnerBlock = manifestGenerator.match(/const REVIEWED_MULTI_OWNER = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
ok(reviewedOwnerBlock
  && occurrences(reviewedOwnerBlock[1], /^\s*'[^']+':/gm).map(match => match[0].trim().slice(1, -2)).sort().join(',')
    === 'production-write'
  && manifestGenerator.includes('has an unreviewed multiple-workflow deploy owner set')
  && manifestGenerator.includes('is missing its exact reviewed multiple-workflow deploy owner set')
  && /\| `batch-write` \| \[deploy-on-merge\]\([^)]*\)<br>\[deploy-f27-section4\]/.test(manifest)
  && /\| `deliverable-write` \| \[deploy-on-merge\]\([^)]*\)<br>\[deploy-f27-section4\]/.test(manifest)
  && !manifest.includes('| `linear-outbound` | [deploy-f27-section4]')
  && manifest.includes('[deploy-onboarding]')
  && /\| `production-write` \| \[deploy-on-merge\]\([^)]*\)<br>\[deploy-f27-section4\]/.test(manifest),
'the generated ownership manifest permits only the two exact reviewed onboarding overlaps and rejects every other duplicate owner set');

ok(runbook.includes('This Node-only Section 1 operation, not the Section 4 deploy workflow, produces')
  && runbook.includes('four `PRIOR_*_VERSION` values')
  && runbook.includes('The Section 4 lane only')
  && runbook.includes('but needs no Docker,')
  && runbook.includes('and must finish before DDL')
  && runbook.includes('Require public `provider_contract=PASS` before')
  && runbook.includes('requires all four to be')
  && runbook.includes('Restore')
  && runbook.includes('always uses each exact captured')
  && runbook.includes('prior_four_source_bundle_sha256=')
  && runbook.includes('prior_four_source_bundle_byte_length=')
  && runbook.includes('restore accepts the recorded')
  && runbook.includes('install `RELEASE_SHA` only when it remains an ancestor')
  && runbook.includes('deploy-f27-section4-closures.yml')
  && runbook.includes('DEPLOY_REVIEWED_F27_SECTION4_CLOSURES')
  && runbook.includes('RESTORE_CAPTURED_F27_SECTION4_CLOSURES')
  && runbook.includes('must never substitute for this exact-four lane'),
'the runbook says plainly that §0/§1 prior-version capture is separate and the reviewed §4 lane is the only install deploy/restore mechanism');

// 2026-10-16, run 38933979961: production-write's deploy failed in 1.6 s and
// the only public line was "failed or was ambiguous". Each deploy now publishes
// the CLI's own reason through the trusted, allowlisted, redacting script, and
// the bundler image is pulled (by pinned digest, retried, ghcr.io as the
// same-bytes fallback) before any deploy, so docker run never pulls.
const reasonScriptPath = path.join(ROOT, 'scripts', 'ef-deploy-public-reason.js');
const { publicReason, MAX_LINES, MAX_CHARS, PREFIX } = require(reasonScriptPath);
const prePullBlock = blockOf('- name: Pre-pull the exact Edge Runtime bundler image (retried)');
const prePullAt = workflow.indexOf('- name: Pre-pull the exact Edge Runtime bundler image (retried)');
const cliVerifyAt = workflow.indexOf('- name: Verify exact Supabase CLI and Docker bundler');
const restoreStepAt = workflow.indexOf('- name: Restore the exact captured prior three');
let reasonWired = true;
for (const slug of EXACT_SLUGS) {
  const step = blockOf(`- name: Deploy and verify ${EXACT_SLUGS.indexOf(slug) + 1} of 3 - ${slug}`);
  const reasonAt = step.indexOf(`node "$GITHUB_WORKSPACE/operator/scripts/ef-deploy-public-reason.js" \\\n              "$F27_PRIVATE_DIR/${slug}-deploy.log" || true`);
  const errorAt = step.indexOf(`echo "::error::The reviewed ${slug} deployment failed or was ambiguous"`);
  const deployAt = step.indexOf(`supabase functions deploy ${slug} \\`);
  if (!(deployAt >= 0 && reasonAt > deployAt && errorAt > reasonAt)) reasonWired = false;
}
ok(reasonWired && occurrences(workflow, /ef-deploy-public-reason\.js/g).length === 3,
  'each of the three deploy steps publishes the CLI reason from the trusted operator copy before its error line');

ok(prePullAt > cliVerifyAt && prePullAt < firstDeployAt && prePullAt < restoreStepAt
  && /if: inputs\.operation == 'deploy-reviewed-release' \|\| inputs\.operation == 'restore-captured-prior-three'/.test(prePullBlock)
  && !/secrets\./.test(prePullBlock)
  && /EXPECTED_EDGE_RUNTIME_TAG: v1\.73\.13\n/.test(workflow)
  && /EXPECTED_EDGE_RUNTIME_AMD64_DIGEST: sha256:[0-9a-f]{64}\n/.test(workflow)
  && prePullBlock.includes('for registry in public.ecr.aws ghcr.io; do')
  && prePullBlock.includes('pinned="$registry/supabase/edge-runtime@$EXPECTED_EDGE_RUNTIME_AMD64_DIGEST"')
  && prePullBlock.includes('docker tag "$pinned" "$image"')
  && prePullBlock.includes('image="public.ecr.aws/supabase/edge-runtime:$EXPECTED_EDGE_RUNTIME_TAG"')
  && prePullBlock.includes('for delay in 0 10 30 60; do')
  && prePullBlock.includes(`grep -aoE '"edge-runtime":"[0-9][0-9.]*"' "$cli_path"`)
  && prePullBlock.includes('SUPABASE_INTERNAL_IMAGE_REGISTRY')
  && prePullBlock.includes('release/supabase/.temp/edge-runtime-version')
  && !/docker pull[^\n]*:\$EXPECTED_EDGE_RUNTIME_TAG/.test(prePullBlock),
'the bundler image is pulled by its pinned digest, retried, from ECR then the same-digest ghcr.io copy, before any deploy or restore, with no secret');

const fakeRef = 'abcdefghijklmnopqrst';
const pullRefused = publicReason([
  'Bundling Function: production-write',
  `Using project ${fakeRef} at https://supabase.com/dashboard/project/${fakeRef}/functions?tab=x`,
  "Unable to find image 'public.ecr.aws/supabase/edge-runtime:v1.73.13' locally",
  'docker: Error response from daemon: toomanyrequests: Data limit exceeded.',
  'failed to bundle function: exit 125',
].join('\n'), { projectRef: fakeRef });
ok(pullRefused[0] === `${PREFIX}stage: reached Docker bundling`
  && pullRefused.some(line => line.includes('toomanyrequests: Data limit exceeded'))
  && pullRefused[pullRefused.length - 1] === `${PREFIX}failed to bundle function: exit 125`
  && pullRefused.length <= MAX_LINES
  && pullRefused.every(line => line.startsWith(PREFIX) && line.length <= PREFIX.length + MAX_CHARS)
  && !pullRefused.join('\n').includes(fakeRef)
  && !pullRefused.join('\n').includes('Using project'),
'a refused image pull names itself publicly: stage, daemon reason and exit code, never the project ref or an unlisted line');

// Built at run time so no token-shaped string sits in the repository.
const fakeToken = ['sbp', '_', '0'.repeat(40)].join('');
const fakeJwt = ['eyJ' + 'hbGciOiJub25lIn0', 'eyJ' + 'zdWIiOiJ4In0', 'c2ln'].join('.');
const secretsLeak = publicReason([
  `{"_tag":"Error","error":{"code":"UnknownError","message":"unexpected deploy status 401: token=${fakeToken} for ${fakeRef}"}}`,
  `Error: Bearer ${fakeJwt} rejected; also ${fakeJwt} for owner@example.com`,
  '::error::injected workflow command',
  '259 | `),q8H=(H,$)=>{Forbidden Unauthorized',
  'x'.repeat(5000) + ' Forbidden',
].join('\n'), { projectRef: '' });
const leakText = secretsLeak.join('\n');
ok(leakText.includes('UnknownError: unexpected deploy status 401')
  && !/sbp_|eyJ|owner@example\.com|abcdefghijklmnopqrst/.test(leakText)
  && !/(^|\n)::/.test(leakText)
  && !leakText.includes('injected workflow command')
  && !leakText.includes('q8H')
  && secretsLeak.every(line => line.length <= PREFIX.length + MAX_CHARS),
'the reason is redacted (tokens, JWTs, e-mail, ref-shaped words), JSON CLI errors are unwrapped, and source excerpts or workflow commands never print');

const nothingKnown = publicReason(`Some private line with ${fakeRef}\nanother one`, { projectRef: fakeRef });
ok(nothingKnown.length === 1 && nothingKnown[0] === `${PREFIX}no recognised CLI failure line (2 lines in the private log)`,
  'an unrecognised failure prints only a line count, never a line');

const missingLog = spawnSync(process.execPath, [reasonScriptPath, path.join(ROOT, 'no-such-deploy.log')], { encoding: 'utf8' });
ok(missingLog.status === 0 && missingLog.stdout === `${PREFIX}the private deploy log was not written\n`,
  'the reason script never fails the step itself and says so when the log is missing');

if (failures) {
  console.error(`\n${failures} F27 Section 4 deploy-lane check(s) failed`);
  process.exit(1);
}
console.log('\nF27 Section 4 deploy-lane checks passed');
