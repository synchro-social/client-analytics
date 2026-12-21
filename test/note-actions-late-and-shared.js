'use strict';
// Notes: a click that could not be saved for a while, two tabs, and a teammate changing the note meanwhile (found by the
// independent review of OPEN_REPAIRS 841). What someone did after the click wins over a click that waited long, and the
// person is told; the last click wins over an earlier one, whichever tab saves it; words nobody here has read are never
// deleted; an edit waits a little for its own note and then says so.
const assert = require('assert/strict');
const { makeWorld, wait } = require('./helpers/note-actions-world.js');
const MIN = 60 * 1000;
const KEY = 'sv-note-actions-v1';
const handOver = w => { const all = JSON.parse(w.store[KEY]); Object.values(all).forEach(e => { e.beat = 0; }); return { [KEY]: JSON.stringify(all) }; };

(async () => {
  for (const surface of ['calendar', 'sxr']) {
    const at = m => surface + ': ' + m;
    { // Offline for a long time; a teammate reworded the note meanwhile.
      const w = makeWorld({ surface });
      w.ctx.navigator.onLine = false;
      w.server.failures.push(...Array(3).fill({ network: true }));
      w.toggle('n1');
      await wait(20);
      assert.equal(w.shown('n1'), 'done', at('offline, the click stays on screen'));
      w.age(5 * MIN);
      w.server.change('n1', { body: 'Something new is wrong' });
      w.ctx.navigator.onLine = true;
      await w.settle();
      assert.equal(w.saved('n1'), 'open', at('the teammate\'s newer change is not written over'));
      w.refresh(w.rows());
      assert.equal(w.shown('n1'), 'open');
      assert.match(w.toasts[0].t, /someone changed it after your click/, at('and the person is told'));
    }
    { // The same wait with nobody touching the note: saved.
      const w = makeWorld({ surface });
      w.ctx.navigator.onLine = false;
      w.server.failures.push(...Array(3).fill({ network: true }));
      w.toggle('n1');
      w.age(5 * MIN);
      await wait(20);
      w.ctx.navigator.onLine = true;
      await w.settle();
      assert.equal(w.saved('n1'), 'done', at('a long wait alone loses nothing'));
      assert.equal(w.toasts.length, 0);
    }
    { // Two tabs: this one read the first click from storage, the other then changed its mind and closed.
      const a = makeWorld({ surface });
      a.server.hold = new Promise(() => {});
      a.toggle('n1');
      const b = makeWorld({ surface, storage: { [KEY]: a.store[KEY] } });
      assert.equal(b.shown('n1'), 'done');
      await wait(3);
      a.toggle('n1');
      b.store[KEY] = handOver(a)[KEY];
      b.tick();
      await b.settle();
      assert.equal(b.saved('n1'), 'open', at('the last choice is saved, not the first one'));
      assert.equal(b.shown('n1'), 'open');
    }
    { // Two tabs: this tab's save must not clear the other tab's newer click.
      const a = makeWorld({ surface });
      let release; a.server.hold = new Promise(r => { release = r; });
      a.toggle('n1');
      const all = JSON.parse(a.store[KEY]);
      Object.values(all).forEach(e => { e.at += 5; e.done = false; e.seq++; });
      a.store[KEY] = JSON.stringify(all);
      release(); a.server.hold = null;
      await wait(40);
      assert(a.store[KEY] && JSON.parse(a.store[KEY])[Object.keys(all)[0]].done === false, at('a newer click of another tab stays written down'));
    }
    { // The other tab was refused: this one shows the note as it is, not the click.
      const a = makeWorld({ surface });
      a.server.hold = new Promise(() => {});
      a.toggle('n1');
      const b = makeWorld({ surface, storage: { [KEY]: a.store[KEY] } });
      assert.equal(b.shown('n1'), 'done');
      delete b.store[KEY];
      b.tick();
      await wait(20);
      assert.equal(b.shown('n1'), 'open', at('a click the other tab lost is not shown here for long'));
    }
    { // Done, then Reopen, then the page closes before the first answer. The first save did land.
      const a = makeWorld({ surface });
      a.server.hold = new Promise(() => {});
      a.toggle('n1'); await wait(3); a.toggle('n1');
      const b = makeWorld({ surface, storage: handOver(a) });
      b.server.change('n1', { done: true });
      b.shown('n1');   // the page draws the note: the entry is read from storage
      await b.settle();
      assert.equal(b.saved('n1'), 'open', at('our own first save is not taken for someone else\'s change'));
      assert.equal(b.toasts.length, 0);
    }
    { // Done on words a teammate just changed, then Delete before the panel shows the new words.
      const w = makeWorld({ surface });
      w.server.change('n1', { body: 'Words nobody here has read' });
      const project = w.ctx._prodProjectCanonicalCardComments;
      w.ctx._prodProjectCanonicalCardComments = async (...a) => { await wait(60); return project(...a); };
      w.toggle('n1');
      await wait(40);
      w.remove('n1');
      await w.settle();
      assert.notEqual(w.saved('n1'), 'deleted', at('unread words are not deleted'));
      assert.match(w.toasts[0].t, /someone changed its words/, at('and the person is asked to read it again'));
    }
    { // A card that turns out to keep its notes on the card, changed by a teammate since an earlier visit's click.
      const a = makeWorld({ surface, link: 'unlooked' });
      a.toggle('n1');
      const left = handOver(a);
      const make = later => {
        const b = makeWorld({ surface, link: 'unlooked', storage: left });
        b.state.linked = false;
        b.refresh(b.rows().map(r => Object.assign(r, { canonical: false, updated_at: later ? new Date(Date.now() + 1000).toISOString() : r.updated_at })));
        b.shown('n1');
        return b;
      };
      const changed = make(true);
      await changed.settle();
      assert.equal(changed.stored('n1'), 'open', at('the teammate\'s newer copy stays'));
      assert.equal(changed.toasts.length, 1);
      const same = make(false);
      const started = Date.now();
      await same.settle();
      assert.equal(same.stored('n1'), 'done', at('without a change the click is saved on the card'));
      assert(Date.now() - started < 1000, at('at once, not after half a minute'));
    }
    { // Too old: taken back, and said.
      const a = makeWorld({ surface });
      a.server.hold = new Promise(() => {});
      a.toggle('n1');
      const all = JSON.parse(handOver(a)[KEY]);
      Object.values(all).forEach(e => { e.at -= 13 * 60 * MIN; });
      const b = makeWorld({ surface, storage: { [KEY]: JSON.stringify(all) } });
      b.shown('n1');
      await b.settle();
      assert.equal(b.saved('n1') + b.shown('n1'), 'openopen');
      assert.match(b.toasts[0].t, /could not be saved in 12 hours/, at('an expired click is not dropped in silence'));
    }
    { // A failure is the person's own, and goes when the note got there some other way.
      const w = makeWorld({ surface });
      w.server.failures.push({ status: 403, code: 'comment_forbidden' });
      w.toggle('n1');
      await w.settle();
      w.owner = 'staff-2';
      assert.equal(w.failure(), '', at('the next person signed in does not see it'));
      w.owner = 'staff-1';
      assert.match(w.failure(), /FAILED/);
      w.server.change('n1', { done: true });
      w.refresh(w.rows());
      w.shown('n1');
      assert.equal(w.failure(), '', at('done by someone else, there is nothing left to report'));
    }
    { // The card's link is looked up for so long that the save is tried again; the first answer comes after Reopen.
      const w = makeWorld({ surface, link: 'unlooked' });
      const project = w.ctx._prodProjectCanonicalCardComments;
      let first = true, answer;
      w.ctx._prodProjectCanonicalCardComments = async (...a) => { if (first) { first = false; await new Promise(r => { answer = r; }); } return project(...a); };
      w.toggle('n1');
      await wait(480);
      await w.settle();
      assert.equal(w.saved('n1'), 'done');
      w.refresh(w.rows());
      w.toggle('n1');
      await w.settle();
      answer();
      await wait(40);
      assert.equal(w.saved('n1'), 'open', at('a try that was given up on does not write over the last click'));
    }
    { // The card's own copy never gets its answer: the next click is still saved.
      const w = makeWorld({ surface });
      w.ctx._writeUiPersistCanonicalCommentProjection = () => new Promise(() => {});
      w.toggle('n1');
      await wait(30);
      w.toggle('n1');
      await wait(250);
      assert.equal(w.saved('n1'), 'open', at('a stuck copy does not hold up the next click'));
    }
    { // Marked done under the card's own id of the note, then reopened and deleted under the thread's id.
      const w = makeWorld({ surface, link: 'unlooked' });
      w.refresh(w.rows().map(r => Object.assign(r, { id: 'c_' + r.id, canonical: false, version: undefined })));
      w.toggle('c_n1');
      await w.settle();
      assert.equal(w.saved('n1') + w.shown('n1'), 'donedone');
      let release;
      w.server.hold = new Promise(r => { release = r; });
      w.toggle('n1');
      assert.equal(w.shown('n1'), 'open', at('Reopen shows at once under the note\'s other id'));
      release(); w.server.hold = null;
      await w.settle();
      assert.equal(w.saved('n1'), 'open');
      w.server.hold = new Promise(() => {});
      w.remove('n1');
      assert.equal(w.shown('n1'), 'deleted', at('and so does Delete'));
    }
    { // Another tab's click arrives while ours is saving, and that tab closes: ours finishes it.
      const a = makeWorld({ surface });
      let release;
      a.server.hold = new Promise(r => { release = r; });
      a.toggle('n1');
      await wait(3);
      const all = JSON.parse(a.store[KEY]);
      Object.values(all).forEach(e => { e.at += 5; e.done = false; e.seq++; e.beat = 0; e.send = null; });
      a.store[KEY] = JSON.stringify(all);
      release(); a.server.hold = null;
      await wait(60);
      a.tick();
      await a.settle();
      assert.equal(a.saved('n1') + a.shown('n1'), 'openopen', at('the click of a tab that closed is still saved'));
      assert.equal(a.toasts.length, 0, at('and not taken for someone else\'s change'));
      // The same, when ours was finished before the other tab, still on the older copy, was clicked and closed.
      const c = makeWorld({ surface });
      c.toggle('n1');
      const left = JSON.parse(c.store[KEY]);
      await c.settle();
      await wait(3);
      Object.values(left).forEach(e => { e.at = Date.now(); e.kind = 'delete'; e.beat = 0; e.send = null; });
      c.store[KEY] = JSON.stringify(left);
      c.tick();
      await c.settle();
      assert.equal(c.saved('n1'), 'deleted', at('a click on the older copy in a tab that closed is saved too'));
      assert.equal(c.toasts.length, 0);
    }
    { // A teammate deleted the note: said once, no Retry that can never work.
      const w = makeWorld({ surface });
      w.server.change('n1', { deleted: true });
      w.toggle('n1');
      await w.settle();
      assert.equal(w.failure(), '');
      assert.match(w.toasts[0].t, /was deleted by someone else/);
      await wait(10);
      assert.equal(w.shown('n1'), 'deleted', at('and the note goes from the screen'));
    }
    { // Signed out: the sign-in form is asked for once.
      const w = makeWorld({ surface });
      const send = w.ctx._writeUiGatewayWithRepair;
      let out = true;
      w.ctx._writeUiGatewayWithRepair = async x => { if (out) throw Object.assign(new Error('x'), { status: 401, code: 'credentials_required' }); return send(x); };
      w.toggle('n1');
      await wait(200);
      assert.equal(w.recorded.length, 1, at('one sign-in form, not one per try'));
      w.owner = '';
      w.tick();
      await wait(20);
      w.owner = 'staff-1';
      w.tick();
      await wait(60);
      assert.equal(w.recorded.length, 2, at('refused again after signing in: asked again'));
      out = false;
      w.tick();
      await w.settle();
      assert.equal(w.saved('n1'), 'done');
    }
    { // The card left the screen before its notes were read: looked up less and less, saved when it is back.
      const w = makeWorld({ surface, link: 'unlooked', notes: [{ id: 'n1', canonical: false }, { id: 'n2' }] });
      w.state.linked = false;
      let reads = 0;
      const read = w.ctx._prodComments.readCanonical;
      w.ctx._prodComments.readCanonical = async (...a) => { reads++; return read(...a); };
      w.toggle('n1');
      const posts = w.board.posts;
      w.board.posts = [];
      await wait(600);
      assert(reads < 8, at('not read every few seconds for hours: ' + reads));
      w.board.posts = posts;
      await w.settle();
      assert.equal(w.stored('n1'), 'done', at('back on screen, it is saved'));
    }
    { // Someone else signs in while the thread is being read for a retry: nothing is sent in their name.
      const w = makeWorld({ surface });
      const read = w.ctx._prodComments.readCanonical;
      let reading, go;
      const started = new Promise(r => { reading = r; });
      w.ctx._prodComments.readCanonical = async (...a) => { reading(); await new Promise(r => { go = r; }); return read(...a); };
      w.server.failures.push({ network: true });
      w.toggle('n1');
      await started;
      w.owner = 'staff-2';
      go();
      await wait(60);
      assert.equal(w.server.sent.length, 1, at('the next person signed in sends nothing of it'));
      assert.equal(w.saved('n1'), 'open');
      w.ctx._prodComments.readCanonical = read;
      w.owner = 'staff-1';
      w.tick();
      await w.settle();
      assert.equal(w.saved('n1'), 'done', at('it is saved once its own person is back'));
      assert.equal([...new Set(w.sentAs)].join(), 'staff-1');
    }
    { // A client link: a note saved on the card by a staff read says it can be resolved, but the client never does.
      const w = makeWorld({ surface });
      w.ctx._isClientLink = true;
      w.ctx._calCanResolveComment = w.ctx._sxrCanResolveComment = () => false;
      w.toggle('n1');
      await wait(20);
      assert.equal(w.stored('n1') + w.saved('n1') + w.saves + w.server.sent.length, 'openopen00', at('a client\'s click changes nothing, here or on the server'));
    }
    { // An edit waits for its own note only, and not for ever.
      const w = makeWorld({ surface });
      w.server.hold = new Promise(() => {});
      w.toggle('n1');
      const ready = id => w.ctx.engine.svNoteActsEditReady(surface, 'card-1', id, () => true);
      assert.equal(await ready('n2'), true, at('another note\'s save does not hold up an edit'));
      const now = Date.now;
      let ahead = 0;
      w.ctx.Date.now = () => now() + (ahead += 2000);
      assert.equal(await ready('n1'), false, at('its own note still saving: not yet, after ten seconds'));
      w.ctx.Date.now = now;
    }
  }
  console.log('note-actions-late-and-shared: ok');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
