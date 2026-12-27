'use strict';
require('./helpers/closed-browser');
/*
 * The "new version" reminder works on a host that sends no ETag and no Last-Modified on the page.
 *
 * Since 9 Dec 2026 the site is on Cloudflare Pages, which sends neither header on the page. The update check
 * compared exactly those two, so it had nothing to compare and was silent for every open tab: no self-reload of
 * a hidden tab, no Reload bar, no wall after four stale hours, and the owner's version floor did nothing
 * (OPEN_REPAIRS 813; the owner chose "on, as designed" on 16 Dec 2026).
 *
 * Now the build writes the page's own name into the update check and publishes the newest build's name in
 * /version.json (scripts/index-split.js, stampBuild). When the host gives no token, the two names are compared.
 *
 * This runs the real update-check script from the built page in Chromium, on a page served from a non-loopback
 * host (the script stays silent on 127.0.0.1), with a fake clock and a fake host like Cloudflare Pages: no
 * headers on the page, and a /version.json the test moves forward to "publish". It checks:
 *   1. the same build -> nothing happens, and the stamp is what was asked;
 *   2. a publish while the tab is hidden and clean -> the tab reloads itself once, and is current afterwards;
 *   3. a publish while someone works in the tab -> no bar for an hour, then one bar; a dismiss holds; the wall
 *      still comes after four stale hours;
 *   4. a tab the browser restored from its cache after a publish (an old page, a new stamp on the first poll)
 *      is found stale at once;
 *   5. a host that does send a token is judged as before and is never asked for the stamp;
 *   6. no stamp, a broken stamp, or a page no build has named -> silence, never an error or a reload.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

require('../scripts/ensure-built').ensureBuilt();
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const at = INDEX.indexOf('(function appUpdateNudge(');
assert.ok(at > -1, 'the update-check script is in index.html');
const RAW = INDEX.slice(INDEX.lastIndexOf('<script>', at), INDEX.indexOf('</script>', at) + '</script>'.length);
// The page's own name sits in one line of the script: the slot in the source, 16 hex digits in a built page.
const OWN = /var OWN_BUILD = '[^']*';/;
assert.ok(OWN.test(RAW), 'the update-check script holds the build name line');
const scriptOf = name => RAW.replace(OWN, "var OWN_BUILD = '" + name + "';");

const A = 'a'.repeat(16), B = 'b'.repeat(16), C = 'c'.repeat(16);
const MIN = 60 * 1000, H = 60 * MIN;
const T0 = Date.parse('2026-12-16T14:00:00Z');
const real = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
function ok(cond, label) { assert.ok(cond, label); checks++; console.log('  ok  ' + label); }

// host: { live, page, tag, stamp } -- the newest build's name, the name of the page the host hands out (defaults to
// live), an ETag for the page (none = Cloudflare Pages), and what /version.json answers ('json' | 'missing' | 'broken').
async function open(browser, host) {
  const h = Object.assign({ live: A, page: '', tag: '', stamp: 'json', loads: 0, stampAsks: 0, heads: 0 }, host);
  const errors = [];
  const context = await browser.newContext();
  await context.route('https://syncview.test/**', route => {
    const req = route.request();
    const url = new URL(req.url());
    const headers = { 'content-type': 'text/html' };
    if (h.tag) headers.etag = '"' + h.tag + '"';
    if (h.modified) headers['last-modified'] = h.modified;
    if (url.pathname === '/version.json') {
      h.stampAsks++;
      if (h.stamp === 'missing') return route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>Not found</title>' });
      if (h.stamp === 'broken') return route.fulfill({ status: 200, contentType: 'application/json', body: '<!doctype html>' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ build: h.live }) + '\n' });
    }
    if (req.method() === 'HEAD') { h.heads++; return route.fulfill({ status: 200, headers, body: '' }); }
    h.loads++;
    const name = h.page === 'unnamed' ? '%SV_BUILD%' : (h.page || h.live);
    h.page = h.page === 'unnamed' ? 'unnamed' : '';   // an old page is handed out once; a reload gets the live one
    return route.fulfill({ status: 200, headers, body: '<!doctype html><html><head></head><body><textarea id="draft"></textarea>' + scriptOf(name) + '</body></html>' });
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.addInitScript(() => {
    window.__hidden = false; window.__bars = 0;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.id === 'svUpdateBar') window.__bars++; })))
      .observe(document, { childList: true, subtree: true });
  });
  await page.clock.install({ time: T0 });
  await page.goto('https://syncview.test/');
  const t = { page, host: h, context, errors };
  t.tick = async ms => { // advance in poll-sized steps, letting each answer settle
    for (let left = ms; left > 0; left -= 5 * MIN) { await page.clock.runFor(Math.min(left, 5 * MIN)); await real(60); }
  };
  t.hide = () => page.evaluate(() => { window.__hidden = true; });
  t.state = () => page.evaluate(() => ({ bars: window.__bars, bar: !!document.getElementById('svUpdateBar'), wall: !!document.getElementById('svUpdateWall') }));
  await t.tick(6000); // the first poll
  return t;
}

(async () => {
  const browser = await chromium.launch();
  try {
    // A header disappearing or coming back does not mean the app changed.
    for (const tag of ['', 'first']) {
      const t = await open(browser, { tag });
      await t.hide();
      t.host.tag = tag ? '' : 'first';
      await t.tick(5 * MIN);
      ok(t.host.loads === 1, 'switching from ' + (tag ? 'a tag to a build' : 'a build to a tag') + ' leaves a current hidden tab alone');
      t.host.tag = '';
      t.host.modified = new Date(T0).toUTCString();
      await t.tick(5 * MIN);
      ok(t.host.loads === 1, 'a date is also a separate comparison');
      t.host.modified = '';
      t.host.tag = 'second';
      await t.tick(5 * MIN);
      ok(t.host.loads === 2, 'a changed tag is still noticed across an interruption');
      await t.context.close();
    }
    {
      const t = await open(browser, { tag: 'first' });
      await t.hide();
      t.host.tag = '';
      t.host.live = B;
      await t.tick(5 * MIN);
      ok(t.host.loads === 2, 'the first build after a tag compares against the loaded page');
      await t.context.close();
    }
    // 1. Nothing new is out.
    {
      const t = await open(browser);
      await t.tick(H);
      const s = await t.state();
      ok(t.host.stampAsks > 0, 'a host that sends no token on the page is asked for the build stamp instead');
      ok(s.bars === 0 && !s.wall && t.host.loads === 1, 'the same build: no bar, no wall, no reload');
      await t.hide(); await t.tick(H);
      ok(t.host.loads === 1, 'and a hidden tab on the newest build is left alone');
      ok(t.errors.length === 0, 'no page error (' + t.errors.join(' | ') + ')');
      await t.context.close();
    }
    // 2. A publish while the tab is hidden and clean.
    {
      const t = await open(browser);
      await t.hide();
      t.host.live = B;
      await t.tick(10 * MIN);
      ok(t.host.loads === 2, 'a hidden clean tab reloads itself when a newer build is out');
      await t.hide(); await t.tick(H);
      ok(t.host.loads === 2, 'and the reloaded tab, now on the newest build, does not reload again');
      await t.context.close();
    }
    // 2b. A draft in a hidden tab is never reloaded away.
    {
      const t = await open(browser);
      await t.page.fill('#draft', 'half a comment');
      await t.hide();
      t.host.live = B;
      await t.tick(30 * MIN);
      ok(t.host.loads === 1, 'a hidden tab with a draft is not reloaded');
      await t.context.close();
    }
    // 3. A publish while someone works in the tab.
    {
      const t = await open(browser);
      await t.tick(10 * MIN); t.host.live = B;
      await t.tick(30 * MIN);
      ok((await t.state()).bars === 0, 'a publish does not interrupt a working tab at once (no bar in its first half hour)');
      await t.tick(20 * MIN); t.host.live = C;
      await t.tick(20 * MIN);
      let s = await t.state();
      ok(s.bars === 1 && s.bar, 'after an hour of staleness, two publishes later, the bar has shown exactly once');
      await t.page.click('#svUpdateBar .sv-up-x');
      await t.tick(H);
      s = await t.state();
      ok(s.bars === 1 && !s.bar && !s.wall && t.host.loads === 1, 'a dismiss holds, and the visible tab is never reloaded');
      await t.tick(2 * H + 10 * MIN);
      ok((await t.state()).wall, 'four stale hours later the wall still arrives');
      await t.context.close();
    }
    // 4. A tab restored from the browser's cache after a publish: an old page, and the first poll already names a newer build.
    {
      const t = await open(browser, { live: B, page: A });
      ok(t.host.loads === 1 && (await t.state()).bars === 0, 'a visible restored tab is not interrupted at once');
      await t.hide();
      await t.tick(5 * MIN);
      ok(t.host.loads === 2, 'a restored tab on an old build is found stale on its first polls: hidden and clean, it reloads itself');
      await t.context.close();
    }
    // 5. A host that sends a token on the page is judged by it, as before.
    {
      const t = await open(browser, { tag: 'v1' });
      await t.tick(30 * MIN);
      await t.hide();
      t.host.tag = 'v2';
      await t.tick(10 * MIN);
      ok(t.host.loads === 2, 'a host that sends a token: a hidden clean tab still reloads itself when the token changes');
      ok(t.host.stampAsks === 0, 'and such a host is never asked for the build stamp');
      await t.context.close();
    }
    // 6. Nothing to compare means silence.
    for (const [stamp, label] of [['missing', 'no stamp file (404)'], ['broken', 'a stamp that is not JSON']]) {
      const t = await open(browser, { stamp });
      await t.hide();
      t.host.live = B;
      await t.tick(H);
      const s = await t.state();
      ok(t.host.loads === 1 && s.bars === 0 && !s.wall && t.errors.length === 0, label + ': no reload, no bar, no error');
      await t.context.close();
    }
    {
      const t = await open(browser, { page: 'unnamed' });
      await t.hide();
      t.host.live = B;
      await t.tick(H);
      ok(t.host.stampAsks === 0 && t.host.loads === 1, 'a page no build has named asks for no stamp and never reloads itself');
      await t.context.close();
    }
  } finally { await browser.close(); }
  console.log('app-update-build-stamp-browser: ' + checks + ' checks passed');
})().catch(e => { console.error('FAIL  ' + (e && e.message || e)); process.exit(1); });
