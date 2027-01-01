'use strict';
require('./helpers/closed-browser');
/*
 * Pages whose list cannot be loaded, on a computer (31 Dec 2026).
 *  - Filming Plans asked again about five times a second for as long as the server was down, under grey rows with no
 *    way to try again. It asks once, says so, and offers Try again.
 *  - Leads' first page kept shimmering where a number could not be read.
 * Fully offline, made-up admin; every list is refused.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const open = async path => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 700 } });
    const state = { up: false, filming: 0 };
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const req = route.request(), url = req.url();
      const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/\/key-verify/.test(url)) return json(200, { ok: true, role: 'admin', member: ADMIN });
      if (/\/functions\/v1\/filming-plans/.test(url)) { state.filming++; return state.up ? json(200, { ok: true, plans: [{ client_slug: 'fixtureclient', client_name: 'Fixture Client', doc_url: 'https://docs.google.com/document/d/abc/edit' }] }) : json(500, { ok: false }); }
      if (/\/functions\/v1\/crm-leads/.test(url)) return json(500, { ok: false, error: 'server_error' });
      return json(200, /\/rest\/v1\//.test(url) ? [] : {});
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    return { context, page, state, errors };
  };
  try {
    const fp = await open('/filming-plans');
    const card = fp.page.locator('.fp-empty[role=alert]');
    await card.waitFor({ timeout: 15000 });
    await fp.page.waitForTimeout(2000);
    assert.equal(fp.state.filming, 1, 'a failed load of the filming plans is asked once, not over and over'); checks++;
    assert.match(await card.innerText(), /The filming plans did not open\s+Check your internet, then try again\./); checks++;
    assert.equal(await fp.page.locator('.fp-skel-row').count(), 0, 'no grey rows are left standing'); checks++;
    fp.state.up = true;
    await card.getByRole('button', { name: 'Try again' }).click();
    await fp.page.getByText('Fixture Client').first().waitFor({ timeout: 5000 });
    assert.equal(fp.state.filming, 2); checks++;
    assert.deepEqual(fp.errors, []); checks++;
    await fp.context.close();

    const crm = await open('/crm');
    await crm.page.waitForFunction(() => {
      const home = document.getElementById('crmHome');
      return home && /could not load/.test(home.innerText) && !home.querySelector('.crm-fact-skel');
    }, null, { timeout: 15000 }); checks++;
    assert.deepEqual(crm.errors, []); checks++;
    await crm.context.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`failed-loads-stop-browser: ${checks} checks passed`);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
