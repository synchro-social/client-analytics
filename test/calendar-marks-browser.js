'use strict';
/*
 * Promo cards and day labels (Sidney, 7 Dec 2026; src/index/193-calendar-marks.js.part), behind calendar_marks.
 * Opens the real page offline, every backend answer local. Proves:
 *   1. switch off: nothing is drawn, on Sheet, Month or Week;
 *   2. switch on for staff: the Sheet card gets an on/off switch beside Call to action, a promo card shows its badge on
 *      Sheet, Month and Week, and flipping the switch sends promo_set (on, then off) and the badge follows at once;
 *   3. Month and Week: a day with a label shows it, clicking a day header opens the box, Save sends day_label_set with
 *      the date and text, Remove sends it empty;
 *   4. a failed save puts the label back and shows a notice;
 *   3b. a week that slides keeps its labels and badges through the redraw, so nothing jumps up and down, and a label
 *      that arrives after the week was drawn moves no card;
 *   3c. on a phone the label stands above the day's cards, in line with them;
 *   5. the client link: with clients off it sees nothing; with clients on it sees badges and labels, can add a day
 *      label, and has no promo switch.
 * Nothing is ever written for real.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const NAME = 'Test Client';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
// Days near today, all in today's month, so Month shows them: late in a month they count back.
const BACK = new Date().getDate() > 24 ? -1 : 1;
const iso = d => { const x = new Date(Date.now() + BACK * d * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
// A day with no post: one of this month, and one of this week (Monday first).
const local = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
const free = days => days.map(local).find(d => ![0, 1, 2, 3].map(iso).includes(d));
const T = new Date();
const EMPTY = {
  month: free(Array.from({ length: 28 }, (_, i) => new Date(T.getFullYear(), T.getMonth(), i + 1))),
  week: free(Array.from({ length: 7 }, (_, i) => new Date(T.getFullYear(), T.getMonth(), T.getDate() - (T.getDay() + 6) % 7 + i))),
};
const mkCards = slug => Array.from({ length: 4 }, (_, i) => ({ id: 'c' + (i + 1), client: slug, name: 'Video ' + (i + 1), status: 'Scheduled', order_index: i + 1, updated_at: '2026-10-08T12:00:00.000Z', scheduled_date: iso(i), video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', caption: 'Test caption.', cta: 'Book a call', thumbnail_url: '', asset_url: 'https://f.io/x', comments: [], graphic_comments: [], caption_comments: [] }));

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const settle = page => page.waitForTimeout(400);

async function newPage(browser, o) {
  const slug = o.client ? 'testclient' : 'fixtureclient';
  const state = { flag: o.flag, marks: (o.marks || []).slice(), writes: [], failNext: false, slowNext: 0 };
  const ctx = await browser.newContext(o.phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  if (!o.client) await seedStaffGate(ctx);
  const page = await ctx.newPage();
  const origin = o.origin;
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (b, st) => route.fulfill({ status: st || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname, sp = u.searchParams;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
    if (/client-token-verify/.test(p)) { let bd = {}; try { bd = JSON.parse(r.postData() || '{}'); } catch (e) {} return json({ ok: true, valid: true, active: true, strict: true, protocol: 'syncview-client-entry-v1', slug: bd.slug, view: bd.view || 'calendar', display_name: NAME }); }
    if (p === '/functions/v1/calendar-placeholder-write') {
      const body = JSON.parse(r.postData() || '{}'); state.writes.push(body);
      if (state.slowNext) { const ms = state.slowNext; state.slowNext = 0; await new Promise(r => setTimeout(r, ms)); }
      if (state.failNext) { state.failNext = false; return json({ ok: false, error: 'boom' }, 500); }
      if (body.action === 'promo_set') { state.marks = state.marks.filter(m => !(m.kind === 'promo' && m.key === body.post_id)); if (body.on) state.marks.push({ kind: 'promo', key: body.post_id, label: '' }); }
      if (body.action === 'day_label_set') { state.marks = state.marks.filter(m => !(m.kind === 'day' && m.key === body.date)); if (body.label) state.marks.push({ kind: 'day', key: body.date, label: body.label }); }
      return json({ ok: true });
    }
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/calendar_marks') return json(state.marks);
    if (p === '/rest/v1/clients') return json([{ slug, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => k !== 'calendar_marks' || state.flag).map(k => ({ key: k, value: k === 'calendar_marks' ? state.flag : k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : { enabled: false } })));
    }
    if (p === '/rest/v1/calendar_posts') { const one = String(sp.get('id') || '').replace(/^eq\./, ''); return json(mkCards(slug).filter(c => !one || c.id === one)); }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p) || /n8n\.cloud$/.test(u.hostname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const errors = []; page.on('pageerror', e => errors.push(e.message)); if (process.env.DBG) page.on('console', m => console.log('CONSOLE', m.text().slice(0, 300)));
  if (o.client) {
    await page.goto(origin + '/index.html?c=' + encodeURIComponent(NAME) + '&t=faketoken&v=calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof calState === 'object' && !!calState.client && document.querySelector('#calView'), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { calState.view = 'organizer'; _calRenderShell(); _calRenderBody(); });
    await page.waitForSelector('.cal-card[data-pid]', { timeout: 20000 });
  } else {
    await page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await page.evaluate(n => { _syncviewStaffIdentityVerified = true; _calSavePins([n]); calState.client = n; navTo('calendar'); }, NAME);
    await page.waitForSelector('#calView');
    await page.waitForSelector(o.phone ? '#calView .thumb-tile, #calStrip .cal-card' : '#calStrip .cal-card', { timeout: 20000 });
  }
  return { ctx, page, state, errors };
}
const view = async (page, v) => { await page.evaluate(x => { calState.view = x; _calRenderShell(); _calRenderBody(); }, v); await page.waitForTimeout(700); };
const count = (page, sel) => page.locator(sel).count();

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // 1. switch off: nothing drawn
    {
      const { ctx, page, errors } = await newPage(browser, { origin, flag: null, marks: [{ kind: 'promo', key: 'c2', label: '' }] });
      await page.waitForTimeout(900);
      ok(await count(page, '[data-sv-mark]') === 0, 'switch off: nothing drawn on the Sheet');
      await view(page, 'month'); ok(await count(page, '[data-sv-mark]') === 0, 'switch off: nothing on Month');
      await view(page, 'week'); ok(await count(page, '[data-sv-mark]') === 0, 'switch off: nothing on Week');
      ok(!errors.length, 'no page errors (off): ' + errors.join('|'));
      await ctx.close();
    }
    // 2 + 3 + 4. staff
    {
      const d1 = iso(1);
      const { ctx, page, state, errors } = await newPage(browser, { origin, flag: { enabled: true, all: true }, marks: [{ kind: 'promo', key: 'c2', label: '' }, { kind: 'day', key: d1, label: 'Shoot day' }] });
      await page.waitForSelector('[data-sv-mark="promo-sw"]', { timeout: 10000 });
      ok(await page.locator('.cal-card[data-pid="c2"] [data-sv-mark="badge"]').count() === 1, 'the promo card shows its badge on the Sheet');
      ok(await page.locator('.cal-card[data-pid="c1"] [data-sv-mark="badge"]').count() === 0, 'a card that is not a promo has no badge');
      ok(await page.getAttribute('.cal-card[data-pid="c2"] [data-sv-mark="promo-sw"]', 'aria-checked') === 'true', 'the switch is on for the promo card');
      ok(await page.locator('.cal-card[data-pid="c1"] .sv-pm-ctarow .cal-fld-cta').count() === 1, 'the Call to action field sits beside the switch');
      await page.click('.cal-card[data-pid="c1"] [data-sv-mark="promo-sw"]');
      await page.waitForSelector('.cal-card[data-pid="c1"] [data-sv-mark="badge"]');
      await settle(page);
      ok(state.writes.some(w => w.action === 'promo_set' && w.post_id === 'c1' && w.on === true && w.client === 'testclient'), 'flipping on sends promo_set on');
      await page.click('.cal-card[data-pid="c1"] [data-sv-mark="promo-sw"]');
      await page.waitForFunction(() => !document.querySelector('.cal-card[data-pid="c1"] [data-sv-mark="badge"]'));
      await settle(page);
      ok(state.writes.some(w => w.action === 'promo_set' && w.post_id === 'c1' && w.on === false), 'flipping off sends promo_set off');
      // On and off again while the first is slow: what was pressed last stays, on the page and in the database.
      state.slowNext = 1200;
      const sent = state.writes.length;
      await page.click('.cal-card[data-pid="c1"] [data-sv-mark="promo-sw"]');
      await page.waitForSelector('.cal-card[data-pid="c1"] [data-sv-mark="badge"]');
      await page.click('.cal-card[data-pid="c1"] [data-sv-mark="promo-sw"]');
      await page.waitForTimeout(2600);
      ok(state.writes.length === sent + 2 && !state.marks.some(m => m.kind === 'promo' && m.key === 'c1'), 'on and off in quick succession ends off in the database');
      ok(await page.locator('.cal-card[data-pid="c1"] [data-sv-mark="badge"]').count() === 0, 'and on the page');
      await view(page, 'month');
      ok(await page.locator('.cal-month-pill [data-sv-mark="badge"]').count() === 1, 'Month shows one promo badge');
      ok(await page.locator('[data-sv-mark="day"]:not(.ghost)').first().textContent() === 'Shoot day', 'Month shows the day label');
      // add a label to a day without one
      const d2 = iso(2);
      await page.locator(`.cal-month-cell[data-iso="${d2}"] .cal-month-cellhead`).click({ position: { x: 8, y: 8 } });
      await page.waitForSelector('.cal-ph-pop .cal-ph-input');
      await page.fill('.cal-ph-pop .cal-ph-input', '  Edit   day ');
      await page.click('.cal-ph-pop .cal-ph-save');
      await page.waitForFunction(d => { const c = document.querySelector('.cal-month-cell[data-iso="' + d + '"] [data-sv-mark="day"]'); return c && c.textContent === 'Edit day'; }, d2);
      await settle(page);
      ok(state.writes.some(w => w.action === 'day_label_set' && w.date === d2 && w.label === 'Edit day'), 'Save sends day_label_set with the date and the cleaned text');
      // remove it
      await page.locator(`.cal-month-cell[data-iso="${d2}"] [data-sv-mark="day"]`).click();
      await page.click('.cal-ph-pop .cal-ph-del');
      await page.waitForFunction(d => { const c = document.querySelector('.cal-month-cell[data-iso="' + d + '"] [data-sv-mark="day"]'); return c && c.classList.contains('ghost'); }, d2);
      await settle(page);
      ok(state.writes.some(w => w.action === 'day_label_set' && w.date === d2 && w.label === ''), 'Remove sends an empty label');
      // failed save puts it back
      state.failNext = true;
      await page.locator(`.cal-month-cell[data-iso="${d2}"] .cal-month-cellhead`).click({ position: { x: 8, y: 8 } });
      await page.fill('.cal-ph-pop .cal-ph-input', 'Will fail');
      await page.click('.cal-ph-pop .cal-ph-save');
      await page.waitForFunction(d => { const c = document.querySelector('.cal-month-cell[data-iso="' + d + '"] [data-sv-mark="day"]'); return c && c.classList.contains('ghost'); }, d2, { timeout: 8000 });
      ok(true, 'a failed save puts the label back');
      await page.locator('.sv-toast button', { hasText: 'Try again' }).click();
      await page.waitForFunction(d => { const c = document.querySelector('.cal-month-cell[data-iso="' + d + '"] [data-sv-mark="day"]'); return c && c.textContent === 'Will fail'; }, d2, { timeout: 8000 });
      await settle(page);
      ok(state.marks.some(m => m.key === d2 && m.label === 'Will fail'), 'Try again saves the same words');
      await view(page, 'week');
      ok(await page.locator('.cal-week-card [data-sv-mark="badge"]').count() >= 1, 'Week shows the promo badge');
      ok(await page.locator('.cal-week-col [data-sv-mark="day"]').count() >= 1, 'Week shows day chips');
      // card height unchanged by the badge: it is an overlay
      ok(await page.evaluate(() => { const b = document.querySelector('.cal-week-card [data-sv-mark="badge"]'); return !!b && getComputedStyle(b).position === 'absolute'; }), 'the badge is an overlay, so no card is taller');
      // The wheel redraws the week when it comes to rest. The marks must be back before that redraw is painted.
      const redraw = await page.evaluate(() => new Promise(done => requestAnimationFrame(async () => {
        const tops = () => Object.fromEntries([...document.querySelectorAll('.cal-week-card')].map(c => [c.dataset.previewPost, c.offsetTop]));
        const promos = () => document.querySelectorAll('.cal-week-card [data-sv-mark="badge"]').length;
        const a = { tops: tops(), promos: promos() };
        calWeekShiftDays(1);
        await Promise.resolve(); await Promise.resolve();
        done([a, { tops: tops(), promos: promos() }]);
      })));
      ok(Object.keys(redraw[0].tops).length > 0, 'the week has cards to compare across the redraw');
      assert.deepEqual(redraw[1], redraw[0], 'sliding the week keeps every card at its height and every promo badge, with no frame in between'); checks++;
      const late = await page.evaluate(() => {
        const tops = () => [...document.querySelectorAll('.cal-week-card')].map(c => c.offsetTop);
        const labels = [...document.querySelectorAll('.cal-week-head [data-sv-mark="day"]')], drawn = tops();
        labels.forEach(l => l.remove());
        return { n: labels.length, drawn, without: tops() };
      });
      assert.deepEqual(late.without, late.drawn, 'a day label that arrives late moves no card'); checks++;
      ok(late.n >= 7, 'every day of the week had one, or its "+ Label"');
      ok(!errors.length, 'no page errors (staff): ' + errors.join('|'));
      await ctx.close();
    }
    // 3c. a phone
    {
      const { ctx, page, errors } = await newPage(browser, { origin, phone: true, flag: { enabled: true, all: true }, marks: [{ kind: 'day', key: iso(0), label: 'Shoot day' }, { kind: 'day', key: EMPTY.month, label: 'Live talk' }, { kind: 'day', key: EMPTY.week, label: 'Live talk' }] });
      for (const v of ['month', 'week']) {
        await view(page, v);
        const line = await page.evaluate(d => { const e = document.querySelector(`[data-iso="${d}"] .pocket-run-label`); return e && e.getClientRects().length ? e.textContent : ''; }, EMPTY[v]);
        ok(new RegExp('^\\w{3} ' + Number(EMPTY[v].slice(8)) + 'Live talk$').test(line), `phone, ${v}: a day with a label and no post is a line of its own (${line})`);
        const at = await page.evaluate(() => { const day = document.querySelector('.cal-month-cell.today, .cal-week-col.today'), box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.bottom].map(Math.round); };
          return { label: box(day.querySelector('[data-sv-mark="day"]')), post: box(day.querySelector('.cal-month-pill, .cal-week-card')), ghosts: document.querySelectorAll('.sv-pm-lab.ghost').length }; });
        ok(at.label[0] === at.post[0] && at.label[1] < at.post[1] && at.label[2] - at.post[1] <= 11, `phone, ${v}: the label stands above the day's cards, in line with them (${JSON.stringify(at)})`);
        ok(at.ghosts === 0, `phone, ${v}: no empty "+ Label"`);
      }
      ok(!errors.length, 'no page errors (phone): ' + errors.join('|'));
      await ctx.close();
    }
    // 5. client link
    for (const clientsOn of [false, true]) {
      const d1 = iso(1);
      const { ctx, page, state, errors } = await newPage(browser, { origin, client: true, flag: { enabled: true, all: true, clients: clientsOn }, marks: [{ kind: 'promo', key: 'c2', label: '' }, { kind: 'day', key: d1, label: 'Shoot day' }] });
      await page.waitForTimeout(1200);
      if (!clientsOn) {
        ok(await count(page, '[data-sv-mark]') === 0, 'client link, clients off: nothing drawn');
      } else {
        await page.waitForSelector('.cal-card[data-pid="c2"] [data-sv-mark="badge"]', { timeout: 8000 });
        ok(await count(page, '[data-sv-mark="promo-sw"]') === 0, 'client link: no promo switch');
        await view(page, 'month');
        ok(await page.locator('[data-sv-mark="day"]:not(.ghost)').first().textContent() === 'Shoot day', 'client link: Month shows the label');
        const d3 = iso(3);
        await page.locator(`.cal-month-cell[data-iso="${d3}"] .cal-month-cellhead`).click({ position: { x: 8, y: 8 } });
        await page.fill('.cal-ph-pop .cal-ph-input', 'Call');
        await page.click('.cal-ph-pop .cal-ph-save');
        await page.waitForFunction(() => true);
        await page.waitForTimeout(500);
        ok(state.writes.some(w => w.action === 'day_label_set' && w.date === d3 && w.label === 'Call'), 'client link: a client can add a day label');
        ok(!state.writes.some(w => w.action === 'promo_set'), 'client link never sends promo_set');
      }
      ok(!errors.length, 'no page errors (client): ' + errors.join('|'));
      await ctx.close();
    }
    console.log(`calendar-marks-browser: ${checks} checks passed`);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
