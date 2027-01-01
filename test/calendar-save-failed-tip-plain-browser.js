'use strict';
/*
 * A SAVE THE SERVER DID NOT ACCEPT SAYS SO IN WORDS (1 Jan 2027). The tip on "Save failed · Retry" read "HTTP 401".
 * Real browser, fully offline, the review stage fixture (fictional names).
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, CLIENT, STAFF, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const t = await open(browser, origin, { stage: 'smm', staff: STAFF });
    let status = 401;
    await t.page.route('**/functions/v1/{calendar-upsert,calendar-card-write}', r => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":false}' }));
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function');
    await t.page.evaluate(name => { _syncviewStaffIdentityVerified = true; wlMergeClientsFromSheet([name]); _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
    const caption = t.page.locator('#calBody textarea').first();
    await caption.waitFor({ timeout: 30000 });
    await sleep(900);
    const tip = async words => {
      await caption.click();
      await caption.fill(words);
      await t.page.evaluate(() => document.activeElement.blur());
      const button = t.page.locator('button.cal-card-saving.is-error').first();
      await button.waitFor({ timeout: 15000 });
      return button.getAttribute('data-tip');
    };
    const signedOut = await tip('Written after the sign-in ran out');
    expect(signedOut === 'Your sign-in was not accepted. Sign in again. Click to retry', 'a refused sign-in: ' + signedOut);
    status = 500;
    await t.page.locator('button.cal-card-saving.is-error').first().click();
    await sleep(1500);
    const broken = await t.page.locator('button.cal-card-saving.is-error').first().getAttribute('data-tip');
    expect(broken === 'The server did not answer properly. Click to retry', 'a broken server: ' + broken);
    expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
    await t.ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) process.exit(1);
  console.log('calendar-save-failed-tip-plain-browser: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
