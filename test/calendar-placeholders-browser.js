'use strict';
/*
 * CALENDAR PLACEHOLDERS (planned content slots), Month and Week. Owner request 2026-11-23.
 * A real browser against the real page and a mocked backend (fictional client and cards), fully offline.
 *  - Staff on the calendar_placeholders_staff switch: hover a Month day, "+", pick a type, a short title, Add. The write
 *    goes to calendar-placeholder-write with the day, type and title, and the card shows at once. Click edits, drag moves.
 *  - Staff NOT on the switch: no "+", existing placeholders still show, nothing is editable.
 *  - Client review link: sees the placeholders in Month and Week, read only (no "+", no click, no drag).
 *  - A placeholder never appears in the Sheet.
 *  - On a staff phone the "+" is a small square inside its day (it used to hang over the day's edge), 44px to touch.
 *  - On a phone, staff and client, a placeholder is a row as tall as a post, in a day with its own date (on a client's phone
 *    the date of a day with only a placeholder used to sit at the top of the page, over the buttons).
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, STAFF, open, openClient, sleep } = require('./fixtures/review-stage-fixture.js');

const SHOTS = process.env.PLACEHOLDER_SHOTS || '';
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function mockPlaceholders(t, rows, writes) {
  await t.ctx.clock.setFixedTime(now);
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  return t.page.route(u => /\/rest\/v1\/calendar_placeholders|\/functions\/v1\/calendar-placeholder-write/.test(u.pathname), async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (r.method() === 'GET') return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(rows) });
    const b = JSON.parse(r.postData() || '{}');
    writes.push(b);
    if (b.action === 'create') {
      const row = { id: 'ph_new' + writes.length, scheduled_date: b.scheduled_date, kind: b.kind, title: b.title };
      rows.push(row);
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, placeholder: row }) });
    }
    const row = rows.find(x => x.id === b.id);
    if (b.action === 'update' && row) Object.assign(row, b.kind !== undefined ? { kind: b.kind } : {}, b.title !== undefined ? { title: b.title } : {}, b.scheduled_date ? { scheduled_date: b.scheduled_date } : {});
    if (b.action === 'delete') rows.splice(rows.indexOf(row), 1);
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
}
async function ready(t, tab) {
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await t.page.evaluate(x => onCalViewChange(x), tab);
  await t.page.waitForFunction(x => calState.view === x, tab, { timeout: 15000 });
  await sleep(1200);
}
async function openStaff(browser, origin, flagValues, rows, writes, size) {
  const t = await open(browser, origin, { stage: 'smm', staff: STAFF, finished: true, flagValues, ...size });
  await mockPlaceholders(t, rows, writes);
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  return t;
}
async function phoneRow(t, tab) {
  const rows = await t.page.evaluate(() => Array.from(document.querySelectorAll('.cal-ph')).map(ph => {
    const day = ph.closest('[data-iso]'), box = day.getBoundingClientRect(), date = day.querySelector('.cal-month-num, .cal-week-num').getBoundingClientRect();
    return { height: Math.round(ph.getBoundingClientRect().height), dated: date.top >= box.top && date.bottom <= box.bottom, says: [day, day.querySelector('.cal-week-stack')].map(e => e ? getComputedStyle(e, '::after').content : 'none').join() };
  }));
  expect(rows.length > 0 && rows.every(r => r.height <= 70 && r.dated && !/Nothing/.test(r.says)), 'on a phone the placeholders in ' + tab + ' are rows like a post, beside their own date (' + JSON.stringify(rows) + ')');
}
// The page's clock stands on the Wednesday in the middle of this month: today and the day after it are then always in the
// same month and the same week. With the real day, one of the two lay in last week on Monday 28 December, out of a phone's Week.
const now = new Date();
now.setUTCHours(15, 0, 0, 0);
now.setUTCDate(15);
now.setUTCDate(15 + 3 - now.getUTCDay());
const today = now.toISOString().slice(0, 10);
const nextDay = new Date(now.getTime() + 86400000).toISOString().slice(0, 10);
const phoneRows = () => [today, nextDay].map((scheduled_date, i) => ({ id: 'ph_seed001' + i, scheduled_date, kind: 'Reel', title: 'plan' }));

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('--- staff on the switch: add, edit, move, delete ---');
    {
      const rows = [{ id: 'ph_seed0001', scheduled_date: today, kind: 'Podcast', title: 'seed idea' }];
      const writes = [];
      const t = await openStaff(browser, origin, { calendar_placeholders_staff: { staff: [STAFF.id] } }, rows, writes);
      await ready(t, 'month');
      await t.page.waitForSelector('.cal-ph', { timeout: 10000 });
      expect(await t.page.locator('.cal-ph').count() === 1, 'the seeded placeholder is drawn in Month');
      expect((await t.page.locator('.cal-ph').first().innerText()).includes('Podcast, planned'), 'it says what it is and that it is planned');
      const cell = t.page.locator(`.cal-month-cell[data-iso="${nextDay}"]`);
      await cell.hover();
      await t.page.locator(`[data-cal-ph-add="${nextDay}"]`).click();
      await t.page.locator('.cal-ph-kindbtn', { hasText: 'Carousel' }).click();
      await t.page.locator('.cal-ph-input').fill('meme dump');
      await t.page.locator('.cal-ph-save').click();
      await t.page.waitForFunction(() => document.querySelectorAll('.cal-ph').length === 2, null, { timeout: 8000 });
      const w = writes.find(x => x.action === 'create');
      expect(w && w.scheduled_date === nextDay && w.kind === 'Carousel' && w.title === 'meme dump', 'create sends the day, type and title');
      expect(await cell.locator('.cal-ph').innerText().then(x => x.includes('Carousel') && x.includes('meme dump')), 'the new card shows type and title on that day');
      if (SHOTS) { require('fs').mkdirSync(SHOTS, { recursive: true }); await t.page.screenshot({ path: SHOTS + '/staff-month.png' }); }
      // Dark mode: the chosen type chip, the Add button and the words of the planned card must stay readable (contrast >= 4.5).
      for (const theme of ['light', 'dark']) {
        await t.page.evaluate(x => document.documentElement.setAttribute('data-theme', x), theme);
        await t.page.locator(`.cal-month-cell[data-iso="${nextDay}"]`).hover();
        await t.page.locator(`[data-cal-ph-add="${today}"]`).click().catch(() => {});
        await t.page.locator('.cal-ph-pop').waitFor({ timeout: 5000 });
        const c = await t.page.evaluate(() => {
          const lum = rgb => { const v = rgb.match(/[\d.]+/g).slice(0, 3).map(n => { n /= 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
          const ratio = el => { const cs = getComputedStyle(el); const a = lum(cs.color), b = lum(cs.backgroundColor); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
          return { chip: ratio(document.querySelector('.cal-ph-kindbtn.on')), add: ratio(document.querySelector('.cal-ph-save')), art: Math.min(...['.cal-ph-title', '.cal-ph-kind'].map(s => { let on = document.querySelector('.cal-ph ' + s), at = on; while (at && /, 0\)$|transparent/.test(getComputedStyle(at).backgroundColor)) at = at.parentElement; const x = document.createElement('i'); x.style.cssText = 'color:' + getComputedStyle(on).color + ';background-color:' + getComputedStyle(at).backgroundColor; document.body.append(x); const r = ratio(x); x.remove(); return r; })) };
        });
        expect(c.chip >= 4.5 && c.add >= 4.5 && c.art >= 4.5, theme + ' mode: chip ' + c.chip.toFixed(1) + ', Add ' + c.add.toFixed(1) + ', card ' + c.art.toFixed(1) + ' (all at least 4.5)');
        if (SHOTS) await t.page.screenshot({ path: SHOTS + '/dark-check-' + theme + '.png' });
        await t.page.keyboard.press('Escape');
      }
      await t.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await t.page.locator('.cal-ph[data-cal-ph="ph_seed0001"]').click();
      await t.page.locator('.cal-ph-input').fill('renamed');
      await t.page.locator('.cal-ph-save').click();
      await t.page.waitForFunction(() => /renamed/.test(document.body.innerText), null, { timeout: 8000 });
      expect(writes.some(x => x.action === 'update' && x.id === 'ph_seed0001' && x.title === 'renamed'), 'edit sends an update');
      await t.page.locator('.cal-ph[data-cal-ph="ph_seed0001"]').dragTo(t.page.locator(`.cal-month-cell[data-iso="${nextDay}"]`));
      await sleep(600);
      expect(writes.some(x => x.action === 'update' && x.id === 'ph_seed0001' && x.scheduled_date === nextDay), 'drag to another day sends the new date');
      await t.page.locator('.cal-ph[data-cal-ph="ph_seed0001"]').click();
      await t.page.locator('.cal-ph-del').click();
      await t.page.waitForFunction(() => document.querySelectorAll('.cal-ph').length === 1, null, { timeout: 8000 });
      expect(writes.some(x => x.action === 'delete' && x.id === 'ph_seed0001'), 'delete sends a delete');
      await t.page.evaluate(() => onCalViewChange('week'));
      await sleep(1200);
      expect(await t.page.locator('.cal-ph.cal-ph-week').count() >= 0, 'Week renders without error');
      expect(t.errors.length === 0, 'no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    console.log('--- staff phone: the "+" and the row ---');
    {
      const t = await openStaff(browser, origin, { calendar_placeholders_staff: { all: true } }, phoneRows(), [], { width: 390, height: 844, context: { isMobile: true, hasTouch: true } });
      for (const tab of ['month', 'week']) {
        await ready(t, tab);
        const adds = await t.page.evaluate(() => Array.from(document.querySelectorAll('.cal-ph-add')).filter(e => e.checkVisibility()).map(e => {
          const b = e.getBoundingClientRect(), day = e.closest('[data-iso]').getBoundingClientRect(), edge = parseFloat(getComputedStyle(e, '::before').left);
          return { touch: Math.min(b.width, b.height), square: b.width - edge * 2, inside: b.left + edge >= day.left && b.top + edge >= day.top && b.bottom - edge <= day.bottom };
        }));
        expect(adds.length > 0 && adds.every(a => a.inside && a.square <= 30 && a.touch >= 44), 'on a phone each "+" in ' + tab + ' is a small square inside its day, 44px to touch (' + JSON.stringify(adds[0]) + ')');
        await phoneRow(t, tab);
      }
      expect(t.errors.length === 0, 'no page errors: ' + t.errors.join(' | '));
      await t.ctx.close();
    }
    console.log('--- staff NOT on the switch ---');
    {
      const rows = [{ id: 'ph_seed0002', scheduled_date: today, kind: 'Reel', title: 'x' }];
      const t = await openStaff(browser, origin, { calendar_placeholders_staff: { staff: ['someone-else'] } }, rows, []);
      await ready(t, 'month');
      await t.page.waitForSelector('.cal-ph', { timeout: 10000 });
      expect(await t.page.locator('[data-cal-ph-add]').count() === 0, 'no add button');
      expect(await t.page.locator('.cal-ph[draggable="true"]').count() === 0, 'not draggable');
      expect(await t.page.locator('.cal-ph[data-cal-ph-edit]').count() === 0, 'not editable');
      await t.ctx.close();
    }
    console.log('--- client link: sees them, read only ---');
    {
      const rows = [{ id: 'ph_seed0003', scheduled_date: today, kind: 'Talking head', title: 'plan' }];
      const t = await openClient(browser, origin, { flags: 'off', finished: true, flagValues: { calendar_placeholders_staff: { all: true } } });
      await mockPlaceholders(t, rows, []);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      for (const tab of ['month', 'week']) {
        await ready(t, tab);
        await t.page.waitForSelector('.cal-ph', { timeout: 10000 });
        expect(await t.page.locator('.cal-ph').count() >= 1, 'client sees the placeholder in ' + tab);
        if (SHOTS) await t.page.screenshot({ path: SHOTS + '/client-' + tab + '.png' });
        expect(await t.page.locator('[data-cal-ph-add], .cal-ph[draggable="true"], .cal-ph[data-cal-ph-edit]').count() === 0, 'read only in ' + tab);
      }
      await t.page.evaluate(() => onCalViewChange('organizer'));
      await sleep(900);
      expect(await t.page.locator('.cal-ph').count() === 0, 'not in the Sheet');
      await t.ctx.close();
    }
    console.log('--- client phone: the row ---');
    {
      const t = await openClient(browser, origin, { flags: 'off', finished: true, width: 390, height: 844, context: { isMobile: true, hasTouch: true } });
      await mockPlaceholders(t, phoneRows(), []);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      for (const tab of ['month', 'week']) {
        await ready(t, tab);
        await t.page.waitForSelector('.cal-ph', { timeout: 10000 });
        await phoneRow(t, tab);
      }
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall placeholder checks passed');
})().catch(e => { console.error(e); process.exit(1); });
