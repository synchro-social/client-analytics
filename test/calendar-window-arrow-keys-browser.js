'use strict';
// In a post's window the Left and Right keys go to the post before and after, but never while typing.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const list = cards(3).map((c, i) => ({ ...c, scheduled_date: '2027-01-0' + (i + 4)  }));
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, { cards: list });
    await page.evaluate(() => { calState.monthCursor = '2027-01-01'; document.querySelector('[data-cal-view="month"]').click(); });
    await page.locator('#calBody .cal-month-pill').nth(1).waitFor();
    await page.evaluate(() => openCalPreview('c2'));
    const name = () => page.locator('#calPreview .cal-card-title, #calPreview [data-fld="name"]').first().inputValue();
    const step = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(150); return name(); };
    assert.equal(await name(), 'Test card 2');
    assert.equal(await step('ArrowRight'), 'Test card 3');
    assert.equal(await step('ArrowRight'), 'Test card 3', 'it stops at the last');
    assert.equal(await step('ArrowLeft'), 'Test card 2');
    await page.locator('#calPreview textarea').first().click();
    assert.equal(await step('ArrowLeft'), 'Test card 2', 'arrows move in the text while typing');
    assert.deepEqual(errors, []);
    console.log('PASS: the arrow keys step through posts in the window');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
