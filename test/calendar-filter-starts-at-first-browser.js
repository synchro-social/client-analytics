/*
 * Sheet on a computer: after choosing what is shown, the row starts at its first card, not wherever it was
 * scrolled to; a long name ends in dots, not mid letter. Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  const base = S.cards[0];
  for (let i = 0; i < 12; i++) S.cards.push({ ...base, id: 'x' + i, name: 'A made-up post with a name far too long to fit number ' + i, order_index: i + 2, video_status: i % 2 ? 'Approved' : 'In Progress' });
  const page = await S.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 850 });
  await S.openCalendar(page);
  await page.waitForSelector('.cal-card[data-pid=x11]');
  const left = () => page.evaluate(() => document.getElementById('calStrip').scrollLeft);
  await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 99999; });
  assert(await left() > 500);
  await page.locator('#calOrganizeBtn').click();
  await page.locator('#calNameFind').fill('number');
  await sleep(800);
  assert.strictEqual(await left(), 0);
  assert.strictEqual(await page.locator('.cal-card[data-pid=x1] .cal-fld-name').evaluate(el => getComputedStyle(el).textOverflow), 'ellipsis');
  assert.deepStrictEqual(errs, []);
  await S.close();
  console.log('calendar-filter-starts-at-first-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
