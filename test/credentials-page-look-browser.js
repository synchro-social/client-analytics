'use strict';
/* credentials-page-look-browser.js -- /client-credentials on a computer. Fully offline.
 *   1  Search and buttons sit in one centred row (the standalone page had only half of its look).
 *   2  In dark theme the main button stands out from the page. */
require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

let failures = 0;
const ok = (value, message) => { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } };

(async () => {
  const server = await serveStatic(), browser = await chromium.launch();
  try {
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, {});
    await page.evaluate(() => navTo('client-credentials'));
    await page.waitForSelector('#kasperContent .cc-topbar .cc-btn.primary', { timeout: 30000 });
    const tops = await page.$$eval('#kasperContent .cc-topbar .cc-actions > *', els => els.map(el => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
    ok(tops.length >= 3 && Math.max(...tops) - Math.min(...tops) < 3, '1: search and buttons sit in one row (' + tops + ')');
    const off = await page.$eval('#kasperContent .cc-topbar .cc-actions', box => { const k = [...box.children].map(el => el.getBoundingClientRect()), b = box.getBoundingClientRect(); return Math.abs((Math.min(...k.map(r => r.left)) - b.left) - (b.right - Math.max(...k.map(r => r.right)))); });
    ok(off < 3, '1: and they are centred (' + Math.round(off) + ')');
    await page.evaluate(() => _syncviewApplyTheme('dark', false));
    await page.waitForTimeout(600);   // the button's colour fades over
    const gap = await page.evaluate(() => { const light = c => c.match(/\d+/g).slice(0, 3).reduce((n, v) => n + Number(v), 0) / 3; return Math.abs(light(getComputedStyle(document.querySelector('#kasperContent .cc-btn.primary')).backgroundColor) - light(getComputedStyle(document.body).backgroundColor)); });
    ok(gap > 80, '2: in dark the main button stands out from the page (' + Math.round(gap) + ')');
    ok(!errors.length, 'no page errors ' + JSON.stringify(errors));
  } catch (e) { ok(false, 'stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failures) process.exit(1);
})();
