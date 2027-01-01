'use strict';
// A plain mouse wheel over the row of posts without a date slides it sideways; at its end the page scrolls as usual.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 16, { cards: cards(16), width: 1280, height: 800 });
    await page.evaluate(() => document.querySelector('[data-cal-view="month"]').click());
    const opener = page.locator('#calBody :is(.cal-tray-btn, .cal-notyet-tog)').first();
    await opener.waitFor();
    if (await opener.getAttribute('aria-expanded') !== 'true') await opener.click();
    const list = page.locator('#calBody .cal-unscheduled-list');
    await list.waitFor();
    await list.hover();
    const at = () => list.evaluate(el => ({ left: el.scrollLeft, max: el.scrollWidth - el.clientWidth }));
    assert.ok((await at()).max > 300, 'the row is wider than the window');
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(300);
    assert.ok((await at()).left >= 200, 'the wheel slid the row');
    await page.mouse.wheel(0, -900);
    await page.waitForTimeout(300);
    assert.equal((await at()).left, 0, 'and back');
    assert.deepEqual(errors, []);
    console.log('PASS: the wheel slides the posts without a date');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
