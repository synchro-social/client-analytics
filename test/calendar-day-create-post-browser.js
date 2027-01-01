/*
 * A day's + in Month: the team can make a post straight from it, and the post lands on that day.
 * A client link has no +. Made-up cards, fake server.
 */
require('./helpers/closed-browser');
const assert = require('assert');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

(async () => {
  const S = await createEnv();
  const page = await S.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const writes = [];      // every card save, in order: the new card has its day already in the first one
  page.on('request', r => { try { const post = JSON.parse(r.postData() || '').post; if (post) writes.push(post); } catch (e) {} });
  // The day + is on for staff; no placeholder is planned.
  await page.route(u => /calendar_placeholders/.test(u.href), r => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: CORS })
    : r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: /runtime_flags/.test(r.request().url()) ? JSON.stringify([{ key: 'calendar_placeholders_staff', value: { all: true } }]) : '[]' }));
  await page.setViewportSize({ width: 1440, height: 850 });
  await S.openCalendar(page);
  await page.evaluate(() => { calState.monthCursor = '2027-01-01'; });
  await page.getByRole('button', { name: 'Month', exact: true }).first().click();
  const cell = page.locator('.cal-month-cell[data-iso="2027-01-13"]');
  await cell.locator('.cal-ph-add').waitFor({ state: 'attached' });
  await cell.hover(); await cell.locator('.cal-ph-add').click();
  const pop = await page.locator('.cal-ph-pop').boundingBox();
  assert(pop.y >= 0 && pop.y + pop.height <= 850, 'the pop-up stays on the screen');
  await page.getByRole('button', { name: 'Create a post for this day' }).click();
  await page.locator('#calNativePostTitle').waitFor();
  assert.match(await page.locator('#calNativePostTitle').textContent(), /^Create Post for Wed,? 13 Jan$/);   // the comma depends on the browser's date words
  const before = S.cards.map(c => c.id);
  await page.locator('#calNativePostCreate').click();
  for (let i = 0; i < 40 && !S.cards.some(c => !before.includes(c.id) && c.scheduled_date === '2027-01-13'); i++) await sleep(500);
  const made = S.cards.filter(c => !before.includes(c.id));
  assert.strictEqual(made.length, 1);
  assert.strictEqual(made[0].scheduled_date, '2027-01-13');
  const first = writes.find(w => w.id === made[0].id);
  assert.strictEqual(first && first.scheduled_date, '2027-01-13', 'a creation finished later keeps the day: it is in the card\'s first save');
  await cell.locator('.cal-month-pill').waitFor();
  assert.deepStrictEqual(errs, []);
  await S.close();
  console.log('calendar-day-create-post-browser: passed');
})().catch(e => { console.error(e); process.exit(1); });
