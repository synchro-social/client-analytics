'use strict';
/* sign-in-first-page-browser.js -- the first page after signing in at the front door. Fully offline.
 *   1  Signing in with the Enter key leaves no black label (the staff menu's hint) over the page. */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

let failures = 0;
const ok = (value, message) => { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const member = { id: 'fixture_operator', name: 'Fixture Operator', role: 'admin', team: null, active: true };

(async () => {
  const server = await serveStatic(), browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const url = route.request().url();
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/jsdelivr|googleapis|gstatic/.test(url)) return route.abort();
      const body = /key-verify/.test(url) ? { ok: true, role: 'admin', member }
        : /team_members/.test(url) ? [member] : /\/rest\/v1\//.test(url) ? [] : {};
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.locator('#staffIdentityForm [aria-haspopup="listbox"]').click();
    await page.getByRole('option', { name: member.name }).click();
    await page.locator('#staffIdentityKey').fill('fixture-key');
    await page.locator('#staffIdentityKey').press('Enter');
    await page.waitForSelector('#staffIdentityOverlay', { state: 'detached', timeout: 20000 });
    await page.waitForTimeout(500);
    ok(await page.locator('#headerMenuButton').isVisible(), '1: the page opened');
    ok(!(await page.locator('#globalTooltip').count()), '1: and no hint is lying over it');
    ok(!errors.length, 'no page errors ' + JSON.stringify(errors));
  } catch (e) { ok(false, 'stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failures) process.exit(1);
})();
