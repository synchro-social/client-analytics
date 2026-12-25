'use strict';
/* Kasper's presses are written down before anything is sent, and sent until they land (306-core-kasper-presses). This runs
   that file on its own: two pages share one browser's storage and locks, and the clock is ours. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'src/index/306-core-kasper-presses.js.part'), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export \{[\s\S]*?\};\s*$/m, '');
const NAMES = ['_kasperBusyStart', '_kasperCardBusy', '_kasperPartSame', '_kasperPartSeen', '_kasperPressDone', '_kasperPressKeep', '_kasperPressStays',
  '_kasperPressTake', '_kasperPressWrite', '_kasperPressesKept', '_kasperPressesLeft', '_kasperSend', '_kasperSendCard', '_kasperSending'];
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function browser() {
  const store = {}, held = new Map();
  let room = Infinity;
  const localStorage = new Proxy(store, { get: (o, k) => ({
    getItem: key => (key in o ? o[key] : null), removeItem: key => { delete o[key]; },
    setItem: (key, v) => { if (String(v).length > room) throw new Error('QuotaExceededError'); o[key] = String(v); } })[k] ?? o[k] });
  const locks = {
    request: async (name, run) => { held.set(name, 1); try { return await run({ name }); } finally { held.delete(name); } },
    query: async () => ({ held: [...held.keys()].map(name => ({ name })), pending: [] }),
  };
  return { store, held, localStorage, locks, tight: n => { room = n; } };
}
function page(b, o = {}) {
  const clock = { now: o.now || Date.parse('2026-01-05T09:00:00Z') }, timers = [], heard = {};
  let freed = 0;
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [clock.now])); } static now() { return clock.now; } }
  const context = { Date: FakeDate, Math, JSON, Object, Set, Map, Promise, Error, Number, String, Array, RegExp,
    localStorage: b.localStorage, navigator: { locks: b.locks },
    window: Object.assign({ addEventListener: (n, f) => (heard[n] = heard[n] || new Set()).add(f), removeEventListener: (n, f) => heard[n] && heard[n].delete(f) }, o.window),
    setTimeout: (f, ms) => { const t = { f, at: clock.now + ms }; timers.push(t); return t; }, clearTimeout: t => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
    _writeUiPrincipalKey: () => (o.who == null ? 'staff:1:admin' : o.who), _writeUiGatewayError: (status, code) => Object.assign(new Error(code), { status, code }), _writeUiFreeRebuildableStorage: () => { freed++; if (o.onFull) o.onFull(); },
    _writeRefusalIsNetworkFailure: e => !e.status && !e.code && e.name === 'TypeError' && e.message === 'Failed to fetch' };
  vm.createContext(context);
  vm.runInContext(SRC + '\nthis.api = { ' + NAMES.join(', ') + ' };', context);
  // Runs the next timer, as time would.
  const tick = async () => { const t = timers.sort((x, y) => x.at - y.at).shift(); if (!t) return 0; const wait = t.at - clock.now; clock.now = t.at; t.f(); await settle(); return wait; };
  return Object.assign(context.api, { clock, timers, tick, online: async () => { [...(heard.online || [])].forEach(f => f()); await settle(); }, freed: () => freed, listeners: () => (heard.online || new Set()).size });
}
const plain = v => JSON.parse(JSON.stringify(v));
const press = o => Object.assign({ act: 'approve', pid: 'p1', slug: 'x', comps: ['video'] }, o);

(async () => {
  const failing = (codes, done) => { let n = 0; const send = async () => { const c = codes[Math.min(n++, codes.length - 1)]; if (c === 'ok') return done || 'ok'; throw c; }; return Object.assign(send, { count: () => n }); };
  const E = o => Object.assign(new Error('x'), o), cut = Object.assign(new Error('Failed to fetch'), { name: 'TypeError' });
  // ---- written down, and off again
  {
    const b = browser(), a = page(b);
    const item = { post: { id: 'p1' } }; item.self = item;   // the live card is a ring: it must never be written
    const one = a._kasperPressKeep(press({ item }));
    assert.equal(Object.keys(b.store).length, 1);
    assert.deepEqual(plain(a._kasperPressesKept()).map(p => [p.act, p.pid, p.item]), [['approve', 'p1', undefined]]);
    assert.equal(one.item, item);
    assert.ok(a._kasperSending());
    await settle();
    assert.equal(b.held.size, 1, 'a page with a press on its way holds its lock');
    a._kasperPressDone(one); a._kasperPressDone(one); a._kasperPressDone(null);
    await settle();
    assert.equal(Object.keys(b.store).length, 0);
    assert.equal(b.held.size, 0, 'and lets go of it once nothing is on its way');
    assert.ok(!a._kasperSending());
    const two = a._kasperPressKeep(press()); await settle();
    assert.equal(b.held.size, 1); a._kasperPressDone(two);
  }
  // ---- a page that is gone leaves its presses; one that is open keeps them
  {
    const b = browser(), a = page(b);
    a._kasperPressKeep(press({ pid: 'late' })); a.clock.now -= 5000;
    a._kasperPressKeep(press({ pid: 'early' })); await settle();
    const c = page(b, { now: a.clock.now + 9000 });
    assert.deepEqual(plain(await c._kasperPressesLeft()), [], 'the other page still has them');
    b.held.clear();   // that page is closed
    const left = await c._kasperPressesLeft();
    assert.deepEqual(plain(left).map(p => p.pid), ['early', 'late'], 'oldest first');
    const d = page(b, { now: c.clock.now }), same = await d._kasperPressesLeft();
    assert.ok(c._kasperPressTake(left[0]));
    assert.ok(!d._kasperPressTake(same[0]), 'only one page takes a press');
    assert.ok(d._kasperPressTake(same[1]));
    c._kasperPressDone(left[0]);
    assert.ok(!d._kasperPressTake(same[0]), 'a press that is done is not taken');
    assert.deepEqual(plain(await c._kasperPressesLeft()), []);
    assert.equal(Object.keys(b.store).length, 1);
  }
  // ---- another person's, an old one, a broken one, another board's
  {
    const b = browser(), a = page(b);
    a._kasperPressKeep(press()); b.held.clear();
    assert.deepEqual(plain(await page(b, { who: 'staff:2:smm' })._kasperPressesLeft()), []);
    assert.deepEqual(plain(await page(b, { window: { __svAlfredBoard: true } })._kasperPressesLeft()), []);
    assert.equal(Object.keys(b.store).length, 1, 'theirs stay');
    assert.equal((await page(b)._kasperPressesLeft()).length, 1);
    assert.equal((await page(b, { now: a.clock.now + 8 * 864e5 })._kasperPressesLeft()).length, 0);
    assert.equal(Object.keys(b.store).length, 0, 'an old one goes');
    b.store['syncview_kasper_press_v1:x'] = '{broken'; b.store.other = 'kept';
    page(b)._kasperPressesKept();
    assert.deepEqual(Object.keys(b.store), ['other']);
  }
  // ---- somebody else signs in while it waits: nothing goes under their name, and it stays for the one who pressed
  {
    const b = browser(), who = {}, a = page(b, who), send = failing([cut, 'ok']);
    const one = a._kasperPressKeep(press());
    const out = a._kasperSend(send).catch(e => e); await settle();
    who.who = 'staff:2:smm'; await a.tick();
    assert.equal((await out).code, 'repair_principal_conflict'); assert.equal(send.count(), 1);
    assert.ok(a._kasperPressStays('p1') && !a._kasperPressStays('p2'));
    a._kasperPressDone(one); assert.ok(!a._kasperPressStays('p1') && !a._kasperSending());
    assert.deepEqual(plain(await a._kasperPressesLeft()), [], 'not theirs to send');
    who.who = undefined;
    assert.equal((await a._kasperPressesLeft()).length, 1, 'back in the same page: it is taken up');
    // a later request of the same press, and one whose sign-in is only being checked again
    who.who = 'staff:2:smm'; assert.equal((await a._kasperSend(send, null, 'staff:1:admin').catch(e => e)).code, 'repair_principal_conflict'); assert.equal(send.count(), 1);
    who.who = ''; const waits = a._kasperSend(send, null, 'staff:1:admin'); await settle(); await a.tick(); assert.equal(send.count(), 1);
    who.who = undefined; await a.tick(); assert.equal(await waits, 'ok');
  }
  // ---- a Scrap left by a page from before this file
  {
    const b = browser(), a = page(b), old = o => JSON.stringify(Object.assign({ pid: 'p9', slug: 'x', noteId: 'n9', at: a.clock.now - 5000, owner: 'staff:1:admin' }, o));
    const key = 'syncview_kasper_scrap_pending_v1:p9';
    b.store[key] = old();
    assert.deepEqual(plain(await a._kasperPressesLeft()), [], 'its page may still be at it');
    assert.deepEqual(plain(await page(b, { window: { __svAlfredBoard: true } })._kasperPressesLeft()), []);
    b.store[key] = old({ gone: true });
    const left = await a._kasperPressesLeft();
    assert.deepEqual(plain(left).map(p => [p.act, p.pid, p.slug, p.noteId, p.comps]), [['scrap', 'p9', 'x', 'n9', []]]);
    assert.ok(!(key in b.store) && a._kasperPressTake(left[0])); a._kasperPressDone(left[0]);
    assert.equal(Object.keys(b.store).length, 0);
  }
  // ---- a full store
  {
    const b = browser(), a = page(b, { onFull: () => b.tight(Infinity) });
    b.tight(10); a._kasperPressKeep(press());
    assert.equal(a.freed(), 1); assert.equal(Object.keys(b.store).length, 1);
    const never = page(b); b.tight(10);
    const kept = never._kasperPressKeep(press());   // it is still sent
    assert.ok(never._kasperSending()); never._kasperPressDone(kept); assert.ok(!never._kasperSending());
  }
  // ---- the cards with a save running
  {
    const a = page(browser()), one = a._kasperBusyStart('p1'), two = a._kasperBusyStart('p1');
    one(); one();
    assert.ok(a._kasperCardBusy('p1')); two();
    assert.ok(!a._kasperCardBusy('p1') && !a._kasperSending());
  }
  // ---- is the part still what he answered?
  {
    const a = page(browser()), at = new Date(a.clock.now).toISOString(), before = new Date(a.clock.now - 1000).toISOString(), after = new Date(a.clock.now + 1000).toISOString();
    const post = { video_status: 'Kasper Approval', video_status_at: null, asset_url: 'https://one', caption: 'Words', caption_status: 'Kasper Approval' };
    const p = { at, seen: { video: a._kasperPartSeen(post, 'video'), caption: a._kasperPartSeen(post, 'caption') } };
    const same = (comp, change) => a._kasperPartSame(plain(p), comp, Object.assign({}, post, change));
    assert.ok(same('video', {})); assert.ok(same('video', { caption: 'Other words' }), 'another part does not count');
    assert.ok(!same('video', { video_status: 'Client Approval' })); assert.ok(!same('video', { asset_url: 'https://two' })); assert.ok(!same('caption', { caption: 'Other words' }));
    assert.ok(same('video', { video_status_at: before }), 'sent to him before he pressed');
    assert.ok(!same('video', { video_status_at: after }), 'sent to him again since');
    assert.ok(!a._kasperPartSame({ at, seen: {} }, 'video', post));
    const approved = { at, act: 'change', seen: { caption: Object.assign({}, p.seen.caption, { status: 'Client Approval' }) } };
    assert.ok(a._kasperPartSame(approved, 'caption', post), 'a change he asked for over his own approval, which never landed');
    assert.ok(!a._kasperPartSame(approved, 'caption', Object.assign({}, post, { caption: 'Other words' })) && !a._kasperPartSame(Object.assign({}, approved, { act: 'approve' }), 'caption', post));
    const undone = Object.assign(plain(p), { seen: Object.assign(plain(p.seen), { video: Object.assign({}, p.seen.video, { undone: a.clock.now + 5000 }) }) }), later = ms => ({ video_status_at: new Date(a.clock.now + ms).toISOString() });
    assert.ok(a._kasperPartSame(undone, 'video', Object.assign({}, post, later(1000))), 'the later time is his own Undo landing');
    assert.ok(!a._kasperPartSame(undone, 'video', Object.assign({}, post, later(6000))), 'but not one long after it');
    assert.ok(!a._kasperPartSame(undone, 'video', Object.assign({}, post, later(1000), { asset_url: 'https://two' })), 'and never another cut');
  }
  // ---- sent again until it lands
  {
    const a = page(browser()), send = failing([cut, E({ network: true }), E({ calWriteHeld: true, status: 503, code: 'authority_unavailable' }), 'ok']);
    const out = a._kasperSend(send); await settle();
    assert.deepEqual([await a.tick(), await a.tick(), await a.tick()], [1000, 3000, 8000]);
    assert.equal(await out, 'ok'); assert.equal(send.count(), 4); assert.equal(a.listeners(), 0);
  }
  {   // no answer for an hour: still sending, and at once when the connection is back
    const a = page(browser()); let up = false, n = 0;
    const out = a._kasperSend(async () => { n++; if (!up) throw cut; return 'landed'; }); await settle();
    const t0 = a.clock.now; while (a.clock.now - t0 < 36e5) await a.tick();
    assert.ok(n > 50 && n < 80, 'no more than about once a minute: ' + n);
    up = true; const before = a.clock.now; await a.online();
    assert.equal(await out, 'landed'); assert.equal(a.clock.now, before); assert.equal(a.timers.length, 0);
  }
  {   // the server says it cannot: a minute, then he is told
    const a = page(browser()), send = failing([E({ status: 503, code: 'write_failed' })]);
    let told = null; a._kasperSend(send).catch(e => { told = e; }); await settle();
    const t0 = a.clock.now; while (!told && a.timers.length) await a.tick();
    assert.equal(told.code, 'write_failed'); assert.ok(a.clock.now - t0 >= 60000 && a.clock.now - t0 <= 62000); assert.equal(send.count(), 7);
  }
  for (const e of [E({ status: 409, code: 'write_conflict' }), E({ status: 400 }), E({ status: 503, calWritePaused: true }), E({ status: 507, code: 'repair_storage_unavailable' }),
    E({ status: 503, code: 'status_commit_required' }), E({ network: true, _kasperConflict: {} }), E({ status: 503, noTransportRetry: true }), new TypeError('x is not a function'), E({ status: 401, code: 'credentials_required' })]) {
    const a = page(browser()), send = failing([e]);
    await assert.rejects(a._kasperSend(send), x => x === e); assert.equal(send.count(), 1, 'a real answer is not asked for again');
  }
  {   // the check before each try
    const a = page(browser()), send = failing([cut, 'ok']); let n = 0;
    const out = a._kasperSend(send, async () => { if (n++) throw E({ _kasperConflict: { fields: [] } }); }).catch(e => e); await settle(); await a.tick();
    assert.ok((await out)._kasperConflict); assert.equal(send.count(), 1);
  }
  {   // the card's own save: an answer that says later is asked for again, and the last one is handed on
    const a = page(browser()); let n = 0;
    const out = a._kasperSendCard(async () => ({ status: ++n < 3 ? 503 : 200, n })); await settle(); await a.tick(); await a.tick();
    assert.equal((await out).n, 3);
    const b = page(browser()); let last = null, m = 0;
    b._kasperSendCard(async () => ({ status: 503, n: ++m })).then(r => { last = r; }); await settle();
    while (!last && b.timers.length) await b.tick();
    assert.deepEqual([last.status, last.n], [503, m]);
    assert.equal((await b._kasperSendCard(async () => ({ status: 409 }))).status, 409);
  }
  console.log('ok: kasper press memory');
})().catch(e => { console.error(e); process.exit(1); });
