'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  classifyDeliverable,
  linkageGaps,
  summarize,
  summarizeWebhooks,
} = require('../scripts/linear-deliverables-reconcile-lib');
const {
  batchParentEntries,
  batchParentId,
  expectedParentIdForDeliverable,
  isRetryableSupabaseRead,
} = require('../scripts/linear-deliverables-reconcile');

function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL linear-deliverables-reconcile:', msg);
    process.exit(1);
  }
}

const member = { id: '00000000-0000-0000-0000-000000000001', name: 'Fixture Editor', linear_user_id: 'lin_user_known' };
const memberById = new Map([[member.id, member]]);
const memberByLinearId = new Map([[member.linear_user_id, member]]);
const baseIssue = {
  id: 'lin_issue_1',
  identifier: 'VID-TST',
  title: 'Fixture title',
  dueDate: '2026-07-09',
  priority: 2,
  state: { id: 'state_progress', name: 'In Progress', type: 'started' },
  assignee: { id: 'lin_user_known', name: 'Fixture Editor' },
  parent: { id: 'lin_parent' },
  comments: { nodes: [{ id: 'lin_comment_1' }] },
};
const baseDeliverable = {
  id: 'del_fixture',
  identifier: 'VID-TST',
  team: 'video',
  kind: 'video',
  title: 'Fixture title',
  status: 'in_progress',
  due_date: '2026-07-09',
  priority: 2,
  assignee_id: member.id,
  origin: 'calendar',
  linear_issue_uuid: 'lin_issue_1',
  linear_raw: JSON.stringify({ issue: { parent: { id: 'lin_parent' } } }),
};

const parentShape = {
  linear_parent_ids: {
    video: { uuid: 'parent_video' },
    graphics: { uuid: 'parent_graphics' },
  },
};
ok(batchParentEntries(parentShape).length === 2, 'object-keyed batch parents are both preserved');
ok(batchParentId(parentShape, 'video') === 'parent_video', 'video batch parent resolves from object shape');
ok(batchParentId(parentShape, 'gra') === 'parent_graphics', 'graphics batch parent resolves from object shape');
ok(expectedParentIdForDeliverable(
  { title: ' Batch title ', team: 'video' },
  { name: 'batch title', ...parentShape },
) === '', 'title-matched batch-parent deliverable is never assigned itself as parent');
ok(expectedParentIdForDeliverable(
  { title: 'Child title', team: 'video' },
  { name: 'Batch title', ...parentShape },
) === 'parent_video', 'non-parent deliverable still resolves the team batch parent');
ok(isRetryableSupabaseRead(429) && isRetryableSupabaseRead(500) && isRetryableSupabaseRead(503),
  'Supabase throttles and server failures are retryable reads');
ok(!isRetryableSupabaseRead(400) && !isRetryableSupabaseRead(404),
  'Supabase client errors fail closed without retry');

function classify(deliverablePatch, issuePatch, extra = {}) {
  return classifyDeliverable({
    deliverable: Object.assign({}, baseDeliverable, deliverablePatch || {}),
    linearIssue: Object.assign({}, baseIssue, issuePatch || {}),
    events: extra.events || [{ action: 'mirror_in_comment_add', payload: { linear_comment_id: 'lin_comment_1' } }],
    memberById,
    memberByLinearId,
    stateUuidMap: { state_progress: 'in_progress', state_scheduled: 'scheduled' },
    authority: extra.authority || 'linear',
  });
}

let r = classify();
ok(r.diffs.length === 0, 'matching row has no real diffs');
ok(r.tolerated.length === 0, 'matching row has no tolerated diffs');
ok(r.repairs.length === 0, 'matching row has no repairs');

r = classify({ origin: 'samples', status: 'approved' }, { state: { id: 'state_scheduled', name: 'Scheduled' } });
ok(r.diffs.length === 0, 'sample scheduled state is not a real diff');
ok(r.tolerated.some(t => t.reason === 'clamped_sample_state'), 'sample scheduled state is tolerated as clamped');

r = classify({ due_date: '2026-07-07' });
ok(r.diffs.length === 0, 'two-day due-date churn is not a real diff');
ok(r.tolerated.some(t => t.reason === 'due_date_roller_or_plus_2d_churn'), 'two-day due-date churn is tolerated');

r = classify({ status: 'approved', linear_raw: JSON.stringify({ refused_stale_regress: true, issue: { parent: { id: 'lin_parent' } } }) });
ok(r.diffs.length === 0, 'refused stale Linear regress is not a real diff');
ok(r.tolerated.some(t => t.reason === 'refused_stale_regress'), 'refused stale Linear regress is counted as tolerated');

r = classify({}, { state: { id: 'state_unknown', name: 'Mystery' } }, { events: [] });
ok(r.diffs.some(d => d.reason === 'unmapped_state'), 'unmapped state without raw refusal is a real diff');

r = classify({ linear_raw: JSON.stringify({ unmapped_state: { id: 'state_unknown' }, issue: { parent: { id: 'lin_parent' } } }) }, { state: { id: 'state_unknown', name: 'Mystery' } }, { events: [] });
ok(r.diffs.length === 0, 'previously refused unmapped state is tolerated');
ok(r.tolerated.some(t => t.reason === 'unmapped_state_refused'), 'unmapped-state refusal is tracked as tolerated');

r = classify({}, { assignee: { id: 'lin_user_ghost', name: 'Ghost User' } });
ok(r.diffs.length === 0, 'unknown assignee does not count as real diff');
ok(r.repairs.some(p => p.reason === 'unknown_assignee'), 'unknown assignee lands on repair list');

r = classify({ title: 'Old title' });
ok(r.diffs.some(d => d.field === 'title'), 'title mismatch is a real diff');

r = classify({}, { parent: { id: 'different_parent' } });
ok(r.diffs.some(d => d.field === 'parent'), 'parent mismatch is a real diff');

r = classify({}, { archivedAt: '2026-07-07T00:00:00Z' });
ok(r.diffs.some(d => d.field === 'archived_deleted'), 'Linear archive marker is surfaced as a real diff');

r = classify({}, { comments: { nodes: [] } });
ok(r.diffs.some(d => d.reason === 'engine_comment_missing_in_linear'), 'missing engine-tracked comment id is a real diff');

r = classify({}, {}, {
  events: [{
    action: 'comment_add',
    payload: {
      comment: {
        id: 'linear:lin_comment_1',
        linear_comment_id: 'lin_comment_1',
        native_comment_id: 'lin_comment_1',
      },
    },
  }],
});
ok(!r.diffs.some(d => d.field === 'comments'),
  'normalized Production comment events compare by native Linear id, not their local linear: row id');

const gaps = linkageGaps({
  calendarPosts: [{ id: 'card_fixture', client: 'fixture-client', status: 'active', linear_issue_id: 'https://linear.example/VID-TST', video_deliverable_id: '' }],
  sampleReviews: [{ id: 'sample_fixture', client: 'fixture-client', status: 'active', graphic_linear_issue_id: 'https://linear.example/GRA-TST', graphic_deliverable_id: '' }],
});
ok(gaps.length === 2, 'linkage lane counts linked cards missing deliverable ids');
ok(gaps.some(g => g.source === 'calendar' && g.component === 'video'), 'calendar video linkage gap classified');
ok(gaps.some(g => g.source === 'samples' && g.component === 'graphic'), 'samples graphic linkage gap classified');

const s = summarize([classify({ title: 'Old title' }), classify({ due_date: '2026-07-07' }), classify({}, { assignee: { id: 'lin_user_ghost' } })], gaps);
ok(s.diff_count === 1, 'summary separates real diff count');
ok(s.tolerated_count === 1, 'summary separates tolerated count');
ok(s.repair_list_size === 1, 'summary separates repair-list size');
ok(s.linkage_count === 2, 'summary includes linkage count');

const { buildPlan, summaryMarkdown } = require('../scripts/linear-deliverables-reconcile');
const planWithResidue = buildPlan({
  deliverables: [],
  allDeliverables: [],
  members: [],
  events: [],
  calendarPosts: [{ id: 'card_archive', client: 'fixture-client', status: 'active', linear_issue_id: 'VID-ARCH', video_deliverable_id: '' }],
  sampleReviews: [],
  linearArchive: [{ linear_uuid: 'lin_arch', identifier: 'VID-ARCH', state: 'Posted' }],
  prodAuthority: { video: 'linear', graphics: 'linear' },
  linearIssues: new Map(),
  webhooks: [],
});
ok(planWithResidue.summary.linkage_count === 1, 'raw linkage count still includes classified residue');
ok(planWithResidue.summary.linkage_actionable === 0, 'archive-only residue is not linkage-actionable for the flip gate');
ok(/Card linkage actionable \| 0/.test(summaryMarkdown(planWithResidue, 'start', 'finish')),
  'summary markdown exposes linkage_actionable as the gate number');

const wh = summarizeWebhooks([
  { enabled: true, resourceTypes: ['Issue', 'Comment'], team: { key: 'VID' } },
  { enabled: false, resourceTypes: ['Issue'], team: { key: 'GRA' } },
]);
ok(wh.checked === 2, 'webhook probe checks VID/GRA webhooks');
ok(wh.disabled === 1, 'webhook probe counts disabled webhooks');
ok(wh.missing_comment_resource === 1, 'webhook probe counts missing Comments resource');

const script = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'linear-deliverables-reconcile.js'), 'utf8');
ok(/rpc\/\$\{name\}/.test(script) && /deliverable_write/.test(script), 'healing path must call the deliverable_write RPC');
ok(/Object\.assign\(\{\}, r\.row \|\| \{\}, \{ id: r\.id \}, r\.patch\)/.test(script),
  'healing RPC payload must merge patch onto the existing deliverable row');
ok(/track_b_f27_write_authorization/.test(script)
  && /const authorityGeneration = await f27WriteAuthorizationGeneration\(r\.team\)/.test(script)
  && /track_b_f27_requeue/.test(script)
  && /p_authority_generation: authorityGeneration/.test(script)
  && /_f27_authority_generation: authorityGeneration/.test(script)
  && /_f27_legacy_parity: false/.test(script),
  'outbound healing obtains the current team generation for fenced requeue and enqueue');
ok(!/from\("deliverables"\)\.update|from\('deliverables'\)\.update|PATCH[\s\S]{0,80}deliverables/.test(script), 'reconciler must not directly update deliverables');
ok(/source: 'reconcile'/.test(script), 'summary/healing events must use source=reconcile');
ok(/webhooks\(first: 100\)/.test(script) && /missing_comment_resource/.test(script),
  'reconciler must include Linear webhook enabled/resource probe');
ok(/const IDENTIFIER_FILTER = clean\(args\.get\('identifier'\)\)\.toUpperCase\(\)/.test(script)
  && /d\.identifier \|\| d\.linear_identifier/.test(script),
  'reconciler must support an opt-in identifier scope for TEST-only healing');

// The GitHub workflow that ran this reconciler was deleted on 2026-12-14 (the Linear exit retired it and
// GitHub allows Actions only to build, test or deploy the code). What its checks protected still lives in
// the script itself: it never heals without an explicit apply, and it refuses to run without its secrets.
ok(!fs.existsSync(path.join(__dirname, '..', '.github', 'workflows', 'linear-deliverables-reconcile.yml')),
  'the reconciler workflow stays deleted');
ok(/const APPLY = process\.argv\.includes\('--apply'\) \|\| \/\^\(1\|true\|yes\)\$\/i\.test\(process\.env\.APPLY \|\| ''\)/.test(script),
  'the script apply default is false: it heals only with --apply or APPLY=true');

const fixtureRun = spawnSync(process.execPath, [
  path.join(__dirname, '..', 'scripts', 'linear-deliverables-reconcile.js'),
  '--fixtures=' + path.join(__dirname, 'fixtures', 'linear-deliverables-reconcile.json'),
], { encoding: 'utf8' });
ok(fixtureRun.status === 0, 'reconciler script must run in CI-safe dry-run fixture mode');
ok(/Mode: dry-run/.test(fixtureRun.stdout) && /Deliverables checked \| 1/.test(fixtureRun.stdout),
  'fixture dry-run must produce a summary without live secrets');
ok(/Linear webhooks disabled \| 0/.test(fixtureRun.stdout), 'fixture dry-run must include webhook probe metrics');

console.log('linear-deliverables-reconcile checks passed');
