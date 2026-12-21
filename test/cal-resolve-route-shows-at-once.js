'use strict';
// Notes, Calendar and Samples: picking where a resolved change request goes (for example Kasper Approval) shows the
// note done and the card's new status at once, and both save behind it. Refused before anything when the card has
// nothing to review. If only the note is refused later, it shows open again and the message says the card did move.
const assert = require('assert/strict');
const { makeWorld } = require('./helpers/note-actions-world.js');

(async () => {
  for (const surface of ['calendar', 'sxr']) {
    const at = m => surface + ': ' + m;
    const open = { surface, notes: [{ id: 'n1' }] };
    const w = makeWorld(open);
    w.toggle('n1');
    assert(w.chooser, at('the last open change request asks where the card goes'));
    assert.equal(w.shown('n1'), 'open', at('and nothing changes before the pick'));
    w.chooser.onChoose('kasper', ['n1']);
    assert.equal(w.shown('n1'), 'done', at('the note shows done at once'));
    assert.deepEqual(w.status, ['Kasper Approval'], at('the card shows Kasper Approval at once'));
    await w.settle();
    assert.equal(w.saved('n1'), 'done');
    assert.deepEqual(w.server.sent, ['resolve n1'], at('saved exactly once'));

    const stay = makeWorld(open);
    stay.toggle('n1');
    stay.chooser.onChoose('stay', ['n1']);
    await stay.settle();
    assert.equal(stay.saved('n1'), 'done');
    assert.deepEqual(stay.status, [], at('"don\'t change the status" moves nothing'));
    assert.equal(stay.post.video_status, 'Tweaks Needed');

    const blocked = makeWorld(open);
    blocked.block = 'There is no video link yet.';
    blocked.toggle('n1');
    blocked.chooser.onChoose('kasper', ['n1']);
    assert.equal(blocked.shown('n1'), 'open', at('with nothing to review the note stays open'));
    assert.deepEqual(blocked.status.concat(blocked.server.sent), [], at('and nothing is saved'));
    assert.equal(blocked.notices.length, 1, at('and the reason is given'));

    const no = makeWorld(open);
    no.server.failures.push({ status: 403, code: 'comment_forbidden' });
    no.toggle('n1');
    no.chooser.onChoose('kasper', ['n1']);
    await no.settle();
    assert.equal(no.shown('n1'), 'open', at('a refused note shows open again'));
    assert.match(no.failure(), /SENT-ON/, at('and the message says the card itself was sent on'));
  }
  console.log('resolve route shows at once checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
