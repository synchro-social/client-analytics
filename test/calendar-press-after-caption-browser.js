'use strict';
/*
 * One press is enough after writing a caption (big test, 26 Dec 2026).
 *
 * An open caption is taller than a closed one. It folded the moment something else was pressed, which moved that button
 * from under the pointer before the release: the browser then gives the press to nobody. Notes, "Set all to…", a status
 * and the next card's buttons needed a second press. Now the caption folds after the press, and after the menu that the
 * press opened, because that menu closes when its button moves.
 *
 * Offline: a fictional client, no backend.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } }

const LONG = Array.from({ length: 11 }, (_, i) => 'Line ' + (i + 1)).join('\n');
const frames = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))));
const card = (page, n) => page.locator('#calStrip > .cal-card').nth(n);
const open = page => page.evaluate(() => document.querySelector('#calStrip > .cal-card textarea[data-fld="caption"]').offsetHeight);

async function writeCaption(page) {
  await page.evaluate(() => scrollTo(0, 0));
  await card(page, 0).locator('textarea[data-fld="caption"]').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' x');
  await frames(page);
}
// A hand's press: down, a moment, up. The spot is read before the press, as an eye does.
async function press(page, target) {
  await target.evaluate(el => el.scrollIntoView({ block: 'nearest' }));
  await frames(page);
  const b = await target.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  await frames(page);
}

// The words typed here save. Without an answer the save failed, and the red line that puts on the first card moves the
// board: on a slow machine that landed just after the press and closed the menu it had opened (27 Dec 2026).
const saves = page => page.route('**/functions/v1/calendar-upsert*', route => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  const { post } = route.request().postDataJSON();
  return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ ok: true, post: { ...post, updated_at: new Date().toISOString() } }) });
});

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [width, height] of [[1440, 900], [1366, 768]]) {
      const L = width + 'x' + height + ': ';
      const list = cards(6).map(c => ({ ...c, caption: LONG }));
      const { ctx, page, errors } = await openSheet(browser, origin, 6, { cards: list, flags: { sheet_fit_v1: { all: true }, calendar_upsert_ef_clients: { clients: ['testclient'] } }, width, height, before: saves });
      const closed = await open(page);
      const folded = async what => expect(await page.waitForFunction(h => document.querySelector('#calStrip > .cal-card textarea[data-fld="caption"]').offsetHeight === h, closed, { timeout: 3000 }).then(() => true, () => false), L + 'the caption folds again ' + what);
      const menu = page.locator('.cal-fld-status-menu');

      await writeCaption(page);
      expect(await open(page) > closed + 40, L + 'the caption is open while it is written in');
      await press(page, card(page, 0).locator('.cal-fld-setall'));
      expect(await menu.count() === 1 && await menu.isVisible(), L + '"Set all to…" opens its menu at the first press');
      if (await menu.count()) {
        const gap = await page.evaluate(() => { const m = document.querySelector('.cal-fld-status-menu').getBoundingClientRect(), t = document.querySelector('#calStrip > .cal-card .cal-fld-setall').getBoundingClientRect(); return Math.min(Math.abs(m.bottom - t.top), Math.abs(m.top - t.bottom)); });
        expect(gap <= 12, L + 'and the menu stands at its button (' + Math.round(gap) + 'px away)');
        await page.keyboard.press('Escape');
      }
      await folded('after the menu closes');

      await writeCaption(page);
      await press(page, card(page, 0).locator('.cal-fld-substatus-trigger:not([disabled])').last());
      expect(await menu.count() === 1, L + 'a status opens its menu at the first press');
      if (await menu.count()) await menu.locator('.cal-fld-status-item', { hasText: /^In progress$/i }).click();
      expect(await page.waitForFunction(() => calState.posts[0].caption_status === 'In Progress', null, { timeout: 3000 }).then(() => true, () => false), L + 'and the status picked there is set');
      await folded('after the pick');

      await writeCaption(page);
      await press(page, card(page, 0).locator('.cal-cap-toggle'));
      await folded('with one press on Show less');

      // The menu of the first press is open: the next card's button closes it and must still get its own press.
      await writeCaption(page);
      await press(page, card(page, 0).locator('.cal-fld-setall'));
      await press(page, card(page, 1).locator('.cal-fld-setall'));
      expect(await page.evaluate(() => document.querySelectorAll('#calStrip > .cal-card')[1].querySelector('.cal-fld-setall').getAttribute('aria-expanded')) === 'true' && await menu.count() === 1, L + 'from one card\'s menu to the next card\'s in one press');
      await page.keyboard.press('Escape');
      await folded('after both menus');

      await writeCaption(page);
      await press(page, card(page, 0).locator('.cal-comments-btn'));
      expect(await page.waitForFunction(() => !!document.querySelector('#calNotesShell, .cal-comments-overlay')?.getClientRects().length, null, { timeout: 3000 }).then(() => true, () => false), L + 'Notes opens at the first press');
      await folded('behind the notes');
      expect(!(await page.locator('#calStrip > .cal-card.is-error').count()), L + 'and everything written was saved');
      expect(errors.length === 0, L + 'no page errors: ' + errors.join(' / '));
      await ctx.close();
    }
    // A window that shows the whole cards but not the last empty pixels under them: the wheel still slides the cards.
    // (Seen live at 1280x800: it moved the page 4 px and the cards not at all. Since 27 Dec 2026 the smaller sizes give
    // up a little more there and fit, so the large size is the one that still gets into this.)
    const { ctx, page } = await openSheet(browser, origin, 12, { flags: { sheet_fit_v1: { all: true } }, width: 1280, height: 700 });
    await page.evaluate(() => { calState.zoom = 'l'; _calApplyZoom(); });
    await page.waitForTimeout(400);
    const cardsEnd = await page.evaluate(() => Math.ceil(document.getElementById('calStrip').getBoundingClientRect().bottom + scrollY));
    const wheelAt = async height => {
      await page.setViewportSize({ width: 1280, height });
      await page.waitForTimeout(400);
      await page.evaluate(() => { scrollTo(0, 0); document.getElementById('calStrip').scrollLeft = 0; });
      await page.mouse.move(700, 500);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(300);
      return page.evaluate(() => ({ over: document.documentElement.scrollHeight - innerHeight, left: document.getElementById('calStrip').scrollLeft }));
    };
    const air = await wheelAt(cardsEnd + 2);
    expect(air.over > 1 && air.left > 100, 'only empty pixels under the cards: the wheel slides them ' + JSON.stringify(air));
    const cut = await wheelAt(cardsEnd - 60);
    expect(cut.over > 40 && cut.left === 0, 'cards that do not fit: the wheel still moves the page ' + JSON.stringify(cut));
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log('press after a caption: ' + checks + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
