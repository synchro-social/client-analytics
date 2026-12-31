'use strict';
/* failed-read-says-so-browser.js -- a page whose read fails says so and stops, on a computer. Fully offline.
 *
 *   1  Filming plans: the failed list is asked for once, not over and over (on 31 Dec 2026 the page redrew itself and
 *      asked again for as long as it was open), and grey rows give way to "did not open" with Try again, which asks
 *      once more and shows the list when it answers.
 *   2  Templates still opens when the numbers the first page waits for never arrive: it asks for its rows itself.
 *   3  Leads, the front page: every tile says it could not load instead of keeping a grey block for good.
 */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
let failures = 0;
const ok = (value, message) => { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } };

(async () => {
  const server = await serveStatic(), browser = await chromium.launch(), errors = [];
  let asks = 0, working = false;
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await seedStaffGate(page);
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const r = route.request(), url = r.url();
      const reply = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return reply({ ok: true, role: 'admin', member: { id: 'qa', name: 'QA Admin', role: 'admin', team: null } });
      if (/\/functions\/v1\/filming-plans/.test(url)) { asks++; return working ? reply({ ok: true, plans: [] }) : reply({ ok: false }, 500); }
      if (/\/functions\/v1\/(crm-leads|ads-leads|client-)/.test(url)) return reply({ ok: false }, 500);
      return reply(/\/rest\/v1\//.test(url) ? [] : {});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.svArea === 'function' && _syncviewStaffCan('onboarding'), null, { timeout: 30000 });
    await page.evaluate(() => navTo('filming-plans'));
    await page.waitForSelector('.fp-failed', { timeout: 15000 });
    await page.waitForTimeout(1500);
    ok(asks === 1 && !await page.$('.fp-loading'), '1: asked once, and the grey rows are gone (' + asks + ')');
    working = true;
    await page.click('.fp-failed button');
    await page.waitForSelector('.fp-failed', { state: 'detached', timeout: 15000 });
    await page.waitForTimeout(500);
    ok(asks === 2 && !await page.$('.fp-loading'), '1: Try again asks once more and the list shows (' + asks + ')');

    // The calendar fixture: a landing whose client list and numbers do not come as the first page expects.
    const { page: other } = await require('../qa/calendar-scroll-perf/measure.js').openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, {});
    other.on('pageerror', e => errors.push(e.message));
    await other.evaluate(() => navTo('templates'));
    await other.waitForSelector('#content .tpl-view, #content [class*="tpl-"]', { timeout: 30000 });
    await other.waitForTimeout(2500);
    const grey = await other.$$eval('#content [class*="skeleton"]', els => els.filter(el => el.getBoundingClientRect().height).length);
    ok(grey === 0, '2: Templates shows itself, no grey shapes left (' + grey + ')');

    await page.evaluate(() => navTo('leads'));
    await page.waitForSelector('#crmHome .crm-tile-fact b', { timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector('#crmHome .crm-fact-skel'), null, { timeout: 15000 }).catch(() => {});
    const facts = await page.$$eval('#crmHome .crm-home-tile .crm-tile-fact', els => els.map(el => el.textContent));
    ok(facts.length > 3 && facts.every(text => /could not load/.test(text)), '3: every tile says it could not load ' + JSON.stringify(facts));
    ok(!errors.length, 'no page errors ' + JSON.stringify(errors));
  } catch (e) { ok(false, 'stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failures) { console.error(failures + ' failed'); process.exit(1); }
  console.log('all good');
})();
