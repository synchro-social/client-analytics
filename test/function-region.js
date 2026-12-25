'use strict';
/*
 * The page asks for our server functions beside the database (docs/ops/repairs/2026-12-24-functions-run-beside-the-database.md).
 *
 * Runs the page's own few lines (005) against a stand-in network and a stand-in clock:
 *   1. a call to one of our functions names the place once, and keeps its method, headers, body and signal;
 *   2. every other address, and one that already names a place, goes out untouched;
 *   3. a place that is down (502, 503, 504, or no answer) is not named for five minutes, and the answer or the error
 *      reaches the caller unchanged;
 *   4. an early give-up by the page, or a computer that is offline, says nothing about the place;
 *   5. a test robot's calls are left alone unless it asks.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const head = fs.readFileSync(path.join(__dirname, '../src/index/005-head-boot.html.part'), 'utf8').replace(/\r\n/g, '\n');
const from = head.indexOf('if (window.fetch && (navigator.webdriver !== true || window.__svRegionInTest)) {');
const end = '\n        })(window.fetch);\n    }';
assert.ok(from > 0, 'the head has the lines this test runs');
const code = head.slice(from, head.indexOf(end, from) + end.length);
const FN = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/';
const HERE = 'forceFunctionRegion=us-east-1';
const ok = m => console.log('  ok  ' + m);

function page({ webdriver = false, asks = false } = {}) {
  const p = { now: 1000000, sent: [], answer: async () => ({ status: 200 }), navigator: { webdriver, onLine: true } };
  const window = { __svRegionInTest: asks, fetch: (url, init) => { p.sent.push({ url, init }); return p.answer(); } };
  const plain = window.fetch;
  vm.runInNewContext(code, { window, navigator: p.navigator, Date: { now: () => p.now }, URL, String });
  p.fetch = window.fetch;
  p.untouched = window.fetch === plain;
  p.last = () => p.sent[p.sent.length - 1];
  return p;
}
const named = p => String(p.last().url).includes(HERE);

(async () => {
  {
    const p = page(), init = { method: 'POST', headers: { 'X-Key': 'k' }, body: '{"a":1}', signal: {} };
    await p.fetch(FN + 'production-write', init);
    assert.equal(p.last().url, FN + 'production-write?' + HERE);
    assert.equal(p.last().init, init);
    await p.fetch(FN + 'trial-reels?action=list&x=1');
    assert.equal(p.last().url, FN + 'trial-reels?action=list&x=1&' + HERE);
    await p.fetch(new URL(FN + 'key-verify'));
    assert.equal(p.last().url, FN + 'key-verify?' + HERE);
    ok('a call to our functions names the place once and keeps everything else');
  }
  {
    const p = page();
    const others = ['https://uzltbbrjidmjwwfakwve.supabase.co/rest/v1/batches?select=id', 'https://example.com/functions/v1/x', '/version.json',
      FN + 'workload-plan?forceFunctionRegion=us-east-1&a=1', { url: FN + 'a-request-object' }];
    for (const url of others) { await p.fetch(url); assert.equal(p.last().url, url); }
    ok('every other call goes out as it was');
  }
  for (const status of [502, 503, 504]) {
    const p = page(); p.answer = async () => ({ status });
    assert.equal((await p.fetch(FN + 'a')).status, status);
    p.answer = async () => ({ status: 200 });
    await p.fetch(FN + 'a'); assert.equal(named(p), false);
    p.now += 299000; await p.fetch(FN + 'a'); assert.equal(named(p), false);
    p.now += 2000; await p.fetch(FN + 'a'); assert.equal(named(p), true);
  }
  ok('a 502, 503 or 504 reaches the caller, and no place is named for five minutes');
  for (const status of [200, 400, 401, 403, 404, 409, 429, 500]) {
    const p = page(); p.answer = async () => ({ status });
    await p.fetch(FN + 'a'); await p.fetch(FN + 'a'); assert.equal(named(p), true, 'after ' + status);
  }
  ok('an ordinary answer or refusal changes nothing');
  {
    const p = page(), lost = new TypeError('Failed to fetch'); p.answer = async () => { throw lost; };
    await assert.rejects(p.fetch(FN + 'a'), e => e === lost);
    await assert.rejects(p.fetch(FN + 'a')); assert.equal(named(p), false);
    ok('a call that never answered: the caller gets the same error, and its retry names no place');
  }
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
  for (const [after, next] of [[500, true], [9000, false]]) {
    const p = page(); p.answer = async () => { p.now += after; throw abort; };
    await assert.rejects(p.fetch(FN + 'a')); await assert.rejects(p.fetch(FN + 'a')); assert.equal(named(p), next);
  }
  ok('given up at once says nothing; given up after 8 s counts as no answer');
  {
    const p = page(); p.navigator.onLine = false; p.answer = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(p.fetch(FN + 'a')); await assert.rejects(p.fetch(FN + 'a')); assert.equal(named(p), true);
    ok('a computer that is offline says nothing about the place');
  }
  assert.equal(page({ webdriver: true }).untouched, true);
  assert.equal(page({ webdriver: true, asks: true }).untouched, false);
  ok('a test robot is left alone unless it asks');
  console.log('\nfunction-region: all ok');
})().catch(e => { console.error(e); process.exit(1); });
