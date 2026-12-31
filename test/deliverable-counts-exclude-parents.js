'use strict';
/*
 * A BATCH PARENT IS NOT WORK — AND EVERY PLACE THAT COUNTS MUST KNOW IT.
 *
 * The B1 import writes a deliverable row for the parent issue itself and files
 * it inside the batch, so nothing about a parent row's SHAPE says "not work".
 * 75 of 535 open rows are that today (docs/ops/OPEN_REPAIRS.md item 50), and
 * every consumer that counts deliverables has had to learn it independently.
 * Three learned it the hard way, one at a time:
 *
 *   1. the browser Create Post editor pool — a parent row inflated its
 *      assignee's load, skewing the freest-editor suggestion;
 *   2. the gateway `autoAssigneeForIntake` — the same skew, server side, which
 *      had to be fixed symmetrically or the two would disagree;
 *   3. `_calFetchNativeBatchPostCounts` — found 2026-08-27 by this file's own
 *      sweep. It decides which batches rank LAST as empty, and the ranking
 *      exists because an empty twin was being offered above the sibling
 *      holding the work. Measured live the same day: 317 of 402 active
 *      batches counted their own parent, and 60 showed as populated while
 *      holding ZERO real posts — the exact rows the ranking was built to sink
 *      never sank.
 *
 * Three instances of one defect is a class, not a coincidence. The fix each
 * time is local and easy; the failure is that a new consumer has no way to
 * KNOW. So this suite does two things: it executes the third fix, and it holds
 * a REGISTRY of every site that reads more than one deliverable row. A new
 * aggregation site fails this file until somebody writes down which side of
 * the line it is on — which is the only mechanism here that prevents a fourth.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const gateway = fs.readFileSync(
  path.join(ROOT, 'supabase', 'functions', 'production-write', 'index.ts'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

// ---- 1. the third fix, EXECUTED -------------------------------------------
const from = html.indexOf('function _calNativeParentUuids(');
const to = html.indexOf('/* Which view is currently open for a given surface.');
ok(from > -1 && to > from, 'the count helpers are findable (harness is not vacuous)');

/* The real function, with only its network read stubbed — the rows it would
   have fetched are handed in instead, shaped exactly as the live view returns
   them. */
/* The counter also reads each row's highest ordinal now (2026-09-08), and
   that reader is declared ABOVE this slice, so it is pulled in by name rather
   than by widening the slice into unrelated code. */
const ordinalFrom = html.indexOf('function _calNativeTitleOrdinal(');
const ordinalSrc = html.slice(ordinalFrom, html.indexOf('\n    }', ordinalFrom) + 6);
const ordinalRe = html.match(/const CAL_NATIVE_ORDINAL_RE = [^;]+;/)[0];
ok(ordinalFrom > -1 && ordinalSrc && ordinalRe, 'the ordinal reader is findable too');

const makeCounter = rows => new Function('_prodRestRows',
  ordinalRe + '\n' + ordinalSrc + '\n' + html.slice(from, to)
    + '\nreturn { _calFetchNativeBatchPostCounts, _calNativeParentUuids };')(
  async () => rows);

/* The measured shape: one batch whose only deliverable row IS its own parent,
   and one holding a real paired post plus its parent. */
const batches = [
  { id: 'b-empty', linear_parent_ids: { video: { uuid: 'p-empty' }, graphics: { uuid: 'p-empty' } } },
  { id: 'b-real', linear_parent_ids: { video: { uuid: 'p-real' }, graphics: { uuid: 'p-real' } } },
  { id: 'b-numbered', linear_parent_ids: { video: { uuid: 'p-num' }, graphics: { uuid: 'p-num' } } },
];
/* Titles matter since 2026-09-08: the ordinal is read back out of them.
   `b-empty` holds ONLY its parent, and that parent is titled like a child --
   the shape Codex raised on #1353, and a reachable one now that batch names
   are typed by hand. `b-numbered` has no numbered children at all, which is a
   measured ZERO and not an unknown. */
const rows = [
  { batch_id: 'b-empty', card_id: '', id: 'd1', linear_issue_uuid: 'p-empty', title: 'Video 50' },
  { batch_id: 'b-real', card_id: '', id: 'd2', linear_issue_uuid: 'p-real', title: 'Client A · 7 Aug 2026' },
  { batch_id: 'b-real', card_id: 'card-9', id: 'd3', linear_issue_uuid: 'vid-1', title: 'Video 4 — Launch hook' },
  { batch_id: 'b-real', card_id: 'card-9', id: 'd4', linear_issue_uuid: 'gra-1', title: 'Thumbnail 4 — Launch hook' },
  { batch_id: 'b-numbered', card_id: 'card-3', id: 'd5', linear_issue_uuid: 'x-1', title: 'Some free-form row' },
];

(async () => {
  const scope = makeCounter(rows);
  /* Two maps since 2026-09-08: the post COUNT the picker ranks on, and each
     batch's highest ORDINAL, which the Create Post receipt previews an append
     from. They are deliberately not the same number. */
  const { counts, ordinals } = await scope._calFetchNativeBatchPostCounts(batches);

  ok(counts.get('b-empty') === 0,
    'a batch holding only its own parent row counts ZERO posts — 60 live batches were counting 1');
  ok(counts.get('b-real') === 1,
    'and a real paired post still counts once, both halves sharing one card');

  /* Inversion: without the exclusion the empty batch reads as populated, which
     is precisely how it escaped the empty-ranking for months. */
  const naive = makeCounter(rows);
  const parentless = batches.map(b => ({ id: b.id }));
  const naiveCounts = (await naive._calFetchNativeBatchPostCounts(parentless)).counts;
  ok(naiveCounts.get('b-empty') === 1,
    'strip the parent map and the same batch reads as populated again — the assertion above is doing work');

  /* THE TWO MEASURES MUST NOT SHARE A FILTER (Codex P2 on #1353).
     `production_intake_append` scans every row in the batch whose title
     matches the child syntax, parents included -- it has no parent exclusion
     at all -- so a parent titled `Video 50` has consumed 50 as far as the RPC
     is concerned, and a receipt that skipped it would preview 1 while the RPC
     allocated 51. The COUNT still excludes that same row, because a parent is
     not a post in its own batch. Same row, opposite treatment, on purpose. */
  ok(ordinals.get('b-empty') === 50,
    'a parent row titled like a child still advances the ORDINAL, matching the RPC scan that never excluded it');
  ok(counts.get('b-empty') === 0,
    'while that same row is still excluded from the post COUNT');
  ok(ordinals.get('b-real') === 4,
    'a named child counts its number, and the pair sharing a card counts it once');
  /* A measured zero is an answer. Absent means the read never covered it, and
     only that renders as an ellipsis in the receipt. */
  ok(ordinals.get('b-numbered') === 0,
    'a batch with no numbered children measures ZERO, so the receipt previews Video 1 as the RPC would');
  ok(ordinals.has('b-numbered') && ordinals.has('b-empty') && ordinals.has('b-real'),
    'every batch the read covered gets an entry, so PRESENT means measured and ABSENT means never read');

  ok(scope._calNativeParentUuids(batches).size === 3,
    'the parent set is derived from the batch rows already in hand — no second network read to be correct');
  ok(scope._calNativeParentUuids([{ id: 'x' }, null, { id: 'y', linear_parent_ids: 'not an object' }]).size === 0,
    'and a batch with no parent map, or a malformed one, contributes nothing rather than throwing');

  // ---- 2. the registry: no new consumer counts parents by accident --------
  /* Enclosing-function names for every site that reads MORE THAN ONE
     deliverable row. Single-row lookups by id are deliberately out of scope: a
     parent row fetched by its own id is a legitimate target, not a miscount. */
  const enclosing = (source, index) => {
    const head = source.slice(0, index);
    const marks = [...head.matchAll(/(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/g)];
    return marks.length ? marks[marks.length - 1][1] : '(top level)';
  };
  /* Counted PER OCCURRENCE, not collapsed to a set of names.
   *
   * The first version of this sweep stored bare function names, which Codex
   * caught on review: a SECOND query added inside an already-registered
   * function would have been silently accepted, so the guard did not actually
   * guard the thing it advertised. Every site now carries how many qualifying
   * queries its function is known to hold, and a mismatch fails — adding a
   * query anywhere forces a line here, which is the whole mechanism. */
  const sitesIn = (source, pattern, qualifies) => {
    const found = new Map();
    for (const match of source.matchAll(pattern)) {
      if (qualifies && !qualifies(source, match.index)) continue;
      const name = enclosing(source, match.index);
      found.set(name, (found.get(name) || 0) + 1);
    }
    return found;
  };

  /* Browser: every mention of the deliverables view. Deliberately broad — a
     miss here is a fourth instance, a false positive is one registry line. */
  const browserSites = sitesIn(html, /production_deliverables_browser_v1/g);
  /* Gateway: MULTI-ROW selects only, over the table OR the browser view — the
     view gained a gateway reader on 2026-08-27 (autoAssigneeForIntake's parent
     read, which must use the view because raw_issue_parent_id exists nowhere
     else), and a sweep that only watched from("deliverables") would have let
     every future view read through unregistered. A read pinned to one id
     cannot miscount, because a parent row fetched by its own id is a
     legitimate target rather than noise in a total — so those are out of
     scope by construction, not by anybody's judgement. */
  const gatewaySites = sitesIn(gateway, /from\("(?:deliverables|production_deliverables_browser_v1)"\)\s*\n?\s*\.select\(/g, (source, index) => {
    const tail = source.slice(index, index + 420);
    const singleById = (tail.includes('maybeSingle()') || (tail.includes('.eq("id"') && !tail.includes('count:')))
      && !tail.includes('.in("id"');
    return !singleById;
  });

  /* THE REGISTRY. Every entry is a decision somebody made on the record: how
     many qualifying queries that function holds, and which side of the line
     they are on. PARENT_AWARE excludes batch-parent rows; EXEMPT does not,
     with the reason it does not need to. */
  const PARENT_AWARE = {
    _tdyTrialV2Smm: [1, 'the SMM\'s Today for v2 trial cards (trial version card, step 1b, added 2026-11-10): it reads the video work items of named v2 trial cards by client_slug and card_id, then drops any whose linear_issue_uuid another row names as raw_issue_parent_id (_tdyParentIds, as child() does) before listing one per card; a failed parent read lists none of them'],
    _calLegacyVideoEditorPool: [2, 'freest-editor suggestion, PROVIDER lane — the count read plus the parent-uuid read it excludes with. Renamed 2026-09-08 when the native lane moved to the gateway; the body is byte-for-byte what _calNativeVideoEditorPool held'],
    _calFetchNativeBatchPostCounts: [1, 'empty-batch ranking — excludes parents via the batch parent map'],
    _tdyLoad: [2, 'the Today tab (added 2026-09-27): the SMM open and cleared reads. Every row passes child(), which drops a row whose linear_issue_uuid another row names as raw_issue_parent_id, before it is listed or counted'],
    _tdyEdits: [3, 'the editor half of the Today tab, its own function since 2026-12-30 so an admin who still edits gets it too: the editor open and cleared reads, where every row passes the same child() filter as _tdyLoad. The third (OPEN_REPAIRS 587, 2026-10-29) is the editor\'s review-stage video read for trial reels: its rows join the same parent-uuid read and pass the same real() filter before _tdyTrialAsks lists any'],
    _tdyGoWaits: [1, 'Today, Going out (added 2026-12-23): the assignee of work items named by the cards of the next days, by id, for the first name on the ping button; it counts nothing'],
    _tdyReadySince: [1, 'Today, No date yet (added 2026-12-24): when the work items named by finished posts without a day got their status, by id, for the words "Ready since"; it counts nothing'],
    _tdyParentIds: [1, 'the parent-uuid read that _tdyLoad excludes with; it reads only raw_issue_parent_id and counts nothing'],
    /* handleIntakeEditorOptions and autoAssigneeForIntake HELD two queries
       each until 2026-09-19 and now hold none: the open-work read plus its
       parent-uuid read became one SQL aggregate,
       production_native_intake_open_load, because the parent population had
       reached 3,232 rows against PostgREST's 1,000-row cap and the picker
       refused the truncated answer. The registry's job is unchanged -- if
       either function ever reads deliverable rows again it lands here
       UNREGISTERED -- and the exclusion they used to do is asserted against
       the SQL below and in test/editor-count-excludes-parents.js. */
  };
  const EXEMPT = {
    clean: [2, 'the name the sweep gives the <head> boot script (the last function declared before it). Its two mentions are early reads that only start a request sooner, each after the staff check passes. (1) The Today early read (added 2026-09-30, OPEN_REPAIRS 295): it starts the same first-page reads _tdyLoad makes. Nothing is counted or listed there: _tdyLoad takes each answer by exact URL and runs it through child(), which drops batch parents, before anything is listed or counted. (2) The SyncLinear early read (added 2026-10-01, test/synclinear-early-read.js): it starts page one of the live deliverables read _prodLoadData makes, byte for byte the same URL. Nothing is counted or listed there either: _prodRestPage hands the page to the same _prodRestRows walk, and the rows go through _prodAdapter exactly as when the page asked for them itself'],
    _prodBrowserProjectionRows: [3, 'Two safe-view reads plus an exact missing-column error identifier; loads the Production TREE, where parent rows ARE the parent nodes — removing them orphans every imported child. Their overdue treatment is withheld by the display gate (_prodRowOverdue) instead'],
    _prodBrowserProjectionMissing: [1, 'an error classifier — matches the view name inside a failure detail, reads nothing'],
    wlFetchNativeMetadata: [1, 'Workload metadata keyed by issue id; the board filters is_sub_issue upstream, so a batch parent never reaches this call'],
    _wlFetchArchiveMarkerRows: [2, 'the archive-marker read added 2026-09-21 for OPEN_REPAIRS 229, plus the comment above it naming the view. It reads only rows carrying archive/delete markers and counts, sums and ranks nothing: its one caller, _wlArchivedNativeIds, intersects the answer with the snapshot\'s is_sub_issue id set, so a batch parent never reaches the returned set, and the answer is a set of ids to HIDE rather than any total. The same reasoning as wlFetchNativeMetadata directly above'],
    reclaimMirrorBatches: [1, 'counts a displaced batch to decide whether it is EMPTY enough to archive — there the parent row is precisely what must be counted'],
    handleEntityOperation: [1, 'resolves ONE entity by its link column with limit 2, purely to detect ambiguity; it is not a total of anybody work'],
    handleIntakeCreate: [4, 'append planning. The ordinal is derived from titles matching the Video N / Thumbnail N pattern, which a batch parent title never matches, so parents cannot shift the numbering; the other reads are keyed by explicit id lists'],
    _prodAssetDefaultEvidence: [1, 'names the browser view in a COMMENT explaining why no asset column is readable from it, and reads nothing at all. Same false positive as _prodBrowserProjectionMissing, and the same answer: the sweep is deliberately broad, so a false positive costs one registry line'],
    handleBatchDescriptionWrite: [1, 'the SAME TEAM FALLBACK as handleBatchAssetWrite, for the same reason and by deliberate copy: a post description is read by every sibling on every team, `batches.team` is null on 303 of 1,644 batches, and authorizing on that column alone is what made the folder slots unwritable by anyone. Selects only `team`, counts nothing, sums nothing, and is never written back -- a batch parent among those rows contributes the team its siblings already do, so it cannot skew a value that is not a total (added 2026-09-01 with production_batch_description_write)'],
    handleBatchAssetWrite: [1, 'the TEAM FALLBACK, added 2026-08-31 after the round-3 tester found Raw footage and Frame folder unsaveable by anyone on any post: `batches.team` is null on 303 of 1,644 batches, and both the gateway permission check and production_assert_authority refused on it. It selects only `team`, takes the first row that carries one, counts nothing and sums nothing -- a batch parent among those rows would contribute the same team its siblings do, so it cannot skew a value that is not a total. It is deliberately NOT written back: repairing the column belongs to intake, and guessing one in on a read path is how a wrong value becomes permanent'],
    assetSnapshot: [2, 'the POST ROSTER and the BUCKET OCCUPANTS, both added 2026-09-05 when the 2026-09-01 child-batch borrow was replaced. The first selects `batch_id` for every row of the post -- found by the parent uuid from either direction, pinned to the same client -- purely to learn which batch rows the post keeps its links on; measured that day, of 1,138 posts 44 span more than one. The second selects `batch_id,linear_issue_uuid,raw_issue_parent_id` for the rows sitting in those candidate buckets, to learn which buckets belong to this post ALONE, and is asked only when the post spans more than one. Neither counts, sums or ranks anything: the first de-duplicates ids and resolves per slot in a deterministic order, the second builds a set of bucket ids to EXCLUDE as write targets. A parent among the rows is not a hazard in either -- it contributes a batch id its siblings already contribute, or a post key that is this post\'s own'],
    _arxItemRead: [1, 'restore of an archived card (added 2026-09-29): reads ONE work item by its own id, for its status and clock, so the restore can guard its move with expected values. Nothing is counted, summed or ranked, and a batch parent is never the row asked for'],
    _arxItemStatus: [1, 'archive and restore (added 2026-12-23): reads ONE work item by its own id, to see whether the card\'s own save already moved it before the page moves it. Nothing is counted, summed or ranked, and a batch parent is never the row asked for'],
    _calWorkEnsure: [1, 'the Calendar work item hover card (added 2026-10-13): one read of the cards\' own deliverable ids (id=in.(...)), cached for two minutes, to show each item\'s status, assignee, due date and last update when its SyncLinear link is hovered. Nothing is counted, summed or ranked, and a batch parent is never one of the ids asked for -- cards carry sub-issue ids only'],
    _whoLoad: [1, 'the name on the card (added 2026-12-24): reads the open calendar\'s own work items by id (id=in.(...)), for the person each one has, at most every 30 seconds. Nothing is counted, summed or ranked, and a batch parent is never a card\'s work item'],
    _dfLeftBehind: [1, 'the due date that follows a moved post (added 2026-12-23): reads the moved cards\' own work items by id (id=in.(...)), for their status, due date and clock. Nothing is counted, summed or ranked, and a batch parent is never a card\'s work item'],
    _trlSetCardLink: [1, 'trial reels (added 2026-10-27): reads ONE video sub-issue by its own id for its client and updated_at, the clock today\'s Production attach needs. Nothing is counted, summed or ranked, and a batch parent is never the row asked for -- a card carries its video sub-issue id only'],
    handleBatchFilesRead: [1, 'the file links behind the sub-issue pills, read per batch. It is a LIST, not a total: nothing is counted, summed or ranked, and each row is emitted only if it has a file, so a batch parent among the rows would at worst contribute one more pill to a list that is already about individual issues. A synthetic parent has no deliverable row at all, and a real hierarchy parent that carries a file is a row whose file a reader would legitimately want to open'],
  };

  const registered = Object.assign({}, PARENT_AWARE, EXEMPT);
  const drift = [];
  for (const [name, count] of [...browserSites, ...gatewaySites]) {
    const entry = registered[name];
    if (!entry) { drift.push(`${name}: UNREGISTERED (${count} quer${count === 1 ? 'y' : 'ies'})`); continue; }
    if (entry[0] !== count) drift.push(`${name}: registered ${entry[0]}, found ${count}`);
  }
  for (const name of Object.keys(registered)) {
    if (!browserSites.has(name) && !gatewaySites.has(name)) drift.push(`${name}: registered but no longer present`);
  }
  ok(drift.length === 0,
    'every deliverable-aggregation query is registered, and no function has gained or lost one'
    + (drift.length ? ' — DRIFT: ' + drift.join('; ') : ''));
  ok(browserSites.size > 0 && gatewaySites.size > 0,
    'the sweep actually found sites in both files (harness is not vacuous)');
  /* The property Codex named, proven rather than asserted: plant a SECOND
     query inside a function that is ALREADY registered, and the sweep must
     report drift for it. The first version of this file keyed on names alone
     and would have absorbed it silently. */
  const anchor = 'const parentUuids = _calNativeParentUuids(rowsIn);';
  ok(html.includes(anchor), 'the seed anchor exists (harness is not vacuous)');
  const seededHtml = html.replace(anchor,
    anchor + '\n        const smuggled = await _prodRestRows("production_deliverables_browser_v1", "id", "", 1000, 1);');
  const seededSites = sitesIn(seededHtml, /production_deliverables_browser_v1/g);
  ok(seededSites.get('_calFetchNativeBatchPostCounts') === 2
    && browserSites.get('_calFetchNativeBatchPostCounts') === 1,
    'a second query smuggled into an already-registered function is COUNTED, so the registry catches it');

  /* And the three that must exclude really do, checked in their own source
     rather than taken on the registry's word. */
  /* End boundary re-pointed 2026-09-08: `_calNativeEditorDisclaimer` was
     deleted with the paragraph it built, and indexOf returning -1 quietly
     turned this slice into "everything but the last character" -- green, and
     measuring nothing. */
  /* Re-pointed 2026-09-08 at the PROVIDER loader: `_calNativeVideoEditorPool`
     is now the gateway-first wrapper in front of it and holds no deliverable
     read of its own, so slicing from there ran through BOTH functions and blew
     the bound. The parent exclusion this asserts lives, unchanged, in the
     loader that still does the PostgREST reads. */
  const poolSrc = html.slice(html.indexOf('function _calLegacyVideoEditorPool('), html.indexOf('const CAL_NATIVE_MAX_INTAKE_ITEMS'));
  ok(poolSrc.length > 0 && poolSrc.length < 8000, 'the editor-pool slice is bounded (harness is not vacuous)');
  ok(/raw_issue_parent_id/.test(poolSrc) && /parentUuids\.has/.test(poolSrc),
    'the editor pool still excludes parent rows');
  const countSrc = html.slice(from, to);
  ok(/parentUuids\.has\(String\(row && row\.linear_issue_uuid/.test(countSrc),
    'the batch post count excludes parent rows');
  /* Bounded by the NEXT function, not by a magic character count. A fixed
     4000-char window silently stopped covering the parent-uuid read as soon as
     the function grew past it (2026-09-14, the auto-assign opt-out): the slice
     still existed, the regex still ran, and the check failed for a property
     that had not changed. Brace matching ends where the function ends, so it
     cannot drift again. The same failure mode the pool slice was re-pointed
     for. */
  const assignStart = gateway.indexOf('async function autoAssigneeForIntake(');
  let assignEnd = -1;
  for (let i = gateway.indexOf('{', assignStart), depth = 0; i < gateway.length; i++) {
    if (gateway[i] === '{') depth++;
    else if (gateway[i] === '}' && --depth === 0) { assignEnd = i + 1; break; }
  }
  const assignSrc = gateway.slice(assignStart, assignEnd);
  ok(assignStart >= 0 && assignEnd > assignStart && assignSrc.length < 8000,
    'the auto-assign slice covers exactly that function (harness is not vacuous)');
  /* The gateway's half of the exclusion moved into SQL on 2026-09-19. What
     this asserts is the same property in its new home: the auto-assign takes
     the aggregate, and the aggregate excludes parents. */
  ok(/intakeOpenLoad\(supabase, "video", "assignee_load_unavailable"\)/.test(assignSrc)
    && !/parentUuids/.test(assignSrc),
    'the gateway auto-assign counts through the SQL aggregate and holds no parent set of its own');
  const openLoadSql = fs.readFileSync(
    path.join(ROOT, 'migrations', '2026-09-19-native-intake-open-load.sql'), 'utf8');
  ok(/raw_issue_parent_id is not null/.test(openLoadSql)
    && /not exists \(/.test(openLoadSql),
    'and that aggregate excludes parent rows, symmetrically with the browser loader');

  if (failures) {
    console.error(`\n${failures} deliverable-count check(s) failed`);
    process.exit(1);
  }
  console.log('\ndeliverable counts exclude batch parents — all sites registered');
})();
