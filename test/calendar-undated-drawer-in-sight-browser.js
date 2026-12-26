'use strict';
/*
 * "16 without a date" shows its row wherever the page stands (big test, 26 Dec 2026).
 *
 * The button stays on screen with the month's name. Its row is at the top of the page, and late in a month Month opens
 * further down: the row opened out of sight, and the press looked like it did nothing. Now the page goes to the row.
 * A row that is open but out of sight comes into sight at a press, instead of closing unseen.
 *
 * Offline: a fictional client, no backend.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } }
const frames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))));
// How much of the row's first card stands between the line with the month's name and the bottom of the window.
const seen = page => page.evaluate(() => {
  const tile = document.querySelector('#calTrayList .cal-tile'), head = document.querySelector('#calBody .cal-month-header').getBoundingClientRect();
  if (!tile || !tile.offsetHeight) return 0;
  const r = tile.getBoundingClientRect();
  return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, head.bottom)) / r.height;
});

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const view of ['month', 'week']) {
      const { ctx, page, errors } = await openSheet(browser, origin, 12, { cards: cards(12), flags: { sheet_fit_v1: { all: true }, review_stage_client_pages: { all: true } }, width: 1280, height: 800 });
      await page.locator('#calView button', { hasText: view === 'month' ? /^\s*Month\s*$/ : /^\s*Week\s*$/ }).first().click();
      const button = page.locator('#calBody .cal-tray-btn');
      await button.waitFor();
      await frames(page);
      // A hand's press where the button stands: Playwright's own click may move the page first.
      const press = async () => { const b = await button.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); };
      const down = async () => { await page.evaluate(() => scrollTo(0, 1e6)); await frames(page); return page.evaluate(() => scrollY); };

      const moved = await down();
      expect(view === 'week' || moved > 60, view + ': the page can stand further down');   // a short week may fit
      expect((await button.boundingBox()).y >= 0, view + ': the line with the button stays on screen');
      await press(); await frames(page);
      expect(await seen(page) > 0.9, view + ': the row is in sight after one press from further down (' + (await seen(page)).toFixed(2) + ')');
      await down();
      const before = await seen(page);
      expect(before < 0.1 || view === 'week', view + ': further down again the open row is out of sight');
      if (before < 0.1) { await press(); await frames(page); }
      expect(await seen(page) > (before < 0.1 ? 0.9 : 0.09) && await button.getAttribute('aria-expanded') === 'true', view + ': a press brings the open row back into sight');
      await page.evaluate(() => scrollTo(0, 0)); await frames(page);
      if (await button.getAttribute('aria-expanded') !== 'true') { await press(); await frames(page); }
      const top = await page.evaluate(() => scrollY);
      await press(); await frames(page);
      expect(await button.getAttribute('aria-expanded') === 'false' && await seen(page) === 0, view + ': a press on a row in sight closes it');
      await press(); await frames(page);
      expect(await seen(page) > 0.9 && await page.evaluate(() => scrollY) === top, view + ': at the top it opens without moving the page');
      expect(!errors.length, view + ': no page errors (' + errors.slice(0, 2).join(' | ') + ')');
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' check(s) failed'); process.exit(1); }
  console.log('calendar undated drawer in sight: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
