'use strict';
/*
 * REGRESSION GUARD: several clicks on one card's notes never race each other, on Samples and on the Calendar.
 *
 * Run:  node test/samples-notes-lifecycle-busy.js
 *
 * OPEN_REPAIRS 404 (2026-10-10): a second click while the first was saving was refused by the server
 * (canonical_comment_read_required). The first fix held every note button on the card until the save was back, and that
 * hold is what people met as "Notes are still loading" (owner, 14 and 21 Dec 2026). Now every click is taken and shown,
 * and the saves go out one at a time, in the order clicked.
 */
const assert = require('assert/strict');
const { makeWorld } = require('./helpers/note-actions-world.js');

(async () => {
  for (const surface of ['sxr', 'calendar']) {
    const w = makeWorld({ surface, notes: [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }, { id: 'n4' }] });
    let release; w.server.hold = new Promise(r => { release = r; });
    w.toggle('n1'); w.toggle('n2'); w.remove('n3');
    assert.deepEqual(['n1', 'n2', 'n3', 'n4'].map(w.shown), ['done', 'done', 'deleted', 'open'], surface + ': all three show at once');
    assert.deepEqual(w.server.sent, ['resolve n1'], surface + ': one save at a time');
    release(); w.server.hold = null;
    await w.settle();
    assert.deepEqual(w.server.sent, ['resolve n1', 'resolve n2', 'delete n3'], surface + ': the rest follow in the order clicked');
    assert.equal(w.server.most, 1, surface + ': never two at once');
    assert.equal(w.copies, 1, surface + ': the card\'s own copy is saved once for all of them');
    assert.equal(w.failure(), '', surface + ': and none is refused');

    // One refused note does not hold up the others.
    const x = makeWorld({ surface, notes: [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }] });
    x.server.failures.push({ status: 403, code: 'comment_forbidden' });
    x.toggle('n1'); x.toggle('n2');
    await x.settle();
    assert.equal(x.saved('n1') + x.saved('n2'), 'opendone', surface + ': the refused one stays open, the next is saved');

    // The same request asked again after a lost answer is the same request: the server can tell it is a repeat.
    const y = makeWorld({ surface });
    y.server.failures.push({ network: true });
    y.toggle('n1');
    await y.settle();
    assert.equal(new Set(y.requestIds).size, 1, surface + ': a retry carries the same request id');
  }
  console.log('samples-notes-lifecycle-busy: clicks on one card are saved one at a time, and none is lost ✅');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
