'use strict';
/* Storage steward (src/index/006-storage-steward.html.part): runs the real head script against a fake
   5-million-character localStorage and checks it frees space by itself. */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert/strict');
const src = fs.readFileSync(path.join(__dirname, '..', 'src/index/006-storage-steward.html.part'), 'utf8')
  .replace(/^<script>/, '').replace(/<\/script>\s*$/, '');
const QUOTA = 5000000;
function boot(initial, search) {
  const data = new Map(Object.entries(initial || {}));
  class Storage {
    get length() { return data.size; }
    key(i) { return [...data.keys()][i] ?? null; }
    getItem(k) { return data.has(k) ? data.get(k) : null; }
    removeItem(k) { data.delete(k); }
    setItem(k, v) {
      let t = 0; for (const [a, b] of data) if (a !== k) t += a.length + b.length;
      if (t + k.length + String(v).length > QUOTA) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
      data.set(k, String(v));
    }
  }
  const ls = new Storage();
  const calls = { replaced: null };
  const win = { localStorage: ls, addEventListener() {} };
  const ctx = vm.createContext({ window: win, Storage, localStorage: ls, sessionStorage: { clear() {} },
    document: { addEventListener() {}, visibilityState: 'visible' }, setTimeout, clearTimeout, DOMException,
    location: { search: search || '', replace(u) { calls.replaced = u; } }, indexedDB: undefined, Promise, JSON });
  vm.runInContext(src, ctx);
  return { data, ls, win, calls };
}
const big = n => 'x'.repeat(n);
let n = 0; const ok = (name, fn) => { fn(); console.log('  ok  ' + name); n++; };

ok('an oversized cache from an older version is deleted on load, sign-in and drafts stay', () => {
  const s = boot({ syncview_analyticsCache_v1: big(4e6), syncview_staff_identity_v1: 'id', syncview_draft_x: 'typed' });
  assert.equal(s.data.has('syncview_analyticsCache_v1'), false);
  assert.equal(s.data.get('syncview_staff_identity_v1'), 'id');
  assert.equal(s.data.get('syncview_draft_x'), 'typed');
});
ok('a new oversized cache write is refused like a full store, so the writer falls back', () => {
  const s = boot({ syncview_store_epoch_v1: '2026-12-02' });
  assert.throws(() => s.ls.setItem('syncview_analyticsCache_v1', big(2e6)), e => e.name === 'QuotaExceededError');
  s.ls.setItem('syncview_calCache_v2:a', big(800000));
});
ok('a big calendar copy (a 160-card client) is stored, and one carrying a repair is never refused', () => {
  const s = boot({ syncview_store_epoch_v1: '2026-12-02' });
  s.ls.setItem('syncview_calCache_v2:big', big(1100000));
  assert.equal(s.data.get('syncview_calCache_v2:big').length, 1100000);
  s.ls.setItem('syncview_calCache_v2:rep', '_writeUiRetrySourceAt' + big(1800000));
  assert.equal(s.data.get('syncview_calCache_v2:rep').length, 1800000 + 21);
  assert.throws(() => s.ls.setItem('syncview_calCache_v2:huge', big(1800000)), e => e.name === 'QuotaExceededError');
});
ok('a refused save frees the oldest caches and goes through', () => {
  const init = { syncview_store_epoch_v1: '2026-12-02' };
  for (let i = 0; i < 6; i++) init['syncview_calCache_v2:c' + i] = big(780000);   // about 4.7M
  init.syncview_staff_identity_v1 = 'id';
  const s = boot(init);
  s.ls.setItem('syncview_write_ui_source_repairs_v1', big(600000));   // needs room; not a cache itself
  assert.equal(s.data.get('syncview_write_ui_source_repairs_v1').length, 600000);
  assert.equal(s.data.get('syncview_staff_identity_v1'), 'id');
  assert(s.data.size < 8);
});
ok('a cache carrying an unsent repair is never freed', () => {
  const init = { syncview_store_epoch_v1: '2026-12-02', 'syncview_calCache_v2:keep': '_writeUiRetrySourceAt' + big(800000) };
  for (let i = 0; i < 5; i++) init['syncview_calCache_v2:c' + i] = big(780000);
  const s = boot(init);
  s.ls.setItem('syncview_write_ui_source_repairs_v1', big(900000));
  assert(s.data.has('syncview_calCache_v2:keep'));
});
ok('a store above the soft cap is trimmed on load', () => {
  const init = { syncview_store_epoch_v1: '2026-12-02', syncview_staff_identity_v1: 'id' };
  for (let i = 0; i < 5; i++) init['syncview_calCache_v2:c' + i] = big(700000);   // 3.5M
  const s = boot(init);
  assert(s.win.svStorage.usage() <= 1600000 + 100, 'usage ' + s.win.svStorage.usage());
});
ok('the last day of saved boards survives a routine trim, then yields to a real save', () => {
  const key = 'syncview_kasper_review_cache_v1', side = key + '_rocio';
  const list = age => JSON.stringify({ savedAt: Date.now() - age, items: [{ post: { id: 'a', note: big(350000) } }] });
  const recent = list(23 * 3600000), old = list(25 * 3600000);
  const s = boot({ syncview_store_epoch_v1: '2026-12-02', [key]: recent, [side]: recent,
    syncview_kasper_cal_a_v1: big(1000000), syncview_kasper_cal_b_v1: big(1200000), syncview_theme: 'dark' });
  assert.equal(s.data.get(key), recent);
  assert.equal(s.data.get(side), recent);
  s.ls.setItem('pending_save', big(4600000));
  assert.equal(s.data.get('pending_save').length, 4600000);
  assert(!s.data.has(key) || !s.data.has(side));
  const older = boot({ syncview_store_epoch_v1: '2026-12-02', [key]: old, [side]: recent, pending: big(2200000) });
  assert(!older.data.has(key));
  assert.equal(older.data.get(side), recent);
});
ok('draft and refusal records take precedence over a display copy', () => {
  const key = 'syncview_kasper_review_cache_v1', side = key + '_rocio';
  const draft = JSON.stringify({ items: [{ _drafts: { video: 'Keep this' } }] });
  const refused = JSON.stringify({ items: [], saveAlerts: { a: 'retry' } });
  const s = boot({ syncview_store_epoch_v1: '2026-12-02', [key]: draft, [side]: refused, pending: big(2700000) });
  assert.equal(s.data.get(key), draft);
  assert.equal(s.data.get(side), refused);
});
ok('a new release clears rebuildable caches once', () => {
  const s = boot({ 'syncview_calCache_v2:a': 'x', syncview_theme: 'dark' });
  assert.equal(s.data.has('syncview_calCache_v2:a'), false);
  assert.equal(s.data.get('syncview_theme'), 'dark');
  s.ls.setItem('syncview_calCache_v2:b', 'y');
  assert.equal(boot(Object.fromEntries(s.data)).data.get('syncview_calCache_v2:b'), 'y');
});
ok('the fix link wipes local data but keeps sign-in, then goes home', () => {
  const s = boot({ syncview_staff_identity_v1: 'id', syncview_pendingTiktokUploads_v1: '[1]', 'syncview_calCache_v2:a': 'x', random_junk: big(1000), syncview_nav: 'x' }, '?fix_storage=1');
  assert.equal(s.calls.replaced, '/');
  assert.deepEqual([...s.data.keys()].filter(k => k !== 'syncview_store_epoch_v1').sort(), ['syncview_pendingTiktokUploads_v1', 'syncview_staff_identity_v1']);
});
console.log('\nStorage steward checks passed (' + n + ')');
