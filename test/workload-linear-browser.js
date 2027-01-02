'use strict';

// Hermetic browser contract for Workload's authority-routed due-date editor. The UI is
// optimistic, but any non-exact acknowledgement must restore the previous
// deadline. A confirmed Linear commit with a lagging mirror is the one case
// that stays visible and warns instead of pretending the write failed.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { through } = require('./helpers/prod-save-line-bench');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const PARKED_AT = source.indexOf('const WL_PARKED_STATUSES = new Set([');
assert(PARKED_AT >= 0, 'WL_PARKED_STATUSES seam drift');
const PARKED_SRC = source.slice(PARKED_AT, source.indexOf(']);', PARKED_AT) + 3);

/* The shipped active-status predicate, compiled with its parked-status table.
   The hand-written models these replaced covered three terminal types and
   missed `duplicate`, `triage`, `backlog` and every parked status NAME, so
   fixtures the app drops were being projected and fingerprinted here as live
   work. Codex round 9 found this shape in test/workload-native-membership.js;
   it was in all three Workload harnesses. */
let realIsActiveStatus;

// 070 offers these setters so the Workload render module (080) can change
// 070's state without assigning an ES module import (phase C step C3).
// Any context that runs 080 code needs them beside the state they write.
const WL_070_SETTERS = [
  '_wlSetBackgroundRefreshPromise',
  '_wlSetBackgroundRefreshMode',
  '_wlSetNativeDueReceiptRetryPromise',
  '_wlSetNativeDueReceiptRetryTimer',
  '_wlSetNativeDueReceiptRetryAttempt',
  '_wlTakeNativeDueReceiptRetryAttempt',
  '_wlNextNativeDueReceiptGeneration',
  '_wlNextPlanLoadGeneration',
  '_wlNextPlanWriteGeneration',
];

function extract(name) {
  const prefix = ['wlFetchLinearMetadata', 'wlRenderableIssueProjection', 'wlApplyData'].includes(name) ? extract('wlIssueClientAllowed') + '\n' + extract('wlIssueEditorAllowed') + '\n' : '';
  const marker = 'function ' + name + '(';
  let start = source.indexOf(marker);
  assert(start >= 0, 'missing ' + name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  const brace = source.indexOf('{', start);
  let depth = 0, quote = '', escaped = false, lineComment = false, blockComment = false;
  for (let index = brace; index < source.length; index++) {
    const ch = source[index], next = source[index + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; index++; } continue; }
    if (quote) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === quote) quote = ''; continue; }
    if (ch === '/' && next === '/') { lineComment = true; index++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; index++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return prefix + source.slice(start, index + 1);
  }
  throw new Error('unclosed ' + name);
}

realIsActiveStatus = new Function(PARKED_SRC + '\n' + extract('wlNormStatus') + '\n'
  + extract('wlIsActiveStatus') + '\nreturn wlIsActiveStatus;')();

function harness(reply, role = 'admin', manualPlanDate = null, authority = 'linear') {
  const issue = {
    id: 'synthetic-issue-1',
    clientName: 'Synthetic Client',
    teamKey: 'VID',
    teamName: 'Video',
    dueDate: '2026-08-10',
  };
  const notifies = [];
  const paints = [];
  let fetches = 0;
  let optimisticAtRequest = null;
  let optimisticPlacementAtRequest = null;
  let lastRequest = null;
  const gatewayRows = [];
  const dueReceiptSignals = [];
  let sensitiveRefreshes = 0;
  const authorityFingerprint = authority === 'syncview'
    ? 'video:syncview|graphics:linear'
    : 'video:linear|graphics:linear';
  const context = {
    WORKLOAD_LINEAR_URL: 'https://example.invalid/functions/v1/workload-linear',
    PROD_WRITE_EF_URL: 'https://example.invalid/functions/v1/production-write',
    CAL_SUPABASE_ANON_KEY: 'anon',
    WL_LINEAR_WRITE_TIMEOUT_MS: 12000,
    WL_NATIVE_DUE_RECEIPT_SIGNAL_KEY: 'syncview_workload_native_due_receipt_v1',
    WL_NATIVE_DUE_RECEIPT_SIGNAL_SCHEMA: 'syncview.workload.native-due-receipt.v1',
    WL_NATIVE_DUE_RECEIPT_RETRY_DELAYS_MS: [],
    _wlPlanLoadGeneration: 0,
    _wlPlanSessionGeneration: 0,
    _wlPlanWriteInFlight: new Map(),
    _wlDueWriteInFlight: new Map(),
    _wlBackgroundRefreshPromise: null,
    _wlPendingNativeDueReceiptByTarget: new Map(),
    _wlNativeDueReceiptRetryPromise: null,
    _wlNativeDueReceiptGeneration: 0,
    _wlNativeDueReceiptRetryTimer: null,
    _wlNativeDueReceiptRetryAttempt: 0,
    wlState: {
      allActiveSubs: [issue],
      issueSnapshot: [issue],
      fetchedAt: 1,
      loading: false,
      refreshing: false,
      planStatus: 'ready',
      linearMetadataStatus: 'ready',
      planByIssueId: new Map(manualPlanDate ? [[issue.id, manualPlanDate]] : []),
      // No capacity moves in this harness: wlApplyData (the only thing that
      // fills this map) is stubbed out, so every automatic day is the ideal one.
      autoPlacementByIssueId: new Map(),
      dueAuthorityByIssueId: new Map([[issue.id, {
        authority,
        team: 'video',
        fingerprint: authorityFingerprint,
      }]]),
      nativeDueTargetByIssueId: new Map(authority === 'syncview' ? [[issue.id, {
        id: 'native-deliverable-1',
        clientSlug: 'synthetic-client',
        team: 'video',
        updatedAt: '2026-07-22T11:00:00Z',
      }]] : []),
      planHasSnapshot: true,
    },
    _syncviewStaffIdentityForHeaders: () => role ? { role } : null,
    _syncviewStaffRoleValue: identity => String(identity && identity.role || '').trim().toLowerCase(),
    _syncviewRequireStaffIdentity: async () => ({ key: 'synthetic' }),
    _syncviewEfHeaders: headers => headers,
    _syncviewStaffIdentityClear: () => {},
    wlPurgePlanSensitiveState: () => {},
    wlRefetchSilent: async () => { sensitiveRefreshes++; return true; },
    wlIsTweaksNeeded: () => false,
    wlWorkloadTodayISO: () => '2026-07-22',
    wlApplyData: () => paints.push(issue.dueDate),
    renderWorkloadAll: () => paints.push(issue.dueDate),
    showNotify: (title, body) => notifies.push([title, body]),
    fetch: async (url, options = {}) => {
      fetches++;
      lastRequest = {
        url: String(url),
        body: options.body ? JSON.parse(options.body) : null,
      };
      optimisticAtRequest = issue.dueDate;
      optimisticPlacementAtRequest = context.wlDisplayDate(issue);
      if (reply instanceof Error) throw reply;
      return {
        ok: reply.httpOk !== false,
        status: reply.status || 200,
        json: async () => reply.body,
      };
    },
    _prodApplyGatewayRow: row => gatewayRows.push(row),
    localStorage: {
      setItem: (key, value) => dueReceiptSignals.push({ operation: 'set', key, value }),
      removeItem: key => dueReceiptSignals.push({ operation: 'remove', key }),
    },
    document: { querySelector: () => ({}), getElementById: () => null },
    AbortController,
    setTimeout,
    clearTimeout,
    JSON, String, Number, Error, Promise, Map, Array, console,
  };
  context.globalThis = context;
  Object.assign(context, require('./helpers/write-log-stand-ins')); vm.createContext(context);
  for (const name of [
    'wlISO',
    'wlParseISO',
    'wlSubWorkingDays',
    'wlPlanDate',
    'wlCarriedDate',
    'wlIsWorkingDay',
    'wlAddWorkingDays',
    'wlAutoPlanDate',
    'wlAutoPlacementDate',
    'wlDisplayDate',
    '_syncviewStaffCan',
    'wlLinearEditingEnabled',
    'wlApplyDueLocal',
    'wlValidRfc3339Timestamp',
    'wlMetadataTeamBucket',
    'wlNormalizeClient',
    'wlNativeDueDate',
    'wlDueWriteRoute',
    'wlDueWriteRequestId',
    'wlAdoptNativeDueGatewayRow',
    'wlPublishNativeDueReceipt',
    'wlParseNativeDueReceipt',
    'wlNativeDueReceiptDisposition',
    'wlRetryPendingNativeDueReceipts',
    'wlCancelNativeDueReceiptRetryTimer',
    'wlScheduleNativeDueReceiptRetryLater',
    'wlScheduleNativeDueReceiptRetry',
    '_wlOnNativeDueReceiptStorage',
    '_wlDueWriteRequest',
    'wlQueueSensitiveAuthorityRefresh',
    'wlSetDueDate',
    ...WL_070_SETTERS,
  ]) vm.runInContext(extract(name), context);
  // Workload is an on-demand area (040 registry); here it has loaded, as on the
  // one-file page, and the registry hands back this sandbox's own functions.
  const wlApi = {
    adoptNativeDueGatewayRow: row => context.wlAdoptNativeDueGatewayRow(row),
    publishNativeDueReceipt: row => context.wlPublishNativeDueReceipt(row),
    purgePlanSensitiveState: () => context.wlPurgePlanSensitiveState(),
    refreshSensitiveStateSilent: () => context.wlRefreshSensitiveStateSilent(),
  };
  context.svAreaApi = name => (name === 'workload' ? wlApi : null);
  context.svArea = name => (name === 'workload' ? Promise.resolve(wlApi) : Promise.reject(new Error('no area ' + name)));
  return {
    context,
    issue,
    notifies,
    paints,
    get fetches() { return fetches; },
    get optimisticAtRequest() { return optimisticAtRequest; },
    get optimisticPlacementAtRequest() { return optimisticPlacementAtRequest; },
    get lastRequest() { return lastRequest; },
    gatewayRows,
    dueReceiptSignals,
    get sensitiveRefreshes() { return sensitiveRefreshes; },
  };
}

function backgroundIssue(overrides = {}) {
  return Object.assign({
    workloadSource: 'native',
    nativeId: '11111111-1111-4111-8111-111111111111',
    nativeClientActive: true,
    nativeAssigneeEligible: true,
    id: 'issue-a',
    identifier: 'VID-1',
    title: 'Video 1',
    url: 'https://example.invalid/issue-a',
    isSubIssue: true,
    parentId: 'parent-a',
    parentIdentifier: 'VID-100',
    dueDate: '2026-08-10',
    sortOrder: 1,
    status: 'To Do',
    statusType: 'unstarted',
    teamKey: 'VID',
    teamName: 'Video',
    assigneeId: 'editor-a',
    assigneeName: 'Editor A',
    assigneeEmail: 'editor@example.invalid',
    clientName: 'Synthetic Client',
    syncedAt: '2026-07-22T12:00:00.000Z',
  }, overrides);
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function backgroundHarness(options = {}) {
  const initialIssues = (options.initialIssues || [backgroundIssue()]).map(issue => ({ ...issue }));
  const freshIssues = (options.freshIssues || initialIssues.map(issue => ({
    ...issue,
    syncedAt: '2026-07-22T12:01:00.000Z',
  }))).map(issue => ({ ...issue }));
  const initialPlans = options.initialPlans || [['issue-a', '2026-08-07']];
  const planRows = options.planRows || initialPlans.map(([issue_id, plan_date]) => ({ issue_id, plan_date }));
  const initialMetadata = options.initialMetadata === undefined
    ? [['issue-a', { label: '2× Workload', weight: 2, color: '#ff0000' }]]
    : options.initialMetadata;
  const metadataRows = options.metadataRows || [{
    issue_id: 'issue-a',
    due_date: '2026-08-10',
    due_authority: 'linear',
    due_authority_team: 'video',
    due_authority_fingerprint: 'video:linear|graphics:linear',
    workload: { label: '2× Workload', weight: 2, color: '#ff0000' },
  }];
  const counters = {
    snapshots: 0,
    watermark: 0,
    mirror: 0,
    plans: 0,
    metadata: 0,
    render: 0,
    status: 0,
    n8n: 0,
    applyData: 0,
    cacheWrite: 0,
    lastCacheWrite: null,
    identityClear: 0,
  };
  const renderStates = [];
  const storedIdentity = options.staffIdentity === undefined ? {
    key: 'synthetic-key',
    role: 'admin',
    member: { id: 'staff-a', name: 'Staff A' },
  } : options.staffIdentity;
  const identityStorage = new Map();
  const context = {
    _wlV2WatermarkBusy: false,
    _wlBackgroundRefreshPromise: null,
    _wlBackgroundRefreshMode: null,
    _wlPlanLoadGeneration: 0,
    _wlPlanSessionGeneration: 0,
    _wlPlanLastWriteGeneration: new Map(),
    _wlPlanWriteGeneration: 0,
    _wlPlanWriteInFlight: new Map(),
    _wlDaySeen: '',
    _wlDueWriteInFlight: new Map(),
    _wlPendingNativeDueReceiptByTarget: new Map(),
    _wlNativeDueReceiptRetryPromise: null,
    _wlNativeDueReceiptGeneration: 0,
    _wlNativeDueReceiptRetryTimer: null,
    _wlNativeDueReceiptRetryAttempt: 0,
    WL_NATIVE_DUE_RECEIPT_SIGNAL_KEY: 'syncview_workload_native_due_receipt_v1',
    WL_NATIVE_DUE_RECEIPT_SIGNAL_SCHEMA: 'syncview.workload.native-due-receipt.v1',
    WL_NATIVE_DUE_RECEIPT_RETRY_DELAYS_MS: options.retryDelays || [],
    wlState: {
      sourceSyncedAt: '2026-07-22T12:00:00.000Z',
      issueSnapshot: initialIssues,
      planByIssueId: new Map(initialPlans),
      workloadByIssueId: new Map(initialMetadata),
      dueAuthorityByIssueId: new Map(),
      nativeDueTargetByIssueId: new Map(),
      fetchedAt: 1,
      loading: false,
      refreshing: false,
      planStatus: 'ready',
      planHasSnapshot: initialPlans.length > 0,
      linearMetadataStatus: 'ready',
      error: null,
      backgroundError: null,
    },
    document: {
      hidden: false,
      querySelector: selector => selector === '.workload-view' ? {} : null,
    },
    WL_CLIENT_NAMES: ['Synthetic Client'],
    WL_VIEW_PREF_KEY: 'workload-view',
    SYNCVIEW_STAFF_IDENTITY_KEY: 'syncview_staff_identity_v1',
    _syncviewStaffIdentityMem: storedIdentity,
    _syncviewStaffIdentityLoaded: true,
    _syncviewStaffIdentityVerified: options.staffVerified !== false,
    localStorage: {
      getItem: key => identityStorage.get(key) || null,
      setItem: (key, value) => identityStorage.set(key, value),
      removeItem: key => identityStorage.delete(key),
    },
    _syncviewStaffIdentityForHeaders: () => (
      context._syncviewStaffIdentityVerified ? context._syncviewStaffIdentityMem : null
    ),
    _wlV2Ready: () => options.v2Ready !== false,
    wlStaffMayView: () => !!context._syncviewStaffIdentityForHeaders(),
    wlTestClientsMode: () => false,
    wlIsTestClientIssue: () => false,
    wlLoadTestClients: () => null,
    wlLoadActiveMembers: () => null,
    wlStaffSignedOut: () => !context._syncviewStaffIdentityForHeaders() && !context._syncviewStaffIdentityMem,
    // The board wipe itself is covered by workload-plan-failclosed.js; this
    // harness measures refresh ordering across sessions.
    wlPurgeBoardData: () => {},
    _wlNativeDiffEnabled: () => false,
    _wlV2FetchLatestWatermark: async () => {
      counters.watermark++;
      return options.latestWatermark || '2026-07-22T12:01:00.000Z';
    },
    _wlV2FetchIssues: async () => {
      counters.mirror++;
      throw new Error('native refresh called the retired mirror reader');
    },
    fixturePlans: async () => {
      counters.plans++;
      if (options.fail === 'plans') throw new Error('plans unavailable');
      if (options.fetchPlans) return options.fetchPlans(counters.plans);
      return { rows: planRows.map(row => ({ ...row })), readGeneration: 0 };
    },
    fixtureMetadata: async issues => {
      counters.metadata++;
      if (options.fail === 'metadata') throw new Error('metadata unavailable');
      if (options.fetchMetadata) return options.fetchMetadata(counters.metadata, issues);
      return metadataRows.map(row => ({
        ...row,
        due_authority: row.due_authority || 'linear',
        due_authority_team: row.due_authority_team || 'video',
        due_authority_fingerprint: row.due_authority_fingerprint || 'video:linear|graphics:linear',
        workload: row.workload ? { ...row.workload } : null,
      }));
    },
    wlAdoptPlanRows: snapshot => {
      context.wlState.planByIssueId = new Map((snapshot.rows || []).map(row => [row.issue_id, row.plan_date]));
      context.wlState.planHasSnapshot = true;
      context.wlState.planStatus = 'ready';
    },
    wlWriteCache: (payload) => { counters.cacheWrite++; counters.lastCacheWrite = payload; },
    wlApplyData: (issues, fetchedAt) => {
      counters.applyData++;
      context.wlState.issueSnapshot = issues;
      context.wlState.fetchedAt = fetchedAt;
    },
    wlPlanEditingEnabled: () => context.wlState.planStatus === 'ready',
    wlLinearEditingEnabled: () => context.wlState.linearMetadataStatus === 'ready',
    renderWorkloadAll: () => {
      counters.render++;
      renderStates.push({
        loading: context.wlState.loading,
        refreshing: context.wlState.refreshing,
        planStatus: context.wlState.planStatus,
        metadataStatus: context.wlState.linearMetadataStatus,
      });
    },
    renderWorkloadPlanStatus: () => { counters.status++; },
    _syncviewStaffIdentityClear: () => {
      counters.identityClear++;
      context.wlPurgePlanSensitiveState();
    },
    wlPurgePlanSensitiveState: () => {},
    wlClosePopover: () => {},
    // One complete server response feeds the actual atomic loader below. The
    // plan/metadata hooks control fixture response readiness, not independent
    // browser requests. Real native HTTP/decoder coverage lives in the native
    // membership suite; no retired mirror or provider loader is exercised here.
    loadLinearIssues: async () => {
      counters.snapshots++;
      if (options.snapshotError) throw options.snapshotError;
      const issues = freshIssues.map(issue => ({ ...issue }));
      const [rows, plans, metadata] = await Promise.all([
        options.fail === 'issues' ? Promise.reject(new Error('snapshot unavailable'))
          : options.fetchIssues ? options.fetchIssues(counters.snapshots) : issues,
        context.fixturePlans(),
        context.fixtureMetadata(issues),
      ]);
      return { issues: rows, plans, metadata, fetchedAt: counters.snapshots + 1,
        legacyTeams: options.legacyTeams || [] };
    },
    wlCanonicalClient: value => String(value || '').trim().toLowerCase(),
    wlIsActiveStatus: realIsActiveStatus,
    wlIsAllowedClient: client => String(client || '') !== 'Disallowed Client',
    wlIsAllowedEditor: editor => String(editor || '') !== 'Disallowed Editor',
    wlWorkloadTodayISO: () => '2026-07-22',
    wlParseISO: () => new Date(2026, 6, 22),
    wlWeekMondayISO: () => '2026-07-20',
    wlDefaultWeekStartISO: () => '2026-07-20',
    wlReadCache: () => null,
    wlWireToolbar: () => {},
    wlWireClientSearch: () => {},
    _wlV2EnsureSubscribed: () => {},
    _wlV2EnsureWatermarkPoll: () => {},
    setTimeout, clearTimeout,
    Date, JSON, String, Number, Boolean, Error, Promise, Map, Array,
    console: { log: console.log, error: console.error, warn: () => {} },
  };
  context.globalThis = context;
  Object.assign(context, require('./helpers/write-log-stand-ins')); vm.createContext(context);
  for (const name of [
    'wlRenderableIssueProjection',
    'wlIssueBusinessFingerprint',
    'wlPlanBusinessFingerprint',
    'wlMetadataBusinessFingerprint',
    'wlBackgroundBusinessFingerprint',
    'wlMarkBackgroundRefreshFailure',
    'wlClearBackgroundRefreshFailure',
    'wlMetadataTeamBucket',
    'wlNativeDueDate',
    'wlValidRfc3339Timestamp',
    'wlAdoptLinearMetadata',
    'wlPurgePlanSensitiveState',
    'wlLoadSnapshot',
    'wlRefetchSilent',
    'wlRefreshSensitiveStateSilent',
    'wlParseNativeDueReceipt',
    'wlNativeDueReceiptDisposition',
    'wlRetryPendingNativeDueReceipts',
    'wlCancelNativeDueReceiptRetryTimer',
    'wlScheduleNativeDueReceiptRetryLater',
    'wlScheduleNativeDueReceiptRetry',
    '_wlOnNativeDueReceiptStorage',
    'wlFollowDay',
    '_wlV2CheckWatermark',
    '_wlOnVisibilityChange',
    '_syncviewStaffIdentitySignature',
    '_syncviewStaffIdentityLoad',
    '_syncviewStaffIdentitySave',
    'initWorkloadView',
    ...WL_070_SETTERS,
  ]) vm.runInContext(extract(name), context);
  // Workload is an on-demand area (040 registry); here it has loaded, as on the
  // one-file page, and the registry hands back this sandbox's own functions.
  const wlApi = {
    adoptNativeDueGatewayRow: row => context.wlAdoptNativeDueGatewayRow(row),
    publishNativeDueReceipt: row => context.wlPublishNativeDueReceipt(row),
    purgePlanSensitiveState: () => context.wlPurgePlanSensitiveState(),
    refreshSensitiveStateSilent: () => context.wlRefreshSensitiveStateSilent(),
  };
  context.svAreaApi = name => (name === 'workload' ? wlApi : null);
  context.svArea = name => (name === 'workload' ? Promise.resolve(wlApi) : Promise.reject(new Error('no area ' + name)));
  return { context, counters, renderStates };
}

async function run() {
  // F99/F100: Production uses the same on-demand Guatemala policy day as
  // Workload, and every converter returns a canonical date with its year.
  {
    const dates = {
      WL_WORKLOAD_TIME_ZONE: 'America/Guatemala',
      _prodIsDone: () => false,
      Intl, Date, Math, Number, String, RegExp,
    };
    dates.globalThis = dates;
    Object.assign(dates, require('./helpers/write-log-stand-ins')); vm.createContext(dates);
    for (const name of [
      'wlWorkloadTodayISO',
      '_prodIsoParts',
      '_prodIsoDayNumber',
      '_prodIsoFromParts',
      '_prodIsoFromDate',
      '_prodDateFromIso',
      '_prodPolicyTodayISO',
      '_prodToday',
      '_prodAddDays',
      '_prodParseDue',
      '_prodDueIso',
      '_prodOverdue',
      '_prodOverdueDays',
      '_prodMsUntilPolicyDayChange',
    ]) vm.runInContext(extract(name), dates);
    const beforeMidnight = new Date('2027-01-01T05:59:59.500Z');
    const atMidnight = new Date('2027-01-01T06:00:00.000Z');
    assert.strictEqual(dates._prodPolicyTodayISO(beforeMidnight), '2026-12-31');
    assert.strictEqual(dates._prodPolicyTodayISO(atMidnight), '2027-01-01',
      'Production advances at the ratified America/Guatemala midnight');
    assert.strictEqual(dates._prodOverdue('2026-12-31', 'todo', beforeMidnight), false,
      'UTC rollover cannot mark the Guatemala policy day overdue early');
    assert.strictEqual(dates._prodOverdue('2026-12-31', 'todo', atMidnight), true);
    assert.strictEqual(dates._prodOverdueDays('2026-12-31', 'todo', atMidnight), 1);
    assert.strictEqual(dates._prodParseDue('7 days', new Date('2026-12-29T12:00:00Z')), '2027-01-05',
      'relative quick input preserves the next calendar year');
    assert.strictEqual(dates._prodParseDue('2028-02-29', atMidnight), '2028-02-29');
    assert.strictEqual(dates._prodParseDue('Feb 29 2028', atMidnight), '2028-02-29');
    assert.strictEqual(dates._prodParseDue('02/29/2028', atMidnight), '2028-02-29');
    assert.strictEqual(dates._prodParseDue('Feb 29 2027', atMidnight), '',
      'explicit-year input cannot silently roll an invalid day');
    assert.strictEqual(dates._prodDueIso(new Date(2027, 6, 20)), '2027-07-20',
      'keyboard calendar Dates keep their visible year');
    const nextDayDelay = dates._prodMsUntilPolicyDayChange(beforeMidnight);
    assert(nextDayDelay >= 400 && nextDayDelay <= 1000,
      'the policy-day clock schedules the next Guatemala midnight rather than freezing at load');

    const dueBuilder = extract('_prodBuildDue');
    const pickerSpec = extract('_prodPickerSpec');
    assert(!source.includes('const PROD_TODAY'), 'Production no longer captures a frozen browser-local today');
    assert(/data-prod-day="' \+ _calEscAttr\(_prodIsoFromDate\(o\[1\]\)\)/.test(dueBuilder)
      && /data-prod-day="' \+ _calEscAttr\(dayIso\)/.test(dueBuilder)
      && /const selected = selectedIso === dayIso/.test(dueBuilder),
    'quick choices, mouse cells, and selection state all carry canonical ISO years');
    // A typed date wins in both views; an empty box in the calendar view takes the
    // highlighted day (behaviour pinned in test/prod-due-typed-date.js).
    assert(/const selected = typed \? _prodParseDue\(typed\) : \(view === 'calendar' \? focusDay : ''\)/.test(dueBuilder)
      && /_prodRunPickerWrite\('due', ids, _prodDueIso\(value\)\)/.test(dueBuilder),
    'keyboard, mouse, and bulk selections converge through the same canonical converter');
    assert(/\['Today', _prodPolicyTodayISO\(\)\]/.test(pickerSpec)
      && /\['Tomorrow', _prodIsoFromDate/.test(pickerSpec),
    'the secondary due picker contract also retains canonical ISO years');
    assert(/todayPolicy: 'workload'/.test(source)
      && /data-sv-today-policy/.test(extract('_svDateHtml')),
    'the Workload due control binds the shared picker to its policy-day owner');
    const policyDays = ['2026-12-31', '2027-01-01'];
    const pickerToday = {
      dpInput: { dataset: { svTodayPolicy: 'workload' } },
      wlWorkloadTodayISO: () => policyDays.shift(),
      String, Date,
    };
    pickerToday.globalThis = pickerToday;
    Object.assign(pickerToday, require('./helpers/write-log-stand-ins')); vm.createContext(pickerToday);
    vm.runInContext(extract('todayISO'), pickerToday);
    assert.strictEqual(pickerToday.todayISO(), '2026-12-31');
    assert.strictEqual(pickerToday.todayISO(), '2027-01-01',
      'Today/highlight/initial-month reads the Guatemala policy day on demand across its midnight');
  }

  // F201/F40: metadata follows the per-team authority split. A SyncView-
  // authoritative video reads its native due date and canonical labels from
  // deliverables; only the still-Linear graphics id reaches workload-linear.
  {
    const calls = [];
    const mixed = {
      CAL_SUPABASE_URL: 'https://example.invalid',
      CAL_SUPABASE_ANON_KEY: 'anon',
      WORKLOAD_LINEAR_URL: 'https://example.invalid/functions/v1/workload-linear',
      WL_LINEAR_READ_TIMEOUT_MS: 20000,
      _wlPlanSessionGeneration: 0,
      wlState: {
        workloadByIssueId: new Map(),
        dueAuthorityByIssueId: new Map(),
        nativeDueTargetByIssueId: new Map(),
        linearMetadataStatus: 'loading',
        linearMetadataError: null,
      },
      _syncviewRequireStaffIdentity: async () => ({ role: 'admin' }),
      _syncviewEfHeaders: headers => headers,
      wlIsActiveStatus: realIsActiveStatus,
      wlIsAllowedClient: () => true,
      wlWriteCache: () => {},
      window: { __svReadCache: () => 'default' },
      fetch: async (url, options = {}) => {
        calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
        if (String(url).includes('syncview_runtime_flags')) {
          return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'linear' } }] };
        }
        if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
          return { ok: true, status: 200, json: async () => [{
            id: 'native-deliverable-video',
            client_slug: 'synthetic-client',
            team: 'video',
            linear_issue_uuid: 'native-video',
            due_date: '2026-08-14',
            updated_at: '2026-07-22T12:30:00Z',
            workload_labels_complete: true,
            workload_labels: [
              { id: 'three', name: '3× Workload', color: '#00AA44' },
            ],
          }] };
        }
        if (String(url).includes('/functions/v1/workload-linear')) {
          return { ok: true, status: 200, json: async () => ({
            ok: true,
            complete: true,
            rows: [{ issue_id: 'linear-graphics', due_date: '2026-08-15', workload: {
              label: '3× Workload', weight: 3, color: '#FF0000',
            } }],
          }) };
        }
        throw new Error('unexpected fetch ' + url);
      },
      AbortController, setTimeout, clearTimeout, encodeURIComponent,
      JSON, String, Number, Error, Promise, Map, Set, Array, console,
    };
    mixed.globalThis = mixed;
    Object.assign(mixed, require('./helpers/write-log-stand-ins')); vm.createContext(mixed);
    for (const name of [
      'wlProductionAuthorityValue',
      'wlProductionAuthorityFingerprint',
      'wlFetchProductionAuthority',
      'wlFetchForeignLinearMetadata',
      'wlNativeWorkloadLabel',
      'wlNativeDueDate',
      'wlValidRfc3339Timestamp',
      '_prodBrowserProjectionMissing',
      'wlFetchNativeMetadata',
      'wlNativeMetadataRow',
      'wlMetadataFailure',
      'wlMetadataTeamBucket',
      'wlTeamBucket',
      'wlEditorCapacity',
      'wlFetchLinearMetadata',
      'wlAdoptLinearMetadata',
      'wlWorkloadMeta',
      'wlWorkloadWeight',
    ]) vm.runInContext(extract(name), mixed);
    const issues = [
      backgroundIssue({ id: 'native-video', teamKey: 'VID', teamName: 'Video' }),
      backgroundIssue({ id: 'linear-graphics', teamKey: 'GRA', teamName: 'Graphics' }),
    ];
    const rows = await mixed.wlFetchLinearMetadata(issues);
    assert.deepStrictEqual(Array.from(rows, row => row.issue_id).sort(), ['linear-graphics', 'native-video']);
    assert.deepStrictEqual(
      calls.find(call => call.url.includes('/functions/v1/workload-linear')).body.issue_ids,
      ['linear-graphics'],
      'only Linear-authoritative ids cross the workload-linear boundary');
    assert(calls.find(call =>
      call.url.includes('/rest/v1/production_deliverables_browser_v1')).url.includes('native-video'),
    'SyncView-authoritative ids use the native safe deliverables projection');
    mixed.wlAdoptLinearMetadata(rows, issues, 1);
    assert.strictEqual(issues[0].dueDate, '2026-08-14', 'native due date reaches the current metadata shape');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('native-video').authority, 'syncview',
      'native due authority is retained independently from the feeder snapshot');
    assert.deepStrictEqual(
      { ...mixed.wlState.nativeDueTargetByIssueId.get('native-video') },
      {
        id: 'native-deliverable-video',
        clientSlug: 'synthetic-client',
        team: 'video',
        updatedAt: '2026-07-22T12:30:00Z',
      },
      'native deliverable identity and CAS cursor are retained without replacing workload_issues.synced_at');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('linear-graphics').authority, 'linear',
      'Linear-authoritative issues retain the foreign writer route');
    assert.strictEqual(mixed.wlState.workloadByIssueId.get('native-video').label, '3× Workload',
      'exact native Workload label reaches the shared metadata map');
    assert.strictEqual(mixed.wlWorkloadWeight(issues[0]), 3, 'native exact label reaches video capacity math');
    assert.strictEqual(mixed.wlWorkloadWeight(issues[1]), 1, 'Graphics remains 15 unweighted items');
    assert.strictEqual(mixed.wlEditorCapacity('GRA', 'Graphics'), 15, 'Graphics capacity remains exactly 15 items');
    assert.throws(() => mixed.wlNativeDueDate('2026-02-30'), /malformed/,
      'native due dates are exact calendar dates, not sliced arbitrary strings');

    const originalFetch = mixed.fetch;
    mixed.fetch = async (url, options = {}) => {
      if (String(url).includes('/functions/v1/workload-linear')) {
        return { ok: false, status: 503, json: async () => ({ error: 'foreign_unavailable' }) };
      }
      return originalFetch(url, options);
    };
    const nativeSurvivesForeignFailure = [
      backgroundIssue({ id: 'native-video', teamKey: 'VID', teamName: 'Video', dueDate: '2025-01-01' }),
      backgroundIssue({ id: 'linear-graphics', teamKey: 'GRA', teamName: 'Graphics' }),
    ];
    const partialRows = await mixed.wlFetchLinearMetadata(nativeSurvivesForeignFailure);
    assert.deepStrictEqual(Array.from(partialRows, row => row.issue_id), ['native-video'],
      'a foreign partition outage cannot discard a proven native partition');
    assert.deepStrictEqual(Array.from(partialRows.partialFailure.issueIds), ['linear-graphics']);
    mixed.wlAdoptLinearMetadata(partialRows, nativeSurvivesForeignFailure, 2);
    assert.strictEqual(nativeSurvivesForeignFailure[0].dueDate, '2026-08-14');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('native-video').authority, 'syncview',
      'native due remains authoritative and writable without a foreign round-trip');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.has('linear-graphics'), false,
      'the unproven foreign route stays fail-closed');
    assert.strictEqual(mixed.wlState.linearMetadataStatus, 'stale',
      'the surviving partition is published with a visible partial-health state');
    assert.strictEqual(partialRows.partialFailure.partitionFailed, true,
      'a failed READ is marked as such — nothing in it was proven');
    assert.strictEqual(mixed.wlState.linearMetadataWithheldOnly, 0,
      'so the banner keeps the broad wording rather than naming a row count it does not have');

    const unknownTeamCalls = [];
    mixed.fetch = async url => {
      unknownTeamCalls.push(String(url));
      if (String(url).includes('syncview_runtime_flags')) {
        return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'linear' } }] };
      }
      throw new Error('unknown team reached a metadata source');
    };
    await assert.rejects(
      mixed.wlFetchLinearMetadata([backgroundIssue({
        id: 'unknown-team',
        teamKey: 'CON',
        teamName: 'Content',
      })]),
      error => error
        && error.workloadMetadataFailure === true
        && Array.from(error.workloadMetadataIssueIds || []).join(',') === 'unknown-team'
        && /team authority is unavailable/.test(error.message),
      'an unrecognized active team fails closed for the complete active-id set');
    assert.strictEqual(unknownTeamCalls.some(url =>
      url.includes('/rest/v1/production_deliverables_browser_v1')), false,
      'an unrecognized team never reaches native deliverables metadata');
    assert.strictEqual(unknownTeamCalls.some(url => url.includes('/functions/v1/workload-linear')), false,
      'an unrecognized team never reaches foreign Workload metadata');

    /* LINEAR_EXIT_STEP26_NATIVE_WORKLOAD.md "what needs code" item 4. A legacy
     * row the gateway bound to a native deliverable (`legacyBoundNativeId`,
     * carried onto the issue by snapshot ingest -- see
     * test/workload-native-membership.js) reads its due/label metadata from
     * the same native deliverables projection a truly-native row uses,
     * instead of the retained workload-linear route -- the bound
     * deliverable's own linear_issue_uuid is this row's own Linear id, which
     * is exactly what workload_native_snapshot_v1's join proves server-side.
     * Its WRITE authority still tags 'linear', unchanged: the team itself is
     * still Linear-authoritative, and production-write refuses a due write
     * for a Linear-authoritative team regardless of a per-row binding -- only
     * the read moves. */
    const boundCalls = [];
    mixed.fetch = async url => {
      boundCalls.push(String(url));
      if (String(url).includes('syncview_runtime_flags')) {
        return { ok: true, status: 200, json: async () => [{ value: { video: 'linear', graphics: 'linear' } }] };
      }
      if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
        return { ok: true, status: 200, json: async () => [{
          id: 'del-bound-fixture',
          client_slug: 'synthetic-client',
          team: 'video',
          linear_issue_uuid: 'legacy-bound',
          due_date: '2026-09-19',
          updated_at: '2026-09-19T12:00:00Z',
          workload_labels_complete: true,
          workload_labels: [],
        }] };
      }
      if (String(url).includes('/functions/v1/workload-linear')) {
        return { ok: true, status: 200, json: async () => ({
          ok: true, complete: true,
          rows: [{ issue_id: 'legacy-unbound', due_date: '2026-09-18', workload: null }],
        }) };
      }
      throw new Error('unexpected fetch ' + url);
    };
    const boundIssues = [
      backgroundIssue({
        id: 'legacy-bound', workloadSource: 'legacy', legacyBoundNativeId: 'del-bound-fixture',
        teamKey: 'VID', teamName: 'Video',
      }),
      backgroundIssue({
        id: 'legacy-unbound', workloadSource: 'legacy', legacyBoundNativeId: '',
        teamKey: 'VID', teamName: 'Video',
      }),
    ];
    const boundRows = await mixed.wlFetchLinearMetadata(boundIssues);
    assert.deepStrictEqual(Array.from(boundRows, row => row.issue_id).sort(), ['legacy-bound', 'legacy-unbound']);
    assert.strictEqual(
      boundCalls.some(url => url.includes('/rest/v1/production_deliverables_browser_v1') && url.includes('legacy-bound')),
      true, 'the bound legacy row is read from the native deliverables projection');
    assert.strictEqual(
      boundCalls.find(url => url.includes('/functions/v1/workload-linear')) !== undefined
        && !boundCalls.find(url => url.includes('/functions/v1/workload-linear')).includes('legacy-bound'),
      true, 'and the bound row never crosses the workload-linear boundary');
    mixed.wlAdoptLinearMetadata(boundRows, boundIssues, 3);
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('legacy-bound').authority, 'linear',
      'the bound row keeps LINEAR write authority even though its read came from the native projection');
    assert.strictEqual(mixed.wlState.nativeDueTargetByIssueId.has('legacy-bound'), false,
      'so it never gets a native due-write target -- production-write would refuse a Linear-authoritative team regardless of the binding');
    assert.strictEqual(boundIssues[0].dueDate, '2026-09-19', 'the native-sourced due date still reaches the issue');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('legacy-unbound').authority, 'linear',
      'an unbound legacy row is unaffected: still read and routed through workload-linear');

    mixed.fetch = async url => {
      if (String(url).includes('syncview_runtime_flags')) {
        return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
      }
      if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
        return { ok: true, status: 200, json: async () => [{
          id: 'deliverable-native-empty',
          client_slug: 'synthetic-client',
          team: 'video',
          linear_issue_uuid: 'native-empty',
          due_date: null,
          updated_at: '2026-07-22T12:30:00Z',
          workload_labels_complete: true,
          workload_labels: [],
        }] };
      }
      throw new Error('empty native state fell through to Linear');
    };
    const emptyRows = await mixed.wlFetchLinearMetadata([backgroundIssue({ id: 'native-empty' })]);
    assert.strictEqual(emptyRows[0].workload, null, 'an explicit complete empty native label relation remains valid');

    /* OPEN_REPAIRS: a native row has no Linear-born linear_issue_uuid, so it
     * never matched wlFetchNativeMetadata's linear_issue_uuid=in.(...)
     * filter and silently landed in unavailableIssueIds -- its due date
     * blanked and its write route withheld, even though the row exists and
     * is fully provable by its OWN id. wlFetchNativeMetadata now also reads
     * a second, id-keyed branch and merges it with the uuid branch. This
     * mock differentiates the two branches by query string so the test
     * actually exercises the id=in.(...) read, not just the pre-existing
     * linear_issue_uuid one. */
    {
      const idBranchCalls = [];
      mixed.fetch = async (url) => {
        const u = String(url);
        idBranchCalls.push(u);
        if (u.includes('/rest/v1/production_deliverables_browser_v1')) {
          if (u.includes('id=in.')) {
            return { ok: true, status: 200, json: async () => [{
              id: 'native-only-id',
              client_slug: 'synthetic-client',
              team: 'video',
              linear_issue_uuid: '',
              due_date: '2026-09-21',
              updated_at: '2026-09-19T12:00:00Z',
              workload_labels_complete: true,
              workload_labels: [],
            }] };
          }
          if (u.includes('linear_issue_uuid=in.')) {
            // A pure native row can never match this branch -- assert the
            // mock proves that rather than assuming it, by returning empty.
            return { ok: true, status: 200, json: async () => [] };
          }
        }
        throw new Error('unexpected fetch ' + u);
      };
      const nativeOnlyRows = await mixed.wlFetchNativeMetadata(['native-only-id']);
      assert.strictEqual(idBranchCalls.some(u => u.includes('id=in.')), true,
        'the id-keyed branch was actually queried');
      assert.strictEqual(idBranchCalls.some(u => u.includes('linear_issue_uuid=in.')), true,
        'the uuid-keyed branch is still queried too, for Linear-born rows sharing the same chunk');
      assert.strictEqual(nativeOnlyRows.unavailableIssueIds.length, 0,
        'a native-only row with no Linear UUID is no longer reported unavailable');
      assert.strictEqual(nativeOnlyRows.length, 1, 'the native-only row is resolved');
      assert.strictEqual(nativeOnlyRows[0].issue_id, 'native-only-id');
      assert.strictEqual(nativeOnlyRows[0].due_date, '2026-09-21',
        'its due date is proven through the id-keyed branch instead of blanking');
    }
    // A single chunk failing on BOTH branches still throws (nothing proven at
    // all -- the pre-existing "every chunk failed" fail-total path), exactly
    // as a single-branch failure always did.
    {
      mixed.fetch = async (url) => {
        const u = String(url);
        if (u.includes('/rest/v1/production_deliverables_browser_v1')) {
          return { ok: false, status: 503, json: async () => ({ error: 'unavailable' }) };
        }
        throw new Error('unexpected fetch ' + u);
      };
      await assert.rejects(
        mixed.wlFetchNativeMetadata(['still-unprovable']),
        /HTTP 503/,
        'a chunk failing on BOTH the uuid and id branches still throws when nothing at all was proven');
    }
    // But when ONE chunk's both branches fail while another chunk succeeds,
    // the failure degrades to that chunk's ids only -- the existing per-id
    // fail-closed safety property, now covering the id-branch failure too.
    {
      mixed.fetch = async (url) => {
        const u = String(url);
        if (!u.includes('/rest/v1/production_deliverables_browser_v1')) throw new Error('unexpected fetch ' + u);
        if (u.includes('bad-chunk-id')) return { ok: false, status: 503, json: async () => ({ error: 'unavailable' }) };
        if (u.includes('id=in.')) {
          return { ok: true, status: 200, json: async () => [{
            id: 'ok-native-id', client_slug: 'synthetic-client', team: 'video',
            linear_issue_uuid: '', due_date: '2026-09-22', updated_at: '2026-09-19T12:00:00Z',
            workload_labels_complete: true, workload_labels: [],
          }] };
        }
        return { ok: true, status: 200, json: async () => [] };
      };
      const chunkSize = 100;
      const okIds = ['ok-native-id'];
      const badIds = Array.from({ length: chunkSize }, (_, i) => 'bad-chunk-id-' + i);
      // badIds first and exactly 100 long so it fills chunk #1 entirely and
      // okIds lands alone in chunk #2 -- chunking is purely positional
      // (issueIds.slice(i, i+100)), so the two groups must not straddle a
      // chunk boundary or this would test a mixed chunk instead.
      const mixedRows = await mixed.wlFetchNativeMetadata([...badIds, ...okIds]);
      assert.strictEqual(mixedRows.length, 1);
      assert.strictEqual(mixedRows[0].issue_id, 'ok-native-id');
      // Array.from (the outer realm's) rebuilds a same-realm array out of the
      // VM-sandbox array, matching the pattern the rest of this file already
      // uses -- a cross-realm array is structurally equal but never
      // reference-/constructor-equal, which deepStrictEqual treats as unequal.
      assert.deepStrictEqual(Array.from(mixedRows.unavailableIssueIds).sort(), badIds.slice().sort(),
        'only the chunk that failed on both branches is reported unavailable; the other chunk\'s native-only row stays proven');
    }

    mixed.fetch = async url => {
      if (String(url).includes('syncview_runtime_flags')) {
        return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
      }
      if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
        return { ok: true, status: 200, json: async () => [{
          id: 'deliverable-native-incomplete',
          client_slug: 'synthetic-client',
          team: 'video',
          linear_issue_uuid: 'native-incomplete',
          due_date: null,
          updated_at: '2026-07-22T12:30:00Z',
          workload_labels_complete: false,
          workload_labels: [],
        }] };
      }
      throw new Error('incomplete native state fell through to Linear');
    };
    /* An unprovable native row is WITHHELD, not thrown. The safety property is
     * "never apply a weight we cannot prove", and excluding the row satisfies
     * it exactly; discarding the whole read does not add safety, it only
     * blanked every other graphics due date on the page. The withheld id is
     * reported so it stays non-editable and its due date is cleared. */
    const assertWithheld = async (issueId, message) => {
      const withheldRows = await mixed.wlFetchLinearMetadata([backgroundIssue({ id: issueId })]);
      assert.strictEqual(withheldRows.some(row => row.issue_id === issueId), false,
        message + ' — no row, so no weight can be applied');
      assert.deepStrictEqual(
        Array.from((withheldRows.partialFailure || {}).nativeIssueIds || []), [issueId],
        message + ' — reported unavailable rather than silently dropped');
      return withheldRows;
    };
    await assertWithheld('native-incomplete',
      'a paginated native label relation is withheld instead of silently weighting one');

    mixed.fetch = async url => {
      if (String(url).includes('syncview_runtime_flags')) {
        return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
      }
      if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
        return { ok: true, status: 200, json: async () => [{
          id: 'deliverable-native-missing-page-info',
          client_slug: 'synthetic-client',
          team: 'video',
          linear_issue_uuid: 'native-missing-page-info',
          due_date: null,
          updated_at: '2026-07-22T12:30:00Z',
          workload_labels_complete: false,
          workload_labels: [],
        }] };
      }
      throw new Error('unproven native state fell through to Linear');
    };
    await assertWithheld('native-missing-page-info',
      'a nodes-only native label relation cannot claim complete empty state');

    for (const malformedRelation of [
      {
        id: 'native-duplicate-node',
        issue: {
          labelIds: ['duplicate'],
          labels: {
            nodes: [{ id: 'duplicate', name: 'One' }, { id: 'duplicate', name: 'Two' }],
            pageInfo: { hasNextPage: false },
          },
        },
        message: 'duplicate native label nodes fail closed',
      },
      {
        id: 'native-malformed-node',
        issue: {
          labelIds: ['missing-name'],
          labels: {
            nodes: [{ id: 'missing-name', name: '' }],
            pageInfo: { hasNextPage: false },
          },
        },
        message: 'native label nodes require a nonempty id and name',
      },
      {
        id: 'native-duplicate-label-ids',
        issue: {
          labelIds: ['one', 'one'],
          labels: {
            nodes: [{ id: 'one', name: 'One' }],
            pageInfo: { hasNextPage: false },
          },
        },
        message: 'duplicate native labelIds fail closed',
      },
      {
        id: 'native-label-id-mismatch',
        issue: {
          labelIds: ['other'],
          labels: {
            nodes: [{ id: 'one', name: 'One' }],
            pageInfo: { hasNextPage: false },
          },
        },
        message: 'native labelIds must exactly match the relation nodes',
      },
    ]) {
      mixed.fetch = async url => {
        if (String(url).includes('syncview_runtime_flags')) {
          return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
        }
        if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
          return { ok: true, status: 200, json: async () => [{
            id: 'deliverable-' + malformedRelation.id,
            client_slug: 'synthetic-client',
            team: 'video',
            linear_issue_uuid: malformedRelation.id,
            due_date: null,
            updated_at: '2026-07-22T12:30:00Z',
            workload_labels_complete: false,
            workload_labels: [],
          }] };
        }
        throw new Error('invalid native state fell through to Linear');
      };
      await assertWithheld(malformedRelation.id, malformedRelation.message);
    }

    /* F40 — the flip-day scenario, and the reason the per-row rule exists.
     *
     * Nothing reads the native path while both teams are Linear-authoritative,
     * so this whole partition is latent until F1 and then serves every graphics
     * issue at once. Two producers were writing rows it cannot prove:
     * b1-linear-backfill replaced linear_raw from a GraphQL selection with no
     * labels relation (133 of 319 active graphics sub-issues were already
     * incomplete when measured on 2026-08-10), and linear-outbound's create
     * linkage stores a freshly created issue that has no relation yet.
     *
     * Under the old all-or-nothing read, ONE such row threw and the throw took
     * the entire syncview partition with it — every graphics due date blanked,
     * every graphics row non-editable, on flip day, with no error a designer
     * could act on. Coverage until now used single-issue reads, where "throw"
     * and "withhold" are indistinguishable; this is the case that separates
     * them. */
    mixed.fetch = async url => {
      if (String(url).includes('syncview_runtime_flags')) {
        return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
      }
      if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
        return { ok: true, status: 200, json: async () => [
          {
            id: 'deliverable-sound',
            client_slug: 'synthetic-client',
            team: 'video',
            linear_issue_uuid: 'native-sound',
            due_date: '2026-09-09',
            updated_at: '2026-07-22T12:30:00Z',
            workload_labels_complete: true,
            workload_labels: [],
          },
          {
            // What B1 left behind: a real row whose label relation was erased.
            id: 'deliverable-stripped',
            client_slug: 'synthetic-client',
            team: 'video',
            linear_issue_uuid: 'native-stripped',
            due_date: '2026-09-10',
            updated_at: '2026-07-22T12:30:00Z',
            workload_labels_complete: false,
            workload_labels: [],
          },
          // 'native-absent' is deliberately not returned at all: the shape of
          // the 9 active graphics sub-issues that have no deliverables row.
        ] };
      }
      throw new Error('mixed native soundness fell through to Linear');
    };
    const mixedNative = [
      backgroundIssue({ id: 'native-sound', dueDate: '1999-01-01' }),
      backgroundIssue({ id: 'native-stripped', dueDate: '1999-01-01' }),
      backgroundIssue({ id: 'native-absent', dueDate: '1999-01-01' }),
    ];
    const survivingRows = await mixed.wlFetchLinearMetadata(mixedNative);
    assert.deepStrictEqual(Array.from(survivingRows, row => row.issue_id), ['native-sound'],
      'the provable row survives two unprovable siblings');
    assert.deepStrictEqual(
      Array.from(survivingRows.partialFailure.nativeIssueIds).sort(),
      ['native-absent', 'native-stripped'],
      'both an unsound relation and a missing row are reported unavailable');
    mixed.wlAdoptLinearMetadata(survivingRows, mixedNative, 3);
    assert.strictEqual(mixedNative[0].dueDate, '2026-09-09',
      'the provable row keeps its native due date instead of being blanked by a sibling');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('native-sound').authority, 'syncview',
      'the provable row stays editable — this is what one bad row used to destroy');
    for (const [index, id] of [[1, 'native-stripped'], [2, 'native-absent']]) {
      assert.strictEqual(mixedNative[index].dueDate, null,
        id + ' shows no due date it cannot prove');
      assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.has(id), false,
        id + ' has no write route, so it cannot be edited');
      assert.strictEqual(mixed.wlState.workloadByIssueId.has(id), false,
        id + ' contributes no weight — the fail-closed property that still holds');
    }
    assert.strictEqual(mixed.wlState.linearMetadataStatus, 'stale',
      'partial soundness is reported, never presented as a clean read');
    /*
     * ...but reported as what it IS. Measured 2026-08-24: of 2,351 graphics
     * rows exactly one was unprovable — a six-week-old TEST fixture with no
     * Linear issue — and every editor on the page was reading "capacity may be
     * understated; due-date editing is paused". Due editing is decided per row
     * by wlDueWriteRoute and was never paused for any provable row, so the
     * banner was stating something untrue about the whole team on the strength
     * of one dead fixture. The count is what separates the two cases.
     */
    assert.strictEqual(survivingRows.partialFailure.partitionFailed, false,
      'individually unprovable rows are NOT a failed read — every other row was proven');
    assert.strictEqual(mixed.wlState.linearMetadataWithheldOnly, 2,
      'the banner is handed the row count, so it can name it instead of claiming a global pause');
    assert.strictEqual(mixed.wlState.dueAuthorityByIssueId.get('native-sound').authority, 'syncview',
      'and the claim the old banner made is contradicted by the state it was rendered from');

    mixed.fetch = originalFetch;

    const failCalls = [];
    const nativeIssue = backgroundIssue({ id: 'native-only', dueDate: '2026-09-01' });
    const nativeFailure = {
      ...mixed,
      wlState: {
        issueSnapshot: [nativeIssue],
        allActiveSubs: [nativeIssue],
        workloadByIssueId: new Map([['native-only', {
          label: '3\u00d7 Workload',
          weight: 3,
          color: '#EF4444',
        }]]),
        linearMetadataStatus: 'loading',
        linearMetadataError: null,
      },
      fetch: async (url, options = {}) => {
        failCalls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
        if (String(url).includes('syncview_runtime_flags')) {
          return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
        }
        if (String(url).includes('/rest/v1/production_deliverables_browser_v1')) {
          return { ok: false, status: 503, json: async () => ({}) };
        }
        throw new Error('native issue fell through to foreign metadata');
      },
    };
    nativeFailure.globalThis = nativeFailure;
    Object.assign(nativeFailure, require('./helpers/write-log-stand-ins')); vm.createContext(nativeFailure);
    for (const name of [
      'wlProductionAuthorityValue',
      'wlProductionAuthorityFingerprint',
      'wlFetchProductionAuthority',
      'wlFetchForeignLinearMetadata',
      'wlNativeWorkloadLabel',
      'wlNativeDueDate',
      '_prodBrowserProjectionMissing',
      'wlFetchNativeMetadata',
      'wlNativeMetadataRow',
      'wlMetadataFailure',
      'wlMetadataTeamBucket',
      'wlTeamBucket',
      'wlFetchLinearMetadata',
      'wlSanitizeFailedNativeMetadata',
      'wlMarkLinearMetadataFailure',
      'wlWorkloadMeta',
      'wlWorkloadWeight',
    ]) vm.runInContext(extract(name), nativeFailure);
    assert.strictEqual(nativeFailure.wlWorkloadWeight(nativeIssue), 3,
      'fixture begins with a retained foreign 3x weight');
    let nativeMetadataError = null;
    await assert.rejects(async () => {
      try {
        await nativeFailure.wlFetchLinearMetadata([nativeIssue]);
      } catch (error) {
        nativeMetadataError = error;
        throw error;
      }
    }, /Native Workload metadata HTTP 503/);
    assert.strictEqual(nativeFailure.wlMarkLinearMetadataFailure(nativeMetadataError, [nativeIssue]), true,
      'authority-flip native failure sanitizes retained feeder metadata');
    assert.strictEqual(nativeIssue.dueDate, null,
      'foreign workload_issues due date is cleared after the issue becomes SyncView-authoritative');
    assert.strictEqual(nativeFailure.wlState.issueSnapshot[0].dueDate, null,
      'the currently published Workload snapshot cannot retain the foreign due date');
    assert.strictEqual(nativeFailure.wlState.workloadByIssueId.has('native-only'), false,
      'the prior foreign 3x label weight is removed');
    assert.strictEqual(nativeFailure.wlWorkloadWeight(nativeIssue), 1,
      'failed native metadata falls closed to one capacity unit');
    assert.strictEqual(failCalls.some(call => call.url.includes('/functions/v1/workload-linear')), false,
      'native metadata failure never falls back to Linear');

    /* OPEN_REPAIRS item 71 — the flip's blast-radius regression.
     *
     * The scenario above (every chunk fails, nothing proven) MUST keep
     * rejecting: that is a failed read, and its assertions pin it. This one is
     * the case the flip created: post-F1 the native partition IS the whole
     * board, the read is chunked at 100 ids, and one bad chunk out of two used
     * to throw the lot -- 100 healthy rows losing their due dates and their
     * editing because of a response they were not part of. Now the failed
     * chunk degrades to per-id unavailability (the same lane an unprovable row
     * already travels) and every proven sibling survives.
     *
     * The fixture is deliberately 101 ids: 100 provable ids fill chunk one,
     * and the single marker id is the entirety of chunk two, whose read 503s.
     */
    {
      const provableIssues = Array.from({ length: 100 }, (unused, index) =>
        backgroundIssue({ id: 'chunk-ok-' + index, identifier: 'VID-' + (2000 + index), dueDate: '2026-09-15' }));
      const markerIssue = backgroundIssue({ id: 'chunk-fail-marker', identifier: 'VID-2999', dueDate: '2026-09-16' });
      const allIssues = [...provableIssues, markerIssue];
      const partialChunk = {
        ...mixed,
        wlState: {
          issueSnapshot: allIssues,
          allActiveSubs: allIssues,
          workloadByIssueId: new Map(),
          linearMetadataStatus: 'loading',
          linearMetadataError: null,
        },
        fetch: async (url) => {
          const text = String(url);
          if (text.includes('syncview_runtime_flags')) {
            return { ok: true, status: 200, json: async () => [{ value: { video: 'syncview', graphics: 'syncview' } }] };
          }
          if (text.includes('/rest/v1/production_deliverables_browser_v1')) {
            // chunk two carries only the marker id; its read fails
            if (text.includes(encodeURIComponent('"chunk-fail-marker"'))) {
              return { ok: false, status: 503, json: async () => ({}) };
            }
            return {
              ok: true, status: 200,
              json: async () => provableIssues.map(issue => ({
                id: 'del-' + issue.id,
                client_slug: 'sidneylaruel',
                team: 'video',
                linear_issue_uuid: issue.id,
                due_date: '2026-09-15',
                updated_at: '2026-08-30T12:00:00.000Z',
                workload_labels_complete: true,
                workload_labels: [],
              })),
            };
          }
          throw new Error('unexpected fetch in partial-chunk scenario: ' + text);
        },
      };
      partialChunk.globalThis = partialChunk;
      Object.assign(partialChunk, require('./helpers/write-log-stand-ins')); vm.createContext(partialChunk);
      for (const name of [
        'wlProductionAuthorityValue',
        'wlProductionAuthorityFingerprint',
        'wlFetchProductionAuthority',
        'wlFetchForeignLinearMetadata',
        'wlNativeWorkloadLabel',
        'wlNativeDueDate',
        '_prodBrowserProjectionMissing',
        'wlFetchNativeMetadata',
        'wlNativeMetadataRow',
        'wlMetadataFailure',
        'wlMetadataTeamBucket',
        'wlTeamBucket',
        'wlFetchLinearMetadata',
      ]) vm.runInContext(extract(name), partialChunk);

      const survivors = await partialChunk.wlFetchLinearMetadata(allIssues);
      assert.strictEqual(survivors.length, 100,
        'item 71: one failed chunk out of two no longer discards the 100 proven siblings');
      assert.strictEqual(survivors.every(row => row.due_authority === 'syncview' && row.due_date === '2026-09-15'), true,
        'item 71: every surviving sibling keeps its proven due date and native route');
      assert.ok(survivors.partialFailure,
        'item 71: the degradation is reported, never presented as a clean read');
      // spread: the value crosses out of the vm realm, and deepStrictEqual
      // compares prototypes across realms
      assert.deepStrictEqual([...survivors.partialFailure.nativeIssueIds], ['chunk-fail-marker'],
        'item 71: exactly the failed chunk\'s ids are unavailable -- no more, no fewer');
      assert.strictEqual(survivors.partialFailure.partitionFailed, false,
        'item 71: a degraded chunk is not a failed partition -- the read happened and 100 rows prove it');
    }
  }

  const happy = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 1,
    mirror_pending: false,
  } });
  assert.strictEqual(happy.context.wlDisplayDate(happy.issue), '2026-08-07', 'automatic placement starts one working day before due');
  assert.strictEqual(await happy.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), true);
  assert.strictEqual(happy.optimisticAtRequest, '2026-08-12', 'new deadline is optimistic before the request');
  assert.strictEqual(happy.optimisticPlacementAtRequest, '2026-08-11', 'automatic placement follows the optimistic deadline');
  assert.strictEqual(happy.issue.dueDate, '2026-08-12');
  assert.strictEqual(happy.context.wlDisplayDate(happy.issue), '2026-08-11', 'automatic placement follows the confirmed deadline');
  assert.deepStrictEqual(happy.notifies, []);
  assert.strictEqual(happy.lastRequest.url, 'https://example.invalid/functions/v1/workload-linear');
  assert.deepStrictEqual(happy.lastRequest.body, {
    action: 'set_due_date',
    issue_id: 'synthetic-issue-1',
    client: 'Synthetic Client',
    due_date: '2026-08-12',
  }, 'Linear-authoritative due writes retain the isolated workload-linear contract');

  // A SyncView-authoritative issue uses the guarded native gateway with its
  // deliverable cursor. The workload mirror cursor remains an independent
  // feeder watermark, and a later Production receipt converges locally.
  const native = harness({ body: {
    ok: true,
    native_committed: true,
    authority: 'syncview',
    mirror_pending: true,
    row: {
      id: 'native-deliverable-1',
      client_slug: 'synthetic-client',
      team: 'video',
      due_date: '2027-01-05',
      updated_at: '2026-07-22T12:00:00Z',
    },
  } }, 'admin', null, 'syncview');
  native.issue.syncedAt = '2026-07-22T10:00:00Z';
  assert.strictEqual(await native.context.wlSetDueDate('synthetic-issue-1', '2027-01-05'), true);
  assert.strictEqual(native.lastRequest.url, 'https://example.invalid/functions/v1/production-write');
  assert.strictEqual(native.lastRequest.body.operation, 'due');
  assert.strictEqual(native.lastRequest.body.surface, 'workload');
  assert.strictEqual(native.lastRequest.body.entity, 'deliverable');
  assert.strictEqual(native.lastRequest.body.id, 'native-deliverable-1');
  assert.strictEqual(native.lastRequest.body.expected_updated_at, '2026-07-22T11:00:00Z');
  assert.strictEqual(native.lastRequest.body.due_date, '2027-01-05');
  assert.strictEqual(native.context.wlState.nativeDueTargetByIssueId.get('synthetic-issue-1').updatedAt,
    '2026-07-22T12:00:00Z', 'native success advances only the deliverable CAS cursor');
  assert.strictEqual(native.issue.syncedAt, '2026-07-22T10:00:00Z',
    'native success does not forge the workload_issues feeder watermark');
  assert.strictEqual(native.gatewayRows.length, 1,
    'native success is offered to the in-memory Production projection without a bridge round-trip');
  const nativeReceiptSet = native.dueReceiptSignals.find(entry => entry.operation === 'set');
  assert(nativeReceiptSet, 'an exact native gateway receipt emits one sibling-tab invalidation signal');
  assert(native.dueReceiptSignals.some(entry => entry.operation === 'remove'
    && entry.key === nativeReceiptSet.key),
  'the receipt signal is removed immediately instead of becoming browser-owned due truth');
  const nativeReceipt = JSON.parse(nativeReceiptSet.value);
  assert.deepStrictEqual(nativeReceipt.row, {
    id: 'native-deliverable-1',
    client_slug: 'synthetic-client',
    team: 'video',
    due_date: '2027-01-05',
    updated_at: '2026-07-22T12:00:00Z',
  }, 'the cross-tab signal is tied to the exact acknowledged native row');

  const statusBump = harness({ body: {
    ok: true,
    native_committed: true,
    authority: 'syncview',
    row: {
      id: 'native-deliverable-1',
      client_slug: 'synthetic-client',
      team: 'video',
      status: 'in_progress',
      due_date: '2026-08-11',
      updated_at: '2026-07-22T12:30:00Z',
    },
  } }, 'admin', null, 'syncview');
  statusBump.context._prodState = { writes: new Map() };
  statusBump.context._prodCanWrite = () => true;
  statusBump.context._prodRender = () => {};
  statusBump.context._prodWriteRequestId = () => 'prod:status:synthetic-bump';
  vm.runInContext(through('const _prodRowTurns = new Map();', '_prodGatewayWrite'), statusBump.context);
  await statusBump.context._prodGatewayWrite({
    id: 'native-deliverable-1',
    dueRaw: '2026-08-10',
    updatedRaw: '2026-07-22T12:00:00Z',
    sourceStatus: 'todo',
  }, 'status', { status: 'in_progress' }, 'prod:status:synthetic-bump');
  const statusReceiptSet = statusBump.dueReceiptSignals.find(entry => entry.operation === 'set');
  assert(statusReceiptSet, 'a status write that commits an overdue due bump emits a sibling Workload invalidation');
  assert.deepStrictEqual(JSON.parse(statusReceiptSet.value).row, {
    id: 'native-deliverable-1',
    client_slug: 'synthetic-client',
    team: 'video',
    due_date: '2026-08-11',
    updated_at: '2026-07-22T12:30:00Z',
  }, 'status-driven convergence publishes the exact committed due value and CAS cursor');

  const sibling = harness({ body: {} }, 'admin', null, 'syncview');
  assert.strictEqual(await sibling.context._wlOnNativeDueReceiptStorage({
    key: nativeReceiptSet.key,
    newValue: nativeReceiptSet.value,
    storageArea: sibling.context.localStorage,
  }), true);
  assert.strictEqual(sibling.sensitiveRefreshes, 1,
    'a sibling Workload tab bypasses the unchanged feeder watermark and refetches native metadata');
  assert.strictEqual(sibling.context._wlPendingNativeDueReceiptByTarget.size, 1,
    'the exact receipt remains pending until native metadata exposes its due value and CAS cursor');
  sibling.context.wlState.nativeDueTargetByIssueId.get('synthetic-issue-1').updatedAt =
    nativeReceipt.row.updated_at;
  sibling.issue.dueDate = nativeReceipt.row.due_date;
  assert.strictEqual(await sibling.context._wlOnNativeDueReceiptStorage({
    key: nativeReceiptSet.key,
    newValue: nativeReceiptSet.value,
    storageArea: sibling.context.localStorage,
  }), false);
  assert.strictEqual(sibling.sensitiveRefreshes, 1,
    'a sibling that already consumed the exact native cursor does not refetch again');
  assert.strictEqual(sibling.context._wlPendingNativeDueReceiptByTarget.size, 0,
    'an exact due/cursor observation consumes the pending invalidation');

  const linearSibling = harness({ body: {} });
  assert.strictEqual(await linearSibling.context._wlOnNativeDueReceiptStorage({
    key: nativeReceiptSet.key,
    newValue: nativeReceiptSet.value,
    storageArea: linearSibling.context.localStorage,
  }), false);
  assert.strictEqual(linearSibling.sensitiveRefreshes, 0,
    'a receipt for an unbound native target cannot invalidate a Linear-authoritative route');

  const coldSibling = harness({ body: {} }, 'admin', null, 'syncview');
  coldSibling.context.wlState.nativeDueTargetByIssueId.clear();
  coldSibling.context.wlState.dueAuthorityByIssueId.clear();
  coldSibling.context.wlState.linearMetadataStatus = 'loading';
  assert.strictEqual(await coldSibling.context._wlOnNativeDueReceiptStorage({
    key: nativeReceiptSet.key,
    newValue: nativeReceiptSet.value,
    storageArea: coldSibling.context.localStorage,
  }), false);
  assert.strictEqual(coldSibling.context._wlPendingNativeDueReceiptByTarget.size, 1,
    'cold metadata hydration retains a structurally valid receipt before its exact native target exists');
  assert.strictEqual(coldSibling.sensitiveRefreshes, 0,
    'the receipt does not race an in-progress metadata hydration');
  coldSibling.context.wlState.dueAuthorityByIssueId.set('synthetic-issue-1', {
    authority: 'syncview',
    team: 'video',
    fingerprint: 'video:syncview|graphics:linear',
  });
  coldSibling.context.wlState.nativeDueTargetByIssueId.set('synthetic-issue-1', {
    id: nativeReceipt.row.id,
    clientSlug: nativeReceipt.row.client_slug,
    team: nativeReceipt.row.team,
    updatedAt: nativeReceipt.row.updated_at,
  });
  coldSibling.issue.dueDate = nativeReceipt.row.due_date;
  coldSibling.context.wlState.linearMetadataStatus = 'ready';
  assert.strictEqual(await coldSibling.context.wlRetryPendingNativeDueReceipts(), false);
  assert.strictEqual(coldSibling.context._wlPendingNativeDueReceiptByTarget.size, 0,
    'successful hydration consumes the pending receipt only after its exact due value and cursor appear');

  const partialSibling = harness({ body: {} }, 'admin', null, 'syncview');
  partialSibling.context.wlState.dueAuthorityByIssueId.clear();
  partialSibling.context.wlState.linearMetadataStatus = 'stale';
  assert.strictEqual(await partialSibling.context._wlOnNativeDueReceiptStorage({
    key: nativeReceiptSet.key,
    newValue: nativeReceiptSet.value,
    storageArea: partialSibling.context.localStorage,
  }), true);
  assert.strictEqual(partialSibling.context._wlPendingNativeDueReceiptByTarget.size, 1,
    'a partially hydrated native target cannot discard its receipt while authority metadata is absent');
  partialSibling.context.wlState.dueAuthorityByIssueId.set('synthetic-issue-1', {
    authority: 'syncview',
    team: 'video',
    fingerprint: 'video:syncview|graphics:linear',
  });
  partialSibling.context.wlState.nativeDueTargetByIssueId.get('synthetic-issue-1').updatedAt =
    nativeReceipt.row.updated_at;
  partialSibling.issue.dueDate = nativeReceipt.row.due_date;
  partialSibling.context.wlState.linearMetadataStatus = 'ready';
  assert.strictEqual(await partialSibling.context.wlRetryPendingNativeDueReceipts(), false);
  assert.strictEqual(partialSibling.context._wlPendingNativeDueReceiptByTarget.size, 0);

  const savingSibling = harness({ body: {} }, 'admin', null, 'syncview');
  savingSibling.context._wlPlanWriteInFlight.set('synthetic-plan-save', {});
  assert.strictEqual(await savingSibling.context._wlOnNativeDueReceiptStorage({
    key: nativeReceiptSet.key,
    newValue: nativeReceiptSet.value,
    storageArea: savingSibling.context.localStorage,
  }), false);
  assert.strictEqual(savingSibling.context._wlPendingNativeDueReceiptByTarget.size, 1,
    'an in-flight plan save retains the native invalidation instead of racing its optimistic state');
  assert.strictEqual(savingSibling.sensitiveRefreshes, 0);
  savingSibling.context._wlPlanWriteInFlight.delete('synthetic-plan-save');
  assert.strictEqual(savingSibling.context.wlScheduleNativeDueReceiptRetry(), true);
  const saveRetry = savingSibling.context._wlNativeDueReceiptRetryPromise;
  assert.ok(saveRetry, 'settling a write schedules the retained sensitive retry');
  await saveRetry;
  assert.strictEqual(savingSibling.sensitiveRefreshes, 1,
    'the retained invalidation re-enters the guarded sensitive lane after the save settles');
  assert.strictEqual(savingSibling.context._wlPendingNativeDueReceiptByTarget.size, 1,
    'a successful request alone cannot consume the receipt without its exact metadata state');
  savingSibling.context.wlState.nativeDueTargetByIssueId.get('synthetic-issue-1').updatedAt =
    nativeReceipt.row.updated_at;
  savingSibling.issue.dueDate = nativeReceipt.row.due_date;
  assert.strictEqual(await savingSibling.context.wlRetryPendingNativeDueReceipts(), false);
  assert.strictEqual(savingSibling.context._wlPendingNativeDueReceiptByTarget.size, 0);

  const nativeMetadataRow = (dueDate, updatedAt) => ({
    issue_id: 'issue-a',
    due_date: dueDate,
    due_authority: 'syncview',
    due_authority_team: 'video',
    due_authority_fingerprint: 'video:syncview|graphics:linear',
    workload: null,
    native_target: {
      id: 'native-deliverable-a',
      client_slug: 'synthetic-client',
      team: 'video',
      updated_at: updatedAt,
    },
  });
  const backgroundReceipt = JSON.stringify({
    schema: 'syncview.workload.native-due-receipt.v1',
    native_committed: true,
    authority: 'syncview',
    nonce: 'synthetic-background-receipt',
    row: {
      id: 'native-deliverable-a',
      client_slug: 'synthetic-client',
      team: 'video',
      due_date: '2027-02-02',
      updated_at: '2026-07-22T13:00:00Z',
    },
  });

  {
    const firstPlans = deferred();
    const racedRefresh = backgroundHarness({
      initialMetadata: [],
      fetchPlans: call => (call === 1
        ? firstPlans.promise
        : Promise.resolve({ rows: [{ issue_id: 'issue-a', plan_date: '2026-08-07' }], readGeneration: 0 })),
      fetchMetadata: call => [call === 1
        ? nativeMetadataRow('2026-08-10', '2026-07-22T11:00:00Z')
        : nativeMetadataRow('2027-02-02', '2026-07-22T13:00:00Z')],
    });
    racedRefresh.context.wlState.dueAuthorityByIssueId.set('issue-a', {
      authority: 'syncview',
      team: 'video',
      fingerprint: 'video:syncview|graphics:linear',
    });
    racedRefresh.context.wlState.nativeDueTargetByIssueId.set('issue-a', {
      id: 'native-deliverable-a',
      clientSlug: 'synthetic-client',
      team: 'video',
      updatedAt: '2026-07-22T11:00:00Z',
    });
    const olderRefresh = racedRefresh.context.wlRefetchSilent({ sensitiveOnly: true });
    assert.strictEqual(racedRefresh.counters.metadata, 1, 'the older metadata read is already in flight');
    assert.strictEqual(await racedRefresh.context._wlOnNativeDueReceiptStorage({
      key: 'syncview_workload_native_due_receipt_v1',
      newValue: backgroundReceipt,
      storageArea: racedRefresh.context.localStorage,
    }), false);
    assert.strictEqual(racedRefresh.context._wlPendingNativeDueReceiptByTarget.size, 1,
      'a receipt arriving behind an older refresh stays pending');
    firstPlans.resolve({
      rows: [{ issue_id: 'issue-a', plan_date: '2026-08-07' }],
      readGeneration: 0,
    });
    assert.strictEqual(await olderRefresh, true);
    for (let turn = 0; turn < 10 && racedRefresh.counters.metadata < 2; turn++) await Promise.resolve();
    const postFlightRetry = racedRefresh.context._wlNativeDueReceiptRetryPromise;
    if (postFlightRetry) await postFlightRetry;
    assert.strictEqual(racedRefresh.counters.metadata, 2,
      'settling the older refresh launches one post-receipt sensitive read');
    assert.strictEqual(racedRefresh.context.wlState.issueSnapshot[0].dueDate, '2027-02-02');
    assert.strictEqual(racedRefresh.context.wlState.nativeDueTargetByIssueId.get('issue-a').updatedAt,
      '2026-07-22T13:00:00Z');
    assert.strictEqual(racedRefresh.context._wlPendingNativeDueReceiptByTarget.size, 0,
      'the post-flight read consumes the exact due/cursor invalidation');
  }

  {
    const failedPlanRead = backgroundHarness({
      initialMetadata: [],
      retryDelays: [0],
      fetchPlans: call => {
        if (call === 1) throw new Error('synthetic plan reader unavailable');
        return { rows: [{ issue_id: 'issue-a', plan_date: '2026-08-07' }], readGeneration: 0 };
      },
      fetchMetadata: () => [nativeMetadataRow('2027-02-02', '2026-07-22T13:00:00Z')],
    });
    failedPlanRead.context.wlState.dueAuthorityByIssueId.set('issue-a', {
      authority: 'syncview',
      team: 'video',
      fingerprint: 'video:syncview|graphics:linear',
    });
    failedPlanRead.context.wlState.nativeDueTargetByIssueId.set('issue-a', {
      id: 'native-deliverable-a',
      clientSlug: 'synthetic-client',
      team: 'video',
      updatedAt: '2026-07-22T11:00:00Z',
    });
    assert.strictEqual(await failedPlanRead.context._wlOnNativeDueReceiptStorage({
      key: 'syncview_workload_native_due_receipt_v1',
      newValue: backgroundReceipt,
      storageArea: failedPlanRead.context.localStorage,
    }), false);
    assert.strictEqual(failedPlanRead.context._wlPendingNativeDueReceiptByTarget.size, 1,
      'an unrelated plan-reader failure cannot consume the native due invalidation');
    assert.strictEqual(failedPlanRead.context.wlState.issueSnapshot[0].dueDate, '2026-08-10');
    for (let turn = 0; turn < 20
      && failedPlanRead.context.wlState.issueSnapshot[0].dueDate !== '2027-02-02'; turn++) {
      await new Promise(resolve => setTimeout(resolve, 0));
      const retry = failedPlanRead.context._wlNativeDueReceiptRetryPromise;
      if (retry) await retry;
    }
    assert.strictEqual(failedPlanRead.counters.plans, 2,
      'a retained receipt schedules one bounded sensitive retry after the transient reader failure');
    assert.strictEqual(failedPlanRead.context.wlState.issueSnapshot[0].dueDate, '2027-02-02');
    assert.strictEqual(failedPlanRead.context._wlPendingNativeDueReceiptByTarget.size, 0,
      'the scheduled successful sensitive read consumes the retained invalidation');
    assert.strictEqual(failedPlanRead.context._wlNativeDueReceiptRetryTimer, null,
      'successful convergence clears the bounded retry timer');
  }

  native.context._prodState = {
    deliverables: [{
      id: 'native-deliverable-1',
      due_date: '2027-01-05',
      updated_at: '2026-07-22T12:00:00Z',
    }],
    events: new Map(),
    adapter: {},
  };
  Object.assign(native.context, { _prodListsFollow() {}, _prodKeepWatermark() {}, _prodReceiptKeep() {} });
  ['_prodStampNewer', '_prodAdoptRow', '_prodApplyGatewayRow'].forEach(name => vm.runInContext(extract(name), native.context));
  native.context._prodApplyGatewayRow({
    id: 'native-deliverable-1',
    client_slug: 'synthetic-client',
    team: 'video',
    due_date: '2027-02-14',
    updated_at: '2026-07-22T13:00:00Z',
  });
  assert.strictEqual(native.issue.dueDate, '2027-02-14',
    'a Production gateway receipt converges the current Workload issue locally');
  assert.strictEqual(native.context._prodState.deliverables[0].due_date, '2027-02-14',
    'the same receipt converges the Production projection');
  assert.strictEqual(native.context.wlState.nativeDueTargetByIssueId.get('synthetic-issue-1').updatedAt,
    '2026-07-22T13:00:00Z', 'cross-tab convergence advances the independent native CAS cursor');

  const nativeConflict = harness({
    httpOk: false,
    status: 409,
    body: {
      ok: false,
      error: 'write_conflict',
      row: {
        id: 'native-deliverable-1',
        client_slug: 'synthetic-client',
        team: 'video',
        due_date: '2027-03-01',
        updated_at: '2026-07-22T14:00:00Z',
      },
    },
  }, 'admin', null, 'syncview');
  assert.strictEqual(await nativeConflict.context.wlSetDueDate('synthetic-issue-1', '2027-01-05'), false);
  assert.strictEqual(nativeConflict.issue.dueDate, '2027-03-01',
    'native CAS conflict adopts the current authoritative row instead of restoring stale feeder data');
  assert.match(nativeConflict.notifies[0][0], /changed elsewhere/i);

  const staleLinearRoute = harness({
    httpOk: false,
    status: 409,
    body: {
      ok: false,
      error: 'team_is_syncview_authoritative',
    },
  });
  assert.strictEqual(await staleLinearRoute.context.wlSetDueDate('synthetic-issue-1', '2027-01-05'), false);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.strictEqual(staleLinearRoute.issue.dueDate, '2026-08-10',
    'a server-proven authority flip restores the previous due date');
  assert.strictEqual(staleLinearRoute.context.wlState.linearMetadataStatus, 'stale',
    'a stale pre-flip browser route is invalidated before another edit');
  assert.strictEqual(staleLinearRoute.context.wlState.dueAuthorityByIssueId.has('synthetic-issue-1'), false,
    'the rejected Linear route is removed until exact metadata is re-read');
  assert.strictEqual(staleLinearRoute.sensitiveRefreshes, 1,
    'the browser immediately refreshes exact authority metadata after a stale-route rejection');
  assert.match(staleLinearRoute.notifies[0][0], /authority changed/i);

  const staleNativeRoute = harness({
    httpOk: false,
    status: 409,
    body: {
      ok: false,
      error: 'team_is_linear_authoritative',
    },
  }, 'admin', null, 'syncview');
  assert.strictEqual(await staleNativeRoute.context.wlSetDueDate('synthetic-issue-1', '2027-01-05'), false);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.strictEqual(staleNativeRoute.issue.dueDate, '2026-08-10',
    'a rejected cached native route restores the previous due date');
  assert.strictEqual(staleNativeRoute.context.wlState.linearMetadataStatus, 'stale');
  assert.strictEqual(staleNativeRoute.context.wlState.dueAuthorityByIssueId.has('synthetic-issue-1'), false);
  assert.strictEqual(staleNativeRoute.context.wlState.nativeDueTargetByIssueId.has('synthetic-issue-1'), false,
    'the reciprocal authority rejection clears both the stale stance and native CAS target');
  assert.strictEqual(staleNativeRoute.sensitiveRefreshes, 1,
    'a native-to-Linear flip re-reads the guarded sensitive authority route');
  assert.strictEqual(await staleNativeRoute.context.wlSetDueDate('synthetic-issue-1', '2027-01-06'), false);
  assert.strictEqual(staleNativeRoute.fetches, 1,
    'a second due attempt fails closed without reusing the rejected native gateway route');
  assert.match(staleNativeRoute.notifies[0][0], /authority changed/i);

  const overlappedNativeRoute = harness({
    httpOk: false,
    status: 409,
    body: {
      ok: false,
      error: 'team_is_linear_authoritative',
    },
  }, 'admin', null, 'syncview');
  const incumbentAuthorityRefresh = deferred();
  overlappedNativeRoute.context._wlBackgroundRefreshPromise = incumbentAuthorityRefresh.promise;
  assert.strictEqual(await overlappedNativeRoute.context.wlSetDueDate('synthetic-issue-1', '2027-01-05'), false);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.strictEqual(overlappedNativeRoute.sensitiveRefreshes, 0,
    'an authority rejection never reuses an older invalidated background read');
  incumbentAuthorityRefresh.resolve(false);
  await incumbentAuthorityRefresh.promise;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.strictEqual(overlappedNativeRoute.sensitiveRefreshes, 1,
    'fresh sensitive authority metadata is requested after the incumbent read settles');

  const pinned = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 1,
    mirror_pending: false,
  } }, 'admin', '2026-08-05');
  assert.strictEqual(pinned.context.wlDisplayDate(pinned.issue), '2026-08-05', 'manual placement starts on the saved pin');
  assert.strictEqual(await pinned.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), true);
  assert.strictEqual(pinned.optimisticPlacementAtRequest, '2026-08-05', 'manual placement stays pinned during the optimistic deadline update');
  assert.strictEqual(pinned.context.wlDisplayDate(pinned.issue), '2026-08-05', 'manual placement stays pinned after the confirmed deadline update');
  assert.strictEqual(pinned.context.wlState.planByIssueId.get('synthetic-issue-1'), '2026-08-05', 'the due writer never changes the saved plan date');

  const mismatch = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'different-issue',
    due_date: '2026-08-12',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 1,
    mirror_pending: false,
  } });
  assert.strictEqual(await mismatch.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(mismatch.issue.dueDate, '2026-08-10', 'mismatched issue acknowledgement reverts');
  assert.match(mismatch.notifies[0][0], /Couldn't update/);

  const missingReceipt = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 1,
    mirror_pending: false,
  } });
  assert.strictEqual(await missingReceipt.context.wlSetDueDate('synthetic-issue-1', null), false);
  assert.strictEqual(missingReceipt.issue.dueDate, '2026-08-10', 'missing null due-date receipt reverts');

  const trailingDate = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12garbage',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 1,
    mirror_pending: false,
  } });
  assert.strictEqual(await trailingDate.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(trailingDate.issue.dueDate, '2026-08-10', 'non-exact returned date reverts');

  const inconsistentMirror = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 0,
    mirror_pending: false,
  } });
  assert.strictEqual(await inconsistentMirror.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(inconsistentMirror.issue.dueDate, '2026-08-10', 'inconsistent mirror receipt reverts');

  const missingUpdatedAt = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12',
    mirror_updated: 1,
    mirror_pending: false,
  } });
  assert.strictEqual(await missingUpdatedAt.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(missingUpdatedAt.issue.dueDate, '2026-08-10', 'missing update timestamp reverts');

  const malformedUpdatedAt = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12',
    updated_at: 'not-a-date',
    mirror_updated: 1,
    mirror_pending: false,
  } });
  assert.strictEqual(await malformedUpdatedAt.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(malformedUpdatedAt.issue.dueDate, '2026-08-10', 'malformed update timestamp reverts');

  const rejected = harness({ httpOk: false, status: 409, body: { ok: false, error: 'issue_not_writable' } });
  assert.strictEqual(await rejected.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(rejected.issue.dueDate, '2026-08-10', 'pre-write rejection reverts');
  assert.strictEqual(rejected.optimisticPlacementAtRequest, '2026-08-11', 'failed automatic write still previews the derived new day');
  assert.strictEqual(rejected.context.wlDisplayDate(rejected.issue), '2026-08-07', 'failed automatic write restores the previous derived day');
  assert.match(rejected.notifies[0][1], /previous due date was restored/i);

  const shortMirror = harness({ body: {
    ok: true,
    linear_committed: true,
    issue_id: 'synthetic-issue-1',
    due_date: '2026-08-12',
    updated_at: '2026-07-22T12:00:00Z',
    mirror_updated: 0,
    mirror_pending: true,
  } });
  assert.strictEqual(await shortMirror.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), true);
  assert.strictEqual(shortMirror.issue.dueDate, '2026-08-12', 'confirmed Linear commit survives a short mirror update');
  assert.match(shortMirror.notifies[0][1], /Workload is catching up/);

  const network = harness(new Error('offline'));
  assert.strictEqual(await network.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(network.issue.dueDate, '2026-08-10', 'network failure restores the prior deadline');

  const creative = harness({ body: {} }, 'creative');
  assert.strictEqual(await creative.context.wlSetDueDate('synthetic-issue-1', '2026-08-12'), false);
  assert.strictEqual(creative.fetches, 0, 'Creative cannot send a due-date write');
  assert.strictEqual(creative.issue.dueDate, '2026-08-10');
  assert.match(creative.notifies[0][0], /unavailable/);

  // A warm internal route switch paints synchronously from memory. It neither
  // re-enters the foreground loader nor calls the n8n-backed issue helper.
  {
    const paints = [], diagnosticWarnings = [];
    let cacheReads = 0, foregroundLoads = 0, watermarkChecks = 0;
    const warmContext = {
      wlState: {
        year: null,
        month: null,
        weekStart: null,
        viewMode: 'week',
        showDeadlines: false,
        clientOptions: [],
        issueSnapshot: [backgroundIssue()],
        fetchedAt: 1,
        loading: true,
        refreshing: true,
        planStatus: 'ready',
        linearMetadataStatus: 'ready',
      },
      WL_CLIENT_NAMES: ['Synthetic Client'],
      WL_VIEW_PREF_KEY: 'workload-view',
      localStorage: { getItem: () => null },
      wlWorkloadTodayISO: () => '2026-07-22',
      wlParseISO: () => new Date(2026, 6, 22),
      wlWeekMondayISO: () => '2026-07-20',
      wlDefaultWeekStartISO: () => '2026-07-20',
      wlReadCache: () => { cacheReads++; return null; },
      wlApplyData: () => {},
      renderWorkloadAll: () => paints.push({
        loading: warmContext.wlState.loading,
        refreshing: warmContext.wlState.refreshing,
        planStatus: warmContext.wlState.planStatus,
      }),
      wlWireToolbar: () => {},
      wlWireClientSearch: () => {},
      _wlV2EnsureSubscribed: () => {},
      _wlV2EnsureWatermarkPoll: () => {},
      _wlNativeDiffEnabled: () => false,
      wlStaffMayView: () => true,
wlTestClientsMode: () => false,
wlIsTestClientIssue: () => false,
wlLoadTestClients: () => null,
wlLoadActiveMembers: () => null,
      wlStaffSignedOut: () => false,
      wlScheduleNativeDueReceiptRetry: () => false,
      _wlV2CheckWatermark: () => { watermarkChecks++; },
      wlLoadSnapshot: () => { foregroundLoads++; throw new Error('warm entry loaded'); },
      Array, Date, URLSearchParams, location: { search: '' },
      console: { ...console, warn: (...args) => diagnosticWarnings.push(args) },
    };
    warmContext.globalThis = warmContext;
    Object.assign(warmContext, require('./helpers/write-log-stand-ins')); vm.createContext(warmContext);
    vm.runInContext(extract('_wlNativeDiffEnabled'), warmContext);
    warmContext.svRoute = { search: () => warmContext.location.search, hash: () => '' };
    warmContext.location.search = '?wlnative=1';
    assert.strictEqual(warmContext._wlNativeDiffEnabled(), true, 'actual diagnostic flag helper is present');
    warmContext.location.search = '';
    assert.strictEqual(warmContext._wlNativeDiffEnabled(), false, 'warm fixture leaves the optional diagnostic inactive');
    vm.runInContext(extract('initWorkloadView'), warmContext);
    const pending = warmContext.initWorkloadView();
    assert.strictEqual(paints.length, 1, 'warm Workload paints synchronously before yielding');
    assert.deepStrictEqual(paints[0], { loading: false, refreshing: false, planStatus: 'ready' });
    await pending;
    assert.deepStrictEqual(diagnosticWarnings, [], 'missing helpers cannot masquerade as a successful warm mount');
    assert.strictEqual(cacheReads, 0, 'warm entry does not consult the persisted issue cache');
    assert.strictEqual(foregroundLoads, 0, 'warm entry does not block first paint on a foreground load');
    assert.strictEqual(watermarkChecks, 1, 'warm entry schedules the background native refresh gate');
  }

  // Sign-out deliberately purges role-sensitive maps while retaining the
  // already-painted issue calendar. A later verified sign-in rehydrates only
  // one complete native snapshot; it never reads the mirror or n8n loader.
  {
    const signedBackIn = backgroundHarness({
      staffIdentity: null,
      initialPlans: [],
      initialMetadata: [],
      planRows: [{ issue_id: 'issue-a', plan_date: '2026-08-06' }],
      metadataRows: [{
        issue_id: 'issue-a',
        due_date: '2026-08-10',
        workload: { label: '2× Workload', weight: 2, color: '#ff0000' },
      }],
      latestWatermark: '2026-07-22T12:00:00.000Z',
    });
    signedBackIn.context.wlState.planStatus = 'unknown';
    signedBackIn.context.wlState.planHasSnapshot = false;
    signedBackIn.context.wlState.linearMetadataStatus = 'unknown';
    const issueBefore = signedBackIn.context.wlIssueBusinessFingerprint(
      signedBackIn.context.wlState.issueSnapshot,
    );
    signedBackIn.context._syncviewStaffIdentitySave({
      key: 'new-key',
      role: 'admin',
      member: { id: 'staff-b', name: 'Staff B' },
    });
    const hydration = signedBackIn.context._wlBackgroundRefreshPromise;
    assert.ok(hydration, 'verified sign-in starts sensitive-state hydration');
    assert.strictEqual(signedBackIn.counters.render, 0, 'sign-in does not blank or pre-emptively repaint the warm calendar');
    await hydration;
    assert.strictEqual(signedBackIn.counters.mirror, 0, 'sign-in hydration has no mirror fallback');
    assert.strictEqual(signedBackIn.counters.n8n, 0, 'sign-in hydration has no n8n fallback');
    assert.strictEqual(signedBackIn.counters.plans, 1);
    assert.strictEqual(signedBackIn.counters.metadata, 1);
    assert.strictEqual(signedBackIn.counters.render, 1, 'rehydrated sensitive state publishes in one repaint');
    assert.strictEqual(signedBackIn.context.wlState.planByIssueId.get('issue-a'), '2026-08-06');
    assert.strictEqual(signedBackIn.context.wlState.workloadByIssueId.get('issue-a').weight, 2);
    assert.strictEqual(
      signedBackIn.context.wlIssueBusinessFingerprint(signedBackIn.context.wlState.issueSnapshot),
      issueBefore,
      'identical complete native data preserves the visible business values',
    );
  }

  // The same post-purge recovery happens on a warm route remount. The first
  // paint is synchronous, then plans/metadata arrive non-destructively before
  // the ordinary background native refresh gate.
  {
    const remount = backgroundHarness({
      initialPlans: [],
      initialMetadata: [],
      planRows: [{ issue_id: 'issue-a', plan_date: '2026-08-05' }],
      metadataRows: [{
        issue_id: 'issue-a',
        due_date: '2026-08-10',
        workload: { label: '2× Workload', weight: 2, color: '#ff0000' },
      }],
      latestWatermark: '2026-07-22T12:00:00.000Z',
    });
    remount.context.wlState.planStatus = 'unknown';
    remount.context.wlState.planHasSnapshot = false;
    remount.context.wlState.linearMetadataStatus = 'unknown';
    const route = remount.context.initWorkloadView();
    assert.strictEqual(remount.counters.render, 1, 'warm post-sign-out remount paints retained issues synchronously');
    assert.strictEqual(remount.renderStates[0].loading, false);
    assert.strictEqual(remount.renderStates[0].refreshing, false);
    const hydration = remount.context._wlBackgroundRefreshPromise;
    assert.ok(hydration, 'warm non-ready remount starts sensitive-state hydration');
    await route;
    await hydration;
    await Promise.resolve();
    if (remount.context._wlBackgroundRefreshPromise) await remount.context._wlBackgroundRefreshPromise;
    assert.strictEqual(remount.counters.mirror, 0, 'warm remount does not refetch the issue mirror');
    assert.strictEqual(remount.counters.n8n, 0, 'warm remount does not enter the foreground loader');
    assert.strictEqual(remount.counters.snapshots, 2, 'hydration and the subsequent ordinary poll both read complete snapshots');
    assert.strictEqual(remount.counters.plans, 2);
    assert.strictEqual(remount.counters.metadata, 2);
    assert.strictEqual(remount.counters.render, 2, 'warm remount adds exactly one atomic hydration repaint');
    assert.strictEqual(remount.context.wlState.planByIssueId.get('issue-a'), '2026-08-05');
    assert.strictEqual(remount.context.wlState.workloadByIssueId.get('issue-a').weight, 2);
  }

  // Legacy sensitiveOnly callers now receive a complete atomic snapshot, so
  // freshness can advance only with the newly read issue population as well.
  //
  // That is also why this no longer asserts cacheWrite === 0. The old rule --
  // "sensitive hydration must not renew the persisted issue-cache timestamp" --
  // guarded against stamping a NEW time onto an OLD issue population, because a
  // sensitiveOnly refresh used to re-read plans and metadata without re-reading
  // issues. On the native path there is one atomic snapshot and the population
  // is always re-read, so the premise is gone. Work item A6 then requires the
  // write: wlLoadSnapshot's catch still paints a cached board on a failed cold
  // start, and after the source swap nothing on this path filled that cache, so
  // the only cold-path net left had silently stopped being wired at one end.
  // The rule that survives is the one that actually mattered -- a renewed
  // timestamp must always travel WITH the issues it describes -- and it is
  // asserted directly below rather than by forbidding the write.
  {
    const sensitive = backgroundHarness({
      initialPlans: [],
      initialMetadata: [],
      planRows: [{ issue_id: 'issue-a', plan_date: '2026-08-05' }],
    });
    sensitive.context.wlState.planStatus = 'unknown';
    sensitive.context.wlState.linearMetadataStatus = 'unknown';
    const fetchedAt = sensitive.context.wlState.fetchedAt;
    assert.strictEqual(await sensitive.context.wlRefetchSilent({ sensitiveOnly: true }), true);
    assert.ok(sensitive.context.wlState.fetchedAt > fetchedAt, 'complete snapshot advances issue freshness');
    assert.strictEqual(sensitive.counters.applyData, 1, 'freshness and issue population publish together');
    assert.strictEqual(sensitive.counters.cacheWrite, 1, 'A6: a complete native hydration refills the cold-start cache');
    assert.ok(Array.isArray(sensitive.counters.lastCacheWrite.issues) && sensitive.counters.lastCacheWrite.issues.length,
      'A6: the cache write carries the issue population, never a bare timestamp');
    assert.strictEqual(sensitive.counters.lastCacheWrite.fetchedAt, sensitive.context.wlState.fetchedAt,
      'A6: the persisted timestamp is exactly the one the newly read population was published under');
    assert.strictEqual(sensitive.counters.mirror, 0);
    assert.strictEqual(sensitive.counters.n8n, 0);
  }

  // All native refresh callers are independent of the retired wl2 mirror flag.
  {
    const noMirror = backgroundHarness({
      v2Ready: false,
      initialPlans: [],
      initialMetadata: [],
      planRows: [{ issue_id: 'issue-a', plan_date: '2026-08-05' }],
    });
    noMirror.context.wlState.planStatus = 'unknown';
    noMirror.context.wlState.linearMetadataStatus = 'unknown';
    assert.strictEqual(await noMirror.context.wlRefetchSilent(), true, 'full native refresh works with wl2 off');
    assert.strictEqual(noMirror.counters.mirror, 0);
    assert.strictEqual(noMirror.counters.plans, 1);
    assert.strictEqual(await noMirror.context.wlRefetchSilent({ sensitiveOnly: true }), true, 'sensitive hydration works with wl2 off');
    assert.strictEqual(noMirror.counters.mirror, 0);
    assert.strictEqual(noMirror.counters.plans, 2);
    assert.strictEqual(noMirror.counters.metadata, 2);
    assert.strictEqual(noMirror.counters.n8n, 0);
  }

  // A purge detaches an obsolete deferred refresh. If a new identity/session
  // starts another one, the old outer finally must not clear the new promise
  // and its stale result must never publish over the new session.
  {
    const oldPlans = deferred();
    const newPlans = deferred();
    const raced = backgroundHarness({
      initialPlans: [],
      initialMetadata: [],
      fetchPlans: call => (call === 1 ? oldPlans.promise : newPlans.promise),
    });
    raced.context.wlState.planStatus = 'unknown';
    raced.context.wlState.linearMetadataStatus = 'unknown';
    const oldCall = raced.context.wlRefetchSilent({ sensitiveOnly: true });
    const oldPending = raced.context._wlBackgroundRefreshPromise;
    assert.ok(oldPending, 'old refresh is pending');
    raced.context.wlPurgePlanSensitiveState();
    assert.strictEqual(raced.context._wlBackgroundRefreshPromise, null, 'purge detaches the old refresh');
    const newCall = raced.context.wlRefetchSilent({ sensitiveOnly: true });
    const newPending = raced.context._wlBackgroundRefreshPromise;
    assert.ok(newPending && newPending !== oldPending, 'new session owns a distinct refresh');
    oldPlans.resolve({
      rows: [{ issue_id: 'issue-a', plan_date: '2026-08-01' }],
      readGeneration: 0,
    });
    assert.strictEqual(await oldCall, false, 'old generation cannot publish after purge');
    assert.strictEqual(
      raced.context._wlBackgroundRefreshPromise,
      newPending,
      'old finally cannot clear the newer refresh promise',
    );
    assert.strictEqual(raced.context.wlState.planByIssueId.has('issue-a'), false, 'old plan never reaches state');
    newPlans.resolve({
      rows: [{ issue_id: 'issue-a', plan_date: '2026-08-06' }],
      readGeneration: 0,
    });
    assert.strictEqual(await newCall, true);
    assert.strictEqual(raced.context.wlState.planByIssueId.get('issue-a'), '2026-08-06');
    assert.strictEqual(raced.context._wlBackgroundRefreshPromise, null);
  }

  // Legacy sensitiveOnly and ordinary callers share the same complete native
  // single-flight. Neither can publish an independently stale population.
  {
    const firstPlans = deferred();
    const queuedFull = backgroundHarness({
      fetchPlans: call => (call === 1
        ? firstPlans.promise
        : Promise.resolve({ rows: [{ issue_id: 'issue-a', plan_date: '2026-08-07' }], readGeneration: 0 })),
    });
    const sensitiveCall = queuedFull.context.wlRefetchSilent({ sensitiveOnly: true });
    const fullCall = queuedFull.context.wlRefetchSilent();
    assert.strictEqual(queuedFull.counters.snapshots, 1, 'overlapping callers share the pending complete response');
    firstPlans.resolve({ rows: [{ issue_id: 'issue-a', plan_date: '2026-08-07' }], readGeneration: 0 });
    assert.strictEqual(await sensitiveCall, true);
    assert.strictEqual(await fullCall, true);
    assert.strictEqual(queuedFull.counters.mirror, 0, 'neither caller enters the mirror lane');
    assert.strictEqual(queuedFull.counters.snapshots, 1);
    assert.strictEqual(queuedFull.counters.plans, 1);
    assert.strictEqual(queuedFull.counters.metadata, 1);
    assert.strictEqual(queuedFull.counters.n8n, 0);
  }

  // Plan and Linear metadata readiness are separate capabilities. Recovering
  // either one must repaint the controls once even when every business value
  // in the two maps is unchanged.
  for (const [label, planStatus, metadataStatus] of [
    ['plan capability', 'stale', 'ready'],
    ['metadata capability', 'ready', 'stale'],
  ]) {
    const recovered = backgroundHarness();
    recovered.context.wlState.planStatus = planStatus;
    recovered.context.wlState.linearMetadataStatus = metadataStatus;
    const before = recovered.context.wlBackgroundBusinessFingerprint();
    assert.strictEqual(await recovered.context.wlRefetchSilent({ sensitiveOnly: true }), true);
    assert.strictEqual(recovered.context.wlBackgroundBusinessFingerprint(), before, `${label} recovery keeps map data unchanged`);
    assert.strictEqual(recovered.counters.render, 1, `${label} recovery repaints exactly once`);
    assert.strictEqual(recovered.counters.mirror, 0);
    assert.strictEqual(recovered.counters.n8n, 0);
  }

  // Visibility return reads a complete native snapshot. Hidden events do no
  // work, and unchanged business data performs no repaint or skeleton.
  {
    const visibility = backgroundHarness({ latestWatermark: '2026-07-22T12:00:00.000Z' });
    visibility.context._wlOnVisibilityChange();
    await visibility.context._wlBackgroundRefreshPromise;
    assert.strictEqual(visibility.counters.snapshots, 1);
    assert.strictEqual(visibility.counters.watermark, 0);
    assert.strictEqual(visibility.counters.mirror, 0);
    assert.strictEqual(visibility.counters.render, 0);
    assert.strictEqual(visibility.counters.n8n, 0);
    visibility.context.document.hidden = true;
    visibility.context._wlOnVisibilityChange();
    assert.strictEqual(visibility.counters.snapshots, 1, 'hidden visibility events are ignored');
  }

  // Every ordinary poll reads native data. Timestamp-only churn does not
  // repaint; no provider watermark can suppress or trigger native freshness.
  {
    const noDiff = backgroundHarness();
    await noDiff.context._wlV2CheckWatermark();
    assert.strictEqual(noDiff.counters.snapshots, 1);
    assert.strictEqual(noDiff.counters.mirror, 0);
    assert.strictEqual(noDiff.counters.plans, 1);
    assert.strictEqual(noDiff.counters.metadata, 1);
    assert.strictEqual(noDiff.counters.render, 0, 'syncedAt-only change does not repaint');
    assert.strictEqual(noDiff.counters.n8n, 0, 'background compare has no n8n fallback');
    assert.strictEqual(noDiff.context.wlState.sourceSyncedAt, '2026-07-22T12:00:00.000Z', 'native success does not adopt an unused provider watermark');
    await noDiff.context._wlV2CheckWatermark();
    assert.strictEqual(noDiff.counters.snapshots, 2, 'next poll independently reads native freshness');
    assert.strictEqual(noDiff.counters.mirror, 0);
    assert.strictEqual(noDiff.counters.render, 0);
    assert.ok(noDiff.renderStates.every(state => state.loading === false
      && state.refreshing === false
      && state.planStatus === 'ready'
      && state.metadataStatus === 'ready'));
  }

  // Each independently visible business change publishes one atomic snapshot
  // and repaints exactly once. Deadline-only metadata changes are included even
  // when the issue has no Workload label.
  for (const [label, options] of [
    ['issue', { freshIssues: [backgroundIssue({ title: 'Changed title', syncedAt: '2026-07-22T12:01:00.000Z' })] }],
    ['plan', { planRows: [{ issue_id: 'issue-a', plan_date: '2026-08-08', updated_at: 'ignored' }] }],
    ['metadata', { metadataRows: [{
      issue_id: 'issue-a', due_date: '2026-08-10', updated_at: 'ignored',
      workload: { label: '3× Workload', weight: 3, color: '#00ff00' },
    }] }],
    ['deadline', {
      initialMetadata: [],
      metadataRows: [{ issue_id: 'issue-a', due_date: '2026-08-11', updated_at: 'ignored', workload: null }],
    }],
  ]) {
    const changed = backgroundHarness(options);
    assert.strictEqual(await changed.context.wlRefetchSilent(), true, `${label} snapshot completes`);
    assert.strictEqual(changed.counters.render, 1, `${label} change repaints exactly once`);
    assert.strictEqual(changed.counters.n8n, 0, `${label} background change never calls n8n`);
    assert.ok(changed.renderStates.every(state => state.loading === false
      && state.refreshing === false
      && state.planStatus === 'ready'
      && state.metadataStatus === 'ready'), `${label} repaint cannot select the skeleton`);
  }

  // Churn that cannot affect the rendered calendar is ignored even when the
  // raw mirror or plan sidecar rows changed. This covers completed work,
  // disallowed clients, and plan rows whose issue has left the active mirror.
  for (const [label, options] of [
    ['completed issue', {
      initialIssues: [
        backgroundIssue(),
        backgroundIssue({
          id: 'issue-hidden', identifier: 'VID-2', parentId: 'parent-hidden',
          title: 'Completed old', status: 'Done', statusType: 'completed',
        }),
      ],
      freshIssues: [
        backgroundIssue({ syncedAt: '2026-07-22T12:01:00.000Z' }),
        backgroundIssue({
          id: 'issue-hidden', identifier: 'VID-2', parentId: 'parent-hidden',
          title: 'Completed changed', status: 'Done', statusType: 'completed',
          syncedAt: '2026-07-22T12:01:00.000Z',
        }),
      ],
      initialPlans: [['issue-a', '2026-08-07'], ['issue-hidden', '2026-08-01']],
      planRows: [
        { issue_id: 'issue-a', plan_date: '2026-08-07' },
        { issue_id: 'issue-hidden', plan_date: '2026-08-02' },
      ],
    }],
    ['disallowed client', {
      initialIssues: [
        backgroundIssue(),
        backgroundIssue({
          id: 'issue-hidden', identifier: 'VID-2', parentId: 'parent-hidden',
          title: 'Disallowed old', clientName: 'Disallowed Client', nativeClientActive: false,
        }),
      ],
      freshIssues: [
        backgroundIssue({ syncedAt: '2026-07-22T12:01:00.000Z' }),
        backgroundIssue({
          id: 'issue-hidden', identifier: 'VID-2', parentId: 'parent-hidden',
          title: 'Disallowed changed', clientName: 'Disallowed Client', nativeClientActive: false,
          syncedAt: '2026-07-22T12:01:00.000Z',
        }),
      ],
      initialPlans: [['issue-a', '2026-08-07'], ['issue-hidden', '2026-08-01']],
      planRows: [
        { issue_id: 'issue-a', plan_date: '2026-08-07' },
        { issue_id: 'issue-hidden', plan_date: '2026-08-02' },
      ],
    }],
    ['stale plan row', {
      initialPlans: [['issue-a', '2026-08-07'], ['issue-gone', '2026-08-01']],
      planRows: [
        { issue_id: 'issue-a', plan_date: '2026-08-07' },
        { issue_id: 'issue-gone', plan_date: '2026-08-02' },
      ],
    }],
  ]) {
    const invisible = backgroundHarness(options);
    const before = invisible.context.wlBackgroundBusinessFingerprint();
    assert.strictEqual(await invisible.context.wlRefetchSilent(), true, `${label} snapshot completes`);
    assert.strictEqual(
      invisible.context.wlBackgroundBusinessFingerprint(),
      before,
      `${label} stays outside the normalized rendered projection`,
    );
    assert.strictEqual(invisible.counters.render, 0, `${label} does not repaint`);
    assert.strictEqual(invisible.counters.n8n, 0);
  }

  // Eligibility transitions are visible business changes: an issue entering
  // the active/allowed projection must repaint exactly once.
  for (const [label, hiddenIssue, visibleIssue] of [
    [
      'completed to active',
      backgroundIssue({
        id: 'issue-b', identifier: 'VID-2', parentId: 'parent-b',
        status: 'Done', statusType: 'completed',
      }),
      backgroundIssue({
        id: 'issue-b', identifier: 'VID-2', parentId: 'parent-b',
        status: 'To Do', statusType: 'unstarted', syncedAt: '2026-07-22T12:01:00.000Z',
      }),
    ],
    [
      'disallowed to allowed',
      backgroundIssue({
        id: 'issue-b', identifier: 'VID-2', parentId: 'parent-b',
        clientName: 'Disallowed Client', nativeClientActive: false,
      }),
      backgroundIssue({
        id: 'issue-b', identifier: 'VID-2', parentId: 'parent-b',
        clientName: 'Synthetic Client', syncedAt: '2026-07-22T12:01:00.000Z',
      }),
    ],
  ]) {
    const transition = backgroundHarness({
      initialIssues: [backgroundIssue(), hiddenIssue],
      freshIssues: [backgroundIssue({ syncedAt: '2026-07-22T12:01:00.000Z' }), visibleIssue],
      planRows: [
        { issue_id: 'issue-a', plan_date: '2026-08-07' },
        { issue_id: 'issue-b', plan_date: '2026-08-07' },
      ],
      metadataRows: [
        { issue_id: 'issue-a', due_date: '2026-08-10', workload: null },
        { issue_id: 'issue-b', due_date: '2026-08-10', workload: null },
      ],
    });
    assert.strictEqual(await transition.context.wlRefetchSilent(), true, `${label} snapshot completes`);
    assert.strictEqual(transition.counters.render, 1, `${label} repaints exactly once`);
    assert.strictEqual(transition.counters.n8n, 0);
  }

  // A newly visible issue and its metadata publish from one complete response.
  {
    const freshIds = backgroundHarness({
      freshIssues: [
        backgroundIssue({ syncedAt: '2026-07-22T12:01:00.000Z' }),
        backgroundIssue({ id: 'issue-b', identifier: 'VID-2', title: 'Video 2', syncedAt: '2026-07-22T12:01:00.000Z' }),
      ],
      metadataRows: [
        { issue_id: 'issue-a', due_date: '2026-08-10', workload: { label: '2× Workload', weight: 2, color: '#ff0000' } },
        { issue_id: 'issue-b', due_date: '2026-08-10', workload: null },
      ],
    });
    await freshIds.context.wlRefetchSilent();
    assert.deepStrictEqual(Array.from(freshIds.context.wlState.issueSnapshot, issue => issue.id),
      ['issue-a', 'issue-b'], 'the atomic loader adopts the newly visible population');
    assert.strictEqual(freshIds.context.wlState.dueAuthorityByIssueId.get('issue-b').authority,
      'linear', 'the new issue gets the authority supplied in the same response');
    assert.strictEqual(freshIds.counters.render, 1);
  }

  // Failure in any background component is atomic: the visible calendar and
  // visible plan/label values remain, while stale write authority is revoked
  // and a non-destructive freshness warning is shown.
  {
    const failed = backgroundHarness({
      fail: 'metadata',
      freshIssues: [backgroundIssue({ title: 'Must not publish', syncedAt: '2026-07-22T12:01:00.000Z' })],
      planRows: [{ issue_id: 'issue-a', plan_date: '2026-08-09' }],
    });
    failed.context.wlState.dueAuthorityByIssueId.set('issue-a', { authority: 'syncview' });
    const before = failed.context.wlBackgroundBusinessFingerprint();
    await failed.context._wlV2CheckWatermark();
    assert.strictEqual(failed.context.wlBackgroundBusinessFingerprint(), before, 'failed background work publishes no partial state');
    assert.strictEqual(failed.counters.render, 0, 'failure preserves the visible calendar DOM');
    assert.strictEqual(failed.counters.status, 1, 'failure updates only the freshness warning');
    assert.match(failed.context.wlState.backgroundError, /could not refresh.*Previously loaded work/);
    assert.strictEqual(failed.context.wlState.dueAuthorityByIssueId.size, 0, 'failed refresh revokes stale write routing');
    assert.strictEqual(failed.context.wlState.planStatus, 'stale');
    assert.strictEqual(failed.context.wlState.linearMetadataStatus, 'stale');
  }

  // A denial of the complete native read purges all private maps. There are no
  // independently settled client-side siblings that can mask this response.
  for (const status of [401, 403]) {
    const denied = backgroundHarness({
      snapshotError: Object.assign(new Error(`snapshot ${status}`), { status }),
    });
    const sessionBefore = denied.context._wlPlanSessionGeneration;
    assert.strictEqual(await denied.context.wlRefetchSilent({ sensitiveOnly: true }), false);
    assert.strictEqual(denied.context.wlState.planByIssueId.size, 0, `${status} purges saved plan rows`);
    assert.strictEqual(denied.context.wlState.workloadByIssueId.size, 0, `${status} purges workload metadata`);
    assert.strictEqual(denied.context.wlState.planStatus, 'unknown');
    assert.strictEqual(denied.context.wlState.linearMetadataStatus, 'unknown');
    assert.strictEqual(denied.context._wlPlanSessionGeneration, sessionBefore + 1, `${status} invalidates the old staff session`);
    assert.strictEqual(denied.counters.identityClear, status === 401 ? 1 : 0, `${status} uses the correct auth purge path`);
  }

  // Foreground loading has the same atomic private boundary. The incoming
  // population itself is held on denial; only already visible rows remain.
  {
    const authError = (status, message) => Object.assign(new Error(message), { status });
    for (const [label, snapshotError, expectedIdentityClears] of [
      ['expired identity', authError(401, 'snapshot expired'), 1],
      ['revoked permission', authError(403, 'snapshot forbidden'), 0],
    ]) {
      const counts = { identityClear: 0, purge: 0, planAdopt: 0, metadataAdopt: 0, issueApply: 0 };
      const foreground = {
        _wlPlanLoadGeneration: 0,
        _wlPlanSessionGeneration: 0,
        wlState: {
          planHasSnapshot: true,
          planStatus: 'ready',
          planError: null,
          planByIssueId: new Map([['issue-a', '2026-08-07']]),
          workloadByIssueId: new Map([['issue-a', { label: '2× Workload', weight: 2, color: '#ff0000' }]]),
          linearMetadataStatus: 'ready',
          linearMetadataError: null,
          issueSnapshot: [backgroundIssue({ title: 'Old issue' })],
          fetchedAt: 1,
        },
        document: { querySelector: () => ({}) },
        renderWorkloadAll: () => {},
        loadLinearIssues: async () => { throw snapshotError; },
        wlPurgePlanSensitiveState: () => {
          counts.purge++;
          foreground.wlState.planByIssueId.clear();
          foreground.wlState.workloadByIssueId.clear();
          foreground.wlState.planStatus = 'unknown';
          foreground.wlState.linearMetadataStatus = 'unknown';
        },
        _syncviewStaffIdentityClear: () => {
          counts.identityClear++;
          foreground.wlPurgePlanSensitiveState();
        },
        wlAdoptPlanRows: () => { counts.planAdopt++; },
        wlAdoptLinearMetadata: () => { counts.metadataAdopt++; },
        wlMarkPlanReadFailure: () => {},
        wlMarkLinearMetadataFailure: () => {},
        wlSanitizeFailedNativeMetadata: () => false,
        wlApplyData: (issues, fetchedAt) => {
          counts.issueApply++;
          foreground.wlState.issueSnapshot = issues;
          foreground.wlState.fetchedAt = fetchedAt;
        },
        Array, Number, Error, Promise,
        console: { warn: () => {} },
      };
      foreground.globalThis = foreground;
      Object.assign(foreground, require('./helpers/write-log-stand-ins')); vm.createContext(foreground);
      vm.runInContext(extract('wlLoadSnapshot'), foreground);
      await assert.rejects(foreground.wlLoadSnapshot(true, null), error => error === snapshotError);
      assert.strictEqual(foreground.wlState.issueSnapshot[0].title, 'Old issue', `${label} retains only the previous visible population`);
      assert.strictEqual(counts.issueApply, 0);
      assert.strictEqual(counts.planAdopt, 0, `${label} cannot adopt a fulfilled plan sibling`);
      assert.strictEqual(counts.metadataAdopt, 0, `${label} cannot adopt a fulfilled metadata sibling`);
      assert.strictEqual(foreground.wlState.planByIssueId.size, 0);
      assert.strictEqual(foreground.wlState.workloadByIssueId.size, 0);
      assert.strictEqual(counts.purge, 1);
      assert.strictEqual(counts.identityClear, expectedIdentityClears, `${label} uses the correct identity path`);
    }
  }

  // Manual Refresh remains the deliberate foreground exception: it marks the
  // board refreshing (the renderer's skeleton condition) and forces the native
  // snapshot loader. It must never rebase or read the retired mirror.
  {
    let forced = null;
    let cursorDuringLoad = 'not-called';
    let watermarkReads = 0, mirrorReads = 0;
    const duringLoad = [];
    const nativeIssue = { id: 'issue-a', dueDate: '2026-08-05' };
    const nativeTarget = { updatedAt: '2026-07-23T12:00:00.000Z' };
    const manualContext = {
      _wlDueWriteInFlight: new Map([['issue-a', {}]]),
      wlState: {
        refreshing: false,
        error: null,
        backgroundError: 'old warning',
        sourceSyncedAt: '2026-07-22T12:00:00.000Z',
        issueSnapshot: [nativeIssue],
        nativeDueTargetByIssueId: new Map([['issue-a', nativeTarget]]),
      },
      document: { querySelector: () => ({}) },
      _wlV2Ready: () => true,
      _wlV2FetchLatestWatermark: async () => {
        watermarkReads++;
        assert.strictEqual(manualContext.wlState.sourceSyncedAt, null, 'manual baseline reads only after clearing the old cursor');
        return '2026-07-22T12:05:00.000Z';
      },
      _wlV2FetchIssues: () => { mirrorReads++; throw new Error('manual baseline fetched mirror data'); },
      wlClearBackgroundRefreshFailure: () => { manualContext.wlState.backgroundError = null; },
      wlMarkBackgroundRefreshFailure: error => { manualContext.wlState.backgroundError = error.message; },
      wlSpinnerOn: () => {},
      wlSpinnerOff: () => {},
      wlLoadSnapshot: async (force, fallback) => {
        forced = [force, fallback];
        cursorDuringLoad = manualContext.wlState.sourceSyncedAt;
        duringLoad.push(manualContext.wlState.refreshing);
        if (manualContext._wlDueWriteInFlight.size) {
          nativeIssue.dueDate = '2026-07-25';
          nativeTarget.updatedAt = '2026-07-22T12:00:00.000Z';
        }
        return { usedFallback: false };
      },
      wlScheduleNativeDueReceiptRetry: () => false,
      renderWorkloadAll: () => {},
      console,
    };
    manualContext.globalThis = manualContext;
    Object.assign(manualContext, require('./helpers/write-log-stand-ins')); vm.createContext(manualContext);
    vm.runInContext(extract('wlManualRefresh'), manualContext);
    await manualContext.wlManualRefresh();
    assert.strictEqual(forced, null, 'manual refresh does not start while a due save is active');
    assert.strictEqual(manualContext.wlState.refreshing, false, 'the blocked refresh preserves the warm board');
    assert.strictEqual(manualContext.wlState.sourceSyncedAt, '2026-07-22T12:00:00.000Z',
      'the blocked refresh preserves the current mirror cursor');
    assert.strictEqual(nativeIssue.dueDate, '2026-08-05',
      'a pre-commit foreground snapshot cannot replace the acknowledged native due date');
    assert.strictEqual(nativeTarget.updatedAt, '2026-07-23T12:00:00.000Z',
      'a pre-commit foreground snapshot cannot replace the acknowledged native CAS cursor');

    manualContext._wlDueWriteInFlight.clear();
    await manualContext.wlManualRefresh();
    assert.deepStrictEqual(forced, [true, null], 'manual refresh keeps the forced native snapshot path');
    assert.deepStrictEqual(duringLoad, [true], 'manual refresh enters the skeleton-producing refreshing state');
    assert.strictEqual(cursorDuringLoad, '2026-07-22T12:00:00.000Z', 'native refresh does not rebase the unused mirror cursor');
    assert.strictEqual(watermarkReads, 0, 'native refresh never reads a provider watermark');
    assert.strictEqual(mirrorReads, 0, 'native refresh never applies mirror issue data');
    assert.strictEqual(manualContext.wlState.sourceSyncedAt, '2026-07-22T12:00:00.000Z');
    assert.strictEqual(manualContext.wlState.refreshing, false);
    assert.strictEqual(manualContext.wlState.backgroundError, null);
  }

  // A failed native read keeps the warm board and remains retryable. A later
  // complete response recovers it without any provider baseline or fallback.
  {
    const retry = backgroundHarness({
      freshIssues: [backgroundIssue({ title: 'Fresh native title' })],
      fetchIssues: async call => {
        if (call === 1) throw new Error('native snapshot unavailable');
        return [backgroundIssue({ title: 'Fresh native title' })];
      },
    });
    const oldTitle = retry.context.wlState.issueSnapshot[0].title;
    await retry.context._wlV2CheckWatermark();
    assert.strictEqual(retry.context.wlState.issueSnapshot[0].title, oldTitle);
    assert.match(retry.context.wlState.backgroundError, /could not refresh/);
    assert.strictEqual(retry.counters.applyData, 0, 'no partial response publishes');
    await retry.context._wlV2CheckWatermark();
    assert.strictEqual(retry.context.wlState.issueSnapshot[0].title, 'Fresh native title');
    assert.strictEqual(retry.counters.snapshots, 2);
    assert.strictEqual(retry.counters.applyData, 1);
    assert.strictEqual(retry.counters.watermark, 0);
    assert.strictEqual(retry.counters.mirror, 0);
    assert.strictEqual(retry.counters.n8n, 0);
    assert.strictEqual(retry.context.wlState.backgroundError, null);
  }

  /*
   * And the banner actually uses the count. Kept as a source assertion because
   * renderWorkloadPlanStatus writes to the DOM, and what matters is that the
   * two situations produce two different sentences at all — a regression here
   * looks like a working page and reads like a broken one.
   */
  {
    const start = source.indexOf('function renderWorkloadPlanStatus(');
    assert.notStrictEqual(start, -1, 'renderWorkloadPlanStatus is still present');
    const body = source.slice(start, source.indexOf('function renderWorkloadAll(', start));
    assert.match(body, /const withheld = Number\(wlState\.linearMetadataWithheldOnly\) \|\| 0;/,
      'the banner reads the row count rather than inferring breadth from the status alone');
    assert.match(body, /missing their workload label/,
      'a row-level degradation says which rows are affected');
    assert.match(body, /Everything else here is up to date and editable\./,
      'and explicitly contradicts the global claim that misled the team');
    assert.match(body, /due-date editing is paused\./,
      'a genuinely failed read keeps the broad wording, which is true for it');
    assert.ok(body.indexOf('withheld === 1') > 0,
      'one withheld row reads as "One item", not "1 items"');
  }

  console.log('Workload Linear browser fail-closed checks passed');
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
