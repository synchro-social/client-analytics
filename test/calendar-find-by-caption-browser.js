/*
 * Organize on a computer: the search also looks in captions, since many cards are only called "Video 2".
 * Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  S.cards.push({ ...S.cards[0], id: 'b', name: 'Video 2', order_index: 2, video_deliverable_id: '', graphic_deliverable_id: '', caption: 'Notes about a Déjà vu moment' });
  const page = await S.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 850 });
  await S.openCalendar(page);
  await page.locator('#calOrganizeBtn').click(); await sleep(400);
  await page.keyboard.type('deja vu'); await sleep(900);
  const shown = () => page.locator('#calStrip .cal-card[data-pid]').evaluateAll(cards => cards.filter(c => c.offsetWidth).map(c => c.dataset.pid));
  assert.deepStrictEqual(await shown(), ['b'], 'a word from the caption finds its card, accents or not');
  await page.locator('#calNameFind').fill('nothing like this'); await sleep(900);
  assert.strictEqual(await page.locator('.cal-filter-empty-title').textContent(), 'No card has “nothing like this” in its name or caption');
  assert.deepStrictEqual(errs, []);
  await S.close();
  console.log('calendar-find-by-caption-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
