'use strict';
/*
 * Kasper's first press on a card was refused when his browser store was nearly full.
 *
 * 30 Nov 2026: his store read 95 to 100 percent full. After a part's status had gone through, the board wrote its
 * own copy of every card to the store, the write threw, and the save was reported as "NOT saved" although the status
 * had landed. He pressed again; the card got a second change request.
 *
 * The board's cache write now (1) frees the caches the server rebuilds, including the per-client calendar displays,
 * and (2) if there is still no room, keeps only the cards that must stay (a decision not yet saved, a repair, a
 * draft, an unacted alert) and drops the history, before it ever says "no room".
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'src/index/305-core-kasper-shared.js.part'), 'utf8');
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };

const start = src.indexOf('function _kasperCardMustStay');
const end = src.indexOf('/* A Kasper save that did NOT land');
ok(start > 0 && end > start, 'the cache functions are in the fragment');
const code = src.slice(start, end);

function run(cap, freeable) {
  const store = new Map();
  const size = () => { let n = 0; store.forEach((v, k) => { n += k.length + v.length; }); return n; };
  const localStorage = {
    setItem(k, v) { const old = store.get(k) || ''; if (size() - old.length + v.length > cap) throw new Error('QuotaExceededError'); store.set(k, v); },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    removeItem(k) { store.delete(k); },
  };
  freeable.forEach(([k, v]) => store.set(k, v));
  const big = 'x'.repeat(2000);
  const mk = (id, extra) => Object.assign({ post: { id, big }, client: 'c', slug: 'c', smm: '' }, extra || {});
  const state = {
    items: [mk('a'), mk('b'), mk('keep', { _touchedComps: new Set(['video']) }), mk('c')],
    history: [{ big }], dismissed: {}, closed: {}, saveAlerts: {}, smmByClient: new Map(), sxrRepairs: [],
  };
  const ctx = { localStorage, _kasperState: state, svTrialToSave: () => undefined,   // no trial cards here
     KASPER_CACHE_KEY: 'k', Date, JSON, Object, Array, Set, Map, String,
    _writeUiFreeRebuildableStorage() { for (const k of [...store.keys()]) if (/^syncview_calCache_v2:/.test(k)) store.delete(k); } };
  vm.createContext(ctx);
  vm.runInContext(code + ';this.persist=_kasperPersistCache;', ctx);
  return { ok: ctx.persist(), saved: store.get('k') ? JSON.parse(store.get('k')) : null, store };
}

let r = run(1e6, []);
ok(r.ok && r.saved.items.length === 4 && r.saved.history.length === 1, 'room to spare: everything is kept, as before');

r = run(12000, [['syncview_calCache_v2:x', 'y'.repeat(9000)]]);
ok(r.ok && r.saved.items.length === 4, 'rebuildable display caches are freed first and the full copy fits');
ok(!r.store.has('syncview_calCache_v2:x'), 'the display cache was dropped');

r = run(4000, []);
ok(r.ok, 'no room for the full copy: the write still succeeds instead of refusing the save');
ok(r.saved && r.saved.items.length === 1 && r.saved.items[0].post.id === 'keep', 'only the card that must stay is kept');

r = run(10, []);
ok(r.ok === false, 'a store with no room at all still reports false');

if (failures) { console.error(failures + ' failed'); process.exit(1); }
console.log('kasper-cache-slim-persist: all ok');
