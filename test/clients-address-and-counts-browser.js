'use strict';
require('./helpers/closed-browser');
/* Four choices of 26 Dec 2026, on the real page in a browser, offline, with made-up clients:
 *   - a client's profile has its own address: opening one writes it, a refresh and a link open it, Back goes back;
 *     an address nobody has shows the landing;
 *   - "All clients" opens under its own button, inside the page;
 *   - Clients and Post count today's clients; the ones who left stay in the list, last;
 *   - /onboarding says "Onboarding" once.
 * SHOTS=<dir> SHOT_NAME=<before|after> only saves the pictures.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
const NAMES = ['Avery Fixture', 'Blake Sample', 'Casey Example', 'Drew Madeup', 'Emery Placeholder', 'Frankie Pretend', 'Gray Invented', 'Harper Mockup', 'Indigo Specimen', 'Jules Demo'];
const LEFT = ['Kai Former', 'Lane Bygone'];
const slug = name => name.toLowerCase().replace(/[^a-z]/g, '');
const profile = name => ({ slug: slug(name), display_name: name, email: slug(name) + '@example.invalid', instagram_handle: '@' + slug(name), extra: {}, source: 'syncview', archived_at: null, created_at: '2026-09-25T06:00:00Z', updated_at: '2026-09-25T06:00:00Z', updated_by: 'QA Admin' });
const CLIENTS = [...NAMES.map(n => ({ slug: slug(n), display_name: n, active: true, kind: 'client' })), ...LEFT.map(n => ({ slug: slug(n), display_name: n, active: false, kind: 'client' }))];

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const shots = process.env.SHOTS;
  let late = null;   // a promise: who left is answered only once it is kept
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: shots ? 2 : 1 });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const req = route.request(), url = req.url();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = body => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (/\/functions\/v1\/key-verify/.test(url)) return json({ ok: true, role: 'admin', member: ADMIN });
      const everyone = [...NAMES, ...LEFT].sort().map(profile);
      if (/\/functions\/v1\/analytics-read/.test(url) && JSON.parse(req.postData() || '{}').scope === 'overview') return json({ ok: true, principal: 'staff', scope: 'overview', latest_metrics_date: null, receipts: {}, data: { metrics: { columns: ['date', 'client_name', 'ig_followers'], rows: [] }, client_profiles: everyone } });
      if (/\/functions\/v1\/analytics-read/.test(url)) return json({ ok: true, principal: 'staff', authority: { source: 'syncview' }, clients: everyone, metrics: [] });
      if (/\/functions\/v1\/client-profile-write/.test(url)) return json({ ok: true, managers: [{ slug: 'managerone', name: 'Manager One' }], assignments: Object.fromEntries(NAMES.map(n => [slug(n), 'managerone'])) });
      if (/\/rest\/v1\/clients\?/.test(url)) return Promise.resolve(late).then(() => json(CLIENTS));
      return json(/\/rest\/v1\//.test(url) ? [] : {});
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const where = () => page.evaluate(() => location.pathname);
    const title = () => page.evaluate(() => { const h = document.querySelector('#caDetail h3'); return h ? h.textContent : ''; });
    const landing = () => page.waitForSelector('.ca-land-lead', { timeout: 15000 });
    const shot = async name => { await page.mouse.move(5, 760); await page.waitForTimeout(700); await page.screenshot({ path: `${shots}/${name}-${process.env.SHOT_NAME}.png` }); };

    await page.goto(origin + '/kasper/clients', { waitUntil: 'domcontentloaded' });
    await landing();
    if (shots) await shot('client-count-clients');
    await page.click('#caAllBtn');
    await page.waitForSelector('#caDrop .ca-row');
    if (shots) await shot('all-clients-list');
    if (!shots) {
      assert.match(await page.textContent('.ca-land-lead'), /^10 clients\./, 'the count is of today\'s clients');
      const list = await page.evaluate(() => {
        const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
        return { drop: r('#caDrop'), btn: r('#caAllBtn'), page: innerWidth, last: [...document.querySelectorAll('#caDrop .ca-row-name')].slice(-2).map(e => e.textContent), mark: document.querySelector('.ca-former').textContent };
      });
      assert.ok(list.drop.l <= list.btn.l && list.drop.r >= list.btn.r && list.drop.t >= list.btn.b - 1, 'the list is under its button');
      assert.ok(list.drop.l >= 0 && list.drop.r <= list.page, 'the list is inside the page');
      assert.deepEqual(list.last, LEFT, 'the ones who left are last, not gone');
      assert.match(list.mark, /2 former or test/);
    }
    await page.click('#caDrop [data-ca-slug="averyfixture"]');
    await page.waitForSelector('#caDetail');
    if (!shots) {
      assert.equal(await where(), '/kasper/clients/averyfixture', 'opening a client writes its address');
      await page.evaluate(() => window._caSelect('blakesample'));
      assert.equal(await where(), '/kasper/clients/blakesample');
      await page.goBack();
      await page.waitForFunction(() => /Avery/.test((document.querySelector('#caDetail h3') || {}).textContent));
      assert.equal(await where(), '/kasper/clients/averyfixture', 'Back opens the client before');
      await page.goBack();
      await landing();
      assert.equal(await where(), '/kasper/clients', 'and then the landing');
      await page.goForward();
      await page.waitForSelector('#caDetail');
      assert.equal(await title(), 'Avery Fixture', 'Forward opens the client again');
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#caDetail, .ca-land-lead', { timeout: 15000 });
    if (shots) {
      // The address bar is not in a picture of the page, so it is written above it.
      await page.evaluate(() => { const d = document.createElement('div'); d.textContent = 'After a refresh, the address is  syncview.synchrosocial.com' + location.pathname; d.style.cssText = 'position:fixed;z-index:99999;left:0;right:0;bottom:0;padding:12px 24px;background:#111;color:#fff;font:600 15px system-ui'; document.body.append(d); });
      await shot('client-address-after-refresh');
    } else {
      assert.equal(await title(), 'Avery Fixture', 'a refresh keeps the client open');
      assert.equal(await where(), '/kasper/clients/averyfixture');
      // Typing, then Back and Forward: the words are still there.
      await page.evaluate(() => window._caEditStart('averyfixture'));
      await page.fill('#caIn_email', 'typed@example.invalid');
      await page.waitForTimeout(900);
      await page.evaluate(() => { history.pushState({ nav: 'kasper' }, '', '/#kasper/clients/blakesample'); });
      await page.goBack();
      await page.waitForFunction(() => (document.getElementById('caIn_email') || {}).value === 'typed@example.invalid');
      // Another of Kasper's sections and back: Clients is on the same client, and says so in the address.
      await page.evaluate(() => window._kasperGotoTab('sales-intake'));
      await page.waitForSelector('.si-title, .si-wrap');
      assert.equal(await where(), '/kasper/sales-intake');
      await page.goBack();
      await page.waitForSelector('#caDetail');
      assert.equal(await where(), '/kasper/clients/averyfixture');
      await page.goto(origin + '/kasper/clients/nobodyhere', { waitUntil: 'domcontentloaded' });
      await landing();
      assert.equal(await where(), '/kasper/clients', 'an address nobody has shows the landing');
    }

    if (!shots) {
      // Who left is answered late: the profiles are there without it, and the count and the open list follow.
      let answer; late = new Promise(done => { answer = done; });
      await page.goto(origin + '/kasper/clients', { waitUntil: 'domcontentloaded' });
      await landing();
      const lead = () => page.evaluate(() => document.querySelector('.ca-land-lead').textContent);
      assert.match(await lead(), /^12 clients\./, 'everyone is counted while nobody is known to have left');
      await page.click('#caAllBtn');
      await page.waitForSelector('#caDrop .ca-row');
      answer(); late = null;
      await page.waitForSelector('#caDrop .ca-former', { timeout: 5000 });
      assert.match(await lead(), /^10 clients\./, 'the count follows the late answer');
    }

    await page.goto(origin + '/post', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tkClientInput', { timeout: 15000 });
    await page.waitForTimeout(1500);
    // The names built into the page are real ones: they are left out here.
    await page.evaluate(all => { WL_CLIENT_NAMES.splice(0, WL_CLIENT_NAMES.length, ...all); window.navTo('tiktok-upload', false); }, [...NAMES, ...LEFT]);
    await page.waitForSelector('#tkClientInput');
    if (shots) { await page.waitForTimeout(1500); await shot('client-count-post'); }
    else {
      await page.waitForFunction(() => document.getElementById('tkClientCount').textContent === '10 clients', null, { timeout: 5000 });
      await page.fill('#tkClientInput', 'Kai For');
      await page.waitForSelector('[data-tk-client-pick="Kai Former"]', { timeout: 5000 });
    }

    await page.goto(origin + '/onboarding', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.obv-inbox-title', { timeout: 15000 });
    if (shots) await shot('onboarding-title');
    else {
      const titles = await page.evaluate(() => [...document.querySelectorAll('.kasper-title, .obv-inbox-title')].filter(e => e.offsetParent && e.textContent.trim() === 'Onboarding').length);
      assert.equal(titles, 1, 'Onboarding is said once');
      assert.deepEqual(errors, [], 'no page errors');
      console.log('clients-address-and-counts-browser: all checks passed');
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
