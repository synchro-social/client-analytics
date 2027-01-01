'use strict';
/* templates-asks-for-itself-browser.js -- Templates, opened after a landing that never asked for its rows, asks itself
 * instead of keeping its grey shapes until a refresh. Fully offline. */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
// The calendar fixture: a landing whose client list and numbers do not come as the first page expects.
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

(async () => {
  const server = await serveStatic(), browser = await chromium.launch();
  let failed = false;
  try {
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, {});
    await page.evaluate(() => navTo('templates'));
    await page.waitForSelector('#content [class*="tpl-"]', { timeout: 30000 });
    await page.waitForTimeout(2500);
    const grey = await page.$$eval('#content [class*="skeleton"]', els => els.filter(el => el.getBoundingClientRect().height).length);
    if (grey || errors.length) { failed = true; console.error('FAIL  Templates stayed grey (' + grey + ') ' + JSON.stringify(errors)); }
    else console.log('  ok  Templates shows itself, no grey shapes left');
  } catch (e) { failed = true; console.error('FAIL  stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failed) process.exit(1);
})();
