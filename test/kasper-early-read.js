'use strict';
/*
 * Kasper's Review Session starts its read of every live card as soon as the staff check passes.
 *
 * Sidney, 16 Dec 2026: "when I load the Kasper thing, it stays like this for a couple of seconds". A saved list older
 * than three minutes was not drawn then (since PR 61 only one older than a day), so the calm first frame waited for the queue's read, which started about 2.5 s into
 * the load and then read its two pages one after the other: 6 to 8 s of empty frame in his Chrome. The <head> boot
 * script now starts every page of that read behind the early key-verify, and the app takes each page once.
 *
 * This suite pins:
 *   1. the head's URLs (first page and the keyset pages after it) and headers are exactly the app's own
 *      (_kasperFetchAllRelevantPosts + _calSupabaseFetchAllRows), against the same project and key;
 *   2. the head waits for the early key-verify, and only for a landing on Kasper's Review Session;
 *   3. the SHIPPED taker hands a page over only for the same URL, member and key, inside 15 s, a fresh copy to every
 *      load that asks before the first read using them has finished (opening the tab starts two overlapping loads
 *      and the later one is drawn), never to a later load; an abort still ends the wait;
 *   4. the SHIPPED reader takes an early page for any page, and re-asks anything that failed;
 *   5. run in a sandbox, the head's chain asks for page 2 with the URL the reader will ask for.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const HEAD_SRC = fs.readFileSync(path.join(ROOT, 'src/index/005-head-boot.html.part'), 'utf8');
const KQ_SRC = fs.readFileSync(path.join(ROOT, 'src/index/330-kasper-review-history.js.part'), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };

const branchAt = HEAD_SRC.indexOf("if (target === 'kasper' && (de.classList.contains('sv-kboot') || q.get('board') === 'rocio') && window.fetch) {");
ok(branchAt > 0, 'the head starts the read on a landing that shows the Review Session\'s first frame, or on Rocio\'s board');
const startAt = HEAD_SRC.indexOf('var kqId = JSON.parse', branchAt);
const block = HEAD_SRC.slice(startAt, HEAD_SRC.indexOf('} catch (e) {}', startAt));

// 1. Same URL as the app's read of every live card.
const appBase = (KQ_SRC.match(/_calSupabaseFetchAllRows\(CAL_SUPABASE_URL \+ '([^']+)'/) || [])[1];
const appUrl = (INDEX.match(/const CAL_SUPABASE_URL\s*=\s*'([^']+)'/) || [])[1];
const appKey = (INDEX.match(/const CAL_SUPABASE_ANON_KEY\s*=\s*'([^']+)'/) || [])[1];
ok(appBase && block.includes("var kqBase = '" + appUrl + appBase + "';"), 'the head asks for exactly the queue\'s base URL, on the same project');
ok(appKey && block.includes("var kqKey = '" + appKey + "';"), 'with the same browser key');
ok(/headers: \{ apikey: kqKey, Authorization: 'Bearer ' \+ kqKey, Accept: 'application\/json' \}/.test(block), 'and the same headers as the reader');

// 2. Gated on the staff check.
ok(/window\.__svEarlyKeyVerify/.test(block) && /kqGate\.then\(function \(\) \{\s*return fetch\(url/.test(block)
  && /if \(!\(j && j\.ok === true\)\) throw new Error\('verify'\)/.test(block) && /Promise\.reject\(new Error\('verify'\)\)/.test(block),
  'every page waits for the early key-verify to pass; a rejected, malformed or missing check sends nothing');

// Helpers to pull shipped functions out of the built page.
function grabFn(name, src) {
  src = src || INDEX;
  const at = src.search(new RegExp('(async\\s+)?function\\s+' + name + '\\s*\\('));
  assert.ok(at >= 0, 'function not found: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', at); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

// 3. The shipped taker.
const U = 'https://example.test/rest/v1/calendar_posts?x=1';
const TEXT = JSON.stringify([{ id: 'r1', client: 'c' }]);
function take(early, identity, now, url) {
  const ctx = { window: { __svEarlyAllPosts: early }, Date: { now: () => now || 1000 }, String, JSON,
    _syncviewStaffIdentityForHeaders: () => identity };
  vm.createContext(ctx);
  vm.runInContext(grabFn('_calTakeEarlyAllPage') + '\nthis.take = _calTakeEarlyAllPage;', ctx);
  return ctx.take(url || U);
}
const id = { key: 'k1', role: 'admin', member: { id: 'm1', name: 'Staff One' } };
const seed = extra => Object.assign({ memberId: 'm1', key: 'k1', at: 900, pages: { [U]: Promise.resolve(TEXT) } }, extra || {});
ok(take(seed(), id, 1000, U + '&y=2') === null, 'a different URL is a miss');
ok(take(seed({ memberId: 'm2' }), id) === null, 'a different member is refused');
ok(take(seed({ key: 'other' }), id) === null, 'a different key is refused');
ok(take(seed(), id, 16000) === null, 'an answer older than 15 s is refused');
ok(take(seed(), null) === null, 'a page with no verified identity is refused');
ok(take(null, id) === null, 'and no early record at all is a miss');
{
  const e = seed();
  ok(take(e, id, 1000) && take(e, id, 1500), 'two loads asking together both get the page');
  const e2 = seed();
  ok(take(e2, id, 16000) === null && Object.keys(e2.pages).length === 0, 'after 15 s every kept page is let go');
}

// 4 + 5. The shipped reader, fed by the head's own chain run in a sandbox.
const readerFn = grabFn('_calSupabaseFetchAllRows');
const resp = (rows, okFlag = true) => ({ ok: okFlag, status: okFlag ? 200 : 500, json: async () => JSON.parse(JSON.stringify(rows)), text: async () => JSON.stringify(rows) });
const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: 'a' + String(i).padStart(4, '0'), client: i === 999 ? 'zed & co' : 'c' }));
const page2 = [{ id: 'b0001', client: 'c' }];

async function headThenRead(failPage, verifyOk) {
  const headUrls = [];
  const headCtx = {
    window: { __svEarlyKeyVerify: { response: Promise.resolve({ ok: true, clone: () => ({ json: async () => ({ ok: verifyOk !== false }) }) }) }, fetch: true },
    localStorage: { getItem: () => JSON.stringify(id) },
    de: { classList: { contains: () => true } },
    target: 'kasper', JSON, Date, String, Array, encodeURIComponent, Error, Promise,
    fetch: async (url) => { headUrls.push(url); const n = headUrls.length; if (n === failPage) return resp([], false); return resp(n === 1 ? page1 : page2); },
  };
  vm.createContext(headCtx);
  vm.runInContext(HEAD_SRC.slice(branchAt, HEAD_SRC.indexOf("if ((target === 'calendar' || target === 'sample-reviews')", branchAt)), headCtx);
  const early = headCtx.window.__svEarlyAllPosts;
  const appUrls = [];
  const ctx = {
    CAL_SUPABASE_ANON_KEY: appKey, CAL_SUPABASE_PAGE: 1000, encodeURIComponent, Error, Array, DOMException,
    _calTakeEarlyPostsPage: () => null,
    window: headCtx.window, Date, String, JSON, _syncviewStaffIdentityForHeaders: () => id,
    fetch: async (url) => { appUrls.push(url); return resp(url.includes('id.gt.') ? page2 : page1); },
  };
  vm.createContext(ctx);
  vm.runInContext(grabFn('_calTakeEarlyAllPage') + '\n' + readerFn + '\nthis.read = _calSupabaseFetchAllRows;', ctx);
  // Two overlapping loads, as every open of the tab starts (330 _kasperReviewRunsOpen): both must get the pages.
  const [rows, rows2] = await Promise.all([ctx.read(appUrl + appBase, null), ctx.read(appUrl + appBase, null)]);
  // A later load (after one of Kasper's actions, a refresh) reads the server, never the page-open snapshot.
  const before = appUrls.length;
  const rows3 = await ctx.read(appUrl + appBase, null);
  return { rows, rows2, rows3, later: appUrls.slice(before), headUrls, appUrls: appUrls.slice(0, before) };
}
(async () => {
  let x = await headThenRead(0);
  ok(x.rows.length === 1001 && x.rows2.length === 1001 && x.appUrls.length === 0, 'both pages come from the head\'s early reads, for both overlapping loads: no request of their own');
  ok(x.rows[0] !== x.rows2[0], 'each load gets its own copy of the rows (a load changes them)');
  ok(x.rows3.length === 1001 && x.later.length === 2, 'once those reads are done, a later load asks the server for every page itself');
  ok(x.headUrls.length === 2 && x.headUrls[1].includes('id.gt.a0999') && x.headUrls[1].includes(encodeURIComponent('zed & co')),
    'the head asks for page 2 after the last row of page 1, with its client encoded like the reader does');
  x = await headThenRead(2);
  ok(x.rows.length === 1001 && x.appUrls.length === 2 && x.appUrls.every(u => u.includes('id.gt.a0999')), 'a failed early page is re-asked through the normal read');
  x = await headThenRead(0, false);
  ok(x.headUrls.length === 0 && x.rows.length === 1001 && x.appUrls.length === 4, 'a staff check that says no sends no early read at all; the app reads for itself');
  {
    // A page that never answers: the caller's abort still ends the wait, and no request follows.
    const fetched = [];
    const ctx = {
      CAL_SUPABASE_ANON_KEY: appKey, CAL_SUPABASE_PAGE: 1000, encodeURIComponent, Error, Array, DOMException, Promise,
      window: { __svEarlyAllPosts: { memberId: 'm1', key: 'k1', at: Date.now(), pages: { [appUrl + appBase + '&order=id.asc,client.asc&limit=1000']: new Promise(() => {}) } } },
      Date, String, JSON, _syncviewStaffIdentityForHeaders: () => id, _calTakeEarlyPostsPage: () => null,
      fetch: async (url, o) => { fetched.push(url); if (o && o.signal && o.signal.aborted) throw new DOMException('Aborted', 'AbortError'); return resp([]); },
    };
    vm.createContext(ctx);
    vm.runInContext(grabFn('_calTakeEarlyAllPage') + '\n' + readerFn + '\nthis.read = _calSupabaseFetchAllRows;', ctx);
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 50);
    let err = null;
    try { await ctx.read(appUrl + appBase, ctrl.signal); } catch (e) { err = e; }
    ok(err && err.name === 'AbortError' && fetched.length === 0, 'an abort ends the wait on an early page that never answers, and nothing more is sent');
  }
  console.log('\nkasper-early-read: ' + passed + ' checks passed ✅');
})().catch(e => { console.error(e); process.exit(1); });
