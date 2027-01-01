/*
 * Phone, a post's More page: a video or thumbnail box holding words that are not a link says
 * "Not a link", not "Add it"; an empty box still says "Add it". Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  const base = S.cards[0];
  S.cards.length = 0;
  S.cards.push({ ...base, id: 'p1', name: 'Post one', asset_url: 'waiting on editor', thumbnail_url: '' });
  const page = await S.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch {} });
  await page.setViewportSize({ width: 390, height: 844 });
  await S.openCalendar(page); await sleep(1500);
  await page.getByRole('button', { name: 'Open Post one' }).first().click();
  await sleep(700);
  await page.mouse.move(195, 420); await page.mouse.wheel(0, 900); await sleep(700);
  await page.locator('button:visible', { hasText: 'More' }).last().click();
  const row = f => page.locator(`.svp-moresheet [data-a="${f}"] em`);
  await row('asset_url').waitFor();
  assert.strictEqual(await row('asset_url').textContent(), 'Not a link');
  assert.strictEqual(await row('thumbnail_url').textContent(), 'Add it');
  assert.deepStrictEqual(errs, []);
  await S.close();
  console.log('calendar-phone-link-not-a-link-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
