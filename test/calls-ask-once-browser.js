'use strict';
require('./helpers/closed-browser');
/*
 * Saves and frequent reads ask the browser's permission question once, and no read shows an old answer
 * (docs/ops/repairs/2026-12-23-calls-ask-permission-once.md).
 *
 * A call to another address is preceded by a permission question (CORS preflight, an OPTIONS request). Browsers keep the
 * yes for as long as Access-Control-Max-Age says, but Chrome does not use a kept yes for a fetch with cache: 'no-store'
 * (nor 'no-cache' or 'reload'), so every such call cost a second round trip.
 *
 *   1. Source: no POST sets no-store (a POST answer is never read back from a browser's store).
 *   2. Source: the GET reads that went without it are the ones listed here. Those to a function set no cache mode, and
 *      that function sends Cache-Control: no-store. Those to the REST address (which sends no caching headers) take
 *      their mode from window.__svReadCache (005): none, but no-store while a page reached with Back is loading.
 *   3. Source: the functions the page calls most let the yes be kept.
 *   4. In real engines, against servers that answer like those two: every read gets a new answer, also right after a
 *      save and when two run at once; and in Chromium five calls ask once.
 *   5. After Back, while the page loads, a browser reuses any stored answer whatever its age (the REST answers are
 *      stored, having no caching headers). With the head's own guard no read shows an old answer then either, also one
 *      that sets no cache mode; on a page opened the usual way the guard leaves fetch alone
 *      (docs/ops/repairs/2026-12-23-back-button-old-answers.md).
 *
 * ASK_ONCE_ENGINES=chromium,webkit,firefox (default chromium).
 */
const assert = require('assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src/index');
const ok = m => console.log('  ok  ' + m);
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* The object literal around one place in the source. */
function objectAround(s, at) {
  let from = at, to = at, depth = 0;
  for (; from > 0; from--) { if (s[from] === '}') depth++; else if (s[from] === '{') { if (!depth) break; depth--; } }
  for (depth = 0; to < s.length; to++) { if (s[to] === '{') depth++; else if (s[to] === '}') { if (!depth) break; depth--; } }
  return s.slice(from, to + 1);
}

// The GET reads that ask once: file, the start of the call, where it goes ('rest' or the function's name).
const ONCE = [
  ['005-head-boot.html.part', 'read.response = fetch(url, {', 'rest'],
  ['067-workload-board-source.js.part', "key=eq.prod_authority&limit=2';\n        const response = await fetch(url, {", 'rest'],
  ['120-calendar-flags-write-repair.js.part', 'await fetch(WRITE_UI_AUTHORITY_URL, {', 'rest'],
  ['120-calendar-flags-write-repair.js.part', "encodeURIComponent(flagKey || CALENDAR_UPSERT_FLAG_KEY) + '&limit=1';\n            const resp = await fetch(url, {", 'rest'],
  ['120-calendar-flags-write-repair.js.part', "encodeURIComponent(CALENDAR_CARD_WRITE_FLAG_KEY) + '&limit=1';\n            const resp = await fetch(url, {", 'rest'],
  ['150-calendar-hydration-import.js.part', "'&id=in.(' + encodeURIComponent(list) + ')';\n        try {\n            const response = await fetch(url, {", 'rest'],
  ['180-calendar-native-post-media.js.part', 'const resp = await fetch(url, { cache: window.__svReadCache(),', 'rest'],
  ['180-calendar-native-post-media.js.part', "fetch(url, { method: 'GET', headers: _syncviewEfHeaders({ Accept: 'application/json' }, CAPTION_GENERATE_EF_URL)", 'caption-generate', 4],
  ['187-frame-viewer.js.part', 'if (!resp) resp = await fetch(url, {', 'rest'],
  ['188-review-stage-switch.js.part', 'const resp = await svFetchRetryOnce(url, {', 'rest'],
  ['199-card-history.js.part', "fetch(url, { method: 'GET', headers: _syncviewEfHeaders({ Accept: 'application/json' }, CAPTION_GENERATE_EF_URL)", 'caption-generate'],
  ['260-production-refresh-boot.js.part', "encodeURIComponent(PROD_RT_FLAG_KEY) + '&limit=1';\n                const response = await fetch(url, {", 'rest'],
  ['300-tiktok-upload.js.part', "encodeURIComponent(TIKTOK_UPLOAD_SOURCE_FLAG_KEY) + '&limit=1';\n            const resp = await fetch(url, {", 'rest'],
  ['326-core-messages-inbox.js.part', "fetch(listUrl, { method: 'GET',", 'production-comments']
];
const KEPT_YES = ['production-write', 'production-comments', 'trial-reels', 'trial-request', 'thumbnail-folder-resolve',
  'workload-plan', 'analytics-read', 'caption-generate', 'instagram-upload', 'tiktok-upload', 'thumbnail-revision-read'];

function sourceChecks() {
  const posts = [];
  for (const f of fs.readdirSync(SRC).filter(n => n.endsWith('.part'))) {
    const s = fs.readFileSync(path.join(SRC, f), 'utf8');
    for (const m of s.matchAll(/cache:\s*['"](no-store|no-cache|reload)['"]/g)) {
      if (/method:\s*['"]POST['"]/.test(objectAround(s, m.index))) posts.push(f + ':' + s.slice(0, m.index).split('\n').length);
    }
  }
  assert.deepEqual(posts, [], "a POST with cache: '...' asks the permission question every time; leave the setting out");
  ok('no POST in the page sets a cache mode');

  const cors = fn => { const s = read('supabase/functions/' + fn + '/index.ts'); const a = s.indexOf('const CORS'); return s.slice(a, s.indexOf('};', a)); };
  for (const [file, start, where, times] of ONCE) {
    const s = read('src/index/' + file).replace(/\r\n/g, '\n');
    const parts = s.split(start);
    assert.equal(parts.length - 1, times || 1, file + ' has the read this test knows: ' + start);
    for (let i = 1, at = 0; i < parts.length; i++) {
      at += parts[i - 1].length + start.length;
      const modes = objectAround(s, at).match(/cache:[^\n]*?(?=,|\n)/g) || [];
      if (where === 'rest') assert.deepEqual(modes, ['cache: window.__svReadCache()'], file + ': a REST read takes its cache mode from __svReadCache');
      else assert.deepEqual(modes, [], file + ': a read from a function that sends no-store sets no cache mode');
    }
    if (where !== 'rest') assert(/"Cache-Control": "no-store"/.test(cors(where)), where + ' tells browsers never to keep its answers');
  }
  ok(ONCE.reduce((n, r) => n + (r[3] || 1), 0) + ' frequent reads ask once, each from a place whose answers are never kept');

  for (const fn of KEPT_YES) assert(/"Access-Control-Max-Age": "7200"/.test(cors(fn)), fn + ' lets browsers keep the yes for 2 hours');
  ok(KEPT_YES.length + ' functions let browsers keep the yes for 2 hours');
}

const listen = handler => new Promise(done => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => done(s)); });

async function engineChecks(name, page, api, log) {
  const at = 'http://127.0.0.1:' + api.address().port;
  const asked = () => log.filter(m => m === 'OPTIONS').length;
  for (const kind of ['rest', 'function']) {
    log.length = 0;
    const answers = await page.evaluate(async ([at, kind]) => {
      const headers = { apikey: 'k', Accept: 'application/json' };
      const get = async () => (await (await fetch(at + '/' + kind, { headers })).json()).value;
      const save = async () => (await (await fetch(at + '/' + kind + '-save', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' })).json()).value;
      const out = [];
      for (let i = 0; i < 5; i++) { const saved = await save(); out.push([saved, await get()]); }
      const two = await Promise.all([get(), get()]);
      const saved = await save();
      return { out, two, last: [saved, await get()] };
    }, [at, kind]);
    // The server counts saves and answers with the count at that moment: an old answer would show a smaller number.
    answers.out.concat([answers.last]).forEach(([saved, seen]) => assert.equal(seen, saved, name + ', ' + kind + ': a read right after a save shows that save'));
    answers.two.forEach(v => assert.equal(v, answers.out[4][0], name + ', ' + kind + ': two reads at once are both current'));
    const reads = log.filter(m => m === 'GET').length;
    assert.equal(reads, 8, name + ', ' + kind + ': every read reached the server');
    if (name === 'chromium') assert.equal(asked(), 2, 'chromium asks once per address for 6 saves and 8 reads');
    ok(name + ', answers like ' + (kind === 'rest' ? 'the REST address' : 'a function') + ': 8 reads, all from the server, all current; permission asked ' + asked() + ' times for 14 calls');
  }
}

/* Back to a page that reads while it loads. The page is served no-store so the browser loads it again instead of
   bringing the old one back whole. The guard is the page's own, cut from the head, with this test's server as "ours". */
const HELPER = (() => {
  const s = read('src/index/005-head-boot.html.part').replace(/\r\n/g, '\n');
  const m = s.match(/ {4}window\.__svReadCache = function \(\) \{\n[\s\S]*?\n {4}\};\n[\s\S]*?\n {8}\}\)\(window\.fetch\);\n {4}\}\n/);
  assert(m, 'the head defines window.__svReadCache and the guard on fetch');
  const live = s.match(/var svBase = '(https:[^']+)'/)[1] + '/';
  assert.equal(m[0].split(live).length, 2, 'the guard is for the address the head reads from');
  assert(s.indexOf(m[0]) < s.search(/[^.\w]fetch\(/), 'the guard stands before the first read of the head');
  return at => m[0].replace(live, at + '/');
})();
async function backChecks(name, page, site, log) {
  const at = 'http://localhost:' + site.address().port;
  const shown = async () => { await page.waitForFunction('window.done === true'); return page.evaluate('window.out'); };
  await page.goto(at + '/reader');
  const first = await shown();
  await page.goto(at + '/elsewhere');
  await page.evaluate(url => fetch(url, { method: 'POST', headers: { apikey: 'k' }, body: '{}' }), 'http://127.0.0.1:' + apiPort + '/rest-save');
  log.length = 0;
  await page.goBack();
  const back = await shown();
  assert.notEqual(back.opened, first.opened, name + ': Back loaded the page again');
  const current = first.early + 1;
  assert.equal(back.early, current, name + ': after Back, a read while the page loads shows the last save');
  assert.equal(back.fn, current, name + ': after Back, a read from a function shows the last save');
  assert.equal(back.late, current, name + ': after Back, a read once the page has loaded shows the last save');
  assert.equal(back.plain, current, name + ': after Back, a read that sets no cache mode shows the last save');
  assert.deepEqual([first.earlyMode, first.lateMode, first.guarded], ['default', 'default', false], name + ': a page opened the usual way sets no mode and leaves fetch alone');
  assert.deepEqual([back.earlyMode, back.lateMode, back.guarded], ['no-store', 'default', true], name + ': after Back, no-store until the page has loaded, nothing after');
  if (name === 'chromium') assert.equal(back.bare, first.bare, 'chromium: the same early read without the guard shows the old answer, which is what the guard is for');
  ok(name + ', after Back: every read shows the last save, while the page loads and after (the same read without the guard: ' + (back.bare === current ? 'current' : 'OLD') + ')');
}
let apiPort = 0;
const READER = () => `<!doctype html><title>reader</title><script>
const bareFetch = window.fetch;
${HELPER('http://127.0.0.1:' + apiPort)}
window.out = { opened: Math.random(), guarded: window.fetch !== bareFetch };
const get = (key, path, cache, ask) => (ask || fetch)('http://127.0.0.1:${apiPort}/' + path, Object.assign({ headers: { apikey: 'k' } }, cache ? { cache } : {})).then(r => r.json()).then(j => { out[key] = j.value; });
out.earlyMode = window.__svReadCache();
const early = [get('early', 'rest-early', out.earlyMode), get('plain', 'rest-plain'), get('fn', 'function-early'), get('bare', 'rest-bare', '', bareFetch)];
addEventListener('load', () => setTimeout(async () => { out.lateMode = window.__svReadCache(); await Promise.all(early); await get('late', 'rest-early', out.lateMode); window.done = true; }, 50));
</script><script src="/slow.js"></script>`;

(async () => {
  sourceChecks();
  const playwright = require('playwright');
  let saves = 0;
  const log = [];
  const api = await listen((req, res) => {
    log.push(req.method);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'apikey, accept, content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '7200');
    if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
    if (req.method === 'POST') saves++;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.url.startsWith('/function')) res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ value: saves }));
  });
  apiPort = api.address().port;
  const site = await listen((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/slow.js') { res.setHeader('Content-Type', 'text/javascript'); setTimeout(() => res.end(''), 500); return; }
    res.setHeader('Content-Type', 'text/html');
    res.end(req.url === '/reader' ? READER() : '<!doctype html><title>x</title>');
  });
  try {
    for (const name of (process.env.ASK_ONCE_ENGINES || 'chromium').split(',').map(s => s.trim()).filter(Boolean)) {
      const browser = await playwright[name].launch();
      try {
        const page = await browser.newPage();
        await page.goto('http://localhost:' + site.address().port + '/');
        await engineChecks(name, page, api, log);
        await backChecks(name, page, site, log);
      } finally { await browser.close(); }
    }
  } finally { api.close(); site.close(); }
  console.log('\ncalls-ask-once-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
