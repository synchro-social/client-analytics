'use strict';
/*
 * TWO ODD ONES OUT, found by putting the same control from every page side by side (1 Jan 2027). Real browser,
 * fully offline, the review stage fixture (fictional names).
 *   - Messages that could not load: "Try again" is a button with a border, not a grey word that reads as switched off;
 *   - Samples: the Review and Sheet switch has the Calendar's small corners, not fully round ones.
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
    const t = await open(browser, origin, { stage: 'kasper', inbox: [], staff: STAFF });
    await t.page.route(/\/functions\/v1\/production-comments/, r => r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: '{"ok":false}' }));
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function');
    await t.page.evaluate(name => { _syncviewStaffIdentityVerified = true; wlMergeClientsFromSheet([name]); navTo('messages'); }, CLIENT);
    const retry = t.page.locator('#msgPage .msg-chat-empty .msg-act, #msgPage .msg-inbox-empty .msg-act').first();
    await retry.waitFor({ timeout: 30000 });
    const border = await retry.evaluate(e => [getComputedStyle(e).borderTopWidth, Math.round(e.getBoundingClientRect().height)]);
    expect(border[0] === '1px' && border[1] >= 26, 'Try again under the failure line is a bordered button (' + border + ')');
    await t.page.evaluate(() => navTo('samples'));
    const tab = t.page.locator('#sxrView .cal-view-btn').first();
    await tab.waitFor({ timeout: 30000 });
    await sleep(500);
    const radius = await tab.evaluate(e => [getComputedStyle(e).borderRadius, getComputedStyle(e.parentElement).borderRadius]);
    expect(radius[0] === '7px' && radius[1] === '7px', 'the Samples switch has small corners (' + radius + ')');
    expect(!t.errors.length, 'no page errors: ' + t.errors.join(' | '));
    await t.ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) process.exit(1);
  console.log('retry-button-and-samples-corners-browser: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
