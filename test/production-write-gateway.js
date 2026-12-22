'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const edge = read('supabase/functions/production-write/index.ts');
const lowLevel = read('supabase/functions/_shared/b4-write.ts');
const dataModel = read('migrations/2026-07-06-b1-linear-data-model.sql');
const migration = read('migrations/2026-07-12-write-ui-outbox-parity.sql');
const descriptionMigration = read('migrations/2026-07-23-f202-production-descriptions.sql');
const createMigration = read('migrations/2026-07-23-f203-production-issue-create.sql');
const fixPackFlags = read('migrations/2026-07-13-write-ui-fix-pack-flags.sql');
const inbound = read('supabase/functions/linear-inbound/index.ts');
const inboundEchoProof = read('supabase/functions/linear-inbound/f27-echo.mjs');
const selectedLabelPagesSource = read('supabase/functions/production-write/selected-label-pages.mjs');
const linearOutbound = read('supabase/functions/linear-outbound/index.ts');
const config = read('supabase/config.toml');
let failures = 0;

function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

/* COMMENT-AWARE, and it has to be.
 *
 * The quote-only version read an apostrophe inside a `/* *\/` comment as an
 * opening string and swallowed every brace after it, so on 2026-08-31 a comment
 * reading "the batch's own stamp" reported `unclosed handleProductionCreate` --
 * naming a function three declarations away from the actual edit, twice, before
 * the cause was obvious. That is the same unknowable-assertion shape this
 * estate has been clearing all week: a true statement about where the scanner
 * stopped, mistaken for a statement about where the problem is.
 *
 * The convention of writing apostrophe-free comments works right up until
 * someone does not know it. Understanding comments costs eight lines and stops
 * relying on that. */
function extractFunction(name, bodyMarker = '{') {
  const marker = 'function ' + name + '(';
  let start = edge.indexOf(marker);
  if (start < 0) throw new Error('missing ' + name);
  if (edge.slice(start - 6, start) === 'async ') start -= 6;
  const bodyStart = edge.indexOf(bodyMarker, start);
  if (bodyStart < 0) throw new Error('missing body marker for ' + name);
  const brace = bodyStart + bodyMarker.length - 1;
  let depth = 0, quote = '', escaped = false, comment = '';
  for (let index = brace; index < edge.length; index++) {
    const char = edge[index], next = edge[index + 1];
    if (comment) {
      if (comment === 'line' && char === '\n') comment = '';
      else if (comment === 'block' && char === '*' && next === '/') { comment = ''; index++; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { comment = 'line'; index++; continue; }
    if (char === '/' && next === '*') { comment = 'block'; index++; continue; }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return edge.slice(start, index + 1);
  }
  throw new Error('unclosed ' + name);
}

(async () => {
  const policy = await import(pathToFileURL(path.join(
    ROOT,
    'supabase',
    'functions',
    'production-write',
    'policy.mjs',
  )).href);
  const selectedPages = await import(pathToFileURL(path.join(
    ROOT,
    'supabase',
    'functions',
    'production-write',
    'selected-label-pages.mjs',
  )).href);
  const linearCreateIds = await import(pathToFileURL(path.join(
    ROOT,
    'supabase',
    'functions',
    '_shared',
    'linear-create-id.mjs',
  )).href);

  ok(policy.normalizeOperation('status') === 'status'
    && policy.normalizeOperation('comment') === 'comment'
    && policy.normalizeOperation('due') === 'due'
    && policy.normalizeOperation('assignee') === 'assignee'
    && policy.normalizeOperation('labels') === 'labels'
    && policy.normalizeOperation('description') === 'description'
    && policy.normalizeOperation('create') === 'create'
    && policy.normalizeOperation('intake_create') === 'intake_create'
    && policy.normalizeOperation('archive') === '',
  'gateway exposes the existing operations plus F201 labels, F202 descriptions, and F203 create');

  ok(policy.roleCompatible('admin', 'admin')
    && policy.roleCompatible('smm', 'smm')
    && policy.roleCompatible('creative', 'editor')
    && policy.roleCompatible('creative', 'designer')
    && !policy.roleCompatible('smm', 'admin'),
  'staff key family must match the active roster role');

  // `mine` is the creative's own row. Since the owner's 2026-08-17 ruling the
  // status VALUE is no longer what makes a creative write legal — ownership and
  // team are. client_approval, once refused here, is now a legal target on own
  // work; the peer case below is what still fails closed.
  const mine = { currentStatus: 'in_progress', targetAssigneeId: 'member-self', actorMemberId: 'member-self' };
  const peers = { currentStatus: 'in_progress', targetAssigneeId: 'member-peer', actorMemberId: 'member-self' };
  ok(policy.staffOperationAllowed('creative', 'comment', 'VID', 'video')
    && policy.staffOperationAllowed('creative', 'status', 'video', 'VID', 'smm_approval', mine)
    && policy.staffOperationAllowed('creative', 'status', 'video', 'video', 'client_approval', mine)
    && !policy.staffOperationAllowed('creative', 'status', 'video', 'video', 'client_approval', peers)
    // Owner request 2026-12-15: own-team reassignment, also on a peer's row, never cross-team.
    && policy.staffOperationAllowed('creative', 'assignee', 'video', 'video', '', mine)
    && policy.staffOperationAllowed('creative', 'assignee', 'graphics', 'graphics', '', peers)
    && !policy.staffOperationAllowed('creative', 'assignee', 'graphics', 'video', '', mine)
    && !policy.staffOperationAllowed('creative', 'labels', 'video', 'video')
    && !policy.staffOperationAllowed('creative', 'description', 'video', 'video')
    && !policy.staffOperationAllowed('creative', 'create', 'video', 'video')
    && !policy.staffOperationAllowed('creative', 'comment', 'video', 'graphics'),
  'creative writes are limited to own-team work/status/comment and cannot change labels, descriptions, or create issues');

  ok(policy.clientOperationAllowed('comment', 'client_approval', '')
    && policy.clientOperationAllowed('status', 'client_approval', 'approved')
    && policy.clientOperationAllowed('status', 'tweak', 'tweak')
    && !policy.clientOperationAllowed('status', 'smm_approval', 'approved')
    && !policy.clientOperationAllowed('labels', 'client_approval', '')
    && !policy.clientOperationAllowed('description', 'client_approval', '')
    && !policy.clientOperationAllowed('create', 'client_approval', '')
    && !policy.clientOperationAllowed('due', 'client_approval', ''),
  'client token permits only own-thread comments and client-legal transitions, never labels, descriptions, or create');

  ok(policy.legacyParityAllowed('calendar', 'status')
    && policy.legacyParityAllowed('calendar', 'comment')
    && policy.legacyParityAllowed('calendar', 'intake_create')
    && policy.legacyParityAllowed('sxr', 'status')
    && policy.legacyParityAllowed('submission', 'intake_create')
    && !policy.legacyParityAllowed('production', 'status')
    && !policy.legacyParityAllowed('calendar', 'due')
    && !policy.legacyParityAllowed('sxr', 'intake_create'),
  'legacy parity is a closed surface/operation allowlist');

  ok(policy.browserCredentialTestOverride(true, 'staff-role-key', '')
    && policy.browserCredentialTestOverride(true, '', 'client-review-token')
    && !policy.browserCredentialTestOverride(true, '', '')
    && !policy.browserCredentialTestOverride(false, 'staff-role-key', 'client-review-token'),
  'staff keys and client tokens cannot request the service-only TEST override');

  ok(JSON.stringify(policy.projectIdsForTeam({ video: 'project-v', graphics: { id: 'project-g' } }, 'VID'))
      === JSON.stringify(['project-v'])
    && JSON.stringify(policy.projectIdsForTeam([{ team: 'GRA', project_id: 'project-g' }], 'graphics'))
      === JSON.stringify(['project-g'])
    && policy.projectIdsForTeam(['legacy-a', 'legacy-b'], 'video').length === 0
    && policy.projectIdsForTeam({ video: { backup: 'metadata-project' } }, 'video').length === 0
    && JSON.stringify(policy.projectIdsForTeam({ video: { id: 'project-v', note: 'metadata-project' } }, 'video')) === JSON.stringify(['project-v'])
    && JSON.stringify(policy.projectIdsForTeam({ video: { id: 'project-a', project_id: 'project-b' } }, 'video')) === JSON.stringify(['project-a', 'project-b'])
    && policy.projectIdsForTeam({ team: 'video', metadata: 'metadata-project' }, 'video').length === 0,
  'only tagged native project mappings are accepted, and conflicting aliases stay ambiguous');

  const id1 = await policy.deterministicNativeId('del', 'request-123', 'video:0');
  const id2 = await policy.deterministicNativeId('del', 'request-123', 'video:0');
  const id3 = await policy.deterministicNativeId('del', 'request-123', 'video:1');
  ok(id1 === id2 && id1 !== id3 && /^del_[0-9a-f-]{36}$/.test(id1),
    'native ids are deterministic per request/item without minting a human identifier');
  const linearCreateId1 = await linearCreateIds.deterministicLinearCreateId('write-ui:create:fixture');
  const linearCreateId2 = await linearCreateIds.deterministicLinearCreateId('write-ui:create:fixture');
  ok(linearCreateId1 === linearCreateId2
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(linearCreateId1)
    && /deterministicLinearCreateId/.test(edge)
    && /deterministicLinearCreateId/.test(linearOutbound),
  'gateway and outbound share one deterministic Linear create UUID implementation');

  ok(policy.validRequestId('epoch-write-0001') === 'epoch-write-0001'
    && policy.validRequestId('short') === ''
    && policy.validRequestId('../unsafe-value') === '',
  'dedup request ids are bounded and syntax checked');
  ok(policy.validDateOrNull('2026-02-28')
    && policy.validDateOrNull('2024-02-29')
    && !policy.validDateOrNull('2026-02-29')
    && !policy.validDateOrNull('2026-02-31'),
  'due dates must be real UTC calendar dates');
  ok(JSON.stringify(policy.canonicalLabelIds(['label-z', 'label-a', 'label-z']))
      === JSON.stringify(['label-a', 'label-z'])
    && JSON.stringify(policy.canonicalLabelIds([])) === JSON.stringify([])
    && policy.canonicalLabelIds('label-a') === null
    && policy.canonicalLabelIds(['../unsafe']) === null
    && policy.canonicalLabelIds(['label-a', 7]) === null,
  'label replacement accepts only one canonical, sorted, complete Linear-ID set');
  const markdownDescription = '  # Heading\n\n- exact whitespace  \n';
  ok(policy.canonicalDescription(markdownDescription) === markdownDescription
    && policy.canonicalDescription('') === ''
    && policy.canonicalDescription(7) === null
    && policy.canonicalDescription(null) === null
    && policy.canonicalDescription('before\0after') === null
    && policy.canonicalDescription('x'.repeat(policy.MAX_DESCRIPTION_LENGTH + 1)) === null,
  'description validation preserves exact Markdown and accepts only bounded PostgreSQL-safe strings, including an empty clear');

  const selectedLabel = (id, name = id, teamId = 'team-video') => ({
    id,
    name,
    color: '#123456',
    description: null,
    archivedAt: null,
    isGroup: false,
    team: { id: teamId },
  });
  const selectedPage = (nodes, hasNextPage, endCursor, issueId = 'issue-1', teamId = 'team-video') => ({
    issue: {
      id: issueId,
      team: { id: teamId },
      labels: { nodes, pageInfo: { hasNextPage, endCursor } },
    },
  });
  const firstHundredLabels = Array.from(
    { length: 100 },
    (_, index) => selectedLabel(`label-${String(index).padStart(3, '0')}`),
  );
  const selectedCalls = [];
  const completeSelected = await selectedPages.collectCompleteSelectedLabels({
    issueId: 'issue-1',
    expectedTeamId: 'team-video',
    maxPages: 5,
    fetchPage: async after => {
      selectedCalls.push(after);
      if (after == null) return selectedPage(firstHundredLabels, true, 'cursor-1');
      if (after === 'cursor-1') return selectedPage([selectedLabel('label-100')], false, null);
      throw new Error('unexpected cursor');
    },
  });
  ok(completeSelected.labels.length === 101
    && completeSelected.ids[0] === 'label-000'
    && completeSelected.ids[100] === 'label-100'
    && JSON.stringify(selectedCalls) === JSON.stringify([null, 'cursor-1']),
  'selected labels merge more than one independent page into one complete canonical set');

  async function selectedPageErrorKind(work) {
    try {
      await work();
      return '';
    } catch (error) {
      return error instanceof selectedPages.SelectedLabelPageError ? error.kind : 'unexpected';
    }
  }
  const truncatedKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 1,
      fetchPage: async () => selectedPage([selectedLabel('label-a')], true, 'cursor-1'),
    }));
  const malformedKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 2,
      fetchPage: async () => selectedPage([{ ...selectedLabel('label-a'), name: '' }], false, null),
    }));
  const emptyCursorKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 2,
      fetchPage: async () => selectedPage([selectedLabel('label-a')], true, ''),
    }));
  const repeatedCursorKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 3,
      fetchPage: async after => after == null
        ? selectedPage([selectedLabel('label-a')], true, 'cursor-1')
        : selectedPage([selectedLabel('label-b')], true, 'cursor-1'),
    }));
  const changedIdentityKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 3,
      fetchPage: async after => after == null
        ? selectedPage([selectedLabel('label-a')], true, 'cursor-1')
        : selectedPage([selectedLabel('label-b', 'B', 'team-other')], false, null, 'issue-1', 'team-other'),
    }));
  const duplicateKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 3,
      fetchPage: async after => after == null
        ? selectedPage([selectedLabel('label-a')], true, 'cursor-1')
        : selectedPage([selectedLabel('label-a')], false, null),
    }));
  const ambiguousPageKind = await selectedPageErrorKind(() =>
    selectedPages.collectCompleteSelectedLabels({
      issueId: 'issue-1',
      expectedTeamId: 'team-video',
      maxPages: 2,
      fetchPage: async () => selectedPage([selectedLabel('label-a')], 'false', null),
    }));
  ok(truncatedKind === 'incomplete'
    && malformedKind === 'invalid'
    && emptyCursorKind === 'incomplete'
    && repeatedCursorKind === 'incomplete'
    && changedIdentityKind === 'identity'
    && duplicateKind === 'invalid'
    && ambiguousPageKind === 'incomplete',
  'selected-label pagination returns no partial success for truncation, malformed nodes, cursor faults, identity drift, duplicates, or ambiguous page state');
  ok(/for \(let page = 0; page < maxPages; page\+\+\)/.test(selectedLabelPagesSource)
    && /pageInfo\.hasNextPage === false/.test(selectedLabelPagesSource)
    && /pageInfo\.hasNextPage !== true/.test(selectedLabelPagesSource)
    && /cursors\.has\(cursor\)/.test(selectedLabelPagesSource)
    && /byId\.has\(label\.id\)/.test(selectedLabelPagesSource),
  'selected-label collector is bounded and fails closed on every incomplete or duplicate page envelope');

  const legacyNow = Date.UTC(2026, 6, 13, 23, 59, 59); // Mon 2026-07-13 in America/Guatemala
  const fridayNow = Date.UTC(2026, 6, 17, 12, 0, 0);   // Fri 2026-07-17 in America/Guatemala
  ok(policy.overdueStatusBumpDate('2026-07-01', legacyNow) === '2026-07-14'
    && policy.overdueStatusBumpDate('2026-07-01', fridayNow) === '2026-07-20'
    && policy.overdueStatusBumpDate('2026-07-13', legacyNow) === ''
    && policy.overdueStatusBumpDate('2026-07-14', legacyNow) === ''
    && policy.overdueStatusBumpDate('invalid', legacyNow) === '',
  'overdue bump moves a past due date to the next working day on the America/Guatemala policy day, skipping weekends (Fri rescue lands Monday)');
  ok(policy.overdueStatusBumpEnabled({ enabled: false }) === false
    && policy.overdueStatusBumpEnabled({ enabled: true }) === true
    && policy.overdueStatusBumpEnabled({}) === true
    && policy.overdueStatusBumpEnabled({ enabled: 'false' }) === true
    && policy.overdueStatusBumpEnabled(false) === true
    && policy.overdueStatusBumpEnabled(null) === true,
  'overdue bump is default-on and only exact object enabled:false disables it');

  const overdueReaderContext = {
    OVERDUE_STATUS_BUMP_FLAG: 'write_ui_overdue_due_bump',
    overdueStatusBumpPolicyEnabled: policy.overdueStatusBumpEnabled,
  };
  vm.createContext(overdueReaderContext);
  vm.runInContext(extractFunction('overdueStatusBumpEnabled')
    .replace('supabase: SupabaseClient', 'supabase')
    .replace(': Promise<boolean>', '')
    .replace(/\(data as JsonMap\)/g, 'data'), overdueReaderContext);
  const flagClient = (result, thrown) => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => { if (thrown) throw thrown; return result; } }),
      }),
    }),
  });
  ok(await overdueReaderContext.overdueStatusBumpEnabled(flagClient({ data: { value: { enabled: false } }, error: null })) === false
    && await overdueReaderContext.overdueStatusBumpEnabled(flagClient({ data: { value: { enabled: true } }, error: null })) === true
    && await overdueReaderContext.overdueStatusBumpEnabled(flagClient({ data: { value: 'malformed' }, error: null })) === true
    && await overdueReaderContext.overdueStatusBumpEnabled(flagClient({ data: null, error: { message: 'offline' } })) === true
    && await overdueReaderContext.overdueStatusBumpEnabled(flagClient(null, new Error('network down'))) === true,
  'missing, malformed, read-error, and thrown flag reads keep the overdue bump on without rejecting status writes');
  ok(/write_ui_overdue_due_bump/.test(fixPackFlags)
    && /\{"enabled":true\}/.test(fixPackFlags)
    && /linear_outbound_pending_age_alert/.test(fixPackFlags)
    && /\{"minutes":30\}/.test(fixPackFlags)
    && /on conflict \(key\) do nothing/.test(fixPackFlags),
  'fix-pack runtime controls seed additively with bump on and a 30-minute age threshold');

  ok(/credentialMode\(key, token\)/.test(edge)
    && /credentials === "ambiguous"[\s\S]{0,80}ambiguous_credentials/.test(edge),
    'both-auth-header ambiguity is rejected');
  ok(/matchingRoleForKey\(key\)/.test(edge)
    && /normalizeActor\(req\.headers\.get\("x-syncview-actor"\)\)/.test(edge)
    && /matches\.length !== 1/.test(edge)
    && !/body\.(actor|member_id)/.test(edge),
  'staff auth uses the secret family plus one exact compatible active roster actor only');
  ok(/\.from\("client_access"\)[\s\S]{0,180}\.select\("slug,review_token"\)/.test(edge)
    && /timingSafeEqual\(token, stored\)/.test(edge)
    && /client_scope_mismatch/.test(edge),
  'client tokens are timing-safe and scoped to the target client');
  ok(/actorName: clean\(client\.display_name\)/.test(edge)
    && /actorKey: `client:\$\{client\.slug\}`/.test(edge)
    && /author_name: principal\.actorName/.test(edge)
    && /author_key: principal\.actorKey/.test(edge),
  'client comments use a stable server-side client principal, never free text or transport');
  ok(!/auth_enforcement/.test(edge),
    'global permissive auth cannot weaken the fail-closed gateway');
  const browserOverrideGuardPos = edge.indexOf('browserCredentialTestOverride(body.test_override, key, token)');
  const staffPrincipalPos = edge.indexOf('if (credentials === "staff") {');
  const clientPrincipalPos = edge.indexOf('if (credentials === "client") {');
  const authorityBypassPos = edge.indexOf('const authority = principal.testOnly ? "syncview"');
  ok(browserOverrideGuardPos > 0
    && /browserCredentialTestOverride\(body\.test_override, key, token\)[\s\S]{0,120}invalid_test_override/.test(edge)
    && browserOverrideGuardPos < staffPrincipalPos
    && browserOverrideGuardPos < clientPrincipalPos
    && staffPrincipalPos < clientPrincipalPos
    && clientPrincipalPos < authorityBypassPos
    && !/deriveBrowserTestScope/.test(edge),
  'staff/client TEST override is rejected before principal auth and cannot reach the authority bypass');
  ok(/body\.test_override === true[\s\S]{0,320}serviceTestOverrideAllowed\(key, token, body\.confirm, await serviceRoleRequest\(req\)\)/.test(edge)
    && /isCanonicalActiveTestClient\(client\.active, client\.kind\)/.test(edge)
    && /uniqueActiveTestClient/.test(edge),
  'legitimate TEST mode requires service authentication, explicit confirmation, and an active TEST client');
  ok(/B4_TEST_PROJECT_BY_TEAM/.test(edge)
    && /parseJson\(raw \|\| "\{\}"\)/.test(edge)
    && /raw\.split\(","\)/.test(edge)
    && /if \(!projectId\)/.test(edge)
    && /if \(!allowlist\.has\(projectId\)\)/.test(edge)
    && /test_project_mapping_unavailable/.test(edge),
  'TEST intake uses one secret-selected allowlisted project per team and fails closed when absent');

  // B2 Slice 8: Linear is never an authority. The live prod_authority flag
  // is still read and anything but exactly "syncview" fails closed (503).
  ok(/async function authorityFor\(supabase: SupabaseClient, team: string\): Promise<"syncview"> \{[\s\S]{0,160}team_authority_unknown[\s\S]{0,200}\.eq\("key", "prod_authority"\)[\s\S]{0,300}=== "syncview"\) return "syncview";\s*if \(authority === "linear"\) throw new GatewayError\(409, "team_is_linear_authoritative"\);\s*throw new GatewayError\(503, "authority_unavailable"\);\s*\}/.test(edge),
  'server authority reads the live flag, passes only exactly syncview, and fails closed on linear, missing or malformed');
  ok(/const SURFACES = new Set\(\["production", "workload", "calendar", "sxr", "submission"\]\)/.test(edge)
    && /surface === "workload"[\s\S]{0,120}operation !== "due"[\s\S]{0,80}invalid_surface_operation/.test(edge)
    && /surface === "workload" && operation === "due" && !clean\(body\.expected_updated_at\)/.test(edge),
  'Workload opens only the guarded native due operation and requires the independent deliverable CAS cursor');
  ok(/body\.legacy_parity === true/.test(edge)
    && /legacy_parity: legacyParity/.test(edge),
  'legacy parity is requested by the caller but derived and stamped by the server');
  ok(/function authorityLane\([\s\S]{0,200}\): boolean \{\s*if \(requestedParity\) throw new GatewayError\(409, "legacy_parity_not_allowed"\);\s*return false;\s*\}/.test(edge)
    && !/linear_legacy_parity_enabled|assertLegacyParityEnabled/.test(edge)
    && /parityByTeam\[team\] = false;/.test(edge),
  'every legacy parity request is refused; no parity lane or parity gate remains');
  ok(/\.rpc\("track_b_f27_write_authorization", \{[\s\S]{0,80}p_team: normalizedTeam/.test(edge)
    && /authorization\.ok !== true/.test(edge)
    && /Number\.isSafeInteger\(generation\)/.test(edge)
    && /generationByTeam\[team\] = await f27WriteAuthorizationGeneration\(supabase, team\)/.test(edge),
  'normal, parity, mixed-intake, and TEST writes require a valid per-team F27 generation');
  ok((edge.match(/f27FencedPayload\(/g) || []).length >= 6
    && /\.\.\.payload,[\s\S]{0,100}_f27_authority_generation: generation,[\s\S]{0,100}_f27_legacy_parity: legacyParity/.test(edge),
  'every Production enqueue carries server-owned generation and lane markers after caller payload fields');
  ok(/\.rpc\("track_b_f27_write_authorization", \{[\s\S]{0,80}p_team: normalizedTeam/.test(lowLevel)
    && /_f27_authority_generation: authorityGeneration/.test(lowLevel)
    && /_f27_legacy_parity: false/.test(lowLevel)
    && /\.\.\.outboundPayload\(operation, patch, suppliedPayload\)/.test(lowLevel),
  'service-only low-level writers also overwrite reserved fence fields with server values');

  ok(/rpc\(supabase, "production_deliverable_write"/.test(edge)
    && /rpc\(supabase, "production_batch_write"/.test(edge)
    && /rpc\(supabase, "production_comment_write"/.test(edge),
  'all native changes use the ledger/outbox RPC family');
  ok(/actor: principal\.actorName/.test(edge)
    && /role: principal\.actorRole/.test(edge)
    && /ts: sourceEditedAt/.test(edge)
    && /source: "ui"/.test(edge),
  'events persist the authenticated actor, roster role, source, and edit clock');
  ok(/transport_actor: "production-write"/.test(edge)
    && /transport_role: "gateway"/.test(edge)
    && /production_comment_write/.test(edge),
  'comment transport identity stays separate from the stable author snapshot');

  // B2 Slice 8: production-write never invokes the linear-outbound function
  // (it is being deleted) -- not for TEST, not for parity, not in background.
  ok(!/functions\/v1\/linear-outbound/.test(edge)
    && !/WRITE_UI_LEGACY_PARITY|WRITE_UI_SYNCVIEW_LIVE|B4_TEST_ONLY"/.test(edge)
    && !/async function targetedDrain\(|targetedDrain\(/.test(edge),
  'no write path invokes the linear-outbound drainer in any form');
  ok(!/outboundLiveForDrain|scheduleSyncviewLiveDrains|linear_outbound_enabled/.test(edge)
    && !/waitUntil\(\(async \(\) =>/.test(edge),
  'no write schedules background drain work or reads the outbound flag');
  ok(/const mirror = notApplicableMirror\(\);\s*const mirrorPending = false;/.test(edge)
    && /\}, 200\);/.test(edge)
    && !/mirrorPending && awaitedDrain/.test(edge),
  'entity writes report the static not-applicable mirror with mirror_pending false and a plain 200');
  ok(/overdueStatusBumpDate\(existing\.due_date\)/.test(edge)
    && /overdueStatusBumpEnabled\(supabase\)/.test(edge)
    && !/overdue_bump_gate_unavailable/.test(edge)
    && /payload\.due_date = bumpedDueDate/.test(edge)
    && /fingerprintPatch = \{ \.\.\.patch \}/.test(edge),
  'status writes atomically carry the flag-gated server-derived bump while retries retain the caller fingerprint');
  /* A client re-approving an already-approved row is admitted as a no-op, so
     it must not carry the one side effect a client is separately denied. The
     bump is default-on when the flag is missing or unreadable, so a retry
     whose only purpose is repairing a stale calendar_posts row would otherwise
     move the canonical due date and mirror that move to Linear. Staff no-ops
     keep the legacy bump. */
  ok(/const clientStatusNoop = principal\.kind === "client"\s*\n\s*&& nextStatus === lower\(existing\.status\);/.test(edge)
    && /const bumpedDueDate = clientStatusNoop \? "" : overdueStatusBumpDate\(existing\.due_date\);/.test(edge),
  'a client status no-op suppresses the overdue due-date bump it is not permitted to make, and staff writes keep it');
  ok(/if \(!Object\.prototype\.hasOwnProperty\.call\(expected, "stateId"\)\) return false;/.test(inbound)
    && /clean\(objectAt\(issue\.state\)\.id\) === clean\(expected\.stateId\)/.test(inbound)
    && /hasOwnProperty\.call\(expected, "dueDate"\)/.test(inbound),
    'inbound echo proof requires both fields for a combined status and due bump');
  ok(/function notApplicableMirror\(\): JsonMap \{\s*return \{ attempted: false, acknowledged: true, not_applicable: true \};\s*\}/.test(edge)
    && (edge.match(/\.\.\.notApplicableMirror\(\)/g) || []).length >= 3
    && !/targetedFailure/.test(edge),
  'every mirror leg (single and per-plan arrays) is the static acknowledged not-applicable result');
  ok(/mirror_pending: mirrorPending/.test(edge) && /native_committed: true/.test(edge),
    'a committed native write reports mirror-pending state explicitly');
  // B2 Slice 8: the label catalog is native-only; the Linear catalog and
  // selected-label reads are gone, and a non-native catalog is held.
  ok(/lower\(body\.action\) === "labels_read"[\s\S]{0,100}handleLabelsRead/.test(edge)
    && !/issueLabels\(|SyncViewProductionSelectedLabels|collectCompleteSelectedLabels\(|linearLabelSnapshot|linearLabelCatalog/.test(edge)
    && /readNativeLabelCatalog\(supabase, nativeVersion, team\)/.test(extractFunction('handleLabelsRead'))
    && /complete: true/.test(extractFunction('handleLabelsRead')),
  'protected labels_read serves only the verified native catalog, with no Linear catalog or selection read');
  ok(/principal\.kind === "client"[\s\S]{0,80}operation_forbidden/.test(extractFunction('handleLabelsRead'))
    && /if \(config\.mode !== "native"\) throw new GatewayError\(503, "native_label_catalog_held"\);/.test(extractFunction('handleLabelsRead'))
    && /native_label_state_incomplete/.test(extractFunction('handleLabelsRead'))
    && /mergeLabelCatalog\(read\.catalog as JsonMap\[\], native\.labels\)/.test(extractFunction('handleLabelsRead'))
    && !/linearSelected|snapshot\./.test(extractFunction('handleLabelsRead')),
  'label reads deny clients, refuse as held unless native, and require complete native selected state for every caller including TEST');
  const nativeLabelsStart = edge.indexOf('function nativeLabelSnapshot(');
  const nativeLabelsEnd = edge.indexOf('\nfunction mergeLabelCatalog(', nativeLabelsStart);
  const nativeLabels = edge.slice(nativeLabelsStart, nativeLabelsEnd);
  ok(/labels\.length !== nodes\.length/.test(nativeLabels)
    && /hasOwnProperty\.call\(issue, "labelIds"\)/.test(nativeLabels)
    && /issueIds\.length !== rawIds\.length/.test(nativeLabels)
    && /clean\(value\) !== value/.test(nativeLabels)
    && /JSON\.stringify\(issueIds\) !== JSON\.stringify\(nodeIds\)/.test(nativeLabels),
  'native label state is complete only for unique valid nodes and an exact canonical labelIds/node-ID relation');
  ok(/operation === "labels"[\s\S]{0,220}canonicalLabelIds\(body\.label_ids\)/.test(edge)
    && /label_ids: labelIds, _intent_fingerprint: fingerprint/.test(edge)
    && /result = await rpc\(supabase, "production_labels_write", \{ p_row: existing, p_event: event \}\)/.test(edge)
    && /event\.expected_updated_at = clean\(body\.expected_updated_at\)/.test(edge)
    && /labelsReceipt = selectedLabelReceipt/.test(edge),
  'guarded labels write fingerprints one full set, commits canonical native nodes with CAS, and returns that selected set');
  const labelsWriteStart = edge.indexOf('} else if (operation === "labels") {');
  const labelsWriteEnd = edge.indexOf('\n  } else {', labelsWriteStart);
  const labelsWrite = edge.slice(labelsWriteStart, labelsWriteEnd);
  ok(/if \(!nativeLabelSnapshot\(existing\)\) throw new GatewayError\(409, "native_label_state_incomplete"/.test(labelsWrite)
    && /provider-mode catalog would need a Linear read[\s\S]{0,160}throw new GatewayError\(503, "native_label_catalog_held"\);/.test(labelsWrite)
    && !/snapshot\.selectedLabels|snapshot\.catalog/.test(labelsWrite)
    && /browserCredentialTestOverride\(body\.test_override, key, token\)[\s\S]{0,100}invalid_test_override/.test(extractFunction('authenticate')),
  'label replacement fails closed on incomplete native state and is held outside the native catalog; no caller (TEST included) bootstraps from Linear');

  const descriptionWriteStart = edge.lastIndexOf('} else if (operation === "description") {');
  const descriptionWriteEnd = edge.indexOf('\n    } else {', descriptionWriteStart);
  const descriptionWrite = edge.slice(descriptionWriteStart, descriptionWriteEnd);
  ok(descriptionWriteStart > 0
    && /body\.description !== undefined[\s\S]{0,120}parseJson\(body\.patch\)\.description/.test(descriptionWrite)
    && /canonicalDescription\(descriptionValue\)/.test(descriptionWrite)
    && /patch = \{ brief: description \}/.test(descriptionWrite)
    && /payload = \{ description \}/.test(descriptionWrite)
    && /fingerprintPatch = patch/.test(descriptionWrite)
    && !/\bclean\(|\.trim\(/.test(descriptionWrite),
  'guarded description writes preserve the exact Markdown string in native patch, outbox payload, and fingerprint');
  ok(/nullif\(v_row->>'brief', ''\)/.test(dataModel)
    && /brief = case when v_row \? 'brief' then excluded\.brief else d\.brief end/.test(dataModel)
    && !/btrim\(v_row->>'brief'\)/.test(dataModel),
  'the existing native deliverable RPC stores non-empty Markdown without trimming and treats only the exact empty string as clear');
  ok(/entity === "batch" && operation !== "comment"[\s\S]{0,100}unsupported_batch_operation/.test(edge)
    && /surface === "production" && operation !== "comment"[\s\S]{0,140}expected_updated_at/.test(edge)
    /* The PROPERTY, not the literal. This used to pin the exact two-way
       ternary and broke the day `component_fill` joined the create list --
       a create-class operation being added is not a description regression.
       What matters to THIS assertion is that `description` is not one of
       them, so it still emits `description_change`. */
    && /action: operation === "create"(?: \|\| operation === "[a-z_]+")*\s*\n?\s*\?\s*"create"\s*\n?\s*: `\$\{operation\}_change`/.test(edge)
    && !/action: operation === "create"(?: \|\| operation === "[a-z_]+")*"description"/.test(edge)
    && /function publicDescriptionRow[\s\S]{0,180}brief: typeof row\.brief === "string" \? row\.brief : null/.test(edge),
  'description stays deliverable-only, requires Production CAS, emits description_change audit, and has an exact brief response shape');
  ok(/create policy "protect production description event bodies"[\s\S]*as restrictive[\s\S]*for select[\s\S]*to anon, authenticated[\s\S]*using \(action is distinct from 'description_change'\)/.test(descriptionMigration)
    && /service-role-only mirror_outbox payload/.test(descriptionMigration)
    && /exact outbox payload remain unchanged/.test(descriptionMigration),
  'description_change audit rows retain the exact service-side handoff but are excluded from anon/authenticated reads');

  const createPrincipalScope = extractFunction('productionCreatePrincipalScope');
  const createScope = extractFunction('productionCreateScope');
  const createOptions = extractFunction('handleCreateOptions');
  const createAssignees = extractFunction('mappedCreateAssignees');
  const createHandler = extractFunction('handleProductionCreate');
  // The inline intent type has braces, and unrelated picker declarations may
  // follow replay. Bound the actual function body, not a later neighbor.
  const createReplay = extractFunction('productionCreateReplay', '): Promise<Response | null> {');
  ok(createReplay.endsWith('}') && createReplay.includes('mirror_pending: !acknowledged')
    && !createReplay.includes('function completeIntakeEditorRows(')
    && !createReplay.includes('function handleIntakeEditorOptions('),
  'replay inspection contains its complete body and excludes adjacent picker functions');
  const createFieldsStart = edge.indexOf('const PRODUCTION_CREATE_FIELDS = new Set([');
  const createFieldsEnd = edge.indexOf(']);', createFieldsStart);
  const createFields = edge.slice(createFieldsStart, createFieldsEnd);

  ok(/lower\(body\.action\) === "create_options"[\s\S]{0,100}handleCreateOptions/.test(edge)
    && /surfaceFor\(body\) !== "production"/.test(createOptions)
    && /productionCreateScope\(supabase, req, body\)/.test(createOptions)
    && /ok: true,[\s\S]{0,80}complete: true,[\s\S]{0,80}authority: scope\.authority,[\s\S]{0,80}catalog/.test(createOptions)
    && /staffOperationAllowed\(principal\.keyRole, "create", principal\.memberTeam, team\)/.test(createPrincipalScope)
    && /client\.active !== true/.test(createPrincipalScope)
    && /lower\(client\.kind\) === "test" && !principal\.testOnly/.test(createPrincipalScope)
    && /test_scope_service_only/.test(createPrincipalScope),
  'create_options is a protected Production-only complete catalog for an active Admin/SMM or exact service TEST scope');
  // F94: the create form and the manual picker consume one projection, and it
  // is the same projection the commit enforces.
  ok(/from\("team_members"\)/.test(createAssignees)
    && /\.select\("id,name,role,team,active,linear_user_id"\)/.test(createAssignees)
    && /\.eq\("active", true\)/.test(createAssignees)
    && /\.eq\("team", normalizedTeam\)/.test(createAssignees)
    && /eligibleAssigneeProjection\(rows, normalizedTeam, \{[\s\S]{0,200}providerMappingRequired[\s\S]{0,200}providerActiveFor/.test(createAssignees)
    && !/linear_user_id:/.test(createAssignees)
    // B2 Slice 8: the create catalog is the native catalog, never Linear's.
    && /Promise\.all\(\[[\s\S]{0,100}nativeCatalogOrHeld\(supabase, scope\.team\)[\s\S]{0,100}mappedCreateAssignees\(supabase, scope\.team\)/.test(createOptions)
    && /catalog,[\s\S]{0,40}assignees/.test(createOptions),
  'create_options returns only the eligible-assignee projection: ids and names, no Linear identity mapping');

  const principalPosition = createHandler.indexOf('productionCreatePrincipalScope(');
  const replayPosition = createHandler.indexOf('productionCreateReplay(');
  // B2 Slice 8 removed the unreachable create body after the unconditional
  // closure; the replay is now the last thing before that closure.
  const closedPosition = createHandler.indexOf('throw new GatewayError(403, "production_create_closed");');
  ok(principalPosition >= 0
    && replayPosition > principalPosition
    && closedPosition > replayPosition
    && /throw new GatewayError\(403, "production_create_closed"\);\s*\}$/.test(createHandler)
    && !/productionCreateScope\(|linearStateIdForCreate|production_issue_create"/.test(createHandler)
    && !/\b(linearRead|linearLabelsRequest|linearLabelCatalog|linearStateIdForCreate|authorityFor|authorityLane|f27WriteAuthorizationGeneration|targetedDrain|scheduleSyncviewLiveDrains|outboundLiveForDrain|fetch)\b/.test(createReplay)
    && !/\.(?:insert|update|upsert|delete)\(|\brpc\(/.test(createReplay),
  'an authenticated exact create replay returns before the create closure and performs native reads only, with no drain or write; nothing follows the closure');

  ok(/payload\.description !== intent\.description/.test(createReplay)
    && /JSON\.stringify\(payload\.label_ids\) !== JSON\.stringify\(intent\.labelIds\)/.test(createReplay)
    && /receiptPayload\.parent_deliverable_id/.test(createReplay)
    && /sameInstant\(outbox\.source_edited_at, intent\.sourceEditedAt\)/.test(createReplay)
    && /eventPayload\.actor_key\) === scope\.principal\.actorKey/.test(createReplay)
    && /redacted\.intent_fingerprint\) === fingerprint/.test(createReplay)
    && !/\brow\.(?:title|brief|status|status_at|assignee_id|due_date|updated_at)\b/.test(createReplay)
    && /row\.batch_id/.test(createReplay)
    && /row\.created_by/.test(createReplay)
    && /row\.linear_issue_uuid/.test(createReplay),
  'lost-response replay rejects body/receipt drift but permits later title, description, status, assignee, due-date, and updated-at edits');

  ok(/parentIdsForTeam\(batch\.linear_parent_ids, scope\.team\)/.test(createReplay)
    && /production_issue_container_create/.test(createReplay)
    && /eventPayload\.structural_only === true/.test(createReplay)
    && /currentLinearParentIssueId\(row\)/.test(createReplay)
    && /parentLinearIssueId\(parent\)/.test(createReplay)
    && /currentLinearParentIssueId\(parent\)/.test(createReplay)
    && /rowParentLinearId !== parentLinearId/.test(createReplay)
    && /outbox\.depends_on_id/.test(createReplay)
    && /mirror_pending: !acknowledged/.test(createReplay)
    && /attempted: false/.test(createReplay),
  'early replay proves root or child native structure and reports the durable mirror receipt without re-draining');
  ok(/targetStatus === "skipped" && lower\(conflict\.decision\) === "idempotency_conflict"/.test(createReplay)
    && /new GatewayError\(409, "idempotency_conflict"/.test(createReplay)
    && /native_committed: true/.test(createReplay)
    && /terminal_conflict: true/.test(createReplay),
  'exact create polling exposes a terminal deterministic Linear conflict with the already-committed native receipt');

  ok(/Object\.keys\(body\)\.some\(key => !PRODUCTION_CREATE_FIELDS\.has\(key\)\)/.test(createHandler)
    && !/"(?:origin|card_id|calendar|sample|batch_id|kind)"/.test(createFields)
    && /canonicalDescription\(body\.description\)/.test(createHandler)
    && /canonicalLabelIds\(body\.label_ids\)/.test(createHandler)
    && /validDateOrNull\(dueDate\)/.test(createHandler),
  'create still accepts only the ratified issue fields and validates their shape before the replay and closure');

  // The first-time create body (Linear state/label reads, parent validation,
  // create RPC, targeted drain) was unreachable behind the 403 closure and was
  // removed in B2 Slice 8. Pin that it stays gone rather than asserting on it.
  ok(!/async function productionCreateParentRoute\(|async function linearStateIdForCreate\(|async function validateCreateAssignee\(|validateLinearBatchParent/.test(edge)
    && !/rpc\(supabase, "production_issue_create"/.test(edge),
  'no first-time create body, Linear parent validation, or create RPC call remains behind the create closure');

  const migrationReplayStart = createMigration.indexOf('if v_replay then');
  const migrationReplayEnd = createMigration.indexOf(
    '\n\n  perform public.production_assert_authority(',
    migrationReplayStart,
  );
  const migrationReplay = createMigration.slice(migrationReplayStart, migrationReplayEnd);
  ok(/production_outbox_replay\(/.test(createMigration)
    && /o\.payload->>'_intent_fingerprint' = v_fingerprint/.test(migrationReplay)
    && /o\.source_edited_at is not distinct from nullif\(v_event->>'ts', ''\)::timestamptz/.test(migrationReplay)
    && /e\.payload->'outbound_redacted'->>'intent_fingerprint' = v_fingerprint/.test(migrationReplay)
    && /e\.payload->>'actor_key' = v_event->>'actor_key'/.test(migrationReplay)
    && /e\.payload->>'auth_kind' = v_event->>'auth_kind'/.test(migrationReplay)
    && /production_batch_parent_ids_for_team/.test(migrationReplay)
    && /production_issue_container_create/.test(migrationReplay)
    && /v_result\.linear_raw->'issue'->'parent'->>'id'/.test(migrationReplay)
    && /v_result\.linear_raw->'issue'->>'parentId'/.test(migrationReplay)
    && /v_parent\.linear_raw->'issue'->'parent'->>'id'/.test(migrationReplay)
    && !/v_result\.(?:title|brief|status|status_at|assignee_id|due_date|updated_at)/.test(migrationReplay),
  'database replay proves the original outbox/event fingerprint and immutable structure while allowing later mutable row edits');
  [
    ['title', /v_result\.title/],
    ['description', /v_result\.brief/],
    ['status', /v_result\.(?:status|status_at)/],
    ['due date', /v_result\.due_date/],
    ['assignee', /v_result\.assignee_id/],
    ['labels', /v_result\.linear_raw->'issue'->'(?:labelIds|labels)'/],
  ].forEach(([field, pattern]) => ok(!pattern.test(migrationReplay),
    `database exact replay remains valid after a later ${field} edit`));

  const createLockPosition = createMigration.indexOf("pg_advisory_xact_lock(hashtextextended('production-deliverable:'");
  const createBatchLockPosition = createMigration.indexOf("pg_advisory_xact_lock(hashtextextended('production-batch:'");
  const createReplayLookupPosition = createMigration.indexOf('v_replay := public.production_outbox_replay(');
  const createAuthorityPosition = createMigration.indexOf('perform public.production_assert_authority(');
  ok(/begin;/.test(createMigration)
    && /create or replace function public\.production_issue_create/.test(createMigration)
    && /grant execute on function public\.production_issue_create\(jsonb, jsonb, jsonb\)[\s\S]{0,40}to service_role/.test(createMigration)
    && !/\balter table\b|\bdrop constraint\b|\bcreate trigger\b/i.test(createMigration)
    && /v_result := public\.production_deliverable_write\(v_row, v_event\)/.test(createMigration)
    && /v_count <> 1 or v_outbox_id is null/.test(createMigration)
    && /production_create_batch_outbox_forbidden/.test(createMigration)
    && createMigration.indexOf('production_deliverable_write(v_row, v_event)') < createMigration.indexOf('update public.deliverable_events e')
    && /update public\.deliverable_events e[\s\S]{0,140}'outbound_redacted'/.test(createMigration)
    && /jsonb_typeof\(v_issue->'labels'->'nodes'\) is distinct from 'array'/.test(createMigration)
    && /select distinct node->>'id' as label[\s\S]{0,180}is distinct from v_payload->'label_ids'/.test(createMigration)
    && createLockPosition > 0
    && createBatchLockPosition > createLockPosition
    && createReplayLookupPosition > createBatchLockPosition
    && createAuthorityPosition > migrationReplayEnd
    && /not \(e\.payload \? 'outbound'\)/.test(migrationReplay),
  'F203 migration serializes exact retries, replays before authority, requires exact label nodes, enqueues one deliverable create only, and redacts public audit after enqueue');

  const reconcile = extractFunction('reconcileEntityOperation');
  const receiptReader = extractFunction('readOutboxReceipt');
  const entityHandlerStart = edge.indexOf('async function handleEntityOperation(');
  const entityHandlerEnd = edge.indexOf('\nasync function ensureBatch(', entityHandlerStart);
  const entityHandler = edge.slice(entityHandlerStart, entityHandlerEnd);
  const identityGuard = extractFunction('assertDeliverableIdentityWritable');
  const identityGuardPosition = entityHandler.indexOf('assertDeliverableIdentityWritable(supabase, existing)');
  const entityOperationBranchPosition = entityHandler.indexOf('if (operation === "comment")');
  ok(/identity_repair/.test(identityGuard)
    && /repairState === "resolved"/.test(identityGuard)
    && /resolved_linear_issue_id/.test(identityGuard)
    && /\.eq\("operation", "create"\)/.test(identityGuard)
    && /lower\(conflict\.decision\) === "idempotency_conflict"/.test(identityGuard)
    && /new GatewayError\(409, "identity_repair_required"/.test(identityGuard)
    && /read_only: true/.test(identityGuard)
    && identityGuardPosition > entityHandler.indexOf('authenticate(supabase, req, body, targetClientSlug)')
    && identityGuardPosition < entityOperationBranchPosition
    && identityGuardPosition < entityHandler.indexOf('f27WriteAuthorizationGeneration(')
    // The child-create route that also called this guard was removed with the
    // unreachable create body in B2 Slice 8; no other child route exists.
    && !/productionCreateParentRoute/.test(edge),
  'one authenticated fail-closed identity guard blocks every deliverable operation before enqueue');
  ok(/sync_state: clean\(row\.sync_state\)/.test(extractFunction('publicRow'))
    && /identity_repair_state: clean\(repair\.state\)/.test(extractFunction('publicRow'))
    && /identity_repair_reason: clean\(repair\.reason\)/.test(extractFunction('publicRow')),
  'gateway receipts expose only the public read-only repair state needed to quarantine the saved row');

  const quarantineStart = createMigration.indexOf(
    'create or replace function public.production_issue_create_quarantine(',
  );
  const quarantineEnd = createMigration.indexOf('\ncommit;', quarantineStart);
  const quarantineMigration = createMigration.slice(quarantineStart, quarantineEnd);
  ok(quarantineStart > 0
    && /pg_advisory_xact_lock\(hashtextextended\('production-deliverable:'/.test(quarantineMigration)
    && /v_outbox\.operation is distinct from 'create'/.test(quarantineMigration)
    && /v_outbox\.linear_result->'conflict'->>'decision'[\s\S]{0,80}'idempotency_conflict'/.test(quarantineMigration)
    && /'syncview_create_identity_repair_v1'/.test(quarantineMigration)
    && /set sync_state = 'error'/.test(quarantineMigration)
    && /jsonb_set\(v_raw, '\{identity_repair\}', v_marker, true\)/.test(quarantineMigration)
    && /production_create_identity_quarantined/.test(quarantineMigration)
    && /grant execute on function public\.production_issue_create_quarantine\(text, bigint\)[\s\S]{0,40}to service_role/.test(quarantineMigration)
    && !/set[\s\S]{0,120}linear_issue_uuid\s*=|set[\s\S]{0,120}linear_identifier\s*=|set[\s\S]{0,120}linear_issue_url\s*=/.test(quarantineMigration),
  'the additive F203 quarantine locks and marks only the one conflicted native identity, audits it, and cannot relink or erase the saved row');
  ok(/body\.reconcile_only === true/.test(entityHandler)
    && entityHandler.indexOf('reconcileEntityOperation(') < entityHandler.indexOf('const authority = principal.testOnly')
    && /historicalLegacyParity = body\.legacy_parity === true/.test(reconcile)
    && /authority = principal\.testOnly \? "syncview" : await authorityFor/.test(reconcile),
  'read-only reconciliation authenticates first, preserves the historical lane, and may report opposite current authority');
  ok(!/authorityLane\(|assertLegacyParityEnabled\(|targetedDrain\(|\brpc\(|linearRead\(/.test(reconcile)
    && !/\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(reconcile + receiptReader + extractFunction('findReceiptComment') + extractFunction('currentEntityRow')),
  'reconcile-only path contains reads only and cannot invoke authority gates, RPCs, drainers, or mutations');
  ok(/"committed_exact" \| "absent" \| "conflict"/.test(edge)
    && /outcome: receipt\.outcome/.test(reconcile)
    && /receipt\.outcome === "conflict" \? 409 : 200/.test(reconcile)
    && /comment: receipt\.outcome === "committed_exact"/.test(reconcile)
    && /canonicalCommentMatchesReceipt\([\s\S]{0,120}canonicalComment,[\s\S]{0,120}expectedComment,[\s\S]{0,120}receipt\.row\?\.comment_id/.test(reconcile),
  'receipt contract is explicit tri-state and returns canonical comments only for an exact commit');
  ok(/stable actorKey/.test(receiptReader)
    && /expected\.actor_key/.test(receiptReader)
    && /payload\._intent_fingerprint/.test(receiptReader)
    && /entity_id,comment_id,operation/.test(receiptReader)
    && !/row\.actor|row\.role/.test(receiptReader)
    && /operationPayloadMatches/.test(receiptReader),
  'receipt exactness binds the stable actor fingerprint and persisted operation payload, not mutable actor labels');
  ok(/operation !== "status"[\s\S]{0,80}operation !== "description"[\s\S]{0,80}operation !== "comment"[\s\S]{0,80}operation !== "attachment"/.test(reconcile)
    && /operation === "description"[\s\S]{0,700}patch: \{ brief: description \}[\s\S]{0,160}expectedOperationPayload = \{ description \}/.test(reconcile)
    && /operation === "description"[\s\S]{0,400}payload\.description === expectedPayload\.description/.test(receiptReader),
  'read-only reconciliation reconstructs the exact description fingerprint and compares the persisted Markdown payload without normalization');
  let executableIdentityRepair = extractFunction('identityRepair')
    .replace('value: unknown', 'value')
    .replace(': JsonMap', '');
  let executablePublicRow = extractFunction('publicRow')
    .replace('value: unknown', 'value')
    .replace(': JsonMap', '');
  let executablePublicDescriptionRow = extractFunction('publicDescriptionRow')
    .replace('value: unknown', 'value')
    .replace(': JsonMap', '');
  const executablePublicArtifactRow = extractFunction('publicArtifactRow')
    .replace('value: unknown', 'value')
    .replace(': JsonMap', '');
  const publicRowContext = {
    parseJson: value => value && typeof value === 'object' ? value : {},
    clean: value => String(value == null ? '' : value).trim(),
    normalizeTeam: value => ({ video: 'video', graphics: 'graphics' })[String(value || '').toLowerCase()] || '',
  };
  vm.createContext(publicRowContext);
  vm.runInContext(executableIdentityRepair, publicRowContext);
  vm.runInContext(executablePublicRow, publicRowContext);
  vm.runInContext(executablePublicDescriptionRow, publicRowContext);
  vm.runInContext(executablePublicArtifactRow, publicRowContext);
  const ordinaryPublicRow = publicRowContext.publicRow({
    id: 'deliverable-root',
    client_slug: 'test-client',
    team: 'video',
    title: 'Root',
    brief: markdownDescription,
  });
  ok(!Object.prototype.hasOwnProperty.call(ordinaryPublicRow, 'brief')
    && publicRowContext.publicDescriptionRow({
      id: 'deliverable-root',
      client_slug: 'test-client',
      team: 'video',
      title: 'Root',
      brief: markdownDescription,
    }).brief === markdownDescription
    && publicRowContext.publicDescriptionRow({
      id: 'deliverable-child',
      client_slug: 'test-client',
      team: 'graphics',
      title: 'Child',
      brief: null,
    }).brief === null,
  'ordinary status/comment/client rows do not expose brief while F202 rows preserve exact root/child Markdown and null clears');
  publicRowContext.GatewayError = class GatewayError extends Error {
    constructor(status, code, details) {
      super(code);
      this.status = status;
      this.code = code;
      this.details = details;
    }
  };
  const executableAssertCas = extractFunction('assertCas')
    .replace('body: JsonMap', 'body')
    .replace('existing: JsonMap', 'existing')
    .replace('answerRow: (value: unknown) => JsonMap', 'answerRow')
    .replace(': void', '');
  vm.runInContext(executableAssertCas, publicRowContext);
  const casConflict = (...answerRow) => {
    try {
      publicRowContext.assertCas(
        { expected_updated_at: 'old' },
        {
          id: 'deliverable-cas',
          client_slug: 'test-client',
          team: 'video',
          title: 'CAS',
          brief: markdownDescription,
          file_url: 'https://example.com/current-file',
          updated_at: 'new',
        },
        ...answerRow,
      );
      return null;
    } catch (error) {
      return error.details;
    }
  };
  const ordinaryCas = casConflict();
  const descriptionCas = casConflict(publicRowContext.publicDescriptionRow);
  const attachmentCas = casConflict(publicRowContext.publicArtifactRow);
  const names = (conflict, field) => Object.prototype.hasOwnProperty.call(conflict.row, field);
  ok(ordinaryCas && !names(ordinaryCas, 'brief')
    && descriptionCas && descriptionCas.row.brief === markdownDescription
    && attachmentCas && !names(attachmentCas, 'brief'),
  'pre-CAS conflicts expose brief only for the authenticated F202 operation');
  ok(!names(ordinaryCas, 'file_url') && !names(descriptionCas, 'file_url')
    && attachmentCas.row.file_url === 'https://example.com/current-file',
  'pre-CAS conflicts name the link a deliverable holds only for the attachment operation');
  ok(/assertCas\(body, existing, operation === "description" \? publicDescriptionRow : publicRow\)/.test(entityHandler)
    && /row: operation === "description"[\s\S]{0,80}publicDescriptionRow\(result\)[\s\S]{0,100}operation === "comment"[\s\S]{0,80}publicRow\(existing\)/.test(entityHandler)
    && /row: operation === "description"[\s\S]{0,100}publicDescriptionRow\(current \|\| existing\)[\s\S]{0,100}publicRow\(current \|\| existing\)/.test(entityHandler)
    && /row: operation === "description"[\s\S]{0,80}publicDescriptionRow\(current\)[\s\S]{0,80}operation === "attachment"[\s\S]{0,80}publicArtifactRow\(current\)[\s\S]{0,80}publicRow\(current\)/.test(reconcile)
    && /\(operation === "labels" \|\| operation === "description" \|\| operation === "attachment"\)[\s\S]{0,80}principal\.kind === "client"/.test(entityHandler)
    && !/\bbrief\b/.test(extractFunction('publicRow')),
  'brief is gated to authenticated description success, DB-race conflict, and reconcile envelopes and cannot leak through client or ordinary public rows');
  const publicComment = extractFunction('publicComment');
  ok(/id: clean\(row\.id\)/.test(publicComment)
    && /native_comment_id: clean\(row\.native_comment_id\)\.slice\(0, 160\) \|\| null/.test(publicComment)
    && /parent_id: clean\(row\.parent_id\)/.test(publicComment)
    && /body: deleted \? "Comment deleted\."/.test(publicComment)
    && /edited_at: clean\(row\.edited_at\)/.test(publicComment)
    && /deleted_at: clean\(row\.deleted_at\)/.test(publicComment)
    && /resolved_at: clean\(row\.resolved_at\)/.test(publicComment)
    && /commentLifecycleCapabilities\(principal, row\)/.test(publicComment)
    && !/linear_comment_id|author_key|client_slug|provenance/.test(publicComment),
    'reconcile receipt exposes the bounded adoption id and safe canonical lifecycle fields without provider or internal identities');

  let executableReceipt = receiptReader
    .replace(/async function readOutboxReceipt\([\s\S]*?\): Promise<OutboxReceipt> \{/, 'async function readOutboxReceipt(supabase, dedup, expected) {')
    .replace(/ as JsonMap/g, '');
  const receiptContext = {
    GatewayError: class GatewayError extends Error { constructor(status, code) { super(code); this.status = status; this.code = code; } },
    parseJson: value => value && typeof value === 'object' ? value : {},
    clean: value => String(value == null ? '' : value).trim(),
    lower: value => String(value == null ? '' : value).trim().toLowerCase(),
    normalizeTeam: value => ({ vid: 'video', video: 'video', gra: 'graphics', graphics: 'graphics' })[String(value || '').toLowerCase()] || '',
    Date, Number,
  };
  vm.createContext(receiptContext);
  vm.runInContext(executableReceipt, receiptContext);
  const receiptExpected = {
    entity: 'deliverable', entity_id: 'del-1', operation: 'status', client_slug: 'client-a', team: 'video',
    actor: 'Current Actor Label', role: 'smm', actor_key: 'member-stable-1',
    source_edited_at: '2026-07-12T00:00:00.000Z', legacy_parity: true, test_only: false,
    intent_fingerprint: 'fingerprint-1', payload: { status: 'approved' },
  };
  const receiptRow = {
    ...receiptExpected,
    actor: 'Historical Actor Label',
    role: 'creative',
    source_edited_at: '2026-07-12T00:00:00+00:00',
    payload: { status: 'approved', _intent_fingerprint: 'fingerprint-1' },
  };
  const receiptSupabase = data => ({
    from: () => ({ select() { return this; }, eq() { return this; }, async maybeSingle() { return { data, error: null }; } }),
  });
  const exactReceipt = await receiptContext.readOutboxReceipt(receiptSupabase(receiptRow), 'dedup-1', receiptExpected);
  const absentReceipt = await receiptContext.readOutboxReceipt(receiptSupabase(null), 'dedup-1', receiptExpected);
  const conflictReceipt = await receiptContext.readOutboxReceipt(receiptSupabase({ ...receiptRow, legacy_parity: false }), 'dedup-1', receiptExpected);
  const corruptPayloadReceipt = await receiptContext.readOutboxReceipt(receiptSupabase({
    ...receiptRow,
    payload: { status: 'posted', _intent_fingerprint: 'fingerprint-1' },
  }), 'dedup-1', receiptExpected);
  const differentActorReceipt = await receiptContext.readOutboxReceipt(
    receiptSupabase(receiptRow),
    'dedup-1',
    { ...receiptExpected, actor_key: 'member-stable-2', intent_fingerprint: 'fingerprint-2' },
  );
  const commentReceiptExpected = {
    ...receiptExpected,
    entity: 'comment', operation: 'comment', intent_fingerprint: 'fingerprint-comment-1',
    payload: { body: 'Original comment body' },
  };
  const commentReceiptRow = {
    ...commentReceiptExpected,
    comment_id: 'comment-1',
    payload: { body: 'Original comment body', _intent_fingerprint: 'fingerprint-comment-1' },
  };
  const exactCommentPayloadReceipt = await receiptContext.readOutboxReceipt(
    receiptSupabase(commentReceiptRow), 'dedup-comment-1', commentReceiptExpected,
  );
  const corruptCommentPayloadReceipt = await receiptContext.readOutboxReceipt(receiptSupabase({
    ...commentReceiptRow,
    payload: { body: 'Corrupted original body', _intent_fingerprint: 'fingerprint-comment-1' },
  }), 'dedup-comment-1', commentReceiptExpected);
  const descriptionReceiptExpected = {
    ...receiptExpected,
    operation: 'description',
    intent_fingerprint: 'fingerprint-description-1',
    payload: { description: markdownDescription },
  };
  const descriptionReceiptRow = {
    ...descriptionReceiptExpected,
    payload: {
      description: markdownDescription,
      _intent_fingerprint: 'fingerprint-description-1',
    },
  };
  const exactDescriptionReceipt = await receiptContext.readOutboxReceipt(
    receiptSupabase(descriptionReceiptRow), 'dedup-description-1', descriptionReceiptExpected,
  );
  const whitespaceChangedDescriptionReceipt = await receiptContext.readOutboxReceipt(
    receiptSupabase({
      ...descriptionReceiptRow,
      payload: {
        description: markdownDescription.trim(),
        _intent_fingerprint: 'fingerprint-description-1',
      },
    }),
    'dedup-description-1',
    descriptionReceiptExpected,
  );
  const clearDescriptionReceipt = await receiptContext.readOutboxReceipt(
    receiptSupabase({
      ...descriptionReceiptRow,
      payload: { description: '', _intent_fingerprint: 'fingerprint-description-clear' },
    }),
    'dedup-description-clear',
    {
      ...descriptionReceiptExpected,
      intent_fingerprint: 'fingerprint-description-clear',
      payload: { description: '' },
    },
  );
  ok(exactReceipt.outcome === 'committed_exact'
    && absentReceipt.outcome === 'absent'
    && conflictReceipt.outcome === 'conflict'
    && corruptPayloadReceipt.outcome === 'conflict'
    && differentActorReceipt.outcome === 'conflict'
    && exactCommentPayloadReceipt.outcome === 'committed_exact'
    && corruptCommentPayloadReceipt.outcome === 'conflict'
    && exactDescriptionReceipt.outcome === 'committed_exact'
    && whitespaceChangedDescriptionReceipt.outcome === 'conflict'
    && clearDescriptionReceipt.outcome === 'committed_exact',
  'receipt classifier keeps exact description/clear payloads and rejects Markdown whitespace drift alongside status/comment corruption');

  let executableCanonicalComment = extractFunction('canonicalCommentMatchesReceipt')
    .replace(/function canonicalCommentMatchesReceipt\([\s\S]*?\): boolean \{/, 'function canonicalCommentMatchesReceipt(value, expected, outboxCommentId) {');
  ok(!/expected\.id(?![A-Za-z0-9_])/.test(executableCanonicalComment),
    'canonical receipt trusts the atomic outbox comment id rather than a recomputed requested id');
  vm.runInContext(executableCanonicalComment, receiptContext);
  const expectedCanonicalComment = {
    id: 'comment-1', idempotency_key: 'dedup-comment-1', deliverable_id: 'del-1', batch_id: null,
    client_slug: 'client-a', team: 'video', author_key: 'member-stable-1',
    native_comment_id: 'native-comment-1', body: 'Exact body', audience: 'internal',
    component: 'caption', parent_id: 'parent-1', is_tweak: true, round: 2,
  };
  const canonicalComment = { ...expectedCanonicalComment };
  const adoptedCanonicalComment = { ...canonicalComment, id: 'existing-comment-9' };
  const adoptedRequestExpectation = { ...expectedCanonicalComment, id: 'requested-comment-9' };
  const editedCanonicalComment = {
    ...canonicalComment,
    body: 'Edited current body',
    audience: 'client',
    component: 'thumbnail',
    parent_id: 'parent-2',
    is_tweak: false,
    round: 3,
    edited_at: '2026-07-13T00:00:00Z',
    deleted_at: '2026-07-14T00:00:00Z',
    resolved_at: '2026-07-15T00:00:00Z',
  };
  const corruptImmutableFields = [
    ['id', 'comment-2'],
    ['native_comment_id', 'native-comment-2'],
    ['author_key', 'member-stable-2'],
    ['deliverable_id', 'del-2'],
    ['idempotency_key', 'dedup-comment-2'],
  ];
  ok(receiptContext.canonicalCommentMatchesReceipt(editedCanonicalComment, expectedCanonicalComment, 'comment-1')
    && receiptContext.canonicalCommentMatchesReceipt(
      adoptedCanonicalComment,
      adoptedRequestExpectation,
      'existing-comment-9',
    )
    && corruptImmutableFields.every(([field, value]) => !receiptContext.canonicalCommentMatchesReceipt(
      { ...canonicalComment, [field]: value },
      expectedCanonicalComment,
      'comment-1',
    ))
    && !receiptContext.canonicalCommentMatchesReceipt(canonicalComment, expectedCanonicalComment, 'comment-2')
    && !receiptContext.canonicalCommentMatchesReceipt(canonicalComment, expectedCanonicalComment, null),
  'canonical association accepts edited or atomically adopted rows but rejects immutable identity drift or wrong/missing outbox comment id');

  const validationPos = edge.indexOf('await projectForIntake(client, team, principal)');
  const firstWritePos = edge.indexOf('const batch = await ensureBatch(');
  // B2 Slice 8: a tagged project is no longer read from Linear; a non-native
  // route that would have needed that read is refused before any write.
  ok(!/project\(id: \$id\)|readLinearProject/.test(edge)
    && /projectIdsForTeam\(client\.linear_project_ids, team\)/.test(edge)
    && /if \(nativeEpoch\) return tagged\[0\];\s*throw new GatewayError\(409, "legacy_intake_native_epoch_required"\);/.test(extractFunction('projectForIntake'))
    && validationPos > 0 && firstWritePos > validationPos,
  'team-tagged projects resolve natively before any native write, and a non-native route is refused rather than read from Linear');
  ok(/tagged\.length > 1/.test(edge) && /project_mapping_ambiguous/.test(edge)
    && /throw new GatewayError\(409, "project_mapping_missing"\)/.test(edge)
    && !/matching = projects\.filter/.test(edge.slice(edge.indexOf('async function projectForIntake'), edge.indexOf('function teamIdFor'))),
  'missing, ambiguous, or untagged real-client mappings fail closed without exact-name create fallback');
  ok(/native_project_ids/.test(edge)
    && /function nativeIntakeProjectIdsForTeam/.test(edge)
    && /\^svproj_\[a-z0-9_-\]\+\$\/i/.test(edge)
    && /if \(nativeEpoch\) \{[\s\S]{0,700}const native = nativeIntakeProjectIdsForTeam\(client, team\)/.test(edge)
    && /native\.length > 1[\s\S]{0,100}project_mapping_ambiguous/.test(edge)
    && /source: "native_intake_project"/.test(edge)
    && /reason: "native_intake_project_mapped"/.test(edge),
  'a reviewed native project map is used only for a native epoch, remains shape-bounded, and stamps explicit native ownership');
  ok(/LINEAR_VIDEO_TEAM_ID/.test(edge) && /LINEAR_GRAPHICS_TEAM_ID/.test(edge),
    'optional team UUIDs come from Edge secrets, never source literals');
  ok(/identifier: null/.test(edge)
    && !/production_identifier_next|VID-\$|GRA-\$/.test(edge),
  'Part 2 intake does not invent the deferred native human identifier');
  ok(/deterministicNativeId\("bat"/.test(edge)
    && /deterministicNativeId\("del"/.test(edge)
    && /childOutbound\.depends_on_id = parentOutboxByTeam\[itemTeam\]/.test(edge),
  'intake is idempotent and preserves parent-before-child outbox dependency');
  /*
   * 2026-08-24. Two deliberate changes are pinned here rather than relaxed.
   *
   * "Freest" now means free NOW. The balancer counted every video row that was
   * not a duplicate -- including work approved and posted months ago -- so an
   * editor's load never fell and the pick drifted permanently toward the newest
   * roster member. It counts only work still owed: todo, in_progress, tweak.
   *
   * A VIDEO editor may now be chosen by the caller (owner request: the Create
   * Post dialog gets an editor dropdown). Graphics still refuses an override
   * outright -- that team assigns by its single default_for_team designer -- so
   * the refusal code stays, narrowed to graphics, and the choice is validated
   * through the same assertEligibleAssignee every other assignee write uses.
   *
   * 2026-09-19: the counting itself moved into the database (the live
   * population passed PostgREST's 1,000-row cap). INTAKE_LOAD_LIVE_STATUSES is
   * still the declared population and is now pinned against the SQL that
   * counts it, lower down this file.
   */
  ok(/autoAssigneeForIntake/.test(edge)
    && /INTAKE_LOAD_LIVE_STATUSES = Object\.freeze\(\["todo", "in_progress", "tweak"\]\)/.test(edge)
    && /intakeOpenLoad\(supabase, "video", "assignee_load_unavailable"\)/.test(edge)
    && !/\.neq\("status", "duplicate"\)/.test(edge)
    && /default_for_team/.test(edge)
    && /intake_assignee_override_not_allowed/.test(edge)
    && /normalizeTeam\(item\.team\) !== "video"/.test(edge)
    && /await assertEligibleAssignee\(supabase, requestedByTeam\[team\], team, nativeEpochByTeam\[team\]\)/.test(edge),
  'intake balances on OPEN video work and accepts a validated video editor override, graphics refused');
  // ONE PARENT PER CARD (owner ruling 2026-08-18). The batch row is still
  // nullable-team for a mixed card, but it mints a single Linear parent owned
  // by the primary team, and every child depends on that one outbox row. The
  // previous shape -- one parent per team, written through a second
  // production_batch_intent_write -- is what this replaces.
  ok(/team: teamList\.length === 1 \? teamList\[0\] : null/.test(edge)
    && /const parentTeam = teamList\.includes\("video"\) \? "video" : teamList\[0\];/.test(edge)
    && /for \(const team of \[parentTeam\]\) \{/.test(edge)
    && /parityByTeam\[team\] = false;/.test(edge)
    && /const sharedParentOutboxId = batch\.outboxId;/.test(edge)
    && /for \(const team of teamList\) parentOutboxByTeam\[team\] = sharedParentOutboxId;/.test(edge)
    && /_parent_teams: teamList,/.test(edge),
  'mixed intake creates one nullable-team batch whose single primary-team parent every child depends on');
  ok(/const appendParentTeam = teamList\.includes\("video"\) \? "video" : teamList\[0\];/.test(edge)
    && /const ownsDistinctParent = ownIds\.length === 1 && !sharedParentIds\.includes\(ownIds\[0\]\);/.test(edge)
    && /parentRouteByTeam\[team\] = nativeEpochByTeam\[team\]/.test(edge)
    && /: ownsDistinctParent \|\| !!nativeEpochByTeam\[appendParentTeam\][\s\S]{0,70}\? await parentRouteForAppend/.test(edge)
    && /: sharedAppendRoute;/.test(edge),
  'provider append retains the single or distinct legacy parent; a native epoch uses its native batch and cannot supply a provider parent');
  ok(/post-linkage version/.test(edge)
    && /currentItemsById/.test(edge)
    && /items: currentResponseItems/.test(edge),
  'intake returns post-linkage updated_at values for the caller first CAS');
  ok(/row: operation === "description"[\s\S]{0,80}publicDescriptionRow\(result\)[\s\S]{0,100}operation === "comment"[\s\S]{0,80}publicRow\(existing\)[\s\S]{0,100}operation === "attachment"[\s\S]{0,80}publicArtifactRow\(result\)[\s\S]{0,80}publicRow\(result\)/.test(edge)
    && /operation === "comment" \? \{ comment: publicComment\(result, principal\) \}/.test(edge),
  'comment success preserves the target entity CAS row and returns the durable comment separately');
  ok(/terminalValueProof/.test(inboundEchoProof)
    && /const isCommentEvent = resource\.includes\("comment"\)/.test(inbound)
    && /: issueFromPayload\(payload\)/.test(inbound)
    && /if \(!issueId\) return null/.test(inbound)
    && /lower\(row\.status\) === "written"/.test(inboundEchoProof)
    && /if \(!actorMatches && !terminalValueProof && !openF27PreflightProof\) continue/.test(inbound),
  'terminal exact-value Linear echoes are dropped even when the webhook omits the API viewer actor');
  /*
   * OWNER RULING 2026-08-17: "there should never be a description done by AI"
   * -- issued after the generator wrote "Sidney Laruel center frame, confident
   * direct gaze, ... deep navy and gold tones" onto a real client's card.
   *
   * OWNER RULING 2026-08-20 restores it, narrowed: "I want to keep it as
   * before... I just don't want that to affect a parent issue or a video issue.
   * I just want it to work when someone submits it through the submit tab."
   *
   * The unconditional generator stays gone -- `graphicDescriptions` is deleted,
   * not merely unreachable. What replaced it is gated, and the pins below
   * assert the gates rather than the absence. The full behavioural matrix,
   * including the grounding filter that the 2026-08-17 text could not pass,
   * lives in test/submission-thumbnail-text.js.
   */
  ok(!/graphicDescriptions/.test(edge)
    && !/generatedDescriptions/.test(edge),
  'the retired unconditional graphics-description generator is gone, not dormant');
  ok(/const generatedThumbnailTitle = team === "graphics" \? clean\(thumbnailText\.get\(index\)\) : "";\s*\n\s*const generatedLine = generatedThumbnailTitle \? `\$\{THUMBNAIL_TEXT_AI_LABEL\}\$\{generatedThumbnailTitle\}` : "";\s*\n\s*const brief = existingBrief \|\| \[sourceBrief, generatedLine\]\.filter\(Boolean\)\.join\("\\n"\);/.test(edge)
    && /const sourceBrief = clean\(item\.brief\);/.test(edge),
  'a prior attempt\'s brief always outranks a fresh one, but a caller-supplied note and a labelled generated line are additive rather than one excluding the other');
  ok(!/throw new GatewayError\(400, "graphics_brief_server_owned"/.test(edge),
  'the server no longer refuses a caller-supplied graphics brief');
  // The title now carries the intake purpose prefix ('Sample ' on the sxr
  // lane, '' otherwise) -- samples-title-flavour.js pins the full matrix.
  ok(/team === "graphics" \? `\$\{intakeTitlePrefix\}Thumbnail \$\{videoNumber\}`/.test(edge),
  'the graphics child is titled Thumbnail N, not Video N like its video sibling');
  ok(!/claude-[0-9]|GRAPHIC_TITLE_API_KEY\s*=|sk-ant/i.test(edge),
    'graphics generation contains no provider key or model id literal');
  // Re-anchored 2026-08-17: this ordering was expressed against the generator
  // call, which no longer exists. The property it protects is unchanged --
  // caller-owned fields are validated before anything is planned, and every row
  // is planned before the first RPC touches the database.
  ok(edge.indexOf('invalid_intake_video_number') < edge.indexOf('const plannedItems: JsonMap[]')
    && edge.indexOf('const plannedItems: JsonMap[]') < edge.indexOf('const batch = await ensureBatch(')
    && /sortKey < 0/.test(edge),
  'caller-owned fields are validated before planning and every row is planned before the first RPC');

  ok(/_intent_fingerprint/.test(edge)
    && /assertDedupIntent/.test(edge)
    && /idempotency_conflict/.test(edge)
    && /pg_advisory_xact_lock\(hashtextextended\(p_dedup_key, 0\)\)/.test(migration)
    && /production_deliverable_write/.test(migration)
    && /production_batch_write/.test(migration),
  'semantic idempotency is locked and enforced inside the row/event/outbox transaction');
  ok(/if \(!replay\)[\s\S]{0,300}assertCas\(body, existing, operation === "description" \? publicDescriptionRow : publicRow\)/.test(edge),
    'an exact retry is recognized before stale CAS values can reject it');
  ok(/cas_required/.test(edge)
    && /expected_status/.test(migration)
    && /expected_updated_at/.test(migration)
    && /production-deliverable:/.test(migration),
  'Production scalars require CAS and the database serializes competing request ids');
  // B2 Slice 8: the Edge no longer has a parity lane to gate -- it refuses
  // every parity request outright -- while the RPC keeps its own kill gate.
  ok(!/linear_legacy_parity_enabled/.test(edge)
    && /if \(requestedParity\) throw new GatewayError\(409, "legacy_parity_not_allowed"\);/.test(edge)
    && /linear_legacy_parity_enabled/.test(migration)
    && /legacy_parity_gate_unavailable/.test(migration),
  'the Edge refuses every parity request and the transactional RPC still enforces the independent parity kill gate');
  ok(/linear_issue_url/.test(edge) && /linear_issue_uuid", "linear_identifier/.test(edge)
    && /legacy_link_ambiguous/.test(edge),
  'legacy queue issue links resolve to exactly one native deliverable only on parity surfaces');
  ok(/linear_identifier: clean\(row\.linear_identifier\)/.test(edge)
    && /linear_issue_url: clean\(row\.linear_issue_url\)/.test(edge),
  'intake response returns transitional Linear linkage alongside native identity');
  // The origin was the literal "calendar" until 2026-08-19, when samples
  // native create made it surface-derived. The contract this pins is
  // unchanged -- every surface EXCEPT sxr still writes a calendar-origin row,
  // so submission is exactly where it was -- but the assertion now has to read
  // the derivation instead of a string that no longer appears.
  ok(/const intakePurpose = surface === "sxr" \? "samples" : "calendar";/.test(edge)
    && /origin: intakePurpose,/.test(edge)
    && /clean\(existing\.card_id\) !== clean\(row\.card_id\)/.test(edge),
  'submission deliverables use the canonical Calendar card-slot identity and protect it on replay');
  ok(/browserCredentialTestOverride\(body\.test_override, key, token\)/.test(edge)
    && /serviceTestOverrideAllowed\(key, token, body\.confirm, await serviceRoleRequest\(req\)\)/.test(edge)
    && !/deriveBrowserTestScope/.test(edge)
    && !/testOnly: canonicalTest/.test(edge),
  'canonical TEST rows enter bounded TEST scope only through the service-authenticated override');
  ok(/comment_parent_forbidden/.test(edge)
    && /clean\(parent\.audience\) !== "client"/.test(edge)
    && /native_comment_id/.test(edge),
  'client replies cannot enter internal threads and legacy native comment ids are retained');
  ok(/dedupKey\("comment", entity, id, `native:\$\{suppliedNativeId\}`\)/.test(edge)
    && /deterministicNativeId\("pc", `\$\{entity\}:\$\{id\}`, suppliedNativeId\)/.test(edge)
    && /v_existing_native_dedup is distinct from v_dedup_key/.test(migration),
  'a stable Calendar/SXR native comment id owns exactly one semantic outbox intent across request-id retries');
  ok(/answerRow: \(value: unknown\) => JsonMap = publicRow\): void \{\s*const row = answerRow\(existing\);/.test(edge)
    && /conflict: true, row \}/.test(edge)
    && /error\.code === "write_conflict"/.test(edge)
    && /row: operation === "description"[\s\S]{0,100}publicDescriptionRow\(current \|\| existing\)[\s\S]{0,100}publicRow\(current \|\| existing\)/.test(edge),
  'CAS precheck and database-race conflicts return the current-row conflict envelope');
  ok(/echo && existingComment/.test(inbound)
    && /"author_key", "author_member_id", "author_name", "role", "audience"/.test(inbound)
    && /"origin", "source", "parent_id", "thread_root_id"/.test(inbound),
  'Linear echo linkage preserves the native human author, audience, origin, body, and thread');

  const lowLevelGuard = lowLevel.indexOf('error: "gateway_required"');
  const lowLevelBody = lowLevel.indexOf('await req.json()');
  ok(lowLevelGuard > 0 && lowLevelBody > lowLevelGuard
    && /if \(!\(await serviceRoleRequest\(req\)\)\)/.test(lowLevel),
  'old deliverable/batch HTTP wrappers require service auth before parsing member/header claims');
  ok(/\[functions\.production-write\][\s\S]{0,40}verify_jwt = false/.test(config),
    'Edge config exposes production-write for custom fail-closed browser auth');

  /* Linear exit, step 27, check 6 (403 half).
   *
   * Nothing offline asserted this before. The nearest three all measured
   * something else: the assertion above at `handleLabelsRead` is the labels
   * READ, the `brief`-leakage assertion is a regex on this guard's condition
   * that never mentions the status, and the auth matrix's `labels: false` row
   * exercises `clientOperationAllowed`, which the labels WRITE path never
   * calls -- it is refused earlier and unconditionally, right here. A green
   * suite was therefore not evidence that a client principal is refused a
   * labels write, which is what check 6 claims.
   *
   * So run the guard's real bytes rather than matching them. The slice is
   * anchored on the exact source text: if the guard moves or is reworded this
   * fails loudly instead of quietly asserting nothing.
   */
  const clientWriteGuardHead = '  if ((operation === "labels" || operation === "description" || operation === "attachment")';
  const clientWriteGuardStart = edge.indexOf(clientWriteGuardHead);
  const clientWriteGuardEnd = clientWriteGuardStart >= 0
    ? edge.indexOf('\n  }', clientWriteGuardStart) + 4
    : -1;
  const clientWriteGuard = clientWriteGuardStart >= 0 ? edge.slice(clientWriteGuardStart, clientWriteGuardEnd) : '';
  ok(clientWriteGuardStart >= 0
    && /principal\.kind === "client"/.test(clientWriteGuard)
    && /throw new GatewayError\(403, "operation_forbidden"\);/.test(clientWriteGuard),
  'the client write guard is still present in production-write and still throws 403 operation_forbidden');
  const guardContext = vm.createContext({
    GatewayError: class GatewayError extends Error {
      constructor(status, code) { super(code); this.status = status; this.code = code; }
    },
  });
  vm.runInContext(
    'this.clientWriteGuard = function (operation, principal) {\n'
    + clientWriteGuard + '\n'
    + '  return "reached_the_write";\n};',
    guardContext);
  const guardOutcome = (operation, kind) => {
    try { return guardContext.clientWriteGuard(operation, { kind }); }
    catch (error) { return `${error.status}:${error.code}`; }
  };
  ok(guardOutcome('labels', 'client') === '403:operation_forbidden',
  'a CLIENT principal is refused a labels write with 403 operation_forbidden (step 27 check 6)');
  ok(guardOutcome('description', 'client') === '403:operation_forbidden'
    && guardOutcome('attachment', 'client') === '403:operation_forbidden',
  'the same guard refuses a client principal on description and attachment writes');
  ok(guardOutcome('labels', 'staff') === 'reached_the_write'
    && guardOutcome('labels', 'service') === 'reached_the_write',
  'the guard refuses on principal kind alone and does not block non-client labels writes');
  ok(guardOutcome('status', 'client') === 'reached_the_write'
    && guardOutcome('comment', 'client') === 'reached_the_write',
  'the guard is scoped to the three authored-content operations and leaves client status and comment to their own policy');

  /* Linear exit, step 27, check 6b: a staff role outside admin|smm cannot
   * write labels natively.
   *
   * Per the supervisor's ruling on 2026-09-18, the clause is about the OUTCOME,
   * not about which of the two refusals fires first. A creative's labels write
   * is stopped by the policy table at `index.ts:5925-5931` with 403
   * `operation_forbidden`, before the native-label gate at 6425-6427 that
   * answers `native_label_scope_forbidden`. Either code satisfies the clause;
   * this is the one that actually fires.
   *
   * The PG parity lane's five `native_label_scope_forbidden` assertions do NOT
   * cover this: every one of them is about the test_only / auth_kind binding.
   * Same code, different cause, different question.
   *
   * Executed, not matched -- the guard's real bytes against the REAL policy
   * module. `lower` and `clean` are local equivalents here because they only
   * shape the context object; `staffOperationAllowed` returns false for
   * (creative, labels) before reading any of it, which the flip below proves.
   */
  /* Anchored on the unique `staffOperationAllowed(...)` call rather than on
     `if (principal.kind === "staff"`, which appears five times in this file --
     the first attempt sliced the wrong one of them and the assertions below
     silently passed a guard that was not this guard. */
  const roleGuardCall = '&& !staffOperationAllowed(principal.keyRole, operation, principal.memberTeam, team, nextStatus, {';
  const roleGuardCallAt = edge.indexOf(roleGuardCall);
  const roleGuardStart = roleGuardCallAt >= 0
    ? edge.lastIndexOf('  if (principal.kind === "staff"', roleGuardCallAt)
    : -1;
  const roleGuardEnd = roleGuardStart >= 0 ? edge.indexOf('\n  }', roleGuardCallAt) + 4 : -1;
  const roleGuard = roleGuardStart >= 0 ? edge.slice(roleGuardStart, roleGuardEnd) : '';
  ok(roleGuardStart >= 0
    && /staffOperationAllowed\(principal\.keyRole, operation/.test(roleGuard)
    && /throw new GatewayError\(403, "operation_forbidden"\);/.test(roleGuard),
  'the staff role guard is still present in production-write and still throws 403 operation_forbidden');
  const roleGuardRunner = allowed => {
    const context = vm.createContext({
      GatewayError: class GatewayError extends Error {
        constructor(status, code) { super(code); this.status = status; this.code = code; }
      },
      staffOperationAllowed: allowed,
      lower: value => String(value == null ? '' : value).trim().toLowerCase(),
      clean: value => String(value == null ? '' : value).trim(),
      body: {},
    });
    vm.runInContext(
      'this.roleGuard = function (principal, operation, team, nextStatus, existing) {\n'
      + roleGuard + '\n'
      + '  return "reached_the_write";\n};',
      context);
    return (keyRole, operation) => {
      try {
        return context.roleGuard(
          { kind: 'staff', keyRole, memberTeam: 'video', memberId: 'member-self' },
          operation, 'video', '', { status: 'in_progress', assignee_id: 'member-self' });
      } catch (error) { return `${error.status}:${error.code}`; }
    };
  };
  const realPolicyGuard = roleGuardRunner(policy.staffOperationAllowed);
  ok(realPolicyGuard('creative', 'labels') === '403:operation_forbidden',
  'a CREATIVE principal is refused a labels write with 403 operation_forbidden (step 27 check 6b)');
  ok(realPolicyGuard('admin', 'labels') === 'reached_the_write'
    && realPolicyGuard('smm', 'labels') === 'reached_the_write',
  'admin and SMM still reach the labels write, so 6b refuses the role and not the operation');
  ok(realPolicyGuard('creative', 'comment') === 'reached_the_write',
  'the same creative principal still reaches its own legal operations');
  /* THE FLIP that makes the line above mean what it says. If the guard refused
     a creative for any reason other than the policy row -- a missing team, a
     context field, the extraction itself -- the refusal would survive a policy
     that permits it. It does not. */
  const flippedPolicyGuard = roleGuardRunner(() => true);
  ok(flippedPolicyGuard('creative', 'labels') === 'reached_the_write',
  'flipping the policy row to allow it lets the creative through, so the refusal above IS the policy row');

  /*
   * THE EDITOR PICKER ABOVE THE PAGE CAP.
   *
   * The picker counted open video work by downloading the population: every
   * live video deliverable, plus every browser-view row carrying a parent id.
   * The parent read reached 3,232 rows, PostgREST caps a request at 1,000
   * whatever `limit` says, the completeness check refused the partial answer,
   * and the browser greyed the Video editor dropdown out.
   *
   * These checks run the real handler with a supabase double whose row reads
   * ANSWER LIKE THE LIVE API DOES AT THE CAP. If the counting ever moves back
   * into the gateway, the double delivers 1,000 rows of a 3,232-row population
   * and the assertions below fail the way production did.
   */
  const stripTypes = source => source
    .replace(/\): Promise<[^;{]*> \{/, ') {')
    .replace(/\): JsonMap\[\] \{/, ') {')
    .replace(/: \{ data: unknown; error: unknown; count: unknown \}/, '')
    .replace(/<string, number>/g, '')
    .replace(/ as unknown as string\[\]/g, '')
    .replace(/ as JsonMap\[\]/g, '')
    .replace(/ as JsonMap/g, '')
    .replace(/: SupabaseClient/g, '')
    .replace(/: Request/g, '')
    .replace(/: JsonMap/g, '')
    .replace(/: string/g, '');

  const OPEN_LOAD_RPC = 'production_native_intake_open_load';
  const CAP = 1000;
  const POPULATION = 3232;
  const editorsRoster = [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Editor One', role: 'editor', team: 'video', linear_user_id: 'lin-1', active: true },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Editor Two', role: 'editor', team: 'video', linear_user_id: 'lin-2', active: true },
    { id: 'aaaaaaaa-0000-4000-8000-000000000003', name: 'Editor Three', role: 'editor', team: 'video', linear_user_id: 'lin-3', active: true },
  ];
  // Two of the three hold counts that only exist ABOVE the cap: 2,300 and
  // 1,001 open rows cannot be seen at all by a reader capped at 1,000.
  const liveCounts = {
    'aaaaaaaa-0000-4000-8000-000000000001': 2300,
    'aaaaaaaa-0000-4000-8000-000000000002': 1001,
  };
  const intakeContext = {
    console,
    Number,
    Object,
    Map,
    Set,
    Array,
    JSON,
    String,
    clean: value => String(value == null ? '' : value).trim(),
    lower: value => String(value == null ? '' : value).trim().toLowerCase(),
    parseJson: value => (value && typeof value === 'object' ? value : {}),
    surfaceFor: body => String(body.surface || ''),
    nativeIntakePool: policy.nativeIntakePool,
    json: (body, status = 200) => ({ status, body }),
    authenticate: async () => ({ kind: 'staff', keyRole: 'admin', client: { slug: 'sidneylaruel', active: true } }),
    clientBySlug: async () => ({ slug: 'sidneylaruel', active: true }),
    authorityFor: async () => 'syncview',
    rpc: async () => ({ video: 'epoch-v1', graphics: 'epoch-g1' }),
  };
  intakeContext.GatewayError = class GatewayError extends Error {
    constructor(status, code, details) {
      super(code);
      this.status = status;
      this.code = code;
      this.details = details;
    }
  };
  vm.createContext(intakeContext);
  // completeIntakeEditorRows declares an inline parameter type, so its body
  // brace is not the first one after the name.
  for (const [name, marker] of [
    ['completeIntakeEditorRows', '): JsonMap[] {'],
    ['intakeOpenLoad', '{'],
    ['handleIntakeEditorOptions', '{'],
  ]) {
    vm.runInContext(stripTypes(extractFunction(name, marker)), intakeContext);
  }

  /* The double. `from()` answers exactly like PostgREST at the cap: the body
     is truncated to 1,000 rows while the exact count reports the real 3,232. */
  const supabaseDouble = ({ openLoad, rpcError = null }) => {
    const tables = [];
    const builder = table => {
      const result = table === 'team_members'
        ? { data: editorsRoster, error: null, count: editorsRoster.length }
        : { data: Array.from({ length: CAP }, (unused, index) => ({ id: `row-${index}`, assignee_id: editorsRoster[0].id })), error: null, count: POPULATION };
      const chain = {
        select: () => chain, eq: () => chain, in: () => chain, not: () => chain, limit: () => chain,
        then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
      };
      return chain;
    };
    return {
      tablesRead: tables,
      from(table) { tables.push(table); return builder(table); },
      rpc: async (name, args) => (name === OPEN_LOAD_RPC
        ? { data: rpcError ? null : openLoad, error: rpcError, args }
        : { data: null, error: { message: 'unexpected_rpc:' + name } }),
    };
  };

  const runPicker = async double => {
    try {
      return await intakeContext.handleIntakeEditorOptions(double, {}, { surface: 'calendar', client_slug: 'sidneylaruel' });
    } catch (error) { return { status: error.status, code: error.code }; }
  };

  const capped = supabaseDouble({ openLoad: liveCounts });
  const answer = await runPicker(capped);
  ok(answer.status === 200 && answer.body && answer.body.lane === 'native'
    && Array.isArray(answer.body.editors) && answer.body.editors.length === 3,
  'the picker answers 200 with the native editor projection while the live population is above the page cap');
  ok(JSON.stringify((answer.body.editors || []).map(row => [row.name, row.openCount]))
    === JSON.stringify([['Editor Three', 0], ['Editor Two', 1001], ['Editor One', 2300]]),
  'counts ABOVE the 1,000-row cap survive intact (2,300 and 1,001) and still order freest-first');
  ok(!capped.tablesRead.includes('deliverables')
    && !capped.tablesRead.includes('production_deliverables_browser_v1'),
  'no open-work rows are pulled at all: the count comes from one aggregate, never a paged read');

  /* THE CONTROL. Hand the gateway's own completeness check the shape the live
     API returns at the cap -- 1,000 rows of 3,232 -- and it refuses with the
     exact code the greyed-out dropdown was reporting. That refusal is correct;
     it is the read that had to change. */
  let cappedRefusal = null;
  try {
    intakeContext.completeIntakeEditorRows({
      data: Array.from({ length: CAP }, (unused, index) => ({ id: 'row-' + index })),
      error: null,
      count: POPULATION,
    });
  } catch (error) { cappedRefusal = `${error.status}:${error.code}`; }
  ok(cappedRefusal === '503:intake_editor_options_unavailable',
  'CONTROL: a 1,000-of-3,232 capped read is still refused as unavailable, which is the regression this replaces');

  const refused = await runPicker(supabaseDouble({ openLoad: null, rpcError: { message: 'undefined_function' } }));
  ok(refused.status === 503 && refused.code === 'intake_editor_options_unavailable',
  'a count that cannot be established is refused, never reported as an editor being free');
  const malformed = await runPicker(supabaseDouble({ openLoad: { 'aaaaaaaa-0000-4000-8000-000000000001': 'lots' } }));
  ok(malformed.status === 503 && malformed.code === 'intake_editor_options_unavailable',
  'a non-integer count is refused rather than coerced to zero');

  /* The statuses counted now live in SQL. This is the pin that stops the two
     copies drifting apart in silence. */
  {
    const openLoadSql = read('migrations/2026-09-19-native-intake-open-load.sql');
    const declared = [...edge.match(/const INTAKE_LOAD_LIVE_STATUSES = Object\.freeze\(\[([^\]]*)\]\)/)[1]
      .matchAll(/"([a-z_]+)"/g)].map(match => match[1]);
    const inSql = [...(openLoadSql.match(/status = any \(array\[([^\]]*)\]\)/) || [, ''])[1]
      .matchAll(/'([a-z_]+)'/g)].map(match => match[1]);
    ok(declared.length === 3 && JSON.stringify(declared) === JSON.stringify(inSql),
    'the SQL aggregate counts exactly the gateway statuses INTAKE_LOAD_LIVE_STATUSES declares');
    ok(/not exists\s*\(\s*select 1 from parents/i.test(openLoadSql)
      && /raw_issue_parent_id/.test(openLoadSql),
    'the SQL excludes batch parents, so the aggregate keeps the population the gateway used to compute');
    const openLoadStatements = openLoadSql.replace(/^\s*--.*$/gm, '');
    ok(!/\blimit\b/i.test(openLoadStatements) && !/\boffset\b/i.test(openLoadStatements),
    'the aggregate carries no row limit and no paging: there is no cap left to raise');
    ok(/revoke all on function public\.production_native_intake_open_load\(text\)\s*\n?\s*from public, anon, authenticated, service_role;/.test(openLoadSql)
      && /grant execute on function public\.production_native_intake_open_load\(text\)\s*\n?\s*to service_role;/.test(openLoadSql),
    'the migration revokes from all four roles by name and grants back only service_role EXECUTE');
    const preflightSource = read('scripts/linear-exit-deploy-preflight.js');
    ok(preflightSource.includes("['production_native_intake_open_load(text)', 'migrations/2026-09-19-native-intake-open-load.sql'"),
    'the new routine is in the deploy preflight ROUTINES list, so a database missing it stops the release at the gate');
  }

  if (failures) {
    console.error(`\n${failures} production-write gateway check(s) failed`);
    process.exit(1);
  }
  console.log('\nProduction-write gateway checks passed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
