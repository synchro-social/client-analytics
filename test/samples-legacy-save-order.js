'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extract(name) {
  const marker = 'function ' + name + '(';
  let start = source.indexOf(marker);
  assert(start >= 0, 'missing ' + name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  const brace = source.indexOf('{', start);
    /* Comments are SKIPPED, not parsed. index.html comments are prose and
       contain apostrophes -- "the row's scope" -- which a quote-only scanner
       reads as an unterminated string, swallowing every brace after it and
       throwing `unclosed` for a function that balances perfectly. That error
       names the wrong thing and sends the reader hunting a syntax error that
       is not there. A brace or quote inside a comment is not code. */
  let depth = 0, quote = '', escaped = false, lineComment = false, blockComment = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (!quote && ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (!quote && ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unclosed ' + name);
}

/* The inline failure banners now read the shipped message table
   (WRITE_UI_FAILURE_CODE_TEXT via _writeUiFailureText), so any harness that
   drives a save to its CATCH needs that table in the sandbox. Loading the real
   one rather than stubbing it is the point: it is what keeps a banner's wording
   and a dialog's wording the same sentence. OPEN_REPAIRS 127. */
function loadFailureSentence(context) {
  /* Idempotent, and the flag is a plain property rather than a lookup of the
     table itself: `const` inside runInContext creates a LEXICAL binding in the
     context's script scope, which never appears on the contextified object, so
     testing for the table always reads undefined and the second load
     re-declares the const as a SyntaxError. */
  if (context.__failureTableLoaded) return;
  context.__failureTableLoaded = true;
  // Two shapes: the two tables are object literals, the code->class map is an
  // IIFE that builds itself. Both are loaded verbatim.
  for (const name of ['WRITE_UI_FAILURE_CODE_TEXT', 'WRITE_UI_FAILURE_CLASS_TEXT']) {
    const decl = new RegExp('const ' + name + ' = \\{[\\s\\S]*?\\n    \\};').exec(source);
    assert(decl, 'missing ' + name);
    vm.runInContext(decl[0], context);
  }
  const codeClass = /const WRITE_UI_FAILURE_CODE_CLASS = \(\(\) => \{[\s\S]*?\n    \}\)\(\);/.exec(source);
  assert(codeClass, 'missing WRITE_UI_FAILURE_CODE_CLASS');
  vm.runInContext(codeClass[0], context);
  vm.runInContext(extract('_writeUiFailureText'), context);
  vm.runInContext(extract('_writeUiFailureSentence'), context);
}


async function runCase({ gateway, saveOk, replay }) {
  const events = [];
  const legacyCalls = [];
  const gatewayCalls = [];
  const pid = 'sample-1';
  const issue = 'https://linear.app/acme/issue/VID-1/sample';
  const post = {
    id: pid,
    linear_issue_id: issue,
    video_status: 'In Progress',
    graphic_status: 'Backlog',
    status: 'In Progress',
    updated_at: '2026-07-16T12:00:00.000Z'
  };
  const context = {
    sxrState: { client: 'Fixture Client', posts: [post] },
    _sxrPendingEdits: { [pid]: { video_status: 'Approved' } },
    _sxrSaveInFlight: Object.create(null),
    _sxrNoLinearPush: new Set(),
    _sxrLinearPushChain: Object.create(null),
    _sxrLocalRecentSaves: new Map(),
    _sxrRecentSaveFields: new Map(),
    _sxrConflictNotified: new Set(),
    _sxrFailedNewCards: new Set(),
    _SXR_ROLLBACK_FIELDS: ['video_status', 'graphic_status', 'status'],
    SXR_REVIEW_COMPONENTS: ['video', 'graphic'],
    sxrClientSlug: () => 'fixtureclient',
    _writeUiPrincipalKey: () => 'staff:fixture:smm',
    _sxrIsBlankId: () => false,
    computeSampleOverallStatus: row => row.video_status,
    _calShouldBumpThumbRevForGraphicStatus: () => false,
    _sxrSetCardStatus: () => {},
    _sxrCacheWrite: () => true,
    _sxrCacheWriteIfCurrent: () => true,
    _sxrRenderBody: () => {},
    _sxrAwaitCardSave: async () => {},
    _sxrApplyClearSentinels: () => {},
    _sxrMigrateShape: () => {},
    _sxrMergePostComments: () => {},
    _sxrStringifyComments: JSON.stringify,
    _sxrCommentsFor: () => [],
    _writeUiAppendRepairRef: refs => refs,
    _writeUiAdoptRepairAck: () => {},
    _writeUiAdoptReplayStatus: () => '',
    _writeUiReconcileReplayStatus: async () => false,
    _writeUiCompleteSourceRepairRefs: async () => false,
    _writeUiRemoveCompletedRepairRefs: () => {},
    _writeUiReportFailure: () => { events.push('gateway-report'); },
    _writeUiRecordFailure: () => {},
    _writeUiUseGatewayWhenReady: async () => {
      events.push(gateway ? 'route:gateway' : 'route:legacy');
      return gateway;
    },
    _writeUiNativeId: () => '',
    _writeUiNativeStatus: value => String(value || '').trim().toLowerCase().replace(/\s+/g, '_'),
    _writeUiTeam: component => component === 'graphic' ? 'graphics' : 'video',
    _writeUiBuildSourceRepair: () => ({}),
    _prodServerParentRef: (canon, parent) => parent, _prodComments: { rows: () => [] },
    _writeUiGatewayWithRepair: async intent => {
      events.push('gateway');
      gatewayCalls.push(intent);
      return { ok: true, native_committed: true };
    },
    _writeUiIntentId: (surface, operation, parts) => [surface, operation].concat(parts || []).join(':'),
    _writeUiClassifyTargetless: async () => ({ skipped: true }),
    _writeUiGatewayError: (status, code) => Object.assign(new Error(code), { status, code }),
    _sxrLegacyPushStatusToLinear: (url, status, meta) => {
      events.push('legacy');
      legacyCalls.push({ url, status, component: meta && meta.component });
    },
    _sxrUpsertFetchPinned: async () => {
      events.push('save');
      if (!saveOk) return { ok: false, status: 503, json: async () => ({ ok: false }) };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          sample: { id: pid, video_status: 'Approved', updated_at: '2026-07-16T12:00:01.000Z' }
        })
      };
    },
    console: { warn() {} },
    svTypedSending: () => {}, svTypedSaved: () => {}, svTypedDrop: () => {}, sxrClientAnswerFailed: () => {}, _writeRefusalIsNetworkFailure: () => false, CAL_NETWORK_FAILURE_RE: /failed to fetch/i,
    Date,
    JSON,
    Object,
    Array,
    String,
    Set,
    Map,
    Promise
  };

  vm.createContext(context);
  vm.runInContext(extract('_writeUiComponentHasWorkItem'), context);
  vm.runInContext(extract('_writeUiCommentRound'), context);
  vm.runInContext(extract('_sxrPushStatusToLinear'), context);
  vm.runInContext(extract('_writeUiApplyOverallStatus'), context);
  // The save chip's error text now reads the shipped failure-message table
  // instead of the raw code, so the helper that reads it loads with the flush.
  // OPEN_REPAIRS 127.
  loadFailureSentence(context);
  vm.runInContext(extract('_sxrFlushCardSave'), context);
  await context._sxrFlushCardSave(pid, replay);
  return { events, legacyCalls, gatewayCalls };
}

async function runReviewTweakCase({
  gateway,
  saveOk,
  saveReject = false,
  pending = null,
  terminalDrop = false
}) {
  const events = [];
  const legacyCalls = [];
  const gatewayCalls = [];
  const pid = 'review-sample';
  const key = pid + '|video';
  const post = {
    id: pid,
    linear_issue_id: 'https://linear.app/acme/issue/VID-2/review-sample',
    video_status: 'Client Approval',
    graphic_status: 'In Progress',
    status: 'Client Approval',
    video_comments: [],
    client_video_approved_at: '2026-07-16T12:55:00.000Z',
    client_graphic_approved_at: '2026-07-16T12:56:00.000Z',
    kasper_approved_at: '2026-07-16T12:57:00.000Z',
    updated_at: '2026-07-16T13:00:00.000Z'
  };
  let stagedLegacy = null;
  let committedLegacy = null;
  const context = {
    sxrState: { posts: [post] },
    _sxrReviewState: {
      drafts: { [key]: 'Please revise this cut' },
      saving: {},
      errors: {},
      draftActionIds: {},
      errorActionIds: {}
    },
    _sxrPendingEdits: Object.create(null),
    _sxrNoLinearPush: new Set(),
    _sxrLinearPushChain: Object.create(null),
    _isClientLink: false,
    sxrClientAnswerBegin: () => null, sxrClientAnswerMark: () => {}, sxrClientAnswerSaved: () => {}, sxrClientAnswerRefused: () => {}, sxrClientAnswerWaits: () => false, sxrClientAnswerFailed: () => {},   // a client link's own (292)
    sxrClientSlug: v => String(v || ''), _writeUiOnlineFirst: async () => {}, _sxrParkRequestIfAway: () => false,
    _sxrSaveInFlight: Object.create(null),
    SXR_REVIEW_COMPONENTS: ['video', 'graphic'],
    _sxrCommentRole: () => 'smm',
    _sxrCommentsFor: row => row.video_comments || [],
    _sxrMintCommentId: () => 'review-comment-1',
    _sxrNextTweakRound: () => 1,
    _sxrCurrentAuthor: () => 'Fixture SMM',
    _calCurrentAuthorId: () => 'fixture-smm-id',
    _sxrSetCommentsFor: (row, component, list) => { row[component + '_comments'] = list; },
    computeSampleOverallStatus: row => row.video_status,
    _sxrMarkLocalStatus: () => {},
    _sxrReviewMode: () => 'smm',
    _sxrReviewComponentActive: () => true,
    _sxrReviewRepaintCard: () => {},
    _sxrReviewRemoveCard: () => {},
    _sxrStringifyComments: JSON.stringify,
    _sxrClearStaleApprovals: (row, edits) => {
      for (const field of [
        'client_video_approved_at',
        'client_graphic_approved_at',
        'kasper_approved_at'
      ]) {
        row[field] = '';
        edits[field] = '';
      }
    },
    _sxrLinearUrlFor: row => row.linear_issue_id,
    _writeUiSourceClientSlug: () => 'fixtureclient',
    _writeUiLegacyPendingTweak: () => pending,
    _writeUiLegacyTargetWithLock: (_surface, _slug, _pid, _comp, callback) => callback(),
    _writeUiLegacyInspectTargetTweak: async (_surface, _slug, _pid, _comp, _post, requestedBody, candidateId) => {
      if (pending && pending.delivered && pending.body === requestedBody) {
        return { state: 'committed', comment_id: pending.comment_id, item: pending.item, ids: [] };
      }
      if (pending && !pending.delivered) {
        if (pending.body !== requestedBody) {
          return { state: 'conflict', comment_id: pending.comment_id, delivered: false, item: pending.item };
        }
        return {
          state: 'active',
          comment_id: pending.comment_id,
          item: pending.item,
          ids: ['deferred-comment', 'deferred-status'],
          pair: { gate: pending.item && pending.item.source_gate }
        };
      }
      return { state: 'new', comment_id: candidateId, ids: [] };
    },
    _writeUiLegacyRefreshActiveTweak: async (_surface, inspection) => inspection,
    _writeUiLegacyCommittedTweak: () => committedLegacy,
    _writeUiLegacyReconcileCommittedTweak: () => true,
    _writeUiQueueDeferredLegacyTweak: async (_surface, row, component, comment, body, author) => {
      stagedLegacy = { url: row.linear_issue_id, component, comment, body, author };
      return { state: 'staged', ids: ['deferred-comment', 'deferred-status'] };
    },
    _writeUiLegacyPinnedSourceTransport: () => 'webhook',
    _writeUiScheduleDeferredLegacyTweak: () => {},
    _writeUiGatewayError: (status, code) => Object.assign(new Error(code), { status, code }),
    _writeUiFlushDeferredLegacyTweak: async () => {
      if (terminalDrop) {
        events.push('terminal-drop');
        const error = Object.assign(
          new Error('Team delivery could not be confirmed. Your draft is preserved; retry.'),
          { status: 409, code: 'legacy_tweak_delivery_unconfirmed' }
        );
        throw error;
      }
      /* CORRECTED 2026-09-22 (OPEN_REPAIRS 239). This stub used to model a
         DELIVERY -- it recorded a legacy call and emitted 'legacy:comment'.
         The real flush now drains a source-gate row and confirms it, making
         no network call of any kind, so modelling a send here would make the
         harness disagree with the app it is standing in for. The staging it
         confirms is still real and still required: it is what survives a card
         upsert that commits but loses its response. */
      events.push('source-gate:confirmed');
      committedLegacy = {
        comment_id: stagedLegacy.comment.id,
        item: {
          source_gate: {
            comment_id: stagedLegacy.comment.id
          }
        }
      };
    },
    _sxrMsgAudience: message => message.audience,
    _sxrMsgIsTweak: message => !!message.is_tweak,
    _writeUiBindRepairAck: () => {},
    _writeUiMergeCommittedBatch: (pending, batch) => Object.assign(pending, batch),
    _writeUiRequestTweakMarkLocalStatus: () => ({ before: [], stamped: [] }),
    _writeUiRollbackRequestTweak: (_surface, row, component, action) => {
      row[component + '_comments'] = action.previousComments;
      Object.assign(row, action.previousFields);
    },
    _sxrFlushCardSave: async () => {
      events.push('save');
      if (saveReject) throw new Error('offline');
      if (saveOk) delete post._saveError;
      else post._saveError = 'save failed';
    },
    _sxrClientReadSpent() {},   // only a client link has a read to drop (client-first-month.js)
    _writeUiReportFailure: () => { events.push('gateway-report'); },
    _writeUiRecordFailure: () => {},
    _sxrRenderBody: () => {},
    _writeUiUseGatewayWhenReady: async () => {
      events.push(gateway ? 'route:comment:gateway' : 'route:comment:legacy');
      return gateway;
    },
    _writeUiNativeId: () => '',
    _writeUiTeam: component => component === 'graphic' ? 'graphics' : 'video',
    _writeUiBuildSourceRepair: () => ({}),
    _prodServerParentRef: (canon, parent) => parent, _prodComments: { rows: () => [] },
    _writeUiGatewayWithRepair: async intent => {
      events.push('gateway:comment');
      gatewayCalls.push(intent);
      return { ok: true, native_committed: true };
    },
    _writeUiIntentId: (surface, operation, parts) => [surface, operation].concat(parts || []).join(':'),
    _writeUiClassifyTargetless: async () => ({ skipped: true }),
    _sxrLegacyPostLinearComment: (url, body, author) => {
      events.push('legacy:comment');
      legacyCalls.push({ url, body, author });
    },
    Date,
    JSON,
    Object,
    Array,
    String,
    Promise
  };

  vm.createContext(context);
  // The writer answers source-only for a component with no work item of its
  // own (caption/title). Real predicate, not a stub. OPEN_REPAIRS 127.
  vm.runInContext(extract('_writeUiComponentHasWorkItem'), context);
  vm.runInContext(extract('_writeUiCommentRound'), context);
  // The review pane's error text reads the shipped failure-message table now.
  loadFailureSentence(context);
  vm.runInContext(extract('_sxrPostLinearComment'), context);
  vm.runInContext(extract('_sxrReviewRequestTweak'), context);
  context._sxrReviewRequestTweak(pid, 'video');
  for (let i = 0; i < 20 && context._sxrReviewState.saving[key] !== false; i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.strictEqual(context._sxrReviewState.saving[key], false, 'review tweak fixture must settle');
  return {
    events,
    legacyCalls,
    gatewayCalls,
    stagedLegacy,
    post,
    reviewState: context._sxrReviewState
  };
}

async function runKasperTweakCase({ gateway, saveOk }) {
  const events = [];
  const legacyStatusCalls = [];
  const legacyCommentCalls = [];
  const gatewayCalls = [];
  const pid = 'kasper-sample';
  const issue = 'https://linear.app/acme/issue/VID-3/kasper-sample';
  const post = {
    id: pid,
    linear_issue_id: issue,
    video_status: 'Kasper Approval',
    graphic_status: 'In Progress',
    status: 'Kasper Approval',
    video_comments: [],
    updated_at: '2026-07-16T14:00:00.000Z'
  };
  const item = { slug: 'fixtureclient', post };
  const context = {
    _isClientLink: false,
    sxrClientAnswerBegin: () => null, sxrClientAnswerMark: () => {}, sxrClientAnswerSaved: () => {}, sxrClientAnswerRefused: () => {}, sxrClientAnswerWaits: () => false, sxrClientAnswerFailed: () => {},   // a client link's own (292)
    sxrClientSlug: v => String(v || ''), _writeUiOnlineFirst: async () => {}, _sxrParkRequestIfAway: () => false,
    _sxrSaveInFlight: Object.create(null),
    _sxrKasperState: { saving: {}, errors: {}, drafts: {} },
    _kasperState: { sxrRepairs: [] },
    _sxrLinearPushChain: Object.create(null),
    _sxrKasperFindItem: () => item,
    _writeUiQueueDiagnostic: () => {},
    _sxrKasperRepaint: () => {},
    _writeUiPrincipalKey: () => 'staff:kasper:kasper',
    _kasperPersistCache: () => true,
    _sxrLinearUrlFor: row => row.linear_issue_id,
    _sxrCommentsFor: row => row.video_comments || [],
    _sxrMsgIsTweak: message => !!message.is_tweak,
    _writeUiUseGatewayWhenReady: async (_surface, meta) => {
      const operation = meta && meta.comment ? 'comment' : 'status';
      events.push('route:' + operation + ':' + (gateway ? 'gateway' : 'legacy'));
      return gateway;
    },
    _writeUiNativeId: () => '',
    _writeUiNativeStatus: value => String(value || '').trim().toLowerCase().replace(/\s+/g, '_'),
    _writeUiTeam: component => component === 'graphic' ? 'graphics' : 'video',
    _writeUiBuildSourceRepair: () => ({}),
    _prodServerParentRef: (canon, parent) => parent, _prodComments: { rows: () => [] },
    _writeUiGatewayWithRepair: async intent => {
      events.push('gateway:' + intent.operation);
      gatewayCalls.push(intent);
      return { ok: true, native_committed: true };
    },
    _writeUiIntentId: (surface, operation, parts) => [surface, operation].concat(parts || []).join(':'),
    _writeUiClassifyTargetless: async () => ({ skipped: true }),
    _writeUiGatewayError: (status, code) => Object.assign(new Error(code), { status, code }),
    _writeUiAdoptRepairAck: () => {},
    _writeUiAppendRepairRef: refs => refs,
    _writeUiRepairCompanions: () => [],
    _writeUiReconcileReplayStatus: async () => false,
    _writeUiCompleteSourceRepairRefs: async () => false,
    _writeUiRemoveCompletedRepairRefs: () => {},
    _writeUiReportFailure: () => { events.push('gateway-report'); },
    _writeUiRecordFailure: () => {},
    showNotify: title => { events.push('notify:' + title); },
    _sxrKasperPersist: async () => {
      events.push('save');
      if (!saveOk) throw new Error('save failed');
    },
    _sxrLegacyPushStatusToLinear: (url, status, meta) => {
      events.push('legacy:status');
      legacyStatusCalls.push({ url, status, component: meta && meta.component });
    },
    _sxrLegacyPostLinearComment: (url, body, author, meta) => {
      events.push('legacy:comment');
      legacyCommentCalls.push({ url, body, author, component: meta && meta.component });
    },
    Date,
    JSON,
    Object,
    Array,
    String,
    Promise
  };

  vm.createContext(context);
  vm.runInContext(extract('_writeUiComponentHasWorkItem'), context);
  vm.runInContext(extract('_writeUiCommentRound'), context);
  vm.runInContext(extract('_sxrPushStatusToLinear'), context);
  // The writer answers source-only for a component with no work item of its
  // own (caption/title). Real predicate, not a stub. OPEN_REPAIRS 127.
  vm.runInContext(extract('_writeUiComponentHasWorkItem'), context);
  vm.runInContext(extract('_writeUiCommentRound'), context);
  loadFailureSentence(context);
  vm.runInContext(extract('_sxrPostLinearComment'), context);
  // 290 is a module: it stamps 280's self-echo time through this setter.
  vm.runInContext(extract('_sxrSetLastLocalWriteAt'), context);
  vm.runInContext("if (typeof _sxrKasperReadFresh === 'undefined') globalThis._sxrKasperReadFresh = async () => ({}); if (typeof _kasperNotTheirs === 'undefined') globalThis._kasperNotTheirs = () => false; if (typeof _kasperSend === 'undefined') globalThis._kasperSend = async (send, fits) => { if (fits) await fits(); return send(); }; if (typeof _kasperSetSaveAlert === 'undefined') globalThis._kasperSetSaveAlert = () => {}; if (typeof _kasperPaintReview === 'undefined') globalThis._kasperPaintReview = () => {}; if (typeof SXR_REVIEW_COMPONENTS === 'undefined') globalThis.SXR_REVIEW_COMPONENTS = ['video', 'graphic']; if (typeof computeSampleOverallStatus === 'undefined') globalThis.computeSampleOverallStatus = () => 'In Progress'; if (typeof COMP_LABELS === 'undefined') globalThis.COMP_LABELS = { video: 'Video', graphic: 'Thumbnail', caption: 'Caption' };", context);   // OPEN_REPAIRS 316: the decision pre-check and alert seams (no fresh read here)
  vm.runInContext(extract('_sxrKasperApplyAndPersist'), context);
  await context._sxrKasperApplyAndPersist(pid, 'video', row => {
    const message = {
      id: 'kasper-comment-1', author: 'Kasper', role: 'kasper', is_tweak: true,
      audience: 'internal', round: 1, body: 'Please revise this cut'
    };
    row.video_comments = [message];
    row.video_status = 'Tweaks Needed';
    row.status = 'Tweaks Needed';
    return { video_status: row.video_status, status: row.status, video_tweaks: JSON.stringify(row.video_comments) };
  }, 'Please revise this cut', null);
  return { events, legacyStatusCalls, legacyCommentCalls, gatewayCalls };
}

(async () => {
  const flush = extract('_sxrFlushCardSave');
  assert(
    flush.indexOf('await _sxrPushStatusToLinear') < flush.indexOf('await _sxrUpsertFetch'),
    'enrolled gateway status commits stay before the Samples source save'
  );
  /* REWRITTEN 2026-09-22 (OPEN_REPAIRS 239). This asserted the direct legacy
     status send sits AFTER the source save is confirmed -- the ordering that
     kept a Linear notification from claiming a save that had not landed. The
     send is retired, so the ordering it needed is now guaranteed by there
     being nothing to order: this pins its absence, and the gateway-before-
     source assertion above still covers the live lane. */
  assert(
    !flush.includes('_sxrLegacyPushStatusToLinear('),
    'the direct legacy status transport is retired from the Samples save path'
  );

  const failedLegacy = await runCase({ gateway: false, saveOk: false });
  assert.deepStrictEqual(failedLegacy.events, ['route:legacy', 'save']);
  assert.strictEqual(failedLegacy.legacyCalls.length, 0, 'a failed Samples save must not notify legacy Linear');

  /* Was: events ['route:legacy', 'save', 'legacy'] with one recorded send.
     The unenrolled route still SAVES exactly as before; only the trailing
     Linear notification is gone (OPEN_REPAIRS 239). */
  const successfulLegacy = await runCase({ gateway: false, saveOk: true });
  assert.deepStrictEqual(successfulLegacy.events, ['route:legacy', 'save']);
  assert.deepStrictEqual(successfulLegacy.legacyCalls, []);

  const successfulGateway = await runCase({ gateway: true, saveOk: true });
  assert.deepStrictEqual(successfulGateway.events, ['route:gateway', 'gateway', 'save']);
  // A save that finishes one a background recovery found (OPEN_REPAIRS 904): the proven status is not sent again, a newer one is.
  const proven = await runCase({ gateway: true, saveOk: true, replay: { flightOwner: {}, settledStatus: { video_status: 'Approved' } } });
  assert.deepStrictEqual(proven.events, ['save']);
  const newer = await runCase({ gateway: true, saveOk: true, replay: { flightOwner: {}, settledStatus: { video_status: 'Client Approval' } } });
  assert.deepStrictEqual(newer.events, ['route:gateway', 'gateway', 'save']);
  assert.strictEqual(successfulGateway.gatewayCalls.length, 1, 'enrolled status uses the gateway before source IO');
  assert.strictEqual(successfulGateway.legacyCalls.length, 0, 'enrolled status never falls through to direct legacy transport');

  const reviewTweak = extract('_sxrReviewRequestTweak');
  assert(
    reviewTweak.indexOf('await _writeUiQueueDeferredLegacyTweak') < reviewTweak.indexOf('await _sxrFlushCardSave(pid)') &&
      reviewTweak.lastIndexOf('_writeUiFlushDeferredLegacyTweak') > reviewTweak.indexOf('if (current._saveError)'),
    'legacy review-tweak pairs are staged before source IO and drained only after source success'
  );
  const failedLegacyReview = await runReviewTweakCase({ gateway: false, saveOk: false });
  assert.deepStrictEqual(failedLegacyReview.events, ['route:comment:legacy', 'save']);
  assert.strictEqual(failedLegacyReview.legacyCalls.length, 0, 'a failed review-tweak save must not notify legacy Linear');
  const assertReviewFailureRestored = (result, expectedError) => {
    const reviewKey = 'review-sample|video';
    assert(result.post.video_status === 'Client Approval'
      && result.post.graphic_status === 'In Progress'
      && result.post.status === 'Client Approval'
      && result.post.video_comments.length === 0
      && result.post.client_video_approved_at === '2026-07-16T12:55:00.000Z'
      && result.post.client_graphic_approved_at === '2026-07-16T12:56:00.000Z'
      && result.post.kasper_approved_at === '2026-07-16T12:57:00.000Z'
      && result.post.updated_at === '2026-07-16T13:00:00.000Z'
      && result.reviewState.saving[reviewKey] === false
      && result.reviewState.drafts[reviewKey] === 'Please revise this cut'
      && result.reviewState.errors[reviewKey] === expectedError
      && result.reviewState.draftActionIds[reviewKey] === 'review-comment-1'
      && result.reviewState.errorActionIds[reviewKey] === 'review-comment-1',
    'failed review save restores every optimistic field and preserves the exact retry surface');
  };
  assertReviewFailureRestored(failedLegacyReview, 'save failed');
  const rejectedLegacyReview = await runReviewTweakCase({
    gateway: false,
    saveOk: false,
    saveReject: true
  });
  assert.deepStrictEqual(rejectedLegacyReview.events, [
    'route:comment:legacy', 'save', 'gateway-report'
  ]);
  assert.strictEqual(rejectedLegacyReview.legacyCalls.length, 0,
    'an offline-style rejected review save must not notify legacy Linear');
  assertReviewFailureRestored(rejectedLegacyReview, 'offline');
  /* Was: a trailing 'legacy:comment' send after the save. The change request
     still lands on the card and still saves; the notification is retired
     (OPEN_REPAIRS 239). */
  const successfulLegacyReview = await runReviewTweakCase({ gateway: false, saveOk: true });
  assert.deepStrictEqual(successfulLegacyReview.events,
    ['route:comment:legacy', 'save', 'source-gate:confirmed']);
  assert.strictEqual(successfulLegacyReview.legacyCalls.length, 0,
    'the change request saves and its source gate confirms, with no Linear send');
  /* KEPT AS IT WAS, and it matters more after OPEN_REPAIRS 239, not less.
     The flush this exercises no longer confirms a TEAM DELIVERY -- there is
     none -- but it still confirms the durable SOURCE GATE, and that can still
     fail. When it does, the reviewer's card is rolled back and their draft and
     action id are preserved for a retry that reuses the same comment id. That
     is the whole point of the checkpoint the retired branches must keep
     granting: without it a committed-but-unacknowledged upsert duplicates the
     note instead (PR 1245). An earlier revision of this PR asserted that the
     drop had nothing to act on, which was only true because the checkpoint had
     been dropped. */
  const terminalDropReview = await runReviewTweakCase({
    gateway: false,
    saveOk: true,
    terminalDrop: true
  });
  assert.deepStrictEqual(terminalDropReview.events, [
    'route:comment:legacy', 'save', 'terminal-drop', 'gateway-report'
  ]);
  assert(terminalDropReview.legacyCalls.length === 0
    && terminalDropReview.post.video_status === 'Client Approval'
    && terminalDropReview.reviewState.drafts['review-sample|video'] === 'Please revise this cut'
    && terminalDropReview.reviewState.draftActionIds['review-sample|video'] === 'review-comment-1',
  'an unconfirmed source gate rolls back, preserves the exact draft and action id for retry, and sends nothing');
  const successfulGatewayReview = await runReviewTweakCase({ gateway: true, saveOk: true });
  assert.deepStrictEqual(successfulGatewayReview.events, ['route:comment:gateway', 'gateway:comment', 'save']);
  assert.strictEqual(successfulGatewayReview.gatewayCalls.length, 1);
  assert.strictEqual(successfulGatewayReview.legacyCalls.length, 0);
  const distinctFollowup = await runReviewTweakCase({
    gateway: false,
    saveOk: true,
    pending: {
      delivered: true,
      comment_id: 'confirmed-comment-0',
      body: 'Earlier confirmed request',
      item: { source_gate: { comment_id: 'confirmed-comment-0' } }
    }
  });
  /* The trailing send is retired (OPEN_REPAIRS 239) and the flush now confirms
     the durable source gate instead; the fresh comment id and the normal
     source save, which are what this case is about, are unchanged. */
  assert.deepStrictEqual(distinctFollowup.events,
    ['route:comment:legacy', 'save', 'source-gate:confirmed']);
  assert(distinctFollowup.stagedLegacy
    && distinctFollowup.stagedLegacy.comment.id === 'review-comment-1'
    && distinctFollowup.stagedLegacy.body === 'Please revise this cut',
  'a distinct follow-up after confirmation stages a fresh comment id and saves normally');

  /* REWRITTEN 2026-09-22 (OPEN_REPAIRS 239). These two asserted the Kasper
     legacy status and comment sends sit AFTER `_sxrKasperPersist`, so neither
     could notify Linear about a persist that had not happened. Both sends are
     retired; the persist that was always the write's home is untouched, and
     the ordering is now moot because nothing follows it. Pinned absent. */
  const kasperTweak = extract('_sxrKasperApplyAndPersist');
  assert(
    !kasperTweak.includes('_sxrLegacyPushStatusToLinear(')
      && !kasperTweak.includes('_sxrLegacyPostLinearComment('),
    'the legacy Kasper status and comment transports are retired from the persist path'
  );
  assert(
    /await again\(\(\) => _sxrKasperPersist\(/.test(kasperTweak),
    'the Kasper source persist itself is untouched'
  );
  const failedLegacyKasper = await runKasperTweakCase({ gateway: false, saveOk: false });
  assert.deepStrictEqual(failedLegacyKasper.events, [
    'route:comment:legacy', 'route:status:legacy', 'save', 'notify:Save failed'
  ]);
  assert.strictEqual(failedLegacyKasper.legacyStatusCalls.length, 0);
  assert.strictEqual(failedLegacyKasper.legacyCommentCalls.length, 0);
  /* Was: two trailing sends after the persist. The Kasper action still routes
     legacy and still persists; both notifications are retired
     (OPEN_REPAIRS 239). */
  const successfulLegacyKasper = await runKasperTweakCase({ gateway: false, saveOk: true });
  assert.deepStrictEqual(successfulLegacyKasper.events, [
    'route:comment:legacy', 'route:status:legacy', 'save'
  ]);
  assert.strictEqual(successfulLegacyKasper.legacyStatusCalls.length, 0);
  assert.strictEqual(successfulLegacyKasper.legacyCommentCalls.length, 0);
  const successfulGatewayKasper = await runKasperTweakCase({ gateway: true, saveOk: true });
  assert.deepStrictEqual(successfulGatewayKasper.events, [
    'route:comment:gateway', 'gateway:comment', 'route:status:gateway', 'gateway:status', 'save'
  ]);
  assert.strictEqual(successfulGatewayKasper.gatewayCalls.length, 2);
  assert.strictEqual(successfulGatewayKasper.legacyStatusCalls.length, 0);
  assert.strictEqual(successfulGatewayKasper.legacyCommentCalls.length, 0);

  console.log('samples legacy save order tests passed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
