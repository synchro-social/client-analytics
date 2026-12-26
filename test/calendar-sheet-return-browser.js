'use strict';
/*
 * The staff Calendar's Sheet after a look at another view (owner's polish round, 25 Dec 2026).
 *
 *  1. Coming back to the Sheet does not measure every card again: the sizes that fit the window are remembered,
 *     and are the same sizes. On a client with many posts this froze the page for about half a second each time.
 *  2. A remembered answer is not kept when the cards or the window changed.
 *  3. The view buttons stay at one height in Sheet, Month, Week and Trials, on a small and on a wide window,
 *     and Month's rows start right under the bar.
 *  4. An empty link row is as tall as a filled one.
 *  5. In a narrow Week a status label is not cut to two letters.
 *  6. The promo mark makes room for the card's corner buttons while the pointer is on the card.
 *  7. A card with caption tabs and one without, side by side, all keep to the window at every height where they
 *     can, so an ordinary mouse wheel slides the cards sideways (it scrolls the page only when the page is taller).
 *
 * Offline: a fictional client, no backend.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
function expect(value, message) { if (value) checks++; else { failures.push(message); console.error('FAIL  ' + message); } }

const FLAGS = { sheet_fit_v1: { all: true }, trial_versions_v2: { all: true } };
const VARS = ['--cal-fit-thumb-h', '--cal-cap-rows', '--cal-fit-air', '--cal-fit-drop'];
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };

function mixedCards(count) {
  return cards(count).map((c, i) => ({
    ...c,
    scheduled_date: i % 3 === 0 ? today() : '',
    caption: i % 4 === 0 ? '' : (i % 4 === 1 ? 'Short.' : 'A longer test caption that runs over several lines. '.repeat(i % 4 * 3)),
    asset_url: i % 2 ? 'https://example.invalid/video-' + i + '.mp4' : '',
  }));
}

const settle = (page, ms = 900) => page.waitForTimeout(ms);
async function view(page, name) {
  await page.evaluate(v => document.querySelector('#calView .cal-view-btn[data-cal-view="' + v + '"]').click(), name === 'Sheet' ? 'organizer' : name.toLowerCase());
  await settle(page);
}
const layout = page => page.evaluate(vars => {
  const root = document.getElementById('calView');
  return {
    vars: vars.map(v => root.style.getPropertyValue(v)).join('|'),
    heights: [...document.querySelectorAll('#calStrip > .cal-card')].slice(0, 6).map(c => Math.round(c.getBoundingClientRect().height)).join('|'),
    overflow: document.documentElement.scrollHeight - innerHeight,
    measuring: root.querySelectorAll('[data-fit-measuring], [data-fit-tall]').length + (root.hasAttribute('data-fit-measuring') ? 1 : 0),
  };
}, VARS);
const watch = page => page.evaluate(() => {
  window.__measured = 0;
  if (window.__watching) return;
  window.__watching = new MutationObserver(list => { window.__measured += list.length; });
  window.__watching.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-fit-measuring'] });
});
const measured = page => page.evaluate(() => window.__measured);

async function sheetComesBack(browser, origin) {
  const { ctx, page, errors } = await openSheet(browser, origin, 24, { cards: mixedCards(24), flags: FLAGS, width: 1440, height: 900 });
  await settle(page, 1500);
  await watch(page);
  const before = await layout(page);
  expect(before.vars.replace(/\|/g, '') !== '', 'the Sheet is sized to the window to begin with');
  for (const other of ['Month', 'Week']) {
    await view(page, other);
    await page.evaluate(() => { window.__measured = 0; });
    await view(page, 'Sheet');
    const after = await layout(page);
    expect(await measured(page) === 0, 'back from ' + other + ' the cards are not all measured again (' + await measured(page) + ' times)');
    expect(after.vars === before.vars && after.heights === before.heights,
      'back from ' + other + ' the cards have the same sizes: ' + JSON.stringify([before, after]));
    expect(after.overflow <= Math.max(0, before.overflow), 'back from ' + other + ' the page is no taller than it was');
    expect(after.measuring === 0, 'nothing is left marked as being measured');
  }
  await view(page, 'Month');
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.evaluate(() => { window.__measured = 0; });
  await view(page, 'Sheet');
  expect(await measured(page) > 0, 'another window height is measured afresh');
  expect((await layout(page)).vars !== before.vars, 'a taller window gives other sizes');
  expect(errors.length === 0, 'no page errors: ' + errors.join(' / '));
  await ctx.close();
}

// Cards with caption tabs (a YouTube title) are as tall as cards without, but their caption is shorter by the tabs. One
// given the other's caption height made the page taller than the window, off the screen where nobody saw it, and the
// mouse wheel then scrolled the page instead of the cards (26 Dec 2026).
async function wheelSlidesMixedCards(browser, origin) {
  const mixed = cards(16).map((c, i) => ({
    ...c, cta: 'Link in bio', youtube_title: i % 3 === 1 ? 'A test title' : '',
    ...(i % 3 === 1 ? { title_status: 'In Progress' } : {}),
  }));
  const { ctx, page, errors } = await openSheet(browser, origin, 16, { cards: mixed, flags: FLAGS, width: 1870, height: 920 });
  await settle(page, 1500);
  // Window heights of a 1080 screen at 100% and 90%, a 1200 and a 1440 screen, and back to the first.
  for (const [width, height] of [[1870, 920], [1870, 860], [2078, 1022], [1870, 1067], [2560, 1300], [1870, 920]]) {
    const L = width + 'x' + height + ': ';
    await page.setViewportSize({ width, height });
    await settle(page);
    // Every card is drawn once on the way to the end and back, so each one's real height counts.
    for (const left of [900, 1800, 2700, 3600, 9999, 0]) {
      await page.evaluate(x => { document.getElementById('calStrip').scrollLeft = x; }, left);
      await settle(page, 150);
    }
    const state = await page.evaluate(() => {
      const caps = [...document.querySelectorAll('#calStrip .cal-card textarea[data-fld="caption"]')];
      return {
        overflow: document.documentElement.scrollHeight - innerHeight, tabs: document.querySelectorAll('#calStrip .cal-cap-tabs').length, cards: caps.length,
        wrong: caps.filter(t => parseFloat(t.style.height) !== _calCapCollapsedH(t)).length,
      };
    });
    expect(state.tabs > 0 && state.tabs < state.cards, L + 'cards with and without caption tabs are mixed (' + state.tabs + ' of ' + state.cards + ')');
    expect(state.wrong === 0, L + 'every closed caption has its own height (' + state.wrong + ' do not)');
    expect(state.overflow <= 0, L + 'the page is no taller than the window (' + state.overflow + 'px over)');
    await page.mouse.move(width / 2, height * 0.35);
    await page.mouse.wheel(0, 240);
    await settle(page, 200);
    const down = await page.evaluate(() => [document.getElementById('calStrip').scrollLeft, scrollY]);
    await page.mouse.wheel(0, -240);
    await settle(page, 200);
    const up = await page.evaluate(() => [document.getElementById('calStrip').scrollLeft, scrollY]);
    expect(down[0] >= 200 && down[1] === 0 && up[0] <= 1, L + 'the mouse wheel slides the cards right and back, and not the page (' + JSON.stringify([down, up]) + ')');
  }
  expect(errors.length === 0, 'mixed cards: no page errors: ' + errors.join(' / '));
  await ctx.close();
}

async function barStaysPut(browser, origin, width) {
  const { ctx, page } = await openSheet(browser, origin, 8, { cards: mixedCards(8), flags: FLAGS, width, height: 900 });
  await settle(page);
  const top = () => page.evaluate(() => (scrollTo(0, 0), Math.round(document.querySelector('#calView .cal-view-btn').getBoundingClientRect().top)));
  const sheet = await top();
  for (const other of ['Month', 'Week', 'Trials']) {
    await view(page, other);
    const now = await top();
    expect(Math.abs(now - sheet) <= 1, width + ' wide: the view buttons do not move from Sheet to ' + other + ' (' + sheet + ', ' + now + ')');
    if (other !== 'Month' || width < 1120) continue;
    await page.evaluate(() => scrollTo(0, 400));
    await settle(page, 200);
    const gap = await page.evaluate(() => {
      const box = q => document.querySelector('#calView ' + q).getBoundingClientRect();
      return [box('.cal-month-header').top - box('.cal-toolbar').bottom, box('.cal-month-heads').top - box('.cal-month-header').bottom].map(Math.round);
    });
    expect(gap[0] >= 0 && gap[0] <= 14 && Math.abs(gap[1]) <= 1, 'scrolled Month: its rows sit right under the bar (' + gap + ')');
  }
  if (width < 1200) {
    await view(page, 'Week');
    const cut = await page.evaluate(() => [...document.querySelectorAll('.cal-week-card .cal-fld-substatus-comp')]
      .filter(e => e.offsetWidth && parseFloat(getComputedStyle(e).fontSize) > 0 && e.scrollWidth > e.clientWidth + 1).length);
    const shown = await page.locator('.cal-week-card .cal-fld-substatus-comp').count();
    expect(shown > 0 && cut === 0, 'narrow Week: no status label is cut (' + cut + ' of ' + shown + ')');
  }
  await ctx.close();
}

async function smallThings(browser, origin) {
  const { ctx, page } = await openSheet(browser, origin, 6, { cards: mixedCards(6), flags: FLAGS, width: 1440, height: 900 });
  await settle(page);
  const rows = await page.evaluate(() => {
    const filled = [], empty = [];
    document.querySelectorAll('.cal-organizer-strip .cal-link-field').forEach(f => {
      if (f.offsetHeight) (f.querySelector('.cal-link-pill-open') ? filled : empty).push(f.offsetHeight);
    });
    return [[...new Set(filled)], [...new Set(empty)]];
  });
  expect(rows[0].length === 1 && rows[1].length === 1 && rows[0][0] === rows[1][0], 'empty and filled link rows are equally tall: ' + JSON.stringify(rows));
  // The mark as 193-calendar-marks draws it on a Sheet card.
  await page.evaluate(() => { const b = document.createElement('span'); b.className = 'sv-pm-badge tl'; b.textContent = 'Promo'; document.querySelector('#calStrip > .cal-card > .cal-card-thumb').appendChild(b); });
  const seen = () => page.evaluate(() => getComputedStyle(document.querySelector('#calStrip .sv-pm-badge.tl')).opacity);
  await page.mouse.move(2, 2);
  await settle(page, 300);
  expect(await seen() === '1', 'the promo mark shows while the pointer is elsewhere');
  await page.locator('#calStrip > .cal-card > .cal-card-thumb').first().hover();
  await settle(page, 300);
  expect(await seen() === '0', 'the promo mark steps aside for the corner buttons');
  await ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    await sheetComesBack(browser, origin);
    await wheelSlidesMixedCards(browser, origin);
    await barStaysPut(browser, origin, 1440);
    await barStaysPut(browser, origin, 1100);
    await smallThings(browser, origin);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' failed, ' + checks + ' passed'); process.exit(1); }
  console.log('PASS  calendar sheet return: ' + checks + ' checks');
})().catch(error => { console.error(error); process.exit(1); });
