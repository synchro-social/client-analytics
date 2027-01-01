'use strict';
/*
 * SYNCLINEAR SAYS IN PLAIN WORDS THAT IT DID NOT LOAD (1 Jan 2027). A failed read showed "Production preview could
 * not load. clients read failed: HTTP 500" and a grey word "Retry". Real browser, fully offline, the review stage
 * fixture (fictional names).
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, STAFF } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const t = await open(browser, origin, { stage: 'smm', staff: STAFF });
    await t.page.route(u => /\/rest\/v1\//.test(u.href), r => r.request().method() === 'OPTIONS' ? r.fallback()
      : r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"message":"fixture"}' }));
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function');
    await t.page.evaluate(() => { _syncviewStaffIdentityVerified = true; navTo('production'); });
    const card = t.page.locator('.prod-error');
    await card.waitFor({ timeout: 40000 });
    const words = (await card.innerText()).replace(/\s+/g, ' ').trim();
    expect(words === 'SyncLinear could not load. Check your internet, then try again. Try again', 'plain words: ' + words);
    const edge = await card.locator('button').evaluate(b => getComputedStyle(b).borderTopWidth);
    expect(edge === '1px', 'Try again looks like a button: ' + edge);
    if (process.env.SHOT) await t.page.screenshot({ path: process.env.SHOT });
    await t.ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) process.exit(1);
  console.log('synclinear-load-fail-plain-browser: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
