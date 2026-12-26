'use strict';
/*
 * Staff Calendar Sheet: the loading skeleton has the shape of what loads
 * (owner, 2026-10-17: "Every skeleton should match the actual shape of what
 * is loading").
 *
 * Before: while the cards loaded, the Sheet drew a second, made-up toolbar
 * under the real one and six cards about 140px lower than the real cards, with
 * rows that did not line up; the first paint (before the app starts) drew a
 * toolbar with other items, narrower cards and coloured status bars.
 * After: the skeleton's boxes are the loaded page's boxes, so nothing moves
 * when the cards arrive.
 *
 * How: fixture cards, every backend call answered locally. The cards' read is
 * held back so the skeleton can be measured, then released and the loaded
 * cards are measured at the same size. Checked: desktop light and dark (card
 * boxes, thumbnail, every row of the first card), phone (the posts bar, its
 * switch and the tile grid), and the first paint on desktop (toolbar items and
 * cards) against the loaded page, and again at the smallest saved card size
 * (desktop in the app and at first paint, plus the phone grid, which must not
 * change with it). Tolerance 1px.
 *
 * Fully offline, fictional test client. Set SKELETON_SHAPE_SHOT_DIR to save
 * skeleton and loaded screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const SLUG = 'fixtureclient';
const NAME = 'Test Client';
const SHOTS = process.env.SKELETON_SHAPE_SHOT_DIR || '';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const TOL = 1;
const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }

const card = (id, order) => ({
  id, client: SLUG, name: 'Test card ' + order, status: 'In Progress', order_index: order, updated_at: '2026-10-08T12:00:00.000Z',
  scheduled_date: '2026-10-1' + order, video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress',
  caption: 'Short test caption.', cta: '', thumbnail_url: '', asset_url: '', comments: [], graphic_comments: [], caption_comments: [],
});
const CARDS = [1, 2, 3, 4, 5, 6, 7, 8].map(i => card('c' + i, i));

function sameBox(a, b) { return a && b && ['x', 'y', 'w', 'h'].every(k => Math.abs(a[k] - b[k]) <= TOL); }
function show(b) { return b ? `${b.x},${b.y} ${b.w}x${b.h}` : 'missing'; }
function compare(label, skel, real) {
  expect(skel.length === real.length, `${label}: ${skel.length} skeleton boxes for ${real.length} loaded boxes`);
  real.forEach((b, i) => expect(sameBox(skel[i], b), `${label} #${i + 1}: skeleton ${show(skel[i])}, loaded ${show(b)}`));
}

// Boxes, in page order, of what the person sees. `which` picks skeleton or loaded.
function measure(which) {
  const box = e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  const vis = e => e && e.getClientRects().length && e.getBoundingClientRect().width > 0;
  const firstVisible = sel => [...document.querySelectorAll(sel)].find(vis);
  const inView = e => e.getBoundingClientRect().left < innerWidth;
  if (which === 'skeleton') {
    const phone = firstVisible('.cal-sk-phone');
    if (phone) return { phone: [phone.querySelector('.cal-sk-phone-bar'), phone.querySelector('.cal-sk-phone-display'), ...[...phone.querySelectorAll('.cal-sk-phone-tile')].filter(e => e.getBoundingClientRect().top < innerHeight)].map(box) };
    const root = firstVisible('.cal-sheet-skeleton');
    if (!root) return {};
    const cards = [...root.querySelectorAll('.cal-sk-card')].filter(vis).filter(inView);
    const c = cards[0];
    const tb = root.querySelector('.cal-sk-toolbar');
    return {
      cards: cards.map(box),
      thumb: c ? [box(c.querySelector('.cal-skeleton-thumb'))] : [],
      rows: c ? [...c.querySelectorAll('.cal-sk-body > *, .cal-sk-status-row > *')].map(box) : [],
      toolbar: tb && vis(tb) ? [box(tb), ...[...tb.querySelectorAll('.sv-skeleton')].map(box)] : null,
    };
  }
  const bar = document.querySelector('#calView .thumb-collection-bar');
  if (bar && vis(bar)) return { phone: [bar, bar.querySelector('.thumb-display'), ...[...document.querySelectorAll('#calView .thumb-grid-card')].filter(e => e.getBoundingClientRect().top < innerHeight)].map(box) };
  const cards = [...document.querySelectorAll('#calStrip .cal-card')].filter(vis).filter(inView);
  const c = cards[0];
  const tb = document.querySelector('#calView .cal-toolbar');
  const tbBox = tb && tb.getBoundingClientRect();
  const items = tb ? [...tb.querySelectorAll('.cal-toolbar-mid > *, .cal-toolbar-right > *')].filter(vis)
    .filter(e => { const r = e.getBoundingClientRect(); return r.top >= tbBox.top && r.bottom <= tbBox.bottom; }) : [];
  return {
    cards: cards.slice(0, 6).map(box),
    thumb: c ? [box(c.querySelector('.cal-card-thumb'))] : [],
    rows: c ? [...c.querySelectorAll('.cal-card-body > *, .cal-card-substatus-row > *')].filter(vis).map(box) : [],
    toolbar: tb ? [box(tb), ...items.map(box)] : null,
  };
}

async function routeBackend(page, origin, opts) {
  let release; const held = new Promise(r => { release = r; });
  const state = { hold: false, release };
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) {
      if (opts.noApp && /\/js\/sv-/.test(r.url())) return route.abort();
      return route.continue();
    }
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname; const sp = u.searchParams;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' }
        : k === 'sheet_fit_v1' && opts.fit ? { staff: ['m1'] } : { enabled: false } })));
    }
    if (p === '/rest/v1/calendar_posts') {
      if (state.hold) await held;
      const one = String(sp.get('id') || '').replace(/^eq\./, '');
      return json(CARDS.filter(c => !one || c.id === one));
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p) || /n8n\.cloud$/.test(u.hostname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  return state;
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

// In the app: open the Sheet with the cards' read held, measure, release, measure.
// A saved card size (zoom) is seeded the way the page saves it.
async function seedZoom(ctx, zoom) {
  if (zoom) await ctx.addInitScript(z => { try { localStorage.setItem('syncview_calendar_prefs', JSON.stringify({ zoom: z })); } catch (e) {} }, zoom);
}
// With the Sheet-fit switch the team's cards use the room that is left (OPEN_REPAIRS 885), which only the real cards
// can tell, so the grey ones take the last answer for the same size and window: visit once, then measure with it.
async function inApp(browser, origin, label, viewport, theme, zoom, fit, grown) {
  const phone = viewport.width < 500;
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport, colorScheme: theme, isMobile: phone, hasTouch: phone });
  await ctx.addInitScript(t => { try { localStorage.setItem('syncview_theme', t); } catch (e) {} }, theme);
  await seedZoom(ctx, zoom);
  if (grown) await ctx.addInitScript(g => { try { localStorage.setItem('sv_cal_grow', g); } catch (e) {} }, grown);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffGate(page);
  const backend = await routeBackend(page, origin, { fit: !!fit });
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  if (fit) await page.waitForFunction(() => document.documentElement.classList.contains('sv-sheet-fit'), null, { timeout: 15000 }).catch(() => {});
  backend.hold = true;
  await page.evaluate(n => { _syncviewStaffIdentityVerified = true; _calSavePins([n]); calState.client = n; navTo('calendar'); }, NAME);
  await page.waitForFunction(() => document.querySelector('#calView [role="status"]'), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
  const skel = await page.evaluate(measure, 'skeleton');
  await shot(page, `${label}-skeleton`);
  backend.release();
  const loaded = await page.waitForSelector(phone ? '#calView .thumb-grid-card' : '#calStrip .cal-card', { timeout: 20000 }).then(() => true, () => false);
  expect(loaded, `${label}: the cards load`);
  await page.waitForTimeout(800);
  const real = await page.evaluate(measure, 'loaded');
  real.pageHeight = await page.evaluate(() => document.scrollingElement.scrollHeight);
  await shot(page, `${label}-loaded`);
  if (fit && !phone && !grown) {
    const answer = await page.evaluate(() => localStorage.getItem('sv_cal_grow'));
    expect(!!answer, `${label}: the size the cards took is kept for the next visit`);
    await ctx.close();
    return answer ? inApp(browser, origin, label, viewport, theme, zoom, fit, answer) : real;
  }
  if (phone) {
    expect(Array.isArray(skel.phone), `${label}: the skeleton shows the phone grid (got ${Object.keys(skel).join(',') || 'nothing'})`);
    // The skeleton draws three rows of tiles; the fixture fills two and a half.
    // Every loaded tile must sit on a skeleton tile.
    compare(`${label} posts bar, switch and tiles`, (skel.phone || []).slice(0, (real.phone || []).length), real.phone || []);
  } else {
    expect(!skel.toolbar, `${label}: the skeleton draws no second toolbar under the real one`);
    compare(`${label} cards`, skel.cards || [], real.cards.slice(0, (skel.cards || []).length || real.cards.length));
    compare(`${label} thumbnail`, skel.thumb || [], real.thumb);
    compare(`${label} first card rows`, skel.rows || [], real.rows);
  }
  expect(errors.length === 0, `${label}: no page errors (${errors.join(' | ')})`);
  await ctx.close();
  return Object.assign(real, { grown });
}

// First paint, before the app's files run: the boot copy in the page shell.
async function bootPaint(browser, origin, label, viewport, theme, real, zoom) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport, colorScheme: theme });
  await ctx.addInitScript(t => { try { localStorage.setItem('syncview_theme', t); } catch (e) {} }, theme);
  await seedZoom(ctx, zoom);
  // Where the Sheet fits the window, the size the cards took last time is on this computer.
  if (real.grown) await ctx.addInitScript(g => { try { localStorage.setItem('sv_cal_grow', g); } catch (e) {} }, real.grown);
  const page = await ctx.newPage();
  await seedStaffGate(page);
  await routeBackend(page, origin, { noApp: true });
  await page.goto(`${origin}/index.html#calendar`, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  const skel = await page.evaluate(measure, 'skeleton');
  await shot(page, `${label}-skeleton`);
  expect(!!skel.toolbar, `${label}: the first paint shows the Sheet toolbar`);
  compare(`${label} toolbar and its items`, skel.toolbar || [], real.toolbar || []);
  compare(`${label} cards`, skel.cards || [], real.cards.slice(0, (skel.cards || []).length || real.cards.length));
  compare(`${label} first card rows`, skel.rows || [], real.rows);
  if (real.grown && real.pageHeight <= viewport.height) {
    const high = await page.evaluate(() => document.scrollingElement.scrollHeight);
    expect(high <= viewport.height, `${label}: the first paint ends inside the window like the loaded Sheet (${high} of ${viewport.height})`);
  }
  await ctx.close();
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const desk = { width: 1440, height: 900 };
    const realLight = await inApp(browser, origin, 'desktop-light', desk, 'light');
    await inApp(browser, origin, 'desktop-dark', desk, 'dark');
    await inApp(browser, origin, 'phone-light', { width: 390, height: 844 }, 'light');
    await inApp(browser, origin, 'phone-dark', { width: 390, height: 844 }, 'dark');
    await bootPaint(browser, origin, 'first-paint-desktop-light', desk, 'light', realLight);
    await bootPaint(browser, origin, 'first-paint-desktop-dark', desk, 'dark', realLight);
    // The smallest card size (2026-10-31): the skeleton and the first paint
    // draw cards at that size, and the phone grid does not change with it.
    const realSmallest = await inApp(browser, origin, 'desktop-light-smallest', desk, 'light', 'xs');
    expect(realSmallest.cards[0] && realSmallest.cards[0].w === 212, `desktop-light-smallest: loaded cards are 212px wide (got ${realSmallest.cards[0] && realSmallest.cards[0].w})`);
    await bootPaint(browser, origin, 'first-paint-desktop-light-smallest', desk, 'light', realSmallest, 'xs');
    await inApp(browser, origin, 'phone-light-smallest', { width: 390, height: 844 }, 'light', 'xs');
    // The Sheet-fit switch (sheet_fit_v1, 2026-10-31): its tighter spacing and its compact smallest size, whose
    // thumbnail gives up height in a short window, still match the loaded cards.
    // And the first paint stands where those cards stand, at every size of window and card.
    for (const [label, size, zoom] of [
      ['desktop-light-fit', desk, null],
      ['desktop-light-fit-smallest', desk, 'xs'],
      ['desktop-light-fit-smallest-short', { width: 1366, height: 635 }, 'xs'],
      ['desktop-light-fit-wide', { width: 1920, height: 1080 }, null],
      ['desktop-light-fit-laptop', { width: 1366, height: 768 }, 's'],
      ['desktop-light-fit-short', { width: 1366, height: 650 }, null],
    ]) {
      const fitted = await inApp(browser, origin, label, size, 'light', zoom, true);
      await bootPaint(browser, origin, 'first-paint-' + label, size, 'light', fitted, zoom);
    }
    await inApp(browser, origin, 'phone-light-fit', { width: 390, height: 844 }, 'light', 'xs', true);
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed, ${checks} passed.`); process.exit(1); }
  console.log(`\ncalendar sheet skeleton shape: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
