require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const m = require('../qa/calendar-scroll-perf/measure.js');
(async () => {
  const server = await serveStatic(); const browser = await chromium.launch();
  const { page } = await m.openSheet(browser, `http://127.0.0.1:${server.address().port}`, 10, { width: +(process.env.W||1440), height: 800 });
  if (process.env.DARK) { await page.evaluate(() => localStorage.setItem('syncview_theme','dark')); await page.reload(); await page.waitForTimeout(2000); } await page.evaluate(p => navTo(p), process.env.P); await page.waitForTimeout(1500);
  console.log(await page.evaluate(process.env.JS));
  await page.screenshot({ path: '/tmp/shots/one.png' });
  await browser.close(); server.close();
})();
