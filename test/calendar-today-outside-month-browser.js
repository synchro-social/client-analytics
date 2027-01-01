'use strict';
// Today's number stays readable on its blue square when today shows in the month before or after it.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 2, {
      cards: cards(2), before: p => p.clock.setFixedTime(new Date('2026-12-31T18:00:00Z')),
    });
    await page.evaluate(() => { calState.monthCursor = '2027-01-01'; document.querySelector('[data-cal-view="month"]').click(); });
    const num = page.locator('#calBody .cal-month-cell.today.out .cal-month-num');
    await num.waitFor();
    assert.equal(await num.innerText(), '31');
    assert.equal(await num.evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    assert.deepEqual(errors, []);
    console.log('PASS: today outside the shown month keeps a white number');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
