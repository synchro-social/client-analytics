'use strict';
// Calendar Notes: Mark done / Reopen on a native note shows the new state the moment it is clicked, while the save
// runs (owner, 3 Dec 2026: "the comment takes a long time to be marked as done"). The stored comment does not
// change until the server answers, and a refused save puts the old state back on screen.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
require('./helpers/single-file-index.js');
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const { extractFunction } = require('./helpers/extract-function.js');

function world(answer) {
  const post = { id: 'card-1', video_deliverable_id: 'del-1' };
  const view = [
    { id: 'pc_1', canonical: true, can_resolve: true, is_tweak: true, done: false, version: 1, row_updated_at: 't' },
    { id: 'pc_2', canonical: true, can_resolve: true, is_tweak: true, done: false, version: 1, row_updated_at: 't' },
  ];
  const s = { shown: [], release: null };
  const ctx = {
    console, Promise, Set, Object, Array, String, Date, setTimeout: fn => fn(),
    document: { getElementById: () => null },
    calState: { posts: [post] }, _isClientLink: false, _calOpenCommentsPid: 'card-1', _calPendingEdits: {},
    _calCommentRole: () => 'smm', _calCanResolveComment: () => true, _calMsgIsTweak: c => !!c.is_tweak,
    _calFindCompForCommentId: () => 'video', _calCommentsFor: () => view, _calLoadComments: () => view,
    _calSetCommentsFor: () => {}, _calStringifyComments: list => JSON.stringify(list), _calCurrentAuthor: () => 'staff',
    _calCanonicalCrosswalkPending: () => false, _calResolveLastTweak: () => {},
    _prodCanonicalCommentGate: () => ({ linked: true, ready: true }),
    _writeUiCommitCardCommentLifecycle: () => new Promise(r => { s.release = () => r(answer); }),
    _prodComments: { readCanonical: async () => ({}) }, _prodProjectCanonicalCardComments: async () => {},
    _writeUiPersistCanonicalCommentProjection: () => {},
    _writeUiNativeId: () => 'del-1', _calCaptureModalDrafts: () => {},
    _calRenderCommentsModal: () => { s.shown.push(ctx._calCommentsForView(post, 'video').find(c => c.id === 'pc_1').done); },
    _calRefreshCommentsBtn: () => {}, _calUpdateCardStatusDisplay: () => {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(extractFunction(INDEX, '_calReleaseCommentBusy'), ctx);
  vm.runInContext(extractFunction(INDEX, '_calToggleCommentDone'), ctx);
  vm.runInContext(extractFunction(INDEX, '_calCommentsForView'), ctx);
  return { ctx, post, s, view };
}
const tick = () => new Promise(r => setImmediate(r));
(async () => {
  // Accepted: done shows at once, the stored row is untouched until the answer.
  const ok = world({ ok: true });
  ok.ctx._calToggleCommentDone('pc_1');
  assert.equal(ok.s.shown[0], true, 'the note shows done the moment Mark done is clicked');
  assert.equal(ok.view[0].done, false, 'the stored note is not changed before the server answers');
  ok.s.release(); await tick(); await tick();
  assert.deepEqual(Object.keys(ok.post._calShownDone || {}), [], 'the shown state is dropped once the save answers');

  // Refused: the old state comes back on screen.
  const no = world(null);
  no.ctx._calToggleCommentDone('pc_1');
  assert.equal(no.s.shown[0], true, 'shown done at once');
  no.s.release(); await tick(); await tick();
  assert.equal(no.s.shown[no.s.shown.length - 1], false, 'a refused save shows the note open again');

  // The view never changes replies or other notes.
  const v = world(null);
  v.post._calShownDone = { pc_2: true };
  const shownView = v.ctx._calCommentsForView(v.post, 'video');
  assert.equal(shownView.find(c => c.id === 'pc_2').done, true, 'the picked note shows done');
  assert.equal(shownView.find(c => c.id === 'pc_1').done, false, 'other notes are unchanged');
  assert.equal(v.view[1].done, false, 'the stored list is not mutated');
  console.log('calendar mark done shows at once checks passed');
})().catch(e => { console.error(e); process.exit(1); });
