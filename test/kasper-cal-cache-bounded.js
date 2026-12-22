'use strict';
/*
 * Create Post was completely broken, and the cause was a cache nobody bounded.
 *
 * Round-3 tester, 31 Aug 2026 (PR 1186): Kasper's queue kept a whole calendar per client in the browser
 * (`syncview_kasper_cal_<slug>_v1`), 34 of them beside a 4.6 MB cache, and together they reached the browser's limit.
 * From then on `localStorage.setItem` threw, and the native intake write that stages a new post failed.
 *
 * First they were capped at eight. Since 21 Dec 2026 his queue reads only its own cards and keeps no calendar at all, so:
 *   - nothing in the page writes such a copy;
 *   - what a browser still holds is removed when his tab opens, and when Create Post finds the store full;
 *   - nothing else in the store is touched.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

/* ---- 1. No calendar copy is written any more ----------------------------- */
ok(!/setItem\(\s*['"`]syncview_kasper_cal_/.test(INDEX) && !/_kasperCalCache(Key|Write|Read)\b/.test(INDEX),
  'nothing in the page writes or reads a client calendar for Kasper\'s queue');

/* ---- 2. The sweep -------------------------------------------------------- */
{
  const store = {
    syncview_kasper_cal_one_v1: '{"data":{},"savedAt":1}', syncview_kasper_cal_two_v1: 'not json',
    syncview_cal_archived_v1_someclient: 'KEEP', syncview_prod_cache_v1: 'KEEP', syncview_staff_identity_v1: 'KEEP',
    syncview_kasper_review_cache_v1: 'KEEP', syncview_kasper_cal_partial: 'KEEP',   // the last: no _v1 suffix
  };
  Object.defineProperty(store, 'removeItem', { value: key => { delete store[key]; } });
  new Function('localStorage', extractFunction(INDEX, '_kasperCalCachePrune') + '\n_kasperCalCachePrune();')(store);
  ok(!Object.keys(store).some(key => /^syncview_kasper_cal_.*_v1$/.test(key)), 'every copy a browser still holds is removed, readable or not');
  ok(Object.values(store).length === 5 && Object.values(store).every(v => v === 'KEEP'),
    'and nothing outside it: the archive list in particular is NOT a cache, it holds local state that cannot be read again');
  const blocked = new Proxy({}, { ownKeys() { throw new Error('SecurityError'); } });
  let threw = false;
  try { new Function('localStorage', extractFunction(INDEX, '_kasperCalCachePrune') + '\n_kasperCalCachePrune();')(blocked); } catch (e) { threw = true; }
  ok(!threw, 'a browser that refuses its storage does not break the page');
}
ok(/_kasperCalCachePrune\(\);\s*localStorage\.setItem\(NATIVE_INTAKE_PENDING_KEY, payload\)/.test(INDEX), 'Create Post makes that room before it tries its own write again');

/* ---- 3. The failure text stopped inviting a doomed retry ---------------- */

const codeText = INDEX.slice(INDEX.indexOf('native_intake_storage_unavailable: {'));
ok(/native_intake_storage_unavailable: \{/.test(INDEX),
  'the storage failure has its OWN branch now -- it had none, and fell to the generic safe-to-retry text');
ok(/run out of storage/.test(codeText.slice(0, 700)),
  'it names browser storage, which is the only thing that makes it actionable');
ok(/retrying will fail the same way/.test(codeText.slice(0, 700)),
  '...and says retrying will NOT help, because it genuinely could not: the store stays full and the '
  + 'write fails identically, forever');
ok(/Nothing was saved/.test(codeText.slice(0, 700)),
  '...and that nothing is half-made, which is the question a failed create actually raises');

console.log(failures === 0
  ? '\nKasper cache bound checks passed'
  : '\n' + failures + ' cache bound check(s) failed');
process.exit(failures === 0 ? 0 : 1);
