'use strict';
/*
 * Marking the LAST open change-request done asks where the card goes FIRST and only resolves on a pick: closing the
 * chooser must leave the change-request exactly as it was.
 *
 * Run:  node test/comment-resolve-defer.js   (exit 0 = all good)
 *
 * BUG (history). _calToggleCommentDone marked the note done, queued the save and redrew (the comment vanished), THEN
 * opened the chooser. Closing left the comment resolved ("it disappears before I can choose; if I cancel there's no
 * comment anymore"). Run here on the page's real handlers, on the Calendar and on Samples. (The chooser itself is
 * proven by qa/probes/p62_modal_resolve_delete.js and friends.)
 */
const assert = require('assert/strict');
const { makeWorld, wait } = require('./helpers/note-actions-world.js');

(async () => {
  for (const surface of ['calendar', 'sxr']) {
    for (const link of ['ready', 'absent', 'unlooked']) {
      const at = m => surface + ', link ' + link + ': ' + m;
      const w = makeWorld({ surface, link, notes: [{ id: 'n1' }, { id: 'n2', done: true }] });
      w.toggle('n1');
      assert(w.chooser, at('the last open change request opens the chooser'));
      assert.equal(w.chooser.openTweaks.map(t => t.id).join(), 'n1', at('with that request'));
      await wait(20); // closed: onChoose is never called
      assert.equal(w.shown('n1'), 'open', at('closed without a pick, the request is still open'));
      assert.equal(w.saves + w.server.sent.length + w.status.length, 0, at('and nothing was saved'));
      w.chooser.onChoose('kasper', ['n1']);
      assert.equal(w.shown('n1'), 'done', at('a pick marks it done'));
      assert.deepEqual(w.status, ['Kasper Approval'], at('and moves the card'));

      const two = makeWorld({ surface, link });
      two.toggle('n1');
      assert.equal(two.chooser, null, at('with another request still open there is no question'));
      assert.equal(two.shown('n1'), 'done', at('it is done at once'));
      two.toggle('n2');
      assert(two.chooser, at('the second one is then the last, even while the first is still saving'));
    }
  }
  console.log('All comment-resolve-defer checks passed.');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
