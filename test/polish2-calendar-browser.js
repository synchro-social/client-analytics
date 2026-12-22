'use strict';
/*
 * POLISH AUDIT 18 NOV 2026, SECOND PASS, THE STAFF CALENDAR (docs/qa/polish-2026-11-18/REPORT.md).
 *
 * DRAG A CARD ONTO A DAY. The first audit could not exercise this: its scripted drag scrolled the page by script in
 * the middle of the drag, which no browser treats as a drag. Here the mouse does what a hand does: press on the
 * card, carry it to the bottom edge, let the page scroll itself, drop on the day. Checked in Chromium and WebKit:
 *  - Month: a card with no date, from the strip above the grid, onto the last day of the grid (off screen at first);
 *  - Month: a dated card onto another day;
 *  - Week: a card with no date onto today;
 *  - each drop sends one save with that day, and the card is drawn on that day;
 *  - a save the backend refuses puts the card back where it was.
 * These pass on main: drag-to-schedule was not broken. They are here so it stays that way.
 *
 * FINDING 13, the phone picture grid: a card with no thumbnail showed its placeholder icon near the top edge, beside
 * the number. It now sits in the middle of the free space above the card's name.
 *
 * Real browsers, fully offline, the shared mocked backend (one fictional client). Dates are relative to today.
 * Run: node test/polish2-calendar-browser.js
 */
const { chromium, webkit } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, STAFF, open, sleep, confirmText } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function fixtureCards() {
  const base = (id, i, extra) => Object.assign({
    id, client: SLUG, name: 'Fixture card ' + i, status: 'In Progress', order_index: i, updated_at: '2026-11-10T12:00:00.000Z', scheduled_date: '',
    video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', caption: '', cta: '', thumbnail_url: '', asset_url: '',
    video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
  }, extra || {});
  // Twelve cards with no date, in the row above Month. The last day of the grid starts off screen.
  return Array.from({ length: 12 }, (_, i) => base('pd' + i, i + 1));
}
const newState = () => ({ cards: fixtureCards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: [] });

async function calendar(browser, origin, state, size, context) {
  const t = await open(browser, origin, { stage: 'smm', staff: STAFF, state, width: size.width, height: size.height, context });
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length > 0, null, { timeout: 30000 });
  // What the hand met on the way, for the message of a carry that fails: WebKit often runs only in GitHub's checks.
  await t.page.evaluate(() => {
    window.hand = [];
    const spot = e => (e.target.closest ? (e.target.closest('[class]') || e.target).className : '') || e.target.nodeName;
    ['pointerdown', 'mousedown', 'dragstart', 'drop', 'dragend', 'mouseup', 'click'].forEach(kind => window.addEventListener(kind, e => {
      const at = document.elementFromPoint(e.clientX, e.clientY), row = [kind, spot(e), Math.round(e.clientX) + ',' + Math.round(e.clientY), at ? String(at.className || at.nodeName) : 'nothing'];
      window.hand.push(row);
      setTimeout(() => { if (e.defaultPrevented) row.push('stopped'); }, 0);
    }, true));
  });
  return t;
}
const handOf = t => t.page.evaluate(() => window.hand.map(r => r.join(' ')).join(' > ') + ' | open: ' + Array.from(document.querySelectorAll('.open, .active, [role="menu"], [role="dialog"], .sv-toast')).filter(el => el.offsetWidth && !el.closest('#calBody')).map(el => el.id || el.className).join(', '));
const centre = (t, selector) => t.page.evaluate(sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom }; }, selector);
const dateOf = (t, id) => t.page.evaluate(card => String((calState.posts.find(p => p.id === card) || {}).scheduled_date || '').slice(0, 10), id);
const drawnOn = (t, id) => t.page.evaluate(card => { const el = document.querySelector('#calBody [data-cal-move="' + card + '"]'); const day = el && el.closest('[data-iso]'); return day ? day.getAttribute('data-iso') : ''; }, id);
const savesOf = (state, id) => state.upserts.filter(u => u.id === id && 'scheduled_date' in u);

/* Carry a card to a day the way a hand does. When the day is off screen the pointer waits at the bottom (or top)
   edge and the page scrolls itself; nothing here scrolls the page by script after the press. */
async function carry(t, id, iso, opts = {}) {
  const from = '#calBody [data-cal-move="' + id + '"]', to = '#calBody [data-iso="' + iso + '"]';
  await t.page.locator(from).first().scrollIntoViewIfNeeded();
  await sleep(150);
  // By its grip, or by its name: a press on a status bar opens the menu and never carries the card.
  const a = await centre(t, from + (opts.grip ? ' .cal-move-grip' : ' .cal-tile-name'));
  if (opts.grip) await t.page.evaluate(sel => {
    window.dragJump = null;
    document.addEventListener('dragstart', e => {
      const r = document.querySelector(sel).getBoundingClientRect();
      const setImage = e.dataTransfer.setDragImage.bind(e.dataTransfer);
      e.dataTransfer.setDragImage = (image, x, y) => {
        window.dragJump = Math.hypot(x - (e.clientX - r.left), y - (e.clientY - r.top));
        setImage(image, x, y);
      };
    }, { once: true, capture: true });
  }, from);
  await t.page.evaluate(() => { window.hand = []; });
  await t.page.mouse.move(a.x, a.y);
  await t.page.mouse.down();
  await t.page.mouse.move(a.x + 8, a.y + 8, { steps: 3 });
  const height = t.page.viewportSize().height;
  for (let i = 0; i < 80; i++) {
    const b = await centre(t, to);
    if (b && b.top >= 60 && b.bottom <= height - 100) break;
    await t.page.mouse.move(a.x + 200 + (i % 2), b && b.top < 60 ? 20 : height - 15, { steps: 2 });
    await sleep(100);
  }
  const b = await centre(t, to);
  await t.page.mouse.move(b.x, b.y, { steps: 6 });
  // A hand never stops dead: a browser tells a day it is under a carried card on the pointer's next move over it.
  for (let i = 0; i < 4; i++) { await sleep(60); await t.page.mouse.move(b.x + 1 + (i % 2), b.y + 1); }
  const lit = await t.page.evaluate(sel => document.querySelector(sel).classList.contains('cal-day-drop'), to);
  if (opts.grip) {
    const gap = await t.page.evaluate(() => window.dragJump);
    expect(gap != null && gap < 1, 'the picture stays under the grip at pickup (' + gap + ' px away)');
  }
  if (opts.refresh || opts.moved) {
    const kept = await t.page.evaluate(({ id, from, moved }) => {
      const source = document.querySelector(from);
      const post = calState.posts.find(p => p.id === id);
      if (moved) post.scheduled_date = moved;
      else post.name = 'A new title during the drag';
      _calRenderBody({ preserveScroll: true });
      return source.isConnected && source.classList.contains('cal-card-dragging');
    }, { id, from, moved: opts.moved });
    expect(kept, 'a refresh leaves the moving card in place until release');
  }
  if (opts.blur) await t.page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await t.page.mouse.up();
  await sleep(700);
  return { lit, onScreen: b.top >= 0 && b.bottom <= height };
}

async function drags(engine, name, origin) {
  const browser = await engine.launch({ headless: true });
  try {
    const state = newState();
    state.cards[0].thumbnail_url = 'https://media.fixture.test/poster-p.png';
    const t = await calendar(browser, origin, state, { width: 1440, height: 900 });
    const scrollPadding = () => t.page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
    expect(await scrollPadding() < 202, 'Sheet does not reserve space for the date header');
    console.log('--- ' + name + ': drag onto a day, Month ---');
    await t.page.locator('.cal-view-btn[data-cal-view="month"]').click();
    await t.page.waitForFunction(() => calState.view === 'month' && !!document.querySelector('.cal-month-cell.today'), null, { timeout: 15000 });
    await sleep(500);
    const days = await t.page.evaluate(() => Array.from(document.querySelectorAll('#calBody .cal-month-cell[data-iso]')).map(c => c.getAttribute('data-iso')));
    const last = days[days.length - 1], above = days[days.length - 8];
    await t.page.evaluate(() => window.scrollTo(0, 0));
    const cover = t.page.locator('.cal-unscheduled-list [data-preview-post="pd0"] img');
    await t.page.waitForFunction(() => document.querySelector('.cal-unscheduled-list [data-preview-post="pd0"] img')?.naturalWidth);
    const original = await cover.elementHandle();
    for (const view of ['month', 'week']) {
      const tab = t.page.locator('.cal-view-btn[data-cal-view="' + view + '"]');
      await tab.click();
      const header = await t.page.locator('.cal-month-header').elementHandle();
      expect(await scrollPadding() >= await header.evaluate(el => parseFloat(getComputedStyle(el).top) + el.offsetHeight),
        view + ' keyboard targets clear both sticky rows');
      await tab.click();
      expect(await header.evaluate(h => h.isConnected), 'clicking the active ' + view + ' keeps its grid');
      const tray = await t.page.locator('.cal-unscheduled-list').elementHandle();
      for (const dir of ['Next', 'Previous']) {
        await t.page.getByRole('button', { name: dir + ' ' + view, exact: true }).click();
        expect(await tray.evaluate(el => el.isConnected), dir + ' ' + view + ' leaves the unchanged undated list in place');
        expect(await cover.evaluate((img, old) => img === old && img.naturalWidth > 0, original),
          dir + ' ' + view + ' keeps the decoded cover through the change of dates');
      }
    }
    const swap = url => t.page.evaluate(src => { calState.posts.find(p => p.id === 'pd0').thumbnail_url = src; }, url);
    await swap('https://media.fixture.test/poster-l.png');
    await t.page.getByRole('button', { name: 'Next week', exact: true }).click();
    expect(await cover.evaluate((img, old) => img !== old && img.src.includes('poster-l.png'), original),
      'changing the cover replaces the picture on the same post');
    await swap(state.cards[0].thumbnail_url);
    await t.page.getByRole('button', { name: 'Previous week', exact: true }).click();
    await t.page.locator('.cal-view-btn[data-cal-view="month"]').click();
    await sleep(500);
    await t.page.evaluate(() => window.scrollTo(0, 0));
    const lastStart = await centre(t, '#calBody [data-iso="' + last + '"]');
    expect(lastStart.top > 900, 'the last day of the grid starts off screen, below the strip of ' + (await t.page.locator('.cal-unscheduled-list [data-cal-move]').count()) + ' undated cards');
    const one = await carry(t, 'pd0', last, { grip: true });
    expect(one.onScreen && one.lit, 'holding the card at the bottom edge scrolls the page to that day, and the day lights up under it');
    expect(await dateOf(t, 'pd0') === last && await drawnOn(t, 'pd0') === last, 'dropped, the card is on that day (' + await drawnOn(t, 'pd0') + ')');
    expect(savesOf(state, 'pd0').length === 1 && savesOf(state, 'pd0')[0].scheduled_date === last, 'and one save went out with that day (' + savesOf(state, 'pd0').length + ')');
    expect(await t.page.locator('.cal-unscheduled-list [data-cal-move="pd0"]').count() === 0, 'it has left the strip of undated cards');
    await carry(t, 'pd0', above);
    expect(await dateOf(t, 'pd0') === above && await drawnOn(t, 'pd0') === above, 'a dated card dragged to another day moves there (' + await drawnOn(t, 'pd0') + ')');
    expect(savesOf(state, 'pd0').length === 2 && savesOf(state, 'pd0')[1].scheduled_date === above, 'with one more save');
    await carry(t, 'pd0', above);
    const ownDay = await handOf(t);
    expect(savesOf(state, 'pd0').length === 2, 'dropping a card on the day it is already on saves nothing');

    console.log('--- ' + name + ': a refused save puts the card back ---');
    state.writeRefuse = 5;
    const { lit } = await carry(t, 'pd0', last);
    await t.page.waitForFunction(day => String((calState.posts.find(p => p.id === 'pd0') || {}).scheduled_date || '').slice(0, 10) === day, above, { timeout: 15000 }).catch(() => {});
    state.writeRefuse = 0;
    const said = await confirmText(t.page);
    expect(/Date not saved/.test(said) && /back where it was/.test(said), 'and the page says so ("' + said.replace(/\s+/g, ' ').slice(0, 90) + '")');
    if (!said) console.log('     (the drop on its own day: ' + ownDay + ')\n     (the refused one: ' + lit + '; ' + await handOf(t) + ')');
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !document.getElementById('confirmOverlay').classList.contains('active'), null, { timeout: 5000 }).catch(() => {});
    expect(await dateOf(t, 'pd0') === above && await drawnOn(t, 'pd0') === above, 'the card is back on the day it had (' + await drawnOn(t, 'pd0') + ')');

    // Use the neighbouring day on the same row. Its last 20 pixels
    // used to move out from under the pointer during a brief pause.
    const near = days[days.length - 9];
    const target = '#calBody [data-iso="' + near + '"]';
    const start = await t.page.evaluate(sel => {
      const b = document.querySelector(sel).getBoundingClientRect();
      scrollBy(0, Math.round(b.bottom - (innerHeight - 25)));
      window.addEventListener('dragstart', e => {
        window.plainDrag = e.dataTransfer.types.some(type => /^(text\/|Files$)/.test(type));
      }, { once: true });
      return scrollY;
    }, target);
    await sleep(100);
    const src = await centre(t, '[data-cal-move="pd0"] img');
    const x = (await centre(t, target)).x, y = t.page.viewportSize().height - 45;
    await t.page.mouse.move(src.x, src.y);
    await t.page.mouse.down();
    await t.page.mouse.move(src.x - 15, src.y + 4, { steps: 5 });
    await t.page.mouse.move(x, y, { steps: 10 });
    for (let i = 0; i < 4; i++) {
      await t.page.mouse.move(x + i % 2, y + 1);
      await sleep(60);
    }
    expect(await t.page.evaluate(() => window.plainDrag === false), 'moving a cover offers no loose text, image file or image address');
    expect(await t.page.evaluate(sel => document.querySelector(sel).classList.contains('cal-day-drop'), target) &&
      await t.page.evaluate(y => Math.abs(scrollY - y) < 2, start), 'the intended date stays under the pointer near the bottom');
    const prior = savesOf(state, 'pd0').length;
    await t.page.mouse.up();
    await sleep(700);
    expect(await dateOf(t, 'pd0') === near && await drawnOn(t, 'pd0') === near &&
      savesOf(state, 'pd0').length === prior + 1, 'the near-edge drop saves on that day once');

    const count = savesOf(state, 'pd0').length;
    await carry(t, 'pd0', above, { refresh: true, grip: true });
    expect(await drawnOn(t, 'pd0') === above && savesOf(state, 'pd0').length === count + 1 &&
      (await t.page.locator('[data-cal-move="pd0"]').innerText()).includes('A new title'),
      'a title refresh appears after the drop and the date is saved just once');
    await carry(t, 'pd0', near, { blur: true });
    expect(await drawnOn(t, 'pd0') === above && savesOf(state, 'pd0').length === count + 1,
      'losing the window cancels a date move even when the button is released over another day');
    await carry(t, 'pd0', near, { moved: last });
    expect(await drawnOn(t, 'pd0') === last && savesOf(state, 'pd0').length === count + 1,
      'a newer date from another editor wins over a stale drop without another save');
    expect(await t.page.locator('.sv-toast').filter({ hasText: 'The date changed' }).count() === 1,
      'a conflicting drop explains why the date did not change');
    expect(!await t.page.locator('.cal-card-dragging,.cal-day-drop').count(), 'the date move leaves no highlight or dragged card behind');

    console.log('--- ' + name + ': drag onto a day, Week ---');
    await t.page.evaluate(() => window.scrollTo(0, 0));
    await t.page.locator('.cal-view-btn[data-cal-view="week"]').click();
    await t.page.waitForFunction(() => calState.view === 'week' && !!document.querySelector('#calBody [data-iso]'), null, { timeout: 15000 });
    await sleep(600);
    const today = ymd(new Date());
    const before = savesOf(state, 'pd1').length;
    await carry(t, 'pd1', today, { grip: true });
    expect(await dateOf(t, 'pd1') === today && await drawnOn(t, 'pd1') === today, 'an undated card dropped on today is on today (' + await drawnOn(t, 'pd1') + ')');
    expect(savesOf(state, 'pd1').length === before + 1 && savesOf(state, 'pd1').pop().scheduled_date === today, 'and one save went out with today');
    const other = await t.page.locator('.cal-week-col:not([inert]):not(.today)').first().getAttribute('data-iso');
    await carry(t, 'pd1', other, { grip: true, refresh: true });
    expect(await drawnOn(t, 'pd1') === other && savesOf(state, 'pd1').length === before + 2,
      'a dated Week card still moves once after a refresh during pickup');
    await carry(t, 'pd11', other);
    expect(await drawnOn(t, 'pd11') === other && savesOf(state, 'pd11').length === 1 && await t.page.evaluate(() => document.querySelector('.cal-unscheduled-list').scrollLeft > 0),
      'a card from the far end of the Unscheduled row lands on a day with one save, and the row stays where it was scrolled');
    expect(t.errors.length === 0, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
  } finally { await browser.close(); }
}

async function phoneGrid(engine, name, origin) {
  const browser = await engine.launch({ headless: true });
  try {
    console.log('--- ' + name + ': phone picture grid, a card with no thumbnail (finding 13) ---');
    const t = await calendar(browser, origin, newState(), { width: 390, height: 844 }, { isMobile: engine === chromium, hasTouch: true });
    await t.page.waitForSelector('#calView[data-thumb-collection] .thumb-tile', { timeout: 20000 });
    await sleep(400);
    const m = await t.page.evaluate(() => {
      const tile = document.querySelector('#calView .thumb-tile'), icon = tile.querySelector('.thumb-tile-fallback svg'), name = tile.querySelector('.thumb-tile-info strong');
      const T = tile.getBoundingClientRect(), I = icon.getBoundingClientRect(), N = name.getBoundingClientRect();
      return { shown: I.width > 0 && getComputedStyle(tile.querySelector('.thumb-tile-fallback')).display !== 'none', iconY: Math.round(I.top + I.height / 2 - T.top), iconX: Math.round(I.left + I.width / 2 - T.left), free: Math.round(N.top - T.top), width: Math.round(T.width), iconBottom: Math.round(I.bottom - T.top) };
    });
    expect(m.shown, 'the card with no thumbnail shows a placeholder icon');
    expect(Math.abs(m.iconY - m.free / 2) <= 10 && Math.abs(m.iconX - m.width / 2) <= 2, 'the icon is in the middle of the space above the name (icon at ' + m.iconY + 'px, the space is ' + m.free + 'px tall)');
    expect(m.iconBottom <= m.free, 'and it does not run into the name');
    expect(t.errors.length === 0, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();
  } finally { await browser.close(); }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [engine, name] of [[chromium, 'Chromium'], [webkit, 'WebKit']]) {
      await drags(engine, name, origin);
      await phoneGrid(engine, name, origin);
    }
  } finally { server.close(); }
  if (failures.length) { console.error('\npolish2-calendar-browser: ' + failures.length + ' of ' + checks + ' check(s) failed'); process.exit(1); }
  console.log('\npolish2-calendar-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });
