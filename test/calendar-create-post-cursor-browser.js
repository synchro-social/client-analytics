/*
 * Create Post: on a computer the cursor waits in the post's name, so it can be typed at once, and
 * Escape still closes the window. On a touch screen nothing takes the focus. Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  const page = await S.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 850 });
  await S.openCalendar(page);
  await page.locator('[onclick*="addCalBlankCard"]').first().click();
  const name = page.locator('.cal-native-name-input').first();
  await name.waitFor();
  await page.waitForFunction(() => document.activeElement?.classList.contains('cal-native-name-input'), null, { timeout: 10000 });
  await page.keyboard.type('A fixture idea');
  assert.strictEqual(await name.inputValue(), 'A fixture idea');
  await page.keyboard.press('Escape'); await sleep(800);
  assert.strictEqual(await page.locator('#calNativePostOverlay').count(), 0, 'Escape closes the window');
  assert.deepStrictEqual(errs, []);
  await S.close();
  console.log('calendar-create-post-cursor-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
