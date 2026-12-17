'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const POLICY_PATH = path.join(ROOT, 'supabase/functions/production-write/policy.mjs');
const STAFF_AUTH_PATH = path.join(ROOT, 'supabase/functions/_shared/staff-role-auth.ts');
const EDGE_PATH = path.join(ROOT, 'supabase/functions/production-write/index.ts');
const edge = fs.readFileSync(EDGE_PATH, 'utf8');
let failures = 0;

function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

function matrixEqual(actual, expected, message) {
  ok(JSON.stringify(actual) === JSON.stringify(expected),
    `${message} (got ${JSON.stringify(actual)})`);
}

(async () => {
  const policy = await import(pathToFileURL(POLICY_PATH).href + '?auth-matrix');
  const operations = ['status', 'comment', 'due', 'assignee', 'labels', 'description', 'create', 'intake_create'];

  for (const role of ['admin', 'smm']) {
    const allowed = Object.fromEntries(operations.map(operation => [
      operation,
      policy.staffOperationAllowed(role, operation, 'video', 'graphics', 'approved'),
    ]));
    matrixEqual(allowed, {
      status: true,
      comment: true,
      due: true,
      assignee: true,
      labels: true,
      description: true,
      create: true,
      intake_create: true,
    }, `${role} may perform all eight gateway operations`);
  }

  // F136 — the creative decision reads current status + current assignee, not
  // just the requested next status. `own` is the actor's own To Do row.
  const own = { currentStatus: 'todo', targetAssigneeId: 'member-self', actorMemberId: 'member-self' };
  const peer = { currentStatus: 'todo', targetAssigneeId: 'member-peer', actorMemberId: 'member-self' };
  const creativeOwnTeam = Object.fromEntries(operations.map(operation => [
    operation,
    policy.staffOperationAllowed('creative', operation, 'VID', 'video', 'in_progress', own),
  ]));
  matrixEqual(creativeOwnTeam, {
    status: true,
    comment: true,
    due: false,
    assignee: true,
    labels: false,
    description: false,
    create: false,
    intake_create: false,
  }, 'creative may change an own-team legal status, comment or assignee (owner request 2026-12-15), but not due, labels, description, Production create, or intake');

  const creativeStatuses = Object.fromEntries(policy.DELIVERABLE_STATUSES.map(status => [
    status,
    policy.staffOperationAllowed('creative', 'status', 'graphics', 'GRA', status,
      { currentStatus: 'in_progress', targetAssigneeId: 'member-self', actorMemberId: 'member-self' }),
  ]));
  /*
   * OWNER RULING 2026-08-17 replaced the F136 state machine: every current
   * status offers every status. These pins now assert the ruling instead of
   * the retired default -- the earlier version of this block demanded exactly
   * the opposite (In Progress → backlog/todo/smm_approval only, reviewer and
   * terminal states dead ends), so it is rewritten, not loosened by deletion.
   */
  matrixEqual(creativeStatuses, Object.fromEntries(
    policy.DELIVERABLE_STATUSES.map(status => [status, true]),
  ), 'a creative may move own-team work from In Progress to any status (owner ruling)');

  // What the ruling did NOT touch: the assignee binding. A creative still
  // cannot move a peer's row, from any state to any state.
  for (const current of policy.DELIVERABLE_STATUSES) {
    const anyAllowed = policy.DELIVERABLE_STATUSES.some(next =>
      policy.staffOperationAllowed('creative', 'status', 'graphics', 'graphics', next,
        { currentStatus: current, targetAssigneeId: 'member-peer', actorMemberId: 'member-self' }));
    // Except Rocio Approval, a review gate (2026-12-17): the same-team designer
    // reviews a card assigned to whoever made it.
    if (current === 'rocio_approval') {
      const peerNext = policy.DELIVERABLE_STATUSES.filter(next =>
        policy.staffOperationAllowed('creative', 'status', 'graphics', 'graphics', next,
          { currentStatus: current, targetAssigneeId: 'member-peer', actorMemberId: 'member-self' }));
      ok(JSON.stringify(peerNext.sort()) === JSON.stringify(['smm_approval', 'tweak']),
        'on a peer row at rocio_approval a same-team creative may only request changes or approve on');
    } else ok(!anyAllowed, `creative still cannot move a peer's row out of ${current}`);
    const ownAllowed = policy.DELIVERABLE_STATUSES.every(next =>
      policy.staffOperationAllowed('creative', 'status', 'graphics', 'graphics', next,
        { currentStatus: current, targetAssigneeId: 'member-self', actorMemberId: 'member-self' }));
    ok(ownAllowed, `creative may move own work out of ${current} to every status`);
  }
  // Every declared transition must round-trip through the shared projection.
  for (const [current, nexts] of Object.entries(policy.CREATIVE_STATUS_TRANSITIONS)) {
    const projected = policy.staffNextStatuses('creative', 'video', 'video',
      { currentStatus: current, targetAssigneeId: 'member-self', actorMemberId: 'member-self' });
    ok(JSON.stringify([...projected].sort()) === JSON.stringify([...nexts].sort()),
      `staffNextStatuses matches the declared transitions out of ${current}`);
  }
  ok(!policy.staffOperationAllowed('creative', 'status', 'video', 'video', 'in_progress', peer)
    // Attachment left the assignee-bound set 2026-08-18 (owner ruling): it is
    // team- and graphics-bound only, like comment is team-bound.
    && policy.staffOperationAllowed('creative', 'attachment', 'graphics', 'graphics', '', peer)
    && policy.staffOperationAllowed('creative', 'comment', 'video', 'video', '', peer),
  'creative status stays assignee-bound while attachment and comment are same-team-wide');
  ok(!policy.staffOperationAllowed('creative', 'status', 'video', 'video', 'in_progress',
    { currentStatus: 'todo', targetAssigneeId: '', actorMemberId: 'member-self' })
    && !policy.staffOperationAllowed('creative', 'status', 'video', 'video', 'in_progress',
      { currentStatus: 'todo', targetAssigneeId: 'member-self', actorMemberId: '' }),
  'unassigned work and an unidentified actor both fail closed');
  ok(!policy.staffOperationAllowed('creative', 'status', 'video', 'video', 'in_progress'),
    'an omitted current-state context denies the creative decision instead of defaulting open');
  ok(!policy.staffOperationAllowed('creative', 'status', 'video', 'graphics', 'in_progress', own)
    && !policy.staffOperationAllowed('creative', 'comment', 'video', 'graphics', '', own),
  'creative is denied status and comment writes across teams');

  const clientAtApproval = Object.fromEntries(operations.map(operation => [
    operation,
    policy.clientOperationAllowed(operation, 'client_approval',
      operation === 'status' ? 'approved' : ''),
  ]));
  matrixEqual(clientAtApproval, {
    status: true,
    comment: true,
    due: false,
    assignee: false,
    labels: false,
    description: false,
    create: false,
    intake_create: false,
  }, 'client token may approve or comment but cannot set due, assignee, labels, description, or create Production/intake work');
  ok(policy.clientOperationAllowed('status', 'client_approval', 'tweak')
    && policy.clientOperationAllowed('status', 'tweak', 'approved')
    && policy.clientOperationAllowed('status', 'tweak', 'tweak'),
  'client token may select either legal client decision from client-approval or tweak');
  // `approved` is excluded from the denial sweep because approved -> approved is
  // not a transition at all: see the no-op assertion below.
  for (const current of policy.DELIVERABLE_STATUSES.filter(status => !['client_approval', 'tweak', 'approved'].includes(status))) {
    ok(!policy.clientOperationAllowed('status', current, 'approved')
      && !policy.clientOperationAllowed('status', current, 'tweak'),
    `client status is denied from non-client stage ${current}`);
  }
  ok(!policy.clientOperationAllowed('status', 'approved', 'tweak'),
  'an approved row still refuses a client tweak: only the no-op is admitted');
  /* A client re-sending the status the row already holds is a no-op, not a
     permission question. Live case, card p_mrb65aeu_cjq0m on one active client
     slug, 2026-09-09: the client's approve committed server-side at 19:18:09 while
     the calendar_posts row stayed at "Client Approval", so her Review tab kept
     offering Approve and every click asked approved -> approved. Refusing it
     told her, wrongly and permanently, that her account was not permitted to
     make the change. */
  ok(policy.clientOperationAllowed('status', 'approved', 'approved'),
  'a client re-approving an already-approved row is admitted as a no-op, not refused as forbidden');
  ok(!policy.clientOperationAllowed('status', 'client_approval', 'posted')
    && policy.clientOperationAllowed('comment', 'posted', ''),
  'client status values stay closed while own-thread comment permission is status-independent');
  ok(policy.clientScopeAllowed('client-a', 'client-a')
    && !policy.clientScopeAllowed('client-a', 'client-b')
    && !policy.clientScopeAllowed('', 'client-a'),
  'client token scope requires the exact non-empty target client slug');

  matrixEqual([
    policy.credentialMode('', ''),
    policy.credentialMode('staff', ''),
    policy.credentialMode('', 'client'),
    policy.credentialMode('staff', 'client'),
  ], ['none', 'staff', 'client', 'ambiguous'],
  'credential source selection rejects mixed staff and client credentials');
  ok(policy.serviceTestOverrideAllowed('', '', 'B4_TEST_ONLY', true)
    && !policy.serviceTestOverrideAllowed('staff', '', 'B4_TEST_ONLY', true)
    && !policy.serviceTestOverrideAllowed('', 'client', 'B4_TEST_ONLY', true)
    && !policy.serviceTestOverrideAllowed('', '', 'wrong', true)
    && !policy.serviceTestOverrideAllowed('', '', 'B4_TEST_ONLY', false),
  'service TEST override requires no browser credential, exact confirmation, and service authentication');
  ok(policy.isCanonicalActiveTestClient(true, 'test')
    && policy.isCanonicalActiveTestClient(true, 'TEST')
    && !policy.isCanonicalActiveTestClient(false, 'test')
    && !policy.isCanonicalActiveTestClient(true, 'client'),
  'TEST scope is derived only from the canonical active TEST client row');

  const staffHelperUrl = pathToFileURL(STAFF_AUTH_PATH).href + '?production-write-auth-matrix';
  const runner = `
    const { matchingRoleForKey } = await import(${JSON.stringify(staffHelperUrl)});
    const secrets = {
      ROLE_KEY_ADMIN: 'dummy-admin',
      ROLE_KEY_SMM: 'dummy-smm',
      ROLE_KEY_CREATIVE: 'dummy-creative',
    };
    const getSecret = name => secrets[name];
    console.log(JSON.stringify({
      admin: matchingRoleForKey('dummy-admin', getSecret),
      smm: matchingRoleForKey('dummy-smm', getSecret),
      creative: matchingRoleForKey('dummy-creative', getSecret),
      garbage: matchingRoleForKey('dummy-garbage', getSecret),
      empty: matchingRoleForKey('', getSecret),
    }));
  `;
  const child = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '--eval', runner], {
    encoding: 'utf8',
  });
  ok(child.status === 0, `actual staff secret helper executes offline (${(child.stderr || '').trim()})`);
  if (child.status === 0) {
    matrixEqual(JSON.parse(child.stdout.trim()), {
      admin: 'admin', smm: 'smm', creative: 'creative', garbage: null, empty: null,
    }, 'garbage and empty staff keys are rejected by the production secret resolver');
  }

  ok(/const credentials = credentialMode\(key, token\)/.test(edge)
    && /credentials === "ambiguous"[\s\S]{0,80}GatewayError\(401, "ambiguous_credentials"\)/.test(edge)
    && /GatewayError\(401, "invalid_staff_key"\)/.test(edge)
    && /GatewayError\(401, "invalid_client_token"\)/.test(edge)
    && /GatewayError\(401, "credentials_required"\)/.test(edge),
  'gateway executes the tested credential-source decision and returns 401 for mixed, garbage, or missing credentials');
  ok(/clientScopeAllowed\(matchedSlug, targetClientSlug\)/.test(edge)
    && /GatewayError\(403, "client_scope_mismatch"\)/.test(edge)
    && /GatewayError\(403, "operation_forbidden"\)/.test(edge),
  'gateway executes the tested exact client scope and returns 403 for cross-client or forbidden operations');
  ok(/browserCredentialTestOverride\(body\.test_override, key, token\)/.test(edge)
    && /serviceTestOverrideAllowed\(key, token, body\.confirm, await serviceRoleRequest\(req\)\)/.test(edge)
    && /isCanonicalActiveTestClient\(client\.active, client\.kind\)/.test(edge)
    && /GatewayError\(401, "invalid_test_override"\)/.test(edge)
    && /GatewayError\(403, "test_client_scope_required"\)/.test(edge)
    && !/deriveBrowserTestScope/.test(edge)
    && !/testOnly: canonicalTest/.test(edge),
  'gateway executes service-only TEST rules while browser credentials remain unable to enter TEST scope');
  ok(/GatewayError\(403, "roster_actor_required"\)/.test(edge)
    && /GatewayError\(403, "roster_actor_not_unique"\)/.test(edge),
  'valid staff secrets still require one exact compatible active roster actor (403 otherwise)');
  const createPrincipalStart = edge.indexOf('async function productionCreatePrincipalScope(');
  const createPrincipalEnd = edge.indexOf('\nasync function productionCreateScope(', createPrincipalStart);
  const createPrincipal = edge.slice(createPrincipalStart, createPrincipalEnd);
  const createHandlerStart = edge.indexOf('async function handleProductionCreate(');
  const createHandlerEnd = edge.indexOf('\nfunction linearIssueIdForLabels(', createHandlerStart);
  const createHandler = edge.slice(createHandlerStart, createHandlerEnd);
  ok(/const principal = await authenticate\(/.test(createPrincipal)
    && /principal\.kind === "client"/.test(createPrincipal)
    && /staffOperationAllowed\(principal\.keyRole, "create", principal\.memberTeam, team\)/.test(createPrincipal)
    && /client\.active !== true/.test(createPrincipal)
    && createHandler.indexOf('productionCreatePrincipalScope(') < createHandler.indexOf('productionCreateReplay(')
    // B2 Slice 8 removed the dead create body after the unconditional closure,
    // so the replay must now precede that closure (and nothing follows it).
    && createHandler.indexOf('productionCreateReplay(') >= 0
    && createHandler.indexOf('productionCreateReplay(') < createHandler.indexOf('"production_create_closed"')
    && !createHandler.includes('productionCreateScope('),
  'Production create and early replay require active roster authentication and Admin/SMM or service TEST authorization first');
  ok(!/req\.headers\.get\(["']x-syncview-role["']\)/i.test(edge),
    'caller role headers cannot elevate the gateway principal');

  const entityHandlerStart = edge.indexOf('async function handleEntityOperation(');
  const entityHandlerEnd = edge.indexOf('\nasync function ensureBatch(', entityHandlerStart);
  const entityHandler = edge.slice(entityHandlerStart, entityHandlerEnd);
  const reconcileStart = edge.indexOf('async function reconcileEntityOperation(');
  const reconcileEnd = edge.indexOf('\nfunction configuredTestProjectIds(', reconcileStart);
  const reconcile = edge.slice(reconcileStart, reconcileEnd);
  const authPosition = entityHandler.indexOf('preauthenticatedPrincipal = await authenticate(');
  const staffPermissionPosition = entityHandler.indexOf('staffOperationAllowed(');
  const reconcilePosition = entityHandler.indexOf('body.reconcile_only === true');
  ok(authPosition >= 0
    && /const principal = preauthenticatedPrincipal[\s\S]{0,80}\|\| await authenticate\(/.test(entityHandler)
    && staffPermissionPosition > authPosition
    && reconcilePosition > staffPermissionPosition
    && /principal\.kind === "client"[\s\S]{0,120}clientOperationAllowed\("status", "client_approval", nextStatus\)/.test(reconcile)
    && /operation === "description"[\s\S]{0,180}principal\.kind === "client"[\s\S]{0,100}operation_forbidden/.test(reconcile),
  'reconcile-only receipts remain behind credential, client-scope, roster, and operation-permission checks');

  if (failures) {
    console.error(`\n${failures} production-write auth matrix check(s) failed`);
    process.exit(1);
  }
  console.log('\nProduction-write executable auth matrix checks passed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
