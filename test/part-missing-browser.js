'use strict';
require('./helpers/closed-browser');
/*
 * A file of the page that the host answers "not found" for (30 Dec 2026). Four publishes in a row had it: for some
 * seconds one script of the new page was not there yet. The page read itself again once, at once, and then stayed broken.
 *
 * The built site folder (scripts/pages-site.js) is served by a server of our own that says 404 for one script as long as
 * a case wants. Nothing reaches a live backend; every read is answered empty.
 *   1. missing for the first seconds: the page keeps its grey shape with no app code half started, opens by itself, and
 *      one report (part_missing) leaves with the file's name;
 *   2. missing once: read again at once, nothing is said;
 *   3. missing for good: a bounded number of readings, then "could not be loaded" with a button, which works later;
 *   4. a file that is there and still does not run to its end: the page opens with what ran, no endless reloading;
 *   5. a form, which gets the whole script as one file;
 *   6. a tab whose own file is missing for some seconds keeps its grey shape and opens; one that never comes says so;
 *   7. the new phone interface.
 * In no case does the word "Loading" show. On main only 2 and 6b pass.
 */
const assert = require('assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const site = require('../scripts/pages-site.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* rule(file, isScript): true answers 404. */
async function open(browser, dir, address, rule, opt = {}) {
  const inner = await site.pagesServer(dir);
  const seen = { documents: 0, reports: [], errors: [], asked: 0 };
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname;
    if (req.headers['sec-fetch-dest'] === 'document') seen.documents++;
    if (/^\/js\//.test(name)) {
      if (rule(name, req.headers['sec-fetch-dest'] === 'script')) {
        seen.asked++;
        res.writeHead(404, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
        return res.end('<!doctype html>not found');
      }
      res.setHeader('Cache-Control', opt.noStore ? 'no-store' : 'public, max-age=31536000, immutable');
    } else res.setHeader('Cache-Control', 'no-cache');
    http.get({ port: inner.address().port, host: '127.0.0.1', path: req.url }, r => {
      const change = opt.change && /^\/js\//.test(name) ? text => opt.change(name, text) : null;
      if (change) { const all = []; r.on('data', d => all.push(d)).on('end', () => { const text = Buffer.concat(all).toString('utf8'); res.writeHead(r.statusCode, r.headers); res.end(change(text) ?? text); }); return; }
      res.writeHead(r.statusCode, r.headers); r.pipe(res); }).on('error', () => res.destroy());
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const ctx = await browser.newContext(opt.phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(origin)) return route.fallback();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (/write-diagnostics/.test(u)) { try { seen.reports.push(JSON.parse(route.request().postData())); } catch (e) {} }
    if (/\/rest\/v1\//.test(u)) return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '[]' });
    if (/\/functions\/v1\//.test(u)) return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{}' });
    return route.abort();
  });
  if (opt.staff !== false) await seedStaffGate(ctx);
  if (opt.phone) await ctx.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  const page = await ctx.newPage();
  page.on('pageerror', e => seen.errors.push(String(e.message)));
  page.on('framenavigated', f => { if (f === page.mainFrame()) seen.errors.length = 0; });
  await page.goto(origin + address, { waitUntil: 'commit' });
  return { page, seen, close: async () => { await ctx.close(); server.close(); inner.close(); } };
}
const whole = page => page.waitForFunction(() => self.__svLoad && self.__svParts && self.__svLoad.files.every(f => self.__svParts.includes(f)) && document.readyState === 'complete', null, { timeout: 60000 });
const missed = seen => seen.reports.filter(r => r.operation === 'part_missing');
// What a person sees: the words kept for screen readers alone are left out.
const words = page => page.evaluate(() => { const hid = [...document.querySelectorAll('.sr-only')]; hid.forEach(e => { e.style.display = 'none'; }); const t = document.body.innerText; hid.forEach(e => { e.style.display = ''; }); return t; }).catch(() => '');
const waiting = page => page.waitForFunction(() => { try { return !!JSON.parse(sessionStorage.getItem('syncview_split_reload')).wait && document.readyState === 'complete' && !(self.__svParts || []).length; } catch (e) { return false; } }, null, { timeout: 10000 });
const until = async (fn, what, ms = 15000) => { for (const end = Date.now() + ms; !fn();) { if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(50); } };
const forSeconds = (re, s) => { let from = 0; return name => { if (!re.test(name)) return false; from ||= Date.now(); return Date.now() - from < s * 1000; }; };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); };

const CASES = {
  '1. missing for the first seconds: the grey shape stays, the page opens by itself, one report': async (b, dir) => {
    const t = await open(b, dir, '/calendar', forSeconds(/sv-11-/, 5));
    await waiting(t.page);
    assert(await t.page.evaluate(() => [...document.querySelectorAll('.boot-skeleton-variant')].some(e => e.offsetParent)), 'the grey shape is not on screen');
    assert.doesNotMatch(await words(t.page), /Loading/);
    await shot(t.page, 'wait');
    await whole(t.page);
    assert.equal(t.seen.documents, 4, 'readings');
    await until(() => missed(t.seen).length, 'the report');
    await sleep(1500);
    assert.equal(missed(t.seen).length, 1);
    const said = JSON.stringify(missed(t.seen)[0]);
    assert.match(said, /File sv-11-core missing, \d+ s, read 2 more/);
    assert.deepEqual(t.seen.errors, []);
    await t.close();
  },
  '2. missing once: read again at once, nothing is said': async (b, dir) => {
    let n = 0;
    const t = await open(b, dir, '/calendar', name => /sv-11-/.test(name) && n++ < 1);
    await whole(t.page);
    assert.equal(t.seen.documents, 2);
    assert.equal(await t.page.locator('.sv-toast').count(), 0);
    assert.equal(await t.page.evaluate(() => sessionStorage.getItem('syncview_split_reload')), null);
    await t.close();
  },
  '3. missing for good: it stops, says so, and the button works once the file is there': async (b, dir) => {
    let gone = true;
    const t = await open(b, dir, '/workload', name => gone && /sv-11-/.test(name));
    const button = t.page.locator('.sv-toast-action', { hasText: 'Try again' });
    await button.waitFor({ timeout: 55000 });
    await shot(t.page, 'stopped');
    assert.match(await words(t.page), /This page could not be loaded\./);
    const readings = t.seen.documents;
    assert.equal(readings, 3);
    await sleep(3000);
    assert.equal(t.seen.documents, readings, 'it went on reloading');
    gone = false;
    await button.click();
    await whole(t.page);
    await until(() => missed(t.seen).length, 'the report');
    assert.match(JSON.stringify(missed(t.seen)[0]), /gave up/);
    await t.close();
  },
  '3b. it says so on a form and on a client link too, on top of what is there': async (b, dir) => {
    await Promise.all([['/ai_onboarding_form', /sv-full-/, 'form-stopped'], ['/?c=synthetic-slug&v=calendar&t=synthetic-token', /sv-11-/, 'client-stopped']].map(async ([address, re, name]) => {
      const t = await open(b, dir, address, file => re.test(file), { staff: false });
      const button = t.page.locator('.sv-toast-action', { hasText: 'Try again' });
      await button.waitFor({ timeout: 55000 });
      await sleep(500);
      await shot(t.page, name);
      await button.click({ trial: true, timeout: 3000 });
      await t.close();
    }));
  },
  '4. a file that is there and does not run to its end: the page opens with what ran, and does not keep reloading': async (b, dir) => {
    // Breaks at its very end, before the line that says it ran.
    const breaks = (name, text) => /sv-24-/.test(name) ? text.replace(/\n;\(self\.__svParts/, '\n;throw new Error("synthetic");$&') : null;
    await Promise.all([{}, { phone: true }].map(async opt => {
      const t = await open(b, dir, '/calendar', () => false, { ...opt, change: breaks });
      await until(() => missed(t.seen).length, 'the report', 40000);
      const readings = t.seen.documents;
      assert(readings <= 4, readings + ' readings');
      assert.match(JSON.stringify(missed(t.seen)[0]), /sv-24-core there but did not run/);
      await sleep(3000);
      assert.equal(t.seen.documents, readings, 'it went on reloading');
      assert.equal(await t.page.locator('.sv-toast').count(), 0);
      assert.equal(await t.page.evaluate(() => typeof navTo), 'function', 'the app did not start');
      assert(await t.page.evaluate(() => ![...document.querySelectorAll('.boot-skeleton-variant')].some(e => e.offsetParent)), 'the page never opened');
      // The next opening in this tab starts at once.
      await t.page.reload({ waitUntil: 'load' });
      await sleep(3000);
      assert.equal(t.seen.documents, readings + 1);
      assert.equal(missed(t.seen).length, 1, 'said once');
      await t.close();
    }));
  },
  '4b. a script that is refused only as a script: no endless reloading': async (b, dir) => {
    const t = await open(b, dir, '/calendar', (name, script) => script && /sv-24-/.test(name), { noStore: true });
    await until(() => missed(t.seen).length, 'the report', 40000);
    const readings = t.seen.documents;
    assert.equal(readings, 4);
    await sleep(3000);
    assert.equal(t.seen.documents, readings, 'it went on reloading');
    await t.close();
  },
  '5. a form opens by itself too': async (b, dir) => {
    const t = await open(b, dir, '/ai_onboarding_form', forSeconds(/sv-full-/, 5), { staff: false });
    await waiting(t.page);
    assert.doesNotMatch(await words(t.page), /Loading/);
    await shot(t.page, 'form');
    await t.page.locator('#obCard').waitFor({ timeout: 30000 });
    await t.close();
  },
  '6. a tab whose own file is late keeps its grey shape and opens': async (b, dir) => {
    const t = await open(b, dir, '/workload', forSeconds(/sv-\d+-workload-/, 5));
    await whole(t.page);
    await sleep(1500);
    assert.equal(await t.page.locator('[data-sv-area-wait]').count(), 1, 'the grey shape');
    assert.equal(await t.page.locator('[data-sv-area-retry]').count(), 0);
    assert.doesNotMatch(await words(t.page), /Loading/);
    await t.page.waitForFunction(() => svAreaApi('workload') && !document.querySelector('[data-sv-area-wait]'), null, { timeout: 20000 });
    assert.equal(t.seen.documents, 1);
    await until(() => missed(t.seen).length, 'the report');
    assert.match(JSON.stringify(missed(t.seen)[0]), /workload missing/);
    await t.close();
  },
  '6b. a tab whose file never comes says so': async (b, dir) => {
    const t = await open(b, dir, '/workload', name => /sv-\d+-workload-/.test(name));
    await t.page.locator('[data-sv-area-retry]').waitFor({ timeout: 60000 });
    assert.equal(t.seen.documents, 1);
    await t.close();
  },
  '7. the new phone interface: a late file is waited for, without a run of reloads': async (b, dir) => {
    const t = await open(b, dir, '/calendar', forSeconds(/sv-11-/, 5), { phone: true });
    // The second reading, the one that waits: it stands for nine seconds, the first one for a moment.
    await t.page.waitForFunction(() => { try { return svPhoneNew() && svpEarly && JSON.parse(sessionStorage.getItem('syncview_split_reload')).wait === false && document.readyState === 'complete'; } catch (e) { return false; } }, null, { timeout: 10000 });
    await sleep(1000);
    assert.equal(await t.page.evaluate(() => (self.__svParts || []).filter(f => self.__svLoad.files.includes(f)).length), 0, 'the app was half started');
    await shot(t.page, 'phone');
    await whole(t.page);
    assert(t.seen.documents <= 3, t.seen.documents + ' readings');
    await until(() => missed(t.seen).length, 'the report');
    await t.close();
  },
};

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'part-missing-'));
  const dir = path.join(tmp, 'site');
  site.build(dir);
  const browser = await chromium.launch();
  let failed = 0;
  try {
    // They mostly wait, so they run beside each other.
    await Promise.all(Object.entries(CASES).filter(([n]) => !process.env.ONLY || n.startsWith(process.env.ONLY)).map(([name, run]) => run(browser, dir)
      .then(() => console.log('  ok  ' + name), e => { failed++; console.log('  FAIL  ' + name + '\n        ' + String(e && e.message || e).split('\n').slice(0, 6).join('\n        ')); })));
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(failed ? `part-missing: ${failed} failed` : 'part-missing: all cases passed');
  process.exit(failed ? 1 : 0);
})();
