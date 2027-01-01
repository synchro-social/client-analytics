'use strict';
require('./helpers/closed-browser');
/*
 * The client's onboarding form, on a computer (1 Jan 2027): the ring round a field (focus, or red for "fill this") was
 * cut off on both sides by the folding box round each section. Also: an address pasted with its brackets or with a
 * full stop after it is asked for again, not sent. Fully offline.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 700 } });
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"ok":true}' }));
    await page.goto(origin + '/onboarding_form', { waitUntil: 'domcontentloaded' });
    await page.locator('#obForm input:visible').first().waitFor();
    const tight = await page.evaluate(() => [...document.querySelectorAll('.ob-sec-inner .ob-input, .ob-sec-inner textarea')].filter(el => el.getClientRects().length).filter(el => {
      const field = el.getBoundingClientRect(), box = el.closest('.ob-sec-inner').getBoundingClientRect();
      return field.left - box.left < 3 || box.right - field.right < 3;
    }).length);
    const seen = await page.locator('.ob-sec-inner .ob-input:visible').count();
    assert.ok(seen > 3, 'the form drew its fields');
    assert.equal(tight, 0, 'every field has room for its 3px ring on both sides');
    for (const [typed, refused] of [['<made.up@example.com>', true], ['made.up@example.com.', true], ['made.up@example.com,', true], ['made.up+a@example.co.uk', false]]) {
      await page.locator('#obForm [data-ob="email"]').fill(typed);
      await page.locator('#obSubmit').dispatchEvent('click');
      assert.equal(await page.locator('[data-ob-q="email"].ob-missing').count() === 1, refused, typed + (refused ? ' is asked for again' : ' is accepted'));
    }
    console.log('onboarding-field-ring-browser: ok (' + seen + ' fields)');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error('FAIL', e && e.message || e); process.exit(1); });
