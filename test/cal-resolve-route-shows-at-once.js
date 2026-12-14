'use strict';
// Calendar Notes: picking where a resolved change request goes (for example Kasper Approval) shows the note done and
// the card's new status at once, while the saves run in the same order as before: resolve first, then the status.
// A refused resolve puts both back on screen and moves nothing.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
require('./helpers/single-file-index.js');
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const { extractFunction } = require('./helpers/extract-function.js');

function world(answer) {
  const post = { id: 'card-1', video_status: 'Tweaks Needed', status: 'Tweaks Needed' };
  const view = [{ id: 'pc_1', canonical: true, can_resolve: true, is_tweak: true, done: false }];
  const s = { order: [], statusShown: [], doneShown: [], release: null, opts: null };
  const ctx = {
    console, Promise, Object, Array, String, _isClientLink: false,
    calState: { posts: [post] }, _calOpenCommentsPid: 'card-1',
    _calOpenTweaksForComp: () => view.filter(c => !c.done),
    _calResolveDestRecommend: () => 'kasper', _calResolveDestReason: () => '',
    _calShowResolveDest: o => { s.opts = o; },
    _calReviewBlockReason: () => '', _calAutoResolveDestStatus: d => d === 'kasper' ? 'Kasper Approval' : 'Client Approval',
    showNotify: () => {},
    _prodCanonicalCommentGate: () => ({ linked: true, ready: true }),
    _calCommentsFor: () => view,
    _writeUiCommitCardCommentLifecycle: () => { s.order.push('resolve'); return new Promise(r => { s.release = () => r(answer); }); },
    _calOptimisticStatusShow: (pid, comp, next) => { s.statusShown.push(next); },
    _calApplyAutoStatus: () => { s.order.push('status'); return true; },
    _writeUiPersistCanonicalCommentProjection: async () => { s.order.push('save'); },
    _calWatchNoteSave: () => {}, _calRefreshCommentsBtn: () => {},
    _calUpdateCardStatusDisplay: () => { s.statusShown.push('stored'); },
    _calCaptureModalDrafts: () => {},
    _calRenderCommentsModal: () => { s.doneShown.push(ctx._calCommentsForView(post, 'video')[0].done); },
    _calCanonicalCrosswalkPending: () => false, _calResolveTweaksDone: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(extractFunction(INDEX, '_calReleaseCommentBusy'), ctx);
  vm.runInContext(extractFunction(INDEX, '_calResolveLastTweak'), ctx);
  vm.runInContext(extractFunction(INDEX, '_calCommentsForView'), ctx);
  return { ctx, post, s };
}
const tick = () => new Promise(r => setImmediate(r));
(async () => {
  const ok = world({ ok: true });
  ok.ctx._calResolveLastTweak('card-1', 'video', 'pc_1');
  const run = ok.s.opts.onChoose('kasper', ['pc_1']);
  assert.equal(ok.s.doneShown[0], true, 'the note shows done at once');
  assert.deepEqual(ok.s.statusShown, ['Kasper Approval'], 'the card shows Kasper Approval at once');
  assert.deepEqual(ok.s.order, ['resolve'], 'the status is not saved before the resolve answers');
  assert.equal(ok.post._calCommentActionBusy, true, 'the note buttons are held while the saves run');
  // The status / notes save puts a fresh copy of the card on screen while the hold is up (owner, 14 Dec 2026:
  // every note on the card then said "Notes are still loading" until a reload).
  const copy = Object.assign({}, ok.post);
  ok.ctx.calState.posts[0] = copy;
  ok.s.release(); await run;
  assert.deepEqual(ok.s.order, ['resolve', 'status', 'save'], 'same order as before: resolve, status, save');
  assert.equal(ok.post._calCommentActionBusy, false, 'and released when they answer');
  assert.equal(copy._calCommentActionBusy, false, 'the copy of the card now on screen is released too');

  const no = world(null);
  no.ctx._calResolveLastTweak('card-1', 'video', 'pc_1');
  const run2 = no.s.opts.onChoose('kasper', ['pc_1']);
  no.s.release(); await run2;
  assert.deepEqual(no.s.order, ['resolve'], 'a refused resolve moves no status');
  assert.equal(no.post._calCommentActionBusy, false, 'a refusal releases the note buttons');
  assert.equal(no.s.statusShown[no.s.statusShown.length - 1], 'stored', 'and the stored status is shown again');
  assert.equal(no.s.doneShown[no.s.doneShown.length - 1], false, 'and the note shows open again');
  console.log('resolve route shows at once checks passed');
})().catch(e => { console.error(e); process.exit(1); });
