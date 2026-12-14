'use strict';
// Calendar Notes: "Mark done" on an old-style note (id c_..., kept only in the card's *_tweaks text) on a card whose
// link to its work item is ready. The page used to hand that row to the canonical resolve, which needs the native
// row's version and timestamp; the old-style row has neither, so the write died before any request and nothing
// changed. It must be marked done on the card's own copy, saved, and shown done at once.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
require('./helpers/single-file-index.js');
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const { extractFunction } = require('./helpers/extract-function.js');

function world() {
  const post = { id: 'card-1', video_deliverable_id: 'del-1' };
  let view = [
    { id: 'c_old', canonical: false, is_tweak: true, done: false, role: 'kasper', body: 'Tweaks are on Frame.' },
    { id: 'pc_new', canonical: true, can_resolve: true, is_tweak: true, done: false, version: 1, row_updated_at: 't' },
  ];
  const s = { lifecycle: [], saves: 0, renders: 0 };
  const ctx = {
    console, Promise, Set, Object, Array, String, Date, setTimeout: fn => fn(),
    document: { getElementById: () => null },
    calState: { posts: [post] }, _isClientLink: false, _calOpenCommentsPid: 'card-1', _calPendingEdits: {},
    _calCommentRole: () => 'kasper', _calCanResolveComment: () => true, _calMsgIsTweak: c => !!c.is_tweak,
    _calFindCompForCommentId: () => 'video', _calCommentsFor: () => view, _calLoadComments: () => view,
    _calSetCommentsFor: (p, comp, list) => { view = list; },
    _calStringifyComments: list => JSON.stringify(list), _calCurrentAuthor: () => 'staff',
    _calCanonicalCrosswalkPending: () => false, _calResolveLastTweak: () => {},
    _prodCanonicalCommentGate: () => ({ linked: true, ready: true }),
    _writeUiCommitCardCommentLifecycle: async (a, p, c, comment, action) => { s.lifecycle.push(comment.id + ':' + action); return null; },
    _writeUiNativeId: () => 'del-1', _calCaptureModalDrafts: () => {},
    _calRenderCommentsModal: () => { s.renders++; }, _calWatchNoteSave: () => { s.saves++; },
    _calRefreshCommentsBtn: () => {}, _calUpdateCardStatusDisplay: () => {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(extractFunction(INDEX, '_calReleaseCommentBusy'), ctx);
  vm.runInContext(extractFunction(INDEX, '_calToggleCommentDone'), ctx);
  return { ctx, post, s, view: () => view };
}
const tick = () => new Promise(r => setImmediate(r));
(async () => {
  const w = world();
  w.ctx._calToggleCommentDone('c_old');
  await tick();
  assert.deepEqual(w.s.lifecycle, [], 'an old-style note is not sent to the native resolve');
  assert.equal(w.view().find(c => c.id === 'c_old').done, true, 'the old-style note is done on the card at once');
  assert.equal(w.s.saves, 1, 'and it is saved');
  assert(w.s.renders >= 1, 'and the panel is redrawn');
  assert(JSON.parse(w.ctx._calPendingEdits['card-1'].video_tweaks).find(c => c.id === 'c_old').done, 'the saved text carries done');
  // A native note still takes the native path.
  const w2 = world();
  w2.ctx._calToggleCommentDone('pc_new');
  await tick();
  assert.deepEqual(w2.s.lifecycle, ['pc_new:resolve']);
  console.log('cal-legacy-note-mark-done: ok');
})().catch(e => { console.error(e); process.exit(1); });
