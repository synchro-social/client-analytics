'use strict';
/*
 * Boot entry tax: early key-verify + one batched runtime-flag read.
 *
 * Run:  node test/boot-entry-tax.js   (exit 0 = all good)
 *
 * The <head> boot script starts the boot key-verify POST and ONE batched
 * syncview_runtime_flags read while the document parses (speed map
 * 2026-09-23, "Cross-cutting"). This pins:
 *  - the head copies of the Supabase URL, publishable key and flag keys match
 *    the app's constants, so the batch can never read a different table/key;
 *  - the early verify answer is handed over once, only to the boot surface,
 *    only for the exact key + member it was sent for, and only while fresh;
 *  - each batched flag row is taken once, a failed batch falls back to the
 *    consumer's own read, and every consumer still has its own read;
 *  - init() still awaits the staff verification before any staff data loads;
 *  - the two early switch reads (the review pages' switches and the video
 *    viewer's, 2026-12-16) are each their reader's own request, sent early:
 *    same address, handed over once and only while fresh, the answer kept
 *    for a no-wait start only when it is a list, and each reader keeps its
 *    own read for every other case.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const headEnd = INDEX.indexOf('</head>');
const HEAD = INDEX.slice(0, headEnd);
const APP = INDEX.slice(headEnd);
let failures = 0;
function check(name, ok) { console.log((ok ? 'ok    ' : 'FAIL  ') + name); if (!ok) failures++; }
function grab(src, re) { const m = src.match(re); return m ? m[1] : null; }

check('head base URL matches CAL_SUPABASE_URL',
  grab(HEAD, /var svBase = '([^']+)'/) === grab(APP, /const CAL_SUPABASE_URL\s*=\s*'([^']+)'/));
check('head key matches CAL_SUPABASE_ANON_KEY',
  grab(HEAD, /var svKey = '([^']+)'/) === grab(APP, /const CAL_SUPABASE_ANON_KEY\s*=\s*'([^']+)'/));

const headKeys = JSON.parse((grab(HEAD, /var svFlagKeys = (\[[^\]]+\])/) || '[]').replace(/'/g, '"'));
const appKeys = {
  CALENDAR_UPSERT_FLAG_KEY: grab(APP, /const CALENDAR_UPSERT_FLAG_KEY = '([^']+)'/),
  KASPER_URGENT_FLAG_KEY: grab(APP, /const KASPER_URGENT_FLAG_KEY = '([^']+)'/),
  WRITE_UI_REROUTE_FLAG_KEY: grab(APP, /const WRITE_UI_REROUTE_FLAG_KEY = '([^']+)'/),
  CLIENT_COMMENT_GATEWAY_FLAG_KEY: grab(APP, /const CLIENT_COMMENT_GATEWAY_FLAG_KEY = '([^']+)'/),
  SETTINGS_EF_FLAG_KEY: grab(APP, /const SETTINGS_EF_FLAG_KEY = '([^']+)'/),
  SXR_SAMPLE_REVIEW_FLAG_KEY: grab(APP, /const SXR_SAMPLE_REVIEW_FLAG_KEY = '([^']+)'/),
  ANALYTICS_MIRROR_FLAG_KEY: grab(APP, /const ANALYTICS_MIRROR_FLAG_KEY = '([^']+)'/),
};
check('head batch covers exactly the seven boot flag keys',
  headKeys.length === 7 && Object.values(appKeys).every(k => k && headKeys.includes(k)));
check('prod_authority stays a live read (not batched)', !headKeys.includes('prod_authority'));
// The leave (Time Off) flag is deliberately NOT batched: its source is pinned
// by the leave evidence fingerprint (test/leave-evidence-fingerprint-coupling.js).
check('the leave flag keeps its own read', headKeys.every(k => !/^pto/.test(k)));
for (const [name, value] of Object.entries(appKeys)) {
  if (name === 'CLIENT_COMMENT_GATEWAY_FLAG_KEY') continue; // read alongside the reroute key
  check('consumer of ' + name + ' takes the boot row then falls back to its own read',
    APP.includes('await _svBootFlagRows(' + name + ')') && APP.includes('encodeURIComponent(' + name));
}
check('write-ui routing uses the batch only when BOTH keys came from it',
  /if \(bootReroute && bootGateway\) return bootReroute\.concat\(bootGateway\);/.test(APP));
check('init() still awaits staff verification before loading',
  /const verifiedIdentity = await _syncviewStaffIdentityBoot\(\);\s*if \(!verifiedIdentity && _syncviewStaffGateRequired\(\)\)/.test(APP));
check('early verify only starts for a saved identity, after the gate check',
  HEAD.indexOf("if (!authed) { de.classList.add('boot-gate'); return; }") < HEAD.indexOf('__svEarlyKeyVerify'));

// The two early switch reads. Each must ask exactly what its reader asks, so
// a stub, a log or a cache that knows the reader's address knows this one too.
const list = (src, re) => JSON.parse((grab(src, re) || '[]').replace(/'/g, '"'));
const headRsKeys = list(HEAD, /var svRsKeys = (\[[^\]]+\])/);
const appRsKeys = list(APP, /const RS_FLAG_KEYS = (\[[^\]]+\])/);
const headFvKey = grab(HEAD, /var svFvKey = '([^']+)'/);
const appFvKey = grab(APP, /const FRAME_VIEWER_FLAG_KEY = '([^']+)'/);
check('head asks for the same review switch keys as the reader, in the same order',
  appRsKeys.length > 0 && JSON.stringify(headRsKeys) === JSON.stringify(appRsKeys));
check('head asks for the same video viewer switch key as the reader', !!appFvKey && headFvKey === appFvKey);
// Same address, letter for letter, once the head's own names are swapped for the app's.
const sameAddress = (headRe, appRe, swaps) => {
  let head = grab(HEAD, headRe);
  const app = grab(APP, appRe);
  if (!head || !app) return false;
  for (const [from, to] of swaps) head = head.split(from).join(to);
  return head === app;
};
check('early review switch read uses the reader\'s own address',
  sameAddress(/rs: svEarlyRead\(([^\n]+)\),\n/, /const url = (CAL_SUPABASE_URL \+ '\/rest\/v1\/syncview_runtime_flags\?select=key,value&key=in\.\(' \+ RS_FLAG_KEYS[^\n]+);\n/,
    [['svBase', 'CAL_SUPABASE_URL'], ['svRsKeys', 'RS_FLAG_KEYS']]));
check('early video viewer switch read uses the reader\'s own address',
  sameAddress(/fv: svEarlyRead\(([^\n]+)\)\n/, /const url = (CAL_SUPABASE_URL \+ '\/rest\/v1\/syncview_runtime_flags\?select=value&key=eq\.' \+ encodeURIComponent\(FRAME_VIEWER_FLAG_KEY\)[^\n]+);\n/,
    [['svBase', 'CAL_SUPABASE_URL'], ['svFvKey', 'FRAME_VIEWER_FLAG_KEY']]));
check('early switch reads only start for a saved identity, after the gate check',
  HEAD.split('svAskSwitches();').length === 3
  && HEAD.indexOf("if (!authed) { de.classList.add('boot-gate'); return; }") < HEAD.lastIndexOf('svAskSwitches();'));
check('and on a client link only when the link opens the calendar, after its check was sent',
  /window\.__svEarlyClientVerify = \{[\s\S]+?if \(cvCal\) \{\s*svAskSwitches\(\);/.test(HEAD));
check('a client link asks for its cards only once this visit\'s check has passed',
  /var cvPassed = cvResp\.then\([\s\S]{0,400}?j\.ok === true && j\.valid === true && j\.active === true && j\.strict === true[\s\S]+?j\.slug === cvSlug[\s\S]+?var cvCards = cvPassed\.then\(function \(\) \{ return fetch\(cvUrl/.test(HEAD));
check('the review switch reader takes the early request over: its answer when in, else it as the first try',
  /const early = _svEarlyFlagRead\('rs'\);\s*let rows = early && early\.rows;\s*if \(!rows\) \{\s*const resp = await svFetchRetryOnce\(url, \{[^\n]+\}, undefined, early && early\.response\);/.test(APP));
check('the video viewer switch reader takes the early request over: its answer when in, else the request itself, and it asks once itself when that request fails',
  /const early = _svEarlyFlagRead\('fv'\);\s*let rows = early && early\.rows;\s*if \(!rows\) \{\s*let resp = null;\s*if \(early\) \{ try \{ resp = await early\.response; \} catch \(e\) \{ resp = null; \} \}\s*if \(!resp\) resp = await fetch\(url, /.test(APP));
check('the retry helper counts a request already sent as its first try',
  /function svFetchRetryOnce\(url, opts, pauseMs, first\) \{[\s\S]{0,400}?return \(first \|\| fetch\(url, opts\)\)\.then\(/.test(APP));

// Behaviour of the early-read hand-over.
const earlySrc = grab(APP, /(function _svEarlyFlagRead\([\s\S]*?\n    \})/);
check('early-read taker found', !!earlySrc);
if (earlySrc) {
  const ctx = { window: {}, Date };
  vm.createContext(ctx);
  vm.runInContext(earlySrc, ctx);
  const seed = (over) => { ctx.window.__svEarlyFlagReads = { rs: Object.assign({ at: Date.now(), rows: null, response: 'R' }, over || {}) }; return ctx.window.__svEarlyFlagReads.rs; };
  const fresh = seed(); check('a fresh early read is handed to its reader', ctx._svEarlyFlagRead('rs') === fresh);
  check('an early read is handed over only once', ctx._svEarlyFlagRead('rs') === null);
  seed({ at: Date.now() - 61000 }); check('a stale early read is refused', ctx._svEarlyFlagRead('rs') === null);
  check('a refused hand-over still discards it', ctx.window.__svEarlyFlagReads.rs === null);
  seed(); check('another reader\'s name gets nothing', ctx._svEarlyFlagRead('fv') === null);
  ctx.window.__svEarlyFlagReads = undefined;
  check('no early read at all (a client link) reads as "read it yourself"', ctx._svEarlyFlagRead('rs') === null);
}

// Behaviour of the early-verify hand-over.
const takeSrc = grab(APP, /(function _syncviewTakeEarlyKeyVerify\([\s\S]*?\n    \})/);
check('early-verify taker found', !!takeSrc);
if (takeSrc) {
  const ctx = { window: {}, Date };
  vm.createContext(ctx);
  vm.runInContext(takeSrc, ctx);
  const cand = { key: 'k1', member: { id: 'm1' } };
  const seed = (over) => { ctx.window.__svEarlyKeyVerify = Object.assign({ key: 'k1', memberId: 'm1', at: Date.now(), response: 'R' }, over || {}); };
  seed(); check('matching boot candidate gets the early answer', ctx._syncviewTakeEarlyKeyVerify(cand, 'staff-boot') === 'R');
  check('answer is handed over only once', ctx._syncviewTakeEarlyKeyVerify(cand, 'staff-boot') === null);
  seed(); check('sign-in surface never reuses it', ctx._syncviewTakeEarlyKeyVerify(cand, 'staff-login') === null);
  check('a refused hand-over still discards it', ctx.window.__svEarlyKeyVerify === null);
  seed({ key: 'other' }); check('different key is refused', ctx._syncviewTakeEarlyKeyVerify(cand, 'staff-boot') === null);
  seed({ memberId: 'm2' }); check('different member is refused', ctx._syncviewTakeEarlyKeyVerify(cand, 'staff-boot') === null);
  seed({ at: Date.now() - 61000 }); check('stale answer is refused', ctx._syncviewTakeEarlyKeyVerify(cand, 'staff-boot') === null);
}

// Behaviour of the head batch: run the head IIFE against a fake browser.
async function headBatch(fetchImpl) {
  // Every <head> script in order: the clean-address router first, then boot.
  const scripts = [...HEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const store = { syncview_staff_identity_v1: JSON.stringify({ key: 'k1', role: 'admin', member: { id: 'm1' } }) };
  const calls = [];
  const win = { addEventListener() {} };
  const ctx = {
    window: win, performance: { now: () => 1000 }, navigator: { onLine: true },
    location: { search: '', hash: '#templates', pathname: '/', origin: 'https://example.invalid' },
    URL, URLSearchParams, JSON, Promise, Date, encodeURIComponent, decodeURIComponent, String, Array,
    history: { state: null, pushState() {}, replaceState() {} },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null },
    document: { documentElement: { classList: { add() {} }, setAttribute() {}, removeAttribute() {} }, querySelector: () => null },
    fetch: (url, opts) => { calls.push({ url, opts }); return fetchImpl(url, opts); },
  };
  win.fetch = ctx.fetch;
  vm.createContext(ctx);
  for (const script of scripts) { vm.runInContext(script, ctx); if (win.svRoute) ctx.svRoute = win.svRoute; }
  return { win, calls };
}
(async () => {
  const ok = { ok: true, json: async () => [{ key: 'settings_ef_clients', value: { clients: ['x'] } }], clone() { return this; } };
  const { win, calls } = await headBatch(async () => ok);
  const flagCalls = calls.filter(c => /syncview_runtime_flags/.test(c.url));
  const base = grab(HEAD, /var svBase = '([^']+)'/) + '/rest/v1/syncview_runtime_flags';
  const batchCalls = flagCalls.filter(c => /&limit=7$/.test(c.url));
  check('head fires exactly one batched flag read', batchCalls.length === 1 && /key=in\./.test(batchCalls[0].url));
  check('head fires the two early switch reads, each once, and no other flag read',
    flagCalls.length === 3
    && flagCalls.filter(c => c.url === base + '?select=key,value&key=in.(' + appRsKeys.join(',') + ')').length === 1
    && flagCalls.filter(c => c.url === base + '?select=value&key=eq.' + encodeURIComponent(appFvKey) + '&limit=1').length === 1);
  const earlyReads = win.__svEarlyFlagReads;
  check('each early switch read keeps its request for a reader that has to wait',
    (await earlyReads.rs.response) === ok && (await earlyReads.fv.response) === ok);
  await new Promise(r => setTimeout(r, 0));
  check('and its answer, once in, for a reader that does not', Array.isArray(earlyReads.rs.rows) && Array.isArray(earlyReads.fv.rows));
  const verifyCalls = calls.filter(c => /key-verify/.test(c.url));
  check('head fires exactly one boot key-verify for the stored identity',
    verifyCalls.length === 1 && JSON.parse(verifyCalls[0].opts.body).key === 'k1'
    && JSON.parse(verifyCalls[0].opts.body).surface === 'staff-boot');
  check('as a request the browser sends at once, with no permission question (preflight) in front of it',
    verifyCalls[0].opts.method === 'POST' && JSON.stringify(verifyCalls[0].opts.headers) === '{"Content-Type":"text/plain"}');
  const first = await win.__svTakeBootFlag('settings_ef_clients');
  check('batched row is returned', first && first.row && first.row.value.clients[0] === 'x');
  check('batched row is taken once', (await win.__svTakeBootFlag('settings_ef_clients')) === null);
  const absent = await win.__svTakeBootFlag('sample_review_ef_clients');
  check('absent flag returns row null (same as an empty eq. read)', absent && absent.row === null);
  check('unknown key is not served from the batch', (await win.__svTakeBootFlag('prod_authority')) === null);
  const failed = await headBatch(async () => ({ ok: false, status: 503, json: async () => [] }));
  check('a failed batch makes consumers read for themselves', (await failed.win.__svTakeBootFlag('settings_ef_clients')) === null);
  await new Promise(r => setTimeout(r, 0));
  check('a refused early switch read keeps no answer (its reader sees the refusal itself)',
    failed.win.__svEarlyFlagReads.rs.rows === null && failed.win.__svEarlyFlagReads.fv.rows === null);
  const notList = await headBatch(async () => ({ ok: true, json: async () => ({ nope: true }), clone() { return this; } }));
  await new Promise(r => setTimeout(r, 0));
  check('an answer that is not a list is never kept for a no-wait start', notList.win.__svEarlyFlagReads.rs.rows === null);
  const broken = await headBatch(async (url) => { if (/key-verify/.test(url)) return ok; throw new Error('offline'); });
  await new Promise(r => setTimeout(r, 0));
  check('an early switch read that never connects keeps no answer either',
    broken.win.__svEarlyFlagReads.rs.rows === null && broken.win.__svEarlyFlagReads.fv.rows === null);
  let rejected = null;
  await broken.win.__svEarlyFlagReads.rs.response.catch(e => { rejected = e; });
  check('and its reader sees the failure (its own retry rule decides what happens next)', !!rejected && rejected.message === 'offline');
  console.log(failures ? `\nboot-entry-tax: ${failures} check(s) failed ❌` : '\nboot-entry-tax: all checks passed ✅');
  process.exit(failures ? 1 : 0);
})();
