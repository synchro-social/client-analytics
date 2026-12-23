/*
 * The "is saving on" read before a card save (9 Dec 2026, Alfred's board).
 *
 * The server answered these reads in 30 ms, but the page was frozen by a big redraw, so its 4 s timer fired late and
 * the save failed with "took too long" (and after four tries, "did not go through"). Checked here, offline:
 *   1. a timer that fires late (frozen page) gives the read a short grace, and the answer that was waiting is used;
 *   2. a read that is truly slow still fails, as before;
 *   3. after two failed reads a save may use the last good answer from the past 10 minutes, only if it listed the client;
 *   4. a fresh answer that does not list the client still pauses at once; with no good answer the save is still held.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '../src/index/120-calendar-flags-write-repair.js.part'), 'utf8');
const from = src.indexOf('    const CAL_WRITE_FLAG_READ_MS');
const to = src.indexOf('    function _calAssertSavingOn(');
assert.ok(from > 0 && to > from, 'flag guard block found');
const block = src.slice(from, to);

function makeEnv({ respond, freezeMs }) {
  // A fake clock: setTimeout callbacks run in time order; a "freeze" delays the first timer callback past its time.
  let now = 0; const timers = []; let seq = 0;
  const env = {
    Date: { now: () => now },
    setTimeout: (fn, ms) => { const t = { at: now + ms, fn, id: ++seq }; timers.push(t); return t.id; },
    clearTimeout: (id) => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); },
    AbortController: class { constructor() { this.signal = { aborted: false }; } abort() { this.signal.aborted = true; } },
    CAL_SUPABASE_URL: 'https://x.invalid', CAL_SUPABASE_ANON_KEY: 'k', CALENDAR_UPSERT_FLAG_KEY: 'calendar_upsert_ef_clients',
    calClientSlug: (s) => s,
    _calRuntimeFlagRawMembers: (v) => (v && Array.isArray(v.clients) ? v.clients : null),
    _calRuntimeFlagSlug: (m) => (typeof m === 'string' ? m : null),
    fetch: (url) => respond(),
    window: { __svReadCache: () => 'default' },
    Promise, Set, Object, Error, Array, encodeURIComponent, Math, Number, String,
  };
  env.advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      await new Promise(r => setImmediate(r));
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = Math.max(now, t.at);
      if (freezeMs && !env._froze) { env._froze = true; now += freezeMs; }   // the page was frozen when this timer was due
      t.fn();
    }
    now = end;
    await new Promise(r => setImmediate(r));
  };
  vm.createContext(env);
  vm.runInContext(block + '\nthis.read = _calReadWriteFlagFresh; this.assertAllows = _calAssertFlagAllows; this.lastGood = _calFlagLastGood;', env);
  return env;
}
const ok = (clients) => Promise.resolve({ ok: true, json: async () => [{ value: { clients } }] });

(async () => {
  // 1. Frozen page: the answer arrives "in time" but the timer runs first, 3 s late. The grace lets the answer win.
  {
    let release;
    const env = makeEnv({ respond: () => new Promise(r => { release = r; }), freezeMs: 3000 });
    const p = env.read('calendar_upsert_ef_clients').then(v => ({ v }), e => ({ e }));
    await env.advance(4000);          // timer due at 4 s fires at 7 s (frozen): grace instead of failure
    release({ ok: true, json: async () => [{ value: { clients: ['sidneylaruel'] } }] });
    await env.advance(100);
    const r = await p;
    assert.ok(r.v && r.v.has('sidneylaruel'), 'frozen page: the waiting answer is used, not "took too long"');
    console.log('ok  1 frozen page: the answer that was waiting is used');
  }
  // 2. Truly slow read (no freeze): still fails at 4 s.
  {
    const env = makeEnv({ respond: () => new Promise(() => {}) });
    const p = env.read('calendar_upsert_ef_clients').then(v => ({ v }), e => ({ e }));
    await env.advance(4100);
    const r = await p;
    assert.ok(r.e && r.e.reason === 'calendar_flag_timeout', 'a slow server still times out');
    console.log('ok  2 a truly slow read still fails at 4 s');
  }
  // 3. Two failed reads after a recent good answer that listed the client: the save goes ahead.
  {
    let fail = false;
    const env = makeEnv({ respond: () => (fail ? Promise.reject(new Error('Failed to fetch')) : ok(['sidneylaruel'])) });
    const first = env.assertAllows('calendar_upsert_ef_clients', 'sidneylaruel', () => {}, 'Saving');
    await env.advance(10); assert.equal(await first, true);
    fail = true;
    const second = env.assertAllows('calendar_upsert_ef_clients', 'sidneylaruel', () => {}, 'Saving').then(v => ({ v }), e => ({ e }));
    await env.advance(5000);
    const r = await second;
    assert.equal(r.v, true, 'recent good answer listing the client is used after two failed reads');
    console.log('ok  3 after two failed reads the recent good answer lets the save through');
    // ...but not for a client it did not list
    const other = env.assertAllows('calendar_upsert_ef_clients', 'someoneelse', () => {}, 'Saving').then(v => ({ v }), e => ({ e }));
    await env.advance(20000);
    const r2 = await other;
    assert.ok(r2.e && r2.e.calWriteHeld, 'a client the good answer did not list is still held');
    console.log('ok  3b a client the good answer did not list is still held');
    // ...and not when the good answer is older than 10 minutes
    await env.advance(11 * 60 * 1000);
    const old = env.assertAllows('calendar_upsert_ef_clients', 'sidneylaruel', () => {}, 'Saving').then(v => ({ v }), e => ({ e }));
    await env.advance(20000);
    const r3 = await old;
    assert.ok(r3.e && r3.e.calWriteHeld, 'an answer older than 10 minutes is not used');
    console.log('ok  3c an answer older than 10 minutes is not used');
  }
  // 4. A fresh answer without the client pauses at once.
  {
    const env = makeEnv({ respond: () => ok(['someoneelse']) });
    const p = env.assertAllows('calendar_upsert_ef_clients', 'sidneylaruel', () => {}, 'Saving').then(v => ({ v }), e => ({ e }));
    await env.advance(10);
    const r = await p;
    assert.ok(r.e && r.e.calWritePaused, 'a fresh answer without the client pauses the save');
    console.log('ok  4 a fresh answer without the client still pauses the save');
  }
  console.log('\ncal-flag-frozen-page: all checks passed');
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
