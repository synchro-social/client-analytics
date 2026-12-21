'use strict';
// Notes: "Mark done" on an old-style note (id c_..., kept only in the card's *_tweaks text) on a card whose link to its
// work item is ready. The page used to hand that row to the canonical resolve, which needs the native row's version and
// timestamp; the old-style row has neither, so the write died before any request and nothing changed. It must be marked
// done on the card's own copy, saved, and shown done at once. The same for a card with no work item copy at all.
const assert = require('assert/strict');
const { makeWorld } = require('./helpers/note-actions-world.js');

(async () => {
  for (const surface of ['calendar', 'sxr']) {
    const notes = [{ id: 'c_old', canonical: false, body: 'Tweaks are on Frame.' }, { id: 'pc_new' }];
    const w = makeWorld({ surface, notes });
    w.toggle('c_old');
    await w.settle();
    assert.deepEqual(w.server.sent, [], 'an old-style note is not sent to the native resolve');
    assert.equal(w.stored('c_old'), 'done', 'the old-style note is done on the card at once');
    assert.equal(w.saves, 1, 'and it is saved');
    assert(w.draws >= 1, 'and the panel is redrawn');
    const pending = w.ctx[surface === 'calendar' ? '_calPendingEdits' : '_sxrPendingEdits']['card-1'];
    assert(JSON.parse(pending.video_tweaks).find(c => c.id === 'c_old').done, 'the saved text carries done');

    const native = makeWorld({ surface });
    native.toggle('n1');
    await native.settle();
    assert.deepEqual(native.server.sent, ['resolve n1'], 'a native note still takes the native path');

    const absent = makeWorld({ surface, link: 'absent' });
    absent.toggle('n1'); absent.remove('n2');
    await absent.settle();
    assert.equal(absent.stored('n1') + absent.stored('n2'), 'donedeleted', 'a card with no work item copy keeps its notes on the card');
    assert.deepEqual(absent.server.sent, []);
  }
  console.log('cal-legacy-note-mark-done: ok');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
