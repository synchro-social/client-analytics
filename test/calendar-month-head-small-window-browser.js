/*
 * Month in a window narrower than 1120px or lower than 680px: opening it scrolls down to today. Scrolled down, the
 * month's name, its arrows and the weekday names stay on screen. Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  for (const [width, height] of [[1024, 768], [800, 600], [1440, 640]]) {
    const page = await S.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.setViewportSize({ width, height });
    await S.openCalendar(page);
    await page.getByRole('button', { name: 'Month', exact: true }).first().click(); await sleep(1500);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(500);
    for (const sel of ['#calBody .cal-month-header', '#calBody .cal-month-heads']) {
      const box = await page.locator(sel).boundingBox();
      assert(box.y >= 55 && box.y + box.height < 220, `${sel} stays under the top bar at ${width}x${height} (top ${box.y})`);
    }
    assert(await page.locator('#calBody .cal-month-cell.today').isVisible());
    assert.deepStrictEqual(errs, []);
    await page.close();
  }
  await S.close();
  console.log('calendar-month-head-small-window-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
