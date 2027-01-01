'use strict';
// Words typed into a thumbnail or video box are kept, and the row says they are not a link instead of looking like a working one.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const list = cards(3);
    list[0].asset_url = 'waiting on the editor';
    list[1].asset_url = 'f.io/AbC123';
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, { cards: list });
    const row = (i) => page.locator('#calStrip .cal-card').nth(i).locator('.cal-link-post .cal-link-pill-open');
    assert.equal((await row(0).innerText()).trim(), 'Video: not a link');
    assert.equal((await row(1).innerText()).trim(), 'Video', 'a short link without https is a link');
    assert.equal((await row(2).innerText()).trim(), 'Video');
    await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); }; });
    await row(0).click();
    const box = page.locator('#calStrip .cal-card').nth(0).locator('.cal-link-post .cal-link-input');
    assert.equal(await box.inputValue(), 'waiting on the editor', 'pressing it opens the box to fix it');
    assert.equal(await box.evaluate(el => el === document.activeElement), true);
    assert.deepEqual(await page.evaluate(() => window.__opened), [], 'no broken tab is opened');
    // A pasted link with a bracket or quote stuck on the front is cleaned; ordinary words are left as typed.
    await box.fill('}https://f.io/AbC123');
    await box.evaluate(el => el.blur());
    assert.equal((await row(0).innerText()).trim(), 'Video', 'the stray bracket is gone');
    assert.equal(await page.evaluate(id => calState.posts.find(p => p.id === id).asset_url, list[0].id), 'https://f.io/AbC123');
    await page.evaluate(() => { window.__opened = []; });
    await row(0).click();
    assert.deepEqual(await page.evaluate(() => window.__opened), ['https://f.io/AbC123']);
    assert.deepEqual(errors, []);
    console.log('PASS: text that is not a link says so and opens the box instead of a broken tab');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
