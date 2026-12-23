'use strict';
/*
 * A card with two open change requests, the page's REAL note actions (src/index/196) and the REAL Notes handlers of
 * the Calendar or of Samples, against a small stand-in for the server that keeps notes with a version, like the live
 * one. Time runs 100 times faster, so the whole retry ladder ends in under a second.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
require('./single-file-index.js');
const { extractFunction } = require('./extract-function.js');

const ROOT = path.join(__dirname, '..', '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ENGINE = fs.readFileSync(path.join(ROOT, 'src', 'index', '196-note-actions.js.part'), 'utf8')
  .replace(/^import [\s\S]*?;\n/gm, '').replace(/^export \{[^}]*\};\n?/m, '');
const lift = name => {
  const src = extractFunction(INDEX, name);
  return INDEX.includes('async function ' + name + '(') && !/^async /.test(src) ? 'async ' + src : src;
};
const NAMES = {
  calendar: ['_calCommentsForView', '_calOpenTweaksForComp', '_calRedrawNotes', '_calNoteOnCard', '_calToggleCommentDone', '_calSetNoteDone', '_calDeleteComment', '_calResolveLastTweak'],
  sxr: ['_sxrOpenTweaksForComp', '_sxrRedrawNotes', '_sxrNoteOnCard', '_sxrToggleCommentDone', '_sxrSetNoteDone', '_sxrDeleteComment', '_sxrResolveLastTweak'],
};
const wait = ms => new Promise(r => setTimeout(r, ms));

/* link: 'ready' (notes read), 'unlooked' (nobody asked for the card's link yet), 'absent' (no work item copy).
   notes: the notes on the card, two open change requests unless given. */
function makeWorld({ surface = 'calendar', link = 'ready', notes = [{ id: 'n1' }, { id: 'n2' }], storage = {}, owner = 'staff-1' } = {}) {
  const p = surface === 'calendar' ? '_cal' : '_sxr';
  const server = { rows: new Map(), sent: [], failures: [], hold: null, busy: 0, most: 0 };
  const row = n => Object.assign({ canonical: true, component: 'video', parent_id: '', is_tweak: true, body: 'Note ' + n.id, done: false, deleted: false,
    can_resolve: true, can_delete: true, can_edit: true, version: 1, row_updated_at: '2026-01-01T00:00:01.000Z', updated_at: '2026-01-01T00:00:01.000Z' }, n);
  notes.forEach(n => { if (n.canonical !== false) server.rows.set(n.id, row(n)); });
  const cardCopy = () => notes.map(n => Object.assign({}, row(n), { canonical: false }));
  const serverRows = () => [...server.rows.values()].map(r => Object.assign({}, r));
  const state = { looked: link !== 'unlooked', linked: link !== 'absent' };
  const s = { server, state, onCard: null, draws: 0, saves: 0, status: [], toasts: [], notices: [], recorded: [], copies: 0, order: server.sent, confirm: null, chooser: null };
  const post = { id: 'card-1', name: 'Card one', status: 'Tweaks Needed', video_status: 'Tweaks Needed', video_deliverable_id: 'del-1' };
  let list = link === 'ready' ? serverRows().concat(notes.filter(n => n.canonical === false).map(row)) : cardCopy();
  let thread = [];
  const store = Object.assign({}, storage);
  const board = { posts: [post] };
  const commentsFor = () => list;
  const ctx = {
    console, Promise, Set, Map, Object, Array, String, Number, Date, JSON, Math, Error,
    setTimeout: (fn, ms) => setTimeout(fn, (ms || 0) / 100), clearTimeout,
    navigator: { onLine: true }, document: { getElementById: () => null, querySelectorAll: () => [] }, addEventListener() {},
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    calState: surface === 'calendar' ? board : { posts: [] }, sxrState: surface === 'sxr' ? board : { posts: [] },
    _isClientLink: false, _calOpenCommentsPid: null, _sxrOpenCommentsPid: null, _calPendingEdits: {}, _sxrPendingEdits: {},
    svRsStageOn: () => false, svRsCalSync() {}, svTrialChangeWithdraw() {}, svTrialRouted: () => false, _prodRender() {},
    _writeUiPrincipalKey: () => s.owner, _writeUiLegacyResumeOwner: () => (s.owner ? { principal: s.owner } : null), _writeUiTeam: () => 'video', _writeUiNativeId: q => q.video_deliverable_id,
    _writeUiIntentId: (a, b, parts) => [a, b].concat(parts).join(':'),
    _writeUiGatewayError: (status, code) => Object.assign(new Error(code), { status, code }),
    _writeUiReportFailure: (a, b, error) => s.recorded.push('report:' + error.code), _writeUiRecordFailure: (a, b, error) => s.recorded.push(error.code || error.message),
    _writeUiCommentActionFailureHtml: f => 'FAILED ' + f.action + ' ' + f.message + (f.sentOn ? ' SENT-ON' : ''),
    _calEscAttr: String, _jsAttrArg: v => JSON.stringify(v), showToast: (t, o) => s.toasts.push({ t, o }), showNotify: (t, m) => s.notices.push(t + ' ' + m),
    showConfirm: (t, m, cb) => { s.confirm = cb; },
    _prodCommentProvenanceKey: c => c.body, _prodCrosswalkInFlight: () => false,
    _prodCanonicalCommentGate: () => state.linked && state.looked ? { linked: true, ready: true, status: 'ready' }
      : { linked: false, ready: false, status: state.looked ? 'crosswalk_absent' : 'crosswalk_unresolved' },
    _prodProjectCanonicalCardComments: async () => {
      await wait(1);
      state.looked = true;
      if (state.linked) list = serverRows();
      return true;
    },
    _prodComments: {
      readCanonical: async () => { await wait(1); thread = serverRows(); return { status: 'ready', hasMore: false }; },
      rows: () => thread, adopt() {}, refresh() {},
    },
    _writeUiGatewayWithRepair: async ({ comment, requestId, legacyResumeOwner }) => {
      s.sentAs = (s.sentAs || []).concat(legacyResumeOwner && legacyResumeOwner.principal);
      server.busy++; server.most = Math.max(server.most, server.busy);
      server.sent.push(comment.action + ' ' + comment.id);
      s.requestIds = (s.requestIds || []).concat(requestId);
      try {
        if (server.hold) await server.hold; else await wait(2);
        const failure = server.failures.shift();
        if (failure) throw Object.assign(new Error(failure.code || 'Failed to fetch'), failure);
        const r = server.rows.get(comment.id);
        if (!r) throw Object.assign(new Error('entity_not_found'), { status: 404, code: 'entity_not_found' });
        if (r.version !== comment.expected_version || r.row_updated_at !== comment.expected_updated_at) throw Object.assign(new Error('write_conflict'), { status: 409, code: 'write_conflict' });
        server.change(comment.id, comment.action === 'delete' ? { deleted: true } : { done: comment.action === 'resolve' });
        return { ok: true, comment: Object.assign({}, server.rows.get(comment.id)) };
      } finally { server.busy--; }
    },
    _writeUiPersistCanonicalCommentProjection: async () => { s.copies++; },
    _writeUiCommitCardCommentLifecycle: async () => { throw new Error('the client path was used by staff'); }, _writeUiClientFrontDoorDelete() {}, _calV2Log() {},
    _calAutoResolveDestStatus: d => (d === 'kasper' ? 'Kasper Approval' : 'Client Approval'), _sxrAutoResolveDestStatus: d => (d === 'kasper' ? 'Kasper Approval' : 'Client Approval'),
    _calNotifyReviewBlock: (q, why) => s.notices.push(why),
  };
  s.owner = owner;
  server.change = (id, fields) => {
    const r = server.rows.get(id);
    const at = new Date(Date.parse('2026-01-01T00:00:01.000Z') + r.version * 1000).toISOString();
    Object.assign(r, fields, { version: r.version + 1, row_updated_at: at, updated_at: at });
  };
  const both = {
    CommentRole: () => 'smm', MsgIsTweak: c => !!c.is_tweak, CanDeleteComment: () => true, CanResolveComment: () => true,
    FindCompForCommentId: () => 'video', CommentsFor: commentsFor, LoadComments: commentsFor, CommentsForAction: commentsFor,
    SetCommentsFor: (q, comp, l) => { list = l; s.onCard = l; }, StringifyComments: l => JSON.stringify(l), CurrentAuthor: () => 'staff',
    WatchNoteSave: () => { s.saves++; }, RefreshCommentsBtn() {}, UpdateCardStatusDisplay() {}, CaptureModalDrafts() {},
    RenderCommentsModal: () => { s.draws++; }, TweakKept: () => false,
    ResolveDestRecommend: () => 'kasper', ResolveDestReason: () => '', ShowResolveDest: o => { s.chooser = o; }, ReviewBlockReason: () => s.block || '',
    ApplyAutoStatus: (pid, trigger, comp, dest) => { const q = board.posts[0]; q.video_status = dest === 'kasper' ? 'Kasper Approval' : 'Client Approval'; s.status.push(q.video_status); return true; },
  };
  for (const [name, fn] of Object.entries(both)) { ctx['_cal' + name] = fn; ctx['_sxr' + name] = fn; }
  ctx[p + 'OpenCommentsPid'] = 'card-1';
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ENGINE + '\n' + NAMES[surface].map(lift).join('\n')
    + '\nthis.engine = { svNoteActsView, svNoteActsFailureHtml, svNoteActRetry, svNoteActsEditReady, tick: _noteActsTick, acts: _noteActs };', ctx);
  return Object.assign(s, {
    ctx, post, board, store,
    // What the person sees.
    shown: id => { const c = ctx.engine.svNoteActsView(surface, 'card-1', list).find(x => x.id === id); return c && (c.deleted ? 'deleted' : c.done ? 'done' : 'open'); },
    stored: id => { const c = list.find(x => x.id === id); return c && (c.deleted ? 'deleted' : c.done ? 'done' : 'open'); },
    saved: id => { const r = server.rows.get(id); return r.deleted ? 'deleted' : r.done ? 'done' : 'open'; },
    toggle: id => ctx[p + 'ToggleCommentDone'](id),
    remove: id => { ctx[p + 'DeleteComment'](id); return s.confirm(); },
    failure: () => ctx.engine.svNoteActsFailureHtml(surface, 'card-1'),
    entry: () => [...ctx.engine.acts.values()][0],
    // As if the clicks were made this much earlier, here and in the browser's storage.
    age: ms => {
      ctx.engine.acts.forEach(e => { e.at -= ms; });
      const all = JSON.parse(store['sv-note-actions-v1'] || '{}');
      Object.values(all).forEach(e => { e.at -= ms; });
      store['sv-note-actions-v1'] = JSON.stringify(all);
    },
    tick: () => ctx.engine.tick(),
    retry: () => ctx.engine.svNoteActRetry([...ctx.engine.acts.values()].find(e => e.state === 'failed').key),
    // A background refresh: a new copy of the card, with the notes as the server had them at some earlier moment.
    refresh: rows => { board.posts[0] = Object.assign({}, board.posts[0]); list = rows; },
    rows: serverRows,
    settle: async () => {
      for (let i = 0; i < 400; i++) {
        await wait(5);
        if (![...ctx.engine.acts.values()].some(e => e.state === 'waiting' || e.state === 'copy')) return;
      }
      throw new Error('the note actions never settled');
    },
  });
}
module.exports = { makeWorld, wait };
