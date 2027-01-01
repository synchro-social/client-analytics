/*
 * Organize on a computer: the cursor waits in "Find a card by name", and the button that then shows the
 * name has an x that ends the search. Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  S.cards.push({ ...S.cards[0], id: 'b', name: 'Zebra post', order_index: 2 });
  const page = await S.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 850 });
  await S.openCalendar(page);
  await page.locator('#calOrganizeBtn').click();
  await page.waitForFunction(() => document.activeElement?.id === 'calNameFind');
  await page.keyboard.type('zebra');
  const cards = () => page.locator('#calView .cal-card[data-pid]:visible').count();
  await page.locator('#calNameFindClearX').waitFor();
  await sleep(500);
  assert.strictEqual(await cards(), 1);
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'calNameFind', 'typing is not interrupted');
  await page.keyboard.press('Enter');
  await page.locator('#calNameFindClearX').click();
  await sleep(500);
  assert.strictEqual(await cards(), 2);
  assert.strictEqual(await page.locator('#calNameFindClearX').count(), 0);
  assert.deepStrictEqual(errs, []);
  await S.close();
  console.log('calendar-name-find-quick-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
