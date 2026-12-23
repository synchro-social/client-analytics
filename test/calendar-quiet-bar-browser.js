'use strict';
/*
 * The team's Calendar bar without a box, and cards that use the room that is left (Sidney, 22 Dec 2026,
 * OPEN_REPAIRS 885).
 *
 *  - The bar has no frame. Select is the first row of More options, Import is gone from it, Status is a page inside
 *    Organize and Notify client closes the row. The bar is one row from 960 px up.
 *  - Behind sheet_fit_v1 the cards take the empty space under them: the picture, then the closed captions, then a
 *    little air between the rows; what is left is shared above and below. The page never starts to scroll.
 *  - Once sized, the cards stay as they are while the person slides sideways, opens a caption or gets a card back.
 *  - A few cards stand in the middle.
 *  - With the switch off, and on a client link, no card grows.
 *
 * Fully offline, fictional cards. QUIET_BAR_SHOT_DIR saves screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const SHOTS = process.env.QUIET_BAR_SHOT_DIR || '';
const failures = [];
let checks = 0;
const expect = (value, message) => { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } };
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 200)))));
const FIT = { sheet_fit_v1: { all: true } };
const LONG = 'A longer caption, the way a real one runs on. '.repeat(24);

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

function look() {
  const view = document.getElementById('calView'), strip = document.getElementById('calStrip');
  const all = [...strip.querySelectorAll('.cal-card')], box = e => e.getBoundingClientRect();
  const seen = all.filter(c => box(c).right > 0 && box(c).left < innerWidth);
  return {
    picture: Math.round(box(seen[0].querySelector('.cal-card-thumb')).height),
    caption: Math.round(box(seen[0].querySelector('textarea.cal-fld-cap')).height),
    top: Math.round(box(seen[0]).top - box(document.querySelector('#calView .cal-toolbar')).bottom),
    under: Math.round(innerHeight - Math.max(...seen.map(c => box(c).bottom))),
    left: Math.round(box(all[0]).left), right: Math.round(innerWidth - box(all.at(-1)).right),
    few: view.hasAttribute('data-fit-few'),
    pageScrolls: document.scrollingElement.scrollHeight > innerHeight,
    gap: Math.round(box(strip).bottom - Math.max(...seen.map(c => box(c).bottom))),
  };
}

async function bar(browser, origin) {
  const { ctx, page, errors } = await openSheet(browser, origin, 9, { width: 1440, height: 900, zoom: 's', flags: FIT });
  const b = await page.evaluate(() => {
    const el = document.querySelector('#calView > .cal-toolbar'), cs = getComputedStyle(el);
    const shown = [...el.querySelectorAll('button')].filter(e => e.checkVisibility({ visibilityProperty: true }));
    const last = shown.sort((x, y) => x.getBoundingClientRect().right - y.getBoundingClientRect().right).at(-1);
    const clear = c => c === 'transparent' || /, 0\)$/.test(c);
    return { frame: ['Top', 'Right', 'Bottom', 'Left'].filter(s => parseFloat(cs['border' + s + 'Width']) && !clear(cs['border' + s + 'Color'])),
      page: cs.backgroundColor === getComputedStyle(document.body).backgroundColor || clear(cs.backgroundColor), last: last.id,
      loose: ['archive', 'caption'].filter(a => el.querySelector('.cal-select-btn[data-select-action="' + a + '"]')) };
  });
  expect(!b.frame.length && b.page, 'the bar has no frame and no surface of its own (' + JSON.stringify(b) + ')');
  expect(b.last === 'calNotifyClientBtn', 'Notify client closes the row (last is ' + b.last + ')');
  expect(!b.loose.length, 'Select and Write captions have no button of their own in the bar');
  for (const width of [1920, 1280, 960]) {
    await page.setViewportSize({ width, height: 900 });
    await settle(page);
    const r = await page.evaluate(() => {
      const el = document.querySelector('#calView > .cal-toolbar');
      const mid = [...el.querySelectorAll('.cal-view-btn, #calOrganizeBtn, #calZoomIn, .cal-kebab, #calNotifyClientBtn')]
        .filter(e => e.checkVisibility()).map(e => { const q = e.getBoundingClientRect(); return q.top + q.height / 2; });
      return { spread: Math.max(...mid) - Math.min(...mid), wide: document.documentElement.scrollWidth > innerWidth };
    });
    expect(r.spread < 4 && !r.wide, 'one row at ' + width + ' (' + JSON.stringify(r) + ')');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.cal-toolbar .cal-kebab').click();
  const rows = await page.locator('#calKebabMenu button:visible').allInnerTexts();
  expect(rows.slice(0, 3).map(r => r.trim()).join('|') === 'Share with client|Select cards|Caption prompt' && !rows.some(r => /import/i.test(r)), 'More options: Share with client, Select cards, Caption prompt, and no Import (' + rows.map(r => r.trim()).join(', ') + ')');
  await page.locator('#calKebabMenu [data-select-action="archive"]').click();
  expect(await page.locator('#calSelectBar').isVisible(), 'Select starts picking cards');
  expect(await page.locator('#calSelectBar button:not([data-bulk-color])').allInnerTexts().then(t => t.join('|')) === 'Write captions|Set status|Set days|Archive|Done', 'the bar for picked cards offers Write captions, Set status and Set days');
  await page.keyboard.press('Escape');
  await page.locator('#calOrganizeBtn').click();
  await page.locator('#calCardStatusBtn').click();
  await page.locator('#calCardStatusMenu [data-status="Approved"]').click();
  expect(await page.locator('#calCardStatusMenu').isVisible(), 'the status page stays open while picking');
  expect(/Approved/.test(await page.locator('#calOrganizeBtn').innerText()), 'Organize says which status is shown');
  await page.keyboard.press('Escape');
  await page.locator('#calCardStatusClearX').click();
  expect(await page.locator('#calStrip .cal-card').count() === 9, 'the x beside it clears the status');
  expect(!errors.length, 'no page errors (' + errors.join(' | ') + ')');
  await ctx.close();
}

async function growing(browser, origin) {
  const rows = cards(14);
  rows.forEach((c, i) => { c.caption = LONG; if (i === 11) c.comments = [{ id: 'n', author: 'SMM', role: 'smm', body: 'A note', created_at: '2026-10-20T10:00:00Z' }]; });
  const off = await openSheet(browser, origin, 14, { width: 1900, height: 1000, zoom: 's', cards: rows });
  const base = await off.page.evaluate(look);
  await off.ctx.close();
  const { ctx, page, errors } = await openSheet(browser, origin, 14, { width: 1900, height: 1000, zoom: 's', cards: rows, flags: FIT });
  // The tallest card decides, also when it is off the screen (card 12 has a note), so the cards in view may end higher.
  for (const [width, height, zoom, most] of [[1900, 1000, 's', 16], [1900, 1000, 'xs', 16], [1440, 800, 'xs', 16], [2560, 1300, 'm', 60], [2560, 1300, 'xs', 260]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(z => { calState.zoom = z; _calApplyZoom(); document.getElementById('calStrip').scrollLeft = 0; }, zoom);
    await settle(page); await settle(page);
    const r = await page.evaluate(look), L = width + 'x' + height + ' ' + zoom;
    await shot(page, L);
    expect(!r.pageScrolls && r.under >= 0, L + ': the page does not scroll and every card fits');
    expect(r.gap <= 6, L + ': the sideways scrollbar stays right under the cards (' + r.gap + 'px)');
    expect(r.under <= most, L + ': the cards reach the bottom of the window (' + r.under + 'px left)');
    if (r.under > 40) expect(Math.abs(r.top - r.under) < 40, L + ': what is left is shared above and below (' + r.top + ' and ' + r.under + ')');
    if (width === 1900 && zoom === 's') expect(r.picture > base.picture + 20, L + ': the picture took the room (' + base.picture + ' to ' + r.picture + ')');
    if (width === 1900 && zoom === 'xs') expect(r.caption > 100, L + ': the captions show more lines (' + r.caption + 'px)');
  }
  // Sized once: sliding to the taller card and back, or opening a caption, leaves the sizes alone.
  await page.setViewportSize({ width: 1900, height: 1000 });
  await page.evaluate(() => { calState.zoom = 'xs'; _calApplyZoom(); });
  await settle(page); await settle(page);
  const size = () => page.evaluate(() => ['--cal-fit-thumb-h', '--cal-cap-rows', '--cal-fit-air', '--cal-fit-drop'].map(n => document.getElementById('calView').style.getPropertyValue(n)).join());
  const first = await size();
  for (const x of [900, 4000, 0]) {
    await page.evaluate(left => { document.getElementById('calStrip').scrollLeft = left; }, x);
    await settle(page);
    expect(await size() === first && !(await page.evaluate(look)).pageScrolls, 'sliding to ' + x + ' does not move the cards');
  }
  const cap = page.locator('#calStrip textarea.cal-fld-cap').first();
  await cap.click();
  await settle(page);
  expect(await size() === first, 'opening a caption keeps the other cards as they were');
  await page.keyboard.press('Escape');
  await settle(page);
  expect(await size() === first && !(await page.evaluate(look)).pageScrolls, 'and closing it too');
  // Month has nothing of it, and coming back gives the same Sheet.
  await page.evaluate(() => onCalViewChange('month'));
  await settle(page);
  expect(!/--cal-(cap|fit)/.test(await page.evaluate(() => document.getElementById('calView').getAttribute('style') || '')), 'Month keeps its own sizes');
  await page.evaluate(() => onCalViewChange('organizer'));
  await settle(page); await settle(page);
  expect(await size() === first, 'back on the Sheet the cards have the same size');
  expect(!errors.length, 'no page errors (' + errors.join(' | ') + ')');
  await ctx.close();
}

async function few(browser, origin) {
  const { ctx, page } = await openSheet(browser, origin, 3, { width: 1900, height: 1000, zoom: 's', flags: FIT });
  const r = await page.evaluate(look);
  await shot(page, 'few');
  expect(r.few && Math.abs(r.left - r.right) < 80 && r.left > 300, 'three cards stand in the middle (' + r.left + ' and ' + r.right + ')');
  expect(!(await page.evaluate(() => { const s = document.getElementById('calStrip'); return s.scrollWidth > s.clientWidth; })), 'and nothing slides sideways');
  await ctx.close();
  // A status filter that leaves a few cards of the same height puts them in the middle in the same picture, and clearing it back.
  const rows = cards(16);
  rows.forEach((c, i) => { for (const f of ['status', 'video_status', 'graphic_status', 'caption_status']) c[f] = i < 3 ? 'Approved' : 'In Progress'; });
  const f = await openSheet(browser, origin, 16, { width: 2560, height: 1300, zoom: 'm', cards: rows, flags: FIT });
  await f.page.locator('#calOrganizeBtn').click();
  await f.page.locator('#calCardStatusBtn').click();
  const after = sel => f.page.evaluate(async s => {
    document.querySelector(s).click();
    await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
    const all = document.querySelectorAll('#calStrip .cal-card');
    return { n: all.length, few: document.getElementById('calView').hasAttribute('data-fit-few'), left: Math.round(all[0].getBoundingClientRect().left) };
  }, sel);
  const only = await after('#calCardStatusMenu [data-status="Approved"]');
  expect(only.n === 3 && only.few && only.left > 600, 'a filter that leaves three cards puts them in the middle at once (' + JSON.stringify(only) + ')');
  const all = await after('#calCardStatusClearX');
  expect(all.n === 16 && !all.few && all.left === 48, 'and clearing it brings the full row back at once (' + JSON.stringify(all) + ')');
  await f.ctx.close();
  const off = await openSheet(browser, origin, 3, { width: 1900, height: 1000, zoom: 's' });
  const o = await off.page.evaluate(look);
  expect(!o.few && o.left === 48, 'with the switch off they stay at the left');
  await off.ctx.close();
}

// Written for the team only: the client link never gets a growing card.
function teamOnly() {
  const src = f => fs.readFileSync(path.join(__dirname, '..', 'src/index', f), 'utf8');
  expect(/function _calSheetFitGrows\(\) \{ return _calSheetFitApplies\(\) && !_isClientLink && !calState\.embedded; \}/.test(src('160-calendar-organize-ui.js.part')), 'only the team\'s own Sheet grows');
  const rules = src('020-styles-surfaces.css.part').split('\n').filter(l => /--cal-fit-(air|drop)|data-fit-/.test(l) && /\{/.test(l));
  expect(rules.length >= 10 && rules.every(l => /:not\(\.boot-client\):not\(\.sv-staff-phone\)/.test(l)), 'every rule for it leaves client links and phones out (' + rules.length + ')');
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    await Promise.all([bar(browser, origin), growing(browser, origin), few(browser, origin)]);
    teamOnly();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`calendar-quiet-bar-browser: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
