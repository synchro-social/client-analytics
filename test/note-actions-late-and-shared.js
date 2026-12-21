'use strict';
// Notes: a click that could not be saved for a while, two tabs, and a teammate changing the note meanwhile (found by the
// independent review of OPEN_REPAIRS 840). What someone did after the click wins over a click that waited long, and the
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
      assert.match(w.failure(), /FAILED delete write_conflict/, at('and the person is asked again'));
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
