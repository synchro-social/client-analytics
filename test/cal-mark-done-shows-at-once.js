'use strict';
// Notes, Calendar and Samples: Mark done, Reopen and Delete show the moment they are clicked, and the save runs behind
// them (owner, 3 Dec 2026: "the comment takes a long time to be marked as done"; 21 Dec 2026: "I want things to be
// immediate"). The stored note does not change until the server answers; a background refresh cannot undo the click;
// a lost connection is retried without a word; only a real refusal puts the old state back, and says so with Retry.
const assert = require('assert/strict');
const { makeWorld, wait } = require('./helpers/note-actions-world.js');

(async () => {
  for (const surface of ['calendar', 'sxr']) {
    const at = m => surface + ': ' + m;
    {
      const w = makeWorld({ surface });
      let release; w.server.hold = new Promise(r => { release = r; });
      w.toggle('n1');
      assert.equal(w.shown('n1'), 'done', at('the note shows done the moment Mark done is clicked'));
      assert(w.draws >= 1, at('and the panel is redrawn'));
      assert.equal(w.stored('n1'), 'open', at('the stored note is not changed before the server answers'));
      assert.equal(w.shown('n2'), 'open', at('other notes are unchanged'));
      const old = w.rows();
      w.refresh(w.rows());
      assert.equal(w.shown('n1'), 'done', at('a refresh of the board while it saves does not undo the click'));
      release(); w.server.hold = null; await w.settle();
      assert.equal(w.saved('n1'), 'done', at('the server has it'));
      assert.equal(w.copies, 1, at('and the card\'s own copy is saved too, once'));
      w.refresh(old);
      assert.equal(w.shown('n1'), 'done', at('an older copy that lands after the save does not undo it either'));
      assert.equal(w.failure(), '', at('nothing is reported'));
      assert.equal(Object.keys(w.store).length, 0, at('nothing is left waiting in the browser'));
    }
    { // Someone reopens it later: the newer word wins over the click.
      const w = makeWorld({ surface });
      w.toggle('n1'); await w.settle();
      w.server.change('n1', { done: false });
      w.refresh(w.rows());
      assert.equal(w.shown('n1'), 'open', at('a later change by someone else is shown'));
    }
    { // Clicked again and again: what was picked last is what is saved.
      const w = makeWorld({ surface, notes: [{ id: 'n1' }, { id: 'n2' }] });
      for (const want of ['done', 'open', 'done']) { w.toggle('n1'); assert.equal(w.shown('n1'), want, at('every click counts')); }
      await w.settle();
      assert.equal(w.saved('n1'), 'done', at('done, open, done ends done'));
      w.toggle('n1'); w.toggle('n1'); w.toggle('n1');
      await w.settle();
      assert.equal(w.saved('n1'), 'open', at('and three more end open'));
    }
    { // A bad connection.
      const w = makeWorld({ surface });
      w.server.failures.push({ network: true }, { status: 503, code: 'unavailable' }, { network: true }, { network: true });
      w.toggle('n1');
      await w.settle();
      assert.equal(w.saved('n1'), 'done', at('four lost tries later it is saved'));
      assert.equal(w.failure() + w.toasts.length + w.recorded.length, '00', at('and nobody was told'));
    }
    { // Someone else touched the note first: a changed version is read again, and the click still lands.
      const w = makeWorld({ surface });
      w.server.change('n1', { body: 'Reworded' });
      w.toggle('n1');
      await w.settle();
      assert.equal(w.saved('n1'), 'done', at('a version conflict is read again and saved'));
    }
    { // A real refusal.
      const w = makeWorld({ surface });
      w.server.failures.push({ status: 403, code: 'comment_forbidden' });
      w.toggle('n1');
      assert.equal(w.shown('n1'), 'done');
      await w.settle();
      assert.equal(w.shown('n1'), 'open', at('a refused save shows the note open again'));
      assert.match(w.failure(), /FAILED resolve comment_forbidden/, at('and says so in the panel'));
      assert.deepEqual(w.recorded, ['comment_forbidden'], at('and it is in the failed saves log'));
      w.retry();
      assert.equal(w.shown('n1'), 'done', at('Retry shows it done at once'));
      await w.settle();
      assert.equal(w.saved('n1'), 'done');
      assert.equal(w.failure(), '', at('and the message is gone'));
    }
    { // Refused with the panel closed: a toast with Retry.
      const w = makeWorld({ surface });
      w.server.failures.push({ status: 403, code: 'comment_forbidden' });
      w.toggle('n1');
      w.ctx._calOpenCommentsPid = w.ctx._sxrOpenCommentsPid = null;
      await w.settle();
      assert.equal(w.toasts.length, 1, at('a refusal is told even when the panel is closed'));
      assert.equal(w.toasts[0].o.actionLabel, 'Retry');
    }
    { // Delete.
      const w = makeWorld({ surface });
      w.remove('n2');
      assert.equal(w.shown('n2'), 'deleted', at('a deleted note goes at once'));
      await w.settle();
      assert.equal(w.saved('n2'), 'deleted');
      const x = makeWorld({ surface });
      x.server.change('n2', { body: 'Words nobody here has read' });
      x.remove('n2');
      await x.settle();
      assert.equal(x.saved('n2'), 'open', at('words changed by someone else meanwhile are never deleted unseen'));
      assert.match(x.toasts[0].t, /someone changed its words/);
      assert(!(x.toasts[0].o || {}).onAction, at('no Retry that would delete words still unread'));
    }
    { // The page closes before the save: the next page finishes it.
      const w = makeWorld({ surface });
      w.server.hold = new Promise(() => {});
      w.toggle('n1');
      const kept = JSON.parse(Object.values(w.store)[0]);
      Object.values(kept).forEach(e => { e.beat = 0; });
      const next = makeWorld({ surface, storage: { [Object.keys(w.store)[0]]: JSON.stringify(kept) } });
      assert.equal(next.shown('n1'), 'done', at('after a reload the note still shows done'));
      await wait(30); await next.settle();
      assert.equal(next.saved('n1'), 'done', at('and it is saved'));
      const other = makeWorld({ surface, owner: 'staff-2', storage: { [Object.keys(w.store)[0]]: JSON.stringify(kept) } });
      assert.equal(other.shown('n1'), 'open', at('another person signed in here does not see or save it'));
      await wait(60);
      assert.equal(other.saved('n1'), 'open');
    }
  }
  console.log('mark done shows at once checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
