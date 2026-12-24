'use strict';
/*
 * POLISH AUDIT 18 NOV 2026, THE STAFF CALENDAR (docs/qa/polish-2026-11-18/REPORT.md, findings 9 to 12).
 *
 *  - The toolbar keeps its order after a trip to another view: Organize, Notify client, Status. It used to come back
 *    as Notify client, Status, Organize, moving the Notify client button 130px.
 *  - Month opens with today's week on screen, also with a full strip of unscheduled cards above the grid.
 *  - Unscheduled is one row that scrolls sideways and folds, and stays open or folded as it was left. The weekday
 *    names stay under the header. A month with no post says so. The Week wheel rests on whole days, scrolls the page
 *    while a day has posts lower down, never both at once, and the dates above keep up with it (22 Dec 2026).
 *  - The view that was open (Week, Month) is the view that opens after a reload of /calendar/<client>.
 *  - A post opened from Month or Week (the preview; since 22 Dec 2026 a window with the Sheet's own card) shows the
 *    whole thumbnail, short links instead of raw addresses and no dashes for empty fields. Its button says "Open in Sheet".
 *
 * Real browser, fully offline, the shared mocked backend (one fictional client).
 * Run: node test/polish-calendar-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, STAFF, open, openClient, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const THUMB = 'https://drive.example.test/file/d/fixture-thumbnail/view';
const VIDEO = 'https://video.example.test/fixture-video';
function fixtureCards() {
  const base = (id, i, extra) => Object.assign({
    id, client: SLUG, name: 'Fixture card ' + i, status: 'In Progress', order_index: i, updated_at: '2026-11-10T12:00:00.000Z', scheduled_date: '',
    video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', caption: '', cta: '', thumbnail_url: '', asset_url: '',
    video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [],
  }, extra || {});
  // Twelve cards with no date, as on the audited calendar: more than fit side by side above Month.
  const cards = Array.from({ length: 12 }, (_, i) => base('pu' + i, i + 1));
  cards[0] = base('pu0', 1, { name: 'Links only', thumbnail_url: THUMB, asset_url: VIDEO });
  cards[1] = base('pu1', 2, { name: 'Everything filled', thumbnail_url: THUMB, asset_url: VIDEO, caption: 'A fixture caption.', cta: 'Follow for more.' });
  for (const days of [0, 7]) {
    const when = new Date();
    when.setDate(when.getDate() + days);
    const iso = new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    cards.push(base('day' + days, 13 + days, { scheduled_date: iso }));
  }
  return cards;
}

async function enter(t, origin, address) {
  await t.page.goto(origin + address, { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
}
const settled = (t, view) => t.page.waitForFunction(v => typeof calState === 'object' && !calState.loading && (!v || calState.view === v)
  && !!document.querySelector(calState.view === 'organizer' ? '.cal-card' : calState.view === 'month' ? '.cal-month-cell.today' : '.cal-week-wrap, .cal-month-cell'), view || '', { timeout: 30000 });
const toolbar = t => t.page.evaluate(() => ['calOrganizeBtn', 'calNotifyClientBtn', 'calCardStatusBtn'].map(id => document.getElementById(id))
  .filter(el => el && el.getClientRects().length).map(el => ({ id: el.id, x: Math.round(el.getBoundingClientRect().left) })).sort((a, b) => a.x - b.x));
const names = list => list.map(b => b.id.replace(/^cal|Btn$/g, '')).join(', ');
const toolbarEnd = t => t.page.evaluate(() => Math.round(Math.max(...Array.from(document.querySelectorAll('.cal-toolbar :is(button, .cal-zoom)'))
  .filter(el => el.checkVisibility({ visibilityProperty: true })).map(el => el.getBoundingClientRect().right))));

async function content(page, choice) {
  await page.locator('#calOrganizeBtn').click();
  await page.locator('#calOrganizeMenu').getByRole('menuitemradio', { name: choice, exact: true }).click();
  await page.keyboard.press('Escape');
}

async function jumpAndFilter(page, label, id) {
  const card = page.locator('#calStrip .cal-card[data-pid="' + id + '"]');
  await page.locator('.cal-view-btn[data-cal-view="month"]:visible, #rsTabs [data-tab="month"]:visible').click();
  const tray = page.locator('.cal-unscheduled-top [data-preview-post="' + id + '"]');
  await tray.locator('.cal-month-pill-name').click();
  await page.locator(label === 'client' ? '#svReviewStage #oneBar' : '#calPreview').getByRole('button', { name: 'Open in Sheet' }).click();
  await card.waitFor({ state: 'visible' });
  expect(await page.evaluate(() => calState.statusFilter === 'scheduled'),
    label + ' jump reveals the undated card without clearing the saved Scheduled filter');
  await content(page, 'Has a date');
  expect(!await card.count(), label + ' explicitly choosing Scheduled again removes the exception');
  await content(page, 'No date yet');
  expect(await card.count() === 1, label + ' Unscheduled shows that card again');
  await content(page, 'With or without a date');
}

async function previewKeys(page, source, label) {
  await source.locator('.cal-month-pill-name').click();
  const box = page.locator('#calPreviewOverlay.open #calPreview');
  await box.waitFor({ state: 'visible' });
  expect(await box.evaluate(el => el.getAttribute('role') === 'dialog' && el.querySelector('.cal-preview-close') === document.activeElement),
    label + ' preview takes focus');
  // Which control of the window has focus, of the ones on screen that Tab can reach: 0 is the first, -1 the last.
  const at = () => box.evaluate(el => {
    const all = [...el.querySelectorAll('button, a[href], input, textarea, [tabindex="0"]')].filter(n => !n.disabled && n.tabIndex === 0 && n.getClientRects().length);
    const i = all.indexOf(document.activeElement);
    return i === all.length - 1 ? -1 : i < 0 ? 'outside' : i;
  });
  await page.keyboard.press('Tab');
  expect(await box.evaluate(el => el.querySelector('.cal-preview-card').contains(document.activeElement)),
    label + ' Tab goes from Close into the card');
  await box.locator('.cal-preview-bar button:enabled').first().focus();
  await page.keyboard.press('Shift+Tab');
  expect(await at() === -1, label + ' Shift+Tab wraps to the last control');
  await page.keyboard.press('Tab');
  expect(await at() === 0, label + ' Tab wraps to the first');
  await page.keyboard.press('Escape');
  expect(!await box.count() && await source.evaluate(el => el.contains(document.activeElement)),
    label + ' Escape returns to the same post');
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    const state = { cards: fixtureCards(), upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: [] };
    const t = await open(browser, origin, { stage: 'smm', staff: STAFF, state, width: 1440, height: 900 });
    await enter(t, origin, '/index.html?v=calendar');
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
    await settled(t);
    if (await t.page.evaluate(() => calState.view) !== 'organizer') { await t.page.evaluate(() => onCalViewChange('organizer')); await settled(t, 'organizer'); }
    await sleep(400);

    console.log('--- toolbar order ---');
    const fresh = await toolbar(t);
    expect(names(fresh) === 'Organize, NotifyClient' && fresh[1].x > (await toolbarEnd(t)) - 200, 'on the Sheet Organize comes first, Notify client closes the row, and Status is inside Organize (' + names(fresh) + ')');
    const end = await toolbarEnd(t);
    for (const away of ['month', 'week']) {
      await t.page.locator('.cal-view-btn[data-cal-view="' + away + '"]').click();
      await settled(t, away);
      expect(await toolbarEnd(t) === end, 'on ' + away + ' the buttons end where the card size control does on the Sheet, with no hole (' + await toolbarEnd(t) + ' and ' + end + ')');
      await t.page.locator('.cal-view-btn[data-cal-view="organizer"]').click();
      await settled(t, 'organizer');
      await sleep(200);
      const back = await toolbar(t);
      expect(names(back) === names(fresh), 'back from ' + away + ' the order is the same (' + names(back) + ')');
      const moved = Math.abs((back.find(b => b.id === 'calNotifyClientBtn') || {}).x - (fresh.find(b => b.id === 'calNotifyClientBtn') || {}).x);
      expect(moved <= 1, 'and the Notify client button has not moved (' + moved + 'px)');
    }

    console.log('--- Month opens on today ---');
    await t.page.evaluate(() => window.scrollTo(0, 0));
    await t.page.locator('.cal-view-btn[data-cal-view="month"]').click();
    await settled(t, 'month');
    await sleep(500);
    const line = t.page.locator('#calBody .cal-tray-btn');
    expect(await line.getAttribute('aria-expanded') === 'false' && !await t.page.locator('.cal-unscheduled-list').isVisible(), 'Unscheduled is folded until somebody opens it');
    await line.click();   // and with it open, as this browser then remembers, today still comes first
    for (const view of ['organizer', 'month']) { await t.page.locator('.cal-view-btn[data-cal-view="' + view + '"]').click(); await settled(t, view); }
    await sleep(500);
    const month = await t.page.evaluate(() => {
      const cell = document.querySelector('#calBody .cal-month-cell.today').getBoundingClientRect();
      const strip = document.querySelector('.cal-unscheduled-top');
      const list = document.querySelector('.cal-unscheduled-list'), pills = Array.from(document.querySelectorAll('.cal-unscheduled-list .cal-month-pill'));
      return { top: Math.round(cell.top), bottom: Math.round(cell.bottom), vh: window.innerHeight, strip: strip ? Math.round(strip.getBoundingClientRect().height) : 0, pills: pills.length,
        oneRow: new Set(pills.map(p => p.offsetTop)).size === 1 && list.scrollWidth > list.clientWidth };
    });
    expect(month.pills === 12 && month.strip > 150, 'the unscheduled strip is there with its 12 cards (' + month.strip + 'px tall)');
    expect(month.oneRow, 'they are one row that scrolls sideways');
    expect(month.top >= 0 && month.bottom <= month.vh, 'today is on screen when Month opens (today ' + month.top + ' to ' + month.bottom + ' of ' + month.vh + ')');

    const controlsReachable = () => t.page.evaluate(() => {
      const here = selector => {
        const el = document.querySelector(selector);
        const rect = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      };
      return here('#calView [data-cal-view="organizer"]') && here('#calBody .cal-today-btn') && here('#calBody .cal-nav-btn');
    });
    expect(await controlsReachable(), 'opening on today leaves the Sheet and date buttons in reach');
    await t.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await controlsReachable(), 'the same controls stay in reach at the end of Month');
    expect(await t.page.evaluate(() => {
      const day = document.querySelector('.cal-month-head').getBoundingClientRect();
      return document.elementFromPoint(day.x + 12, day.y + day.height / 2)?.matches('.cal-month-head')
        && Math.abs(day.top - document.querySelector('.cal-month-header').getBoundingClientRect().bottom) <= 1;
    }), 'and the weekday names stay right under them');
    const periodKeys = async view => {
      const label = t.page.locator('#calBody .cal-month-label');
      const start = await label.innerText();
      await t.page.getByRole('button', { name: 'Next ' + view, exact: true }).focus();
      await t.page.keyboard.press('Enter');
      const next = await label.innerText();
      await t.page.keyboard.press('Enter');
      const later = await label.innerText();
      expect(next !== start && later !== next && later !== start, 'two Enter presses move forward twice in ' + view);
      await t.page.getByRole('button', { name: 'Previous ' + view, exact: true }).focus();
      await t.page.keyboard.press('Space');
      const back = await label.innerText();
      await t.page.keyboard.press('Space');
      expect(back === next && await label.innerText() === start, 'two Space presses return to the starting ' + view);
      await t.page.getByRole('button', { name: 'Next ' + view, exact: true }).click();
      await t.page.locator('.cal-today-btn').click();
      expect(await label.innerText() === start, 'Today returns to the current ' + view);
    };
    await periodKeys('month');
    await t.page.waitForFunction(() => {
      const box = document.querySelector('.cal-month-cell.today')?.getBoundingClientRect();
      return box && box.top >= 0 && box.bottom <= window.innerHeight;
    }, null, { timeout: 3000 });
    expect(await t.page.evaluate(() => document.activeElement.matches('.cal-today-btn')),
      'Today reveals the date even below a long strip and retains focus');
    await t.page.getByRole('button', { name: 'Next month', exact: true }).click({ clickCount: 2 });
    expect(/^[A-Z][a-z]+ \d{4} Nothing scheduled this month$/.test(await t.page.locator('.cal-month-label').innerText()), 'a month with no post says so beside its name');
    await t.page.locator('.cal-today-btn').click();
    expect(!await t.page.locator('.cal-month-none').count(), 'and one with a post does not');

    console.log('--- Unscheduled folds and stays as it was left ---');
    const fold = t.page.locator('#calBody .cal-tray-btn'), cards = t.page.locator('.cal-unscheduled-list .cal-month-pill');
    const isOpen = async () => [await fold.getAttribute('aria-expanded') === 'true', await cards.first().isVisible()].join();
    expect(await isOpen() === 'true,true', 'it is still open, as it was left');
    expect(await t.page.getByRole('button', { name: '12 without a date', exact: true }).count() === 1, 'the button beside the month says how many posts have no date');
    await fold.press('Enter');
    expect(await isOpen() === 'false,false' && await fold.evaluate(el => el === document.activeElement), 'Enter on its line folds it and keeps the focus there');
    await t.page.getByRole('button', { name: 'Next month', exact: true }).click();
    await t.page.getByRole('button', { name: 'Previous month', exact: true }).click();
    expect(await isOpen() === 'false,false', 'it stays folded through a change of month');
    // Templates asks for the onboarding lists; their answer lands after the Calendar is back (OPEN_REPAIRS 872).
    let lateLists = 0, freeLists;
    const listsFree = new Promise(done => { freeLists = done; });
    const lists = u => /\/(ai-|legacy-)?onboarding-list$/.test(u.pathname);
    await t.page.route(lists, async r => {
      await listsFree; lateLists += 1;
      await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ submissions: [{ slug: 'fixture-late' }] }) });
    });
    await t.page.evaluate(() => navTo('templates'));
    await t.page.getByRole('button', { name: 'Back to calendar' }).waitFor();
    await t.page.evaluate(() => navTo('calendar'));
    await settled(t, 'month');
    freeLists();
    await t.page.waitForTimeout(400);
    expect(lateLists > 0 && await t.page.locator('#calView').count() === 1 && await t.page.locator('.tpl-view').count() === 0, 'a list Templates asked for never draws Templates over the Calendar');
    await t.page.unroute(lists);
    expect(await isOpen() === 'false,false' && await t.page.evaluate(() => localStorage.getItem('syncview_cal_tray')) === 'closed', 'and after leaving the Calendar, and this browser remembers it');
    await fold.click();
    expect(await isOpen() === 'true,true', 'a click opens it again');

    console.log('--- Week wheel, focus and a quick return to Sheet ---');
    await t.page.locator('[data-cal-view="week"]').click();
    await settled(t, 'week');
    expect(await t.page.evaluate(() => window.scrollY === 0), 'switching from a scrolled Month starts Week at the top');
    await t.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await controlsReachable(), 'the same controls stay in reach at the end of Week');
    await periodKeys('week');
    await t.page.locator('.cal-week-col.today .cal-week-card').focus();
    await t.page.keyboard.press('Tab');
    expect(await t.page.evaluate(() => {
      const col = document.activeElement.closest('.cal-week-col');
      if (!col) return true;
      const box = col.getBoundingClientRect(), frame = col.closest('.cal-week-viewport').getBoundingClientRect();
      return box.left < frame.right && box.right > frame.left;
    }), 'Tab stays out of the hidden buffer beyond the end of the week');
    const home = await t.page.evaluate(() => calState.weekCursor);
    const zoom = await t.page.evaluate(() => ['ctrlKey', 'metaKey'].every(key =>
      document.querySelector('.cal-week-grid').dispatchEvent(new WheelEvent('wheel', { deltaY: 520, [key]: true, bubbles: true, cancelable: true }))));
    expect(zoom, 'the Week wheel leaves browser zoom alone');
    const flick = await t.page.evaluate(() => {
      const grid = document.querySelector('.cal-week-grid');
      const step = (grid.parentElement.clientWidth + 8) / 7;
      for (let i = 0; i < 4; i++) {
        const target = i === 1 ? grid.parentElement : grid; // including the space between two moving columns
        target.dispatchEvent(new WheelEvent('wheel', { deltaY: step * 2 / .7, bubbles: true, cancelable: true }));
      }
      return step;
    });
    await t.page.waitForFunction(({ home, step }) => {
      const days = (Date.parse(calState.weekCursor) - Date.parse(home)) / 86400000;
      const grid = document.querySelector('.cal-week-grid');
      const shift = -new DOMMatrix(getComputedStyle(grid).transform).e;
      return Math.abs((days - 7) * step + shift - 8 * step) < 1;
    }, { home, step: flick }, { timeout: 5000 });
    expect(await t.page.evaluate(day => calState.weekCursor !== day, home),
      'the last part of a quick wheel gesture reaches the next set of days');
    // A real wheel over the days. Each gesture ends after the page has been quiet for a moment.
    const strip = async () => { await sleep(700); return t.page.evaluate(home => {
      const grid = document.querySelector('.cal-week-grid'), step = (grid.parentElement.clientWidth + 8) / 7;
      return { days: Math.round((Date.parse(calState.weekCursor) - Date.parse(home)) / 86400000), rest: Math.abs(-new DOMMatrix(getComputedStyle(grid).transform).e / step - 7), y: Math.round(window.scrollY), end: document.scrollingElement.scrollHeight - innerHeight };
    }, home); };
    await t.page.locator('.cal-today-btn').click();
    await t.page.evaluate(() => window.scrollTo(0, 0));
    const box = await t.page.locator('.cal-week-viewport').boundingBox();
    const overDays = () => t.page.mouse.move(box.x + box.width / 2, box.y + 120);
    await overDays();
    await t.page.mouse.wheel(0, flick * 1.4 / .7);
    const whole = await strip();
    expect(whole.days === 2 && whole.rest < .01, 'the wheel goes on to a whole day, the way it was going (' + whole.days + ' days, ' + whole.rest + ' off)');
    await t.page.locator('.cal-today-btn').click();
    // Six more posts today, so the day ends below the window.
    await t.page.evaluate(() => {
      const post = calState.posts.find(p => p.id === 'day0');
      for (let i = 0; i < 6; i++) calState.posts.push({ ...post, id: 'tall' + i });
      _calRenderBody();
    });
    await overDays();
    await t.page.mouse.wheel(0, 5000);
    const down = await strip();
    expect(down.days === 0 && down.y > 200 && down.y >= down.end - 1, 'with posts below the window the wheel scrolls the page, not the days (' + down.y + ' of ' + down.end + ')');
    // Every later notch of a real mouse wheel is part of the same scroll of the page, and cannot be stopped.
    await t.page.evaluate(() => document.querySelector('.cal-week-grid').dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: false })));
    expect((await strip()).days === 0, 'and the rest of that scroll does not move the days either');
    await t.page.mouse.wheel(0, flick / .7);
    const after = await strip();
    expect(after.days === 1 && after.y === down.y, 'at the end of the page it moves the days again (' + after.days + ')');
    await t.page.mouse.wheel(0, -5000);
    const up = await strip();
    expect(up.days === 1 && up.y === 0, 'and up brings the page back first (' + up.y + ')');
    await t.page.mouse.wheel(flick / .7, 0);
    expect((await strip()).days === 2, 'a sideways wheel always moves the days');
    await t.page.evaluate(() => { calState.posts = calState.posts.filter(p => !/^tall/.test(p.id)); });
    await t.page.locator('.cal-today-btn').click();
    // A steady wheel never lets the days rest, and they are only drawn again at rest. A refresh that lands half way waits for that.
    const steady = await t.page.evaluate(async step => {
      const now = () => {
        const left = document.querySelector('.cal-week-viewport').getBoundingClientRect().left, off = c => Math.abs(c.getBoundingClientRect().left - left);
        const day = [...document.querySelectorAll('.cal-week-col')].reduce((a, b) => off(b) < off(a) ? b : a).dataset.iso;
        return [day, calState.weekCursor, parseInt(document.querySelector('.cal-month-label').textContent, 10) === +day.slice(8)];
      };
      const seen = [];
      for (let i = 0; i < 4; i++) {
        document.querySelector('.cal-week-grid').dispatchEvent(new WheelEvent('wheel', { deltaX: step / .7, bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 150));
        seen.push(now());
      }
      const place = () => getComputedStyle(document.querySelector('.cal-week-grid')).transform, before = place();
      calState.posts.find(p => p.id === 'day0').name = 'Renamed meanwhile';
      _calRenderBody({ preserveScroll: true });
      return { seen, kept: place() === before };
    }, flick);
    const days = steady.seen.map(([day, cursor, dates]) => day === cursor && dates ? (Date.parse(day) - Date.parse(home)) / 86400000 : day + ' under ' + cursor);
    expect(days[3] > 0 && days.every((d, i) => !i || d >= days[i - 1]), 'the dates above keep up with a steady wheel (' + days.join(', ') + ')');
    const rested = await strip();
    expect(steady.kept && rested.days === 4 && rested.rest < .01 && /Renamed meanwhile/.test(await t.page.locator('.cal-week-grid [data-preview-post="day0"]').innerText()),
      'a refresh meanwhile neither moves nor stops them, and shows once they rest (' + rested.days + ')');
    await t.page.locator('.cal-today-btn').click();
    await t.page.evaluate(() => {
      document.querySelector('.cal-week-grid').dispatchEvent(new WheelEvent('wheel', { deltaY: 550, bubbles: true, cancelable: true }));
      document.querySelector('[data-cal-view="organizer"]').click();
      document.querySelector('.cal-card .cal-fld-name').focus();
    });
    await sleep(850);
    expect(await t.page.evaluate(day => calState.weekCursor === day && document.activeElement.matches('.cal-card .cal-fld-name'), home),
      'leaving Week during a scroll keeps the new Sheet field focused and stops the old wheel');
    await t.page.locator('[data-cal-view="month"]').click();
    await settled(t, 'month');

    console.log('--- the preview ---');
    await t.page.evaluate(() => window.scrollTo(0, 0));
    await previewKeys(t.page, t.page.locator('.cal-unscheduled-list .cal-month-pill').first(), 'staff');
    const wideTitle = await t.page.evaluate(() => {
      const post = calState.posts.find(p => p.id === 'pu1');
      const name = post.name, caption = post.caption;
      post.name = 'W'.repeat(180);
      post.caption = 'A long caption. '.repeat(300);
      openCalPreview(post.id);
      const box = document.querySelector('#calPreview');
      const content = box.querySelector('.cal-card-body');
      const close = box.querySelector('.cal-preview-close');
      const within = content.scrollWidth <= content.clientWidth && close.getBoundingClientRect().right <= box.getBoundingClientRect().right;
      const bar = close.getBoundingClientRect().top;
      box.querySelector('.cal-cap-toggle').click();
      content.scrollTop = 500;
      const kept = content.scrollTop > 0 && close.getBoundingClientRect().top === bar;
      closeCalPreview();
      Object.assign(post, { name, caption });
      return { within, kept };
    });
    expect(wideTitle.within && wideTitle.kept, 'a long word stays inside, the fields scroll and the actions stay put');
    const preview = async id => {
      await t.page.evaluate(card => openCalPreview(card), id);
      await t.page.waitForSelector('#calPreviewOverlay.open');
      const out = await t.page.evaluate(() => {
        const box = document.getElementById('calPreview');
        // The fixture's image address loads nothing offline (the page then hides the picture), so the rule is read from a picture in the same place.
        const probe = document.createElement('img'); box.querySelector('.cal-card-thumb').appendChild(probe);
        const fit = getComputedStyle(probe).objectFit;
        probe.remove();
        const open = window.open, opened = [];
        window.open = address => { opened.push(address); return null; };
        const links = [...box.querySelectorAll('.cal-link-field.has-link .cal-link-pill-open')];
        links.forEach(b => b.click());
        window.open = open;
        return { fit, opened, text: box.innerText, links: links.map(b => b.textContent.trim()), tips: links.map(b => b.getAttribute('data-tip')).join(),
          caption: box.querySelector('.cal-fld-cap').value, cta: box.querySelector('.cal-fld-cta').value,
          buttons: [...box.querySelectorAll('.cal-preview-bar button')].map(b => b.getAttribute('aria-label')) };
      });
      await t.page.evaluate(() => closeCalPreview());
      return out;
    };
    const links = await preview('pu0');
    expect(links.fit === 'contain', 'the thumbnail is shown whole, not cut to a strip (object-fit ' + links.fit + ')');
    expect(links.links.join(', ') === 'Thumbnail, Video', 'links read "Thumbnail" and "Video", as on the Sheet (' + links.links.join(', ') + ')');
    expect(links.opened.join() === [THUMB, VIDEO].join(), 'and each opens its own address (' + links.opened.join(', ') + ')');
    expect(!/https?:\/\//.test(links.text + links.tips) && !/—/.test(links.text), 'no raw address and no dash is on screen');
    expect(links.buttons.includes('Open in Sheet') && !links.buttons.some(b => /Organizer/.test(b)), 'the button says Open in Sheet (' + links.buttons.join(', ') + ')');
    const full = await preview('pu1');
    expect(full.caption === 'A fixture caption.' && full.cta === 'Follow for more.' && full.links.length === 2, 'filled fields are all shown');
    const none = await preview('pu5');
    expect(!none.links.length && !/—/.test(none.text) && none.buttons.includes('Open in Sheet'), 'a card with nothing filled opens too, without links or dashes');

    console.log('--- the view is kept when the address is opened again ---');
    // A reload of /calendar/<client> reaches the calendar through the address handler, which asks for that client
    // by name. That request used to force the Sheet. The handler is run here as the browser runs it (popstate at
    // the same address), once the page knows the client, from another tab so the calendar mounts afresh.
    await t.page.evaluate(name => { try { wlMergeClientsFromSheet([name]); } catch (e) {} }, CLIENT);
    for (const view of ['week', 'month']) {
      await t.page.locator('.cal-view-btn[data-cal-view="' + view + '"]').click();
      await settled(t, view);
      const path = await t.page.evaluate(() => location.pathname);
      expect(path === '/calendar/' + SLUG, 'the address names the client and no view (' + path + ')');
      await t.page.evaluate(() => navTo('templates'));
      await sleep(300);
      await t.page.evaluate(address => { history.pushState(null, '', address); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
      await t.page.waitForFunction(() => currentNav === 'calendar', null, { timeout: 15000 });
      await settled(t);
      await sleep(500);
      const after = await t.page.evaluate(() => ({ view: calState.view, client: calState.client, active: (document.querySelector('.cal-view-btn.active') || { dataset: {} }).dataset.calView }));
      expect(after.client === CLIENT && after.view === view && after.active === view, 'opening that address again on ' + view + ' shows ' + view + ' (' + after.view + ')');
      if (view === 'month') expect(await t.page.evaluate(() => { const r = document.querySelector('.cal-month-cell.today').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'and opens on today again');
    }
    // A link to one CARD opens it in the window over Month (test/card-links-browser.js); "Open in Sheet" goes on from there.
    await t.page.evaluate(() => navTo('templates'));
    await sleep(300);
    await t.page.evaluate(address => { history.pushState(null, '', address); window.dispatchEvent(new PopStateEvent('popstate')); }, '/calendar/' + SLUG + '/pu1');
    await t.page.waitForFunction(() => currentNav === 'calendar', null, { timeout: 15000 });
    await settled(t);
    await sleep(500);
    expect(await t.page.evaluate(() => calState.view === 'month' && calState.previewId === 'pu1'), 'a link to one card opens it in the window over Month');
    await t.page.locator('#calPreview').getByRole('button', { name: 'Open in Sheet' }).click();
    await t.page.locator('#calStrip .cal-card[data-pid="pu1"]').waitFor({ state: 'visible' });
    await t.page.locator('#calOrganizeBtn').press('Enter');
    await t.page.locator('#calOrganizeMenu').getByRole('menuitemradio', { name: 'Has a date', exact: true }).press('Enter');
    await t.page.keyboard.press('Escape');
    expect(await t.page.locator('#calStrip .cal-card').count() === 2, 'a later filter ends the exception from the card link');
    expect(await t.page.evaluate(() => location.pathname) === '/calendar/' + SLUG, 'a keyboard filter change removes the old card from the address');
    await jumpAndFilter(t.page, 'staff', 'pu1');
    await t.page.evaluate(() => _calReviewOpenInSheet('pu1'));
    await t.page.locator('#calOrganizeBtn').click();
    await t.page.locator('#calCardStatusBtn').click();
    await t.page.locator('#calCardStatusMenu [data-status="Approved"]').click();
    expect(!await t.page.locator('#calStrip .cal-card').count(), 'the selected status also applies to a post opened from Review');
    await t.page.locator('#calCardStatusMenu .cal-sf-menu-clear').click();
    await t.page.keyboard.press('Escape');
    expect(t.errors.length === 0, 'no page errors (' + t.errors.slice(0, 2).join(' | ') + ')');
    await t.ctx.close();

    const client = await openClient(browser, origin, { flags: 'on', polish: true, unscheduled: 'approved', width: 1280, height: 800 });
    await client.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && calState.posts.length);
    await client.page.evaluate(() => onCalViewChange('month'));
    // The list starts folded on every screen since 21 Dec 2026 (OPEN_REPAIRS 842): opened once, it stays open below.
    await client.page.locator('.cal-notyet-tog').click();
    const picture = client.page.locator('.cal-notyet-list [data-preview-post="ru1"] img');
    await picture.scrollIntoViewIfNeeded();
    await client.page.waitForFunction(() => document.querySelector('.cal-notyet-list [data-preview-post="ru1"] img')?.naturalWidth);
    const loaded = await picture.elementHandle();
    await client.page.getByRole('button', { name: 'Next month', exact: true }).click();
    await client.page.getByRole('button', { name: 'Previous month', exact: true }).click();
    expect(await picture.evaluate((img, old) => img === old && !img.closest('[data-cal-move]'), loaded),
      'the client keeps the read-only picture when paging through months');
    // A client's post opens in their own Review page, in a window (month-client-review-browser has the rest of it).
    const post = client.page.locator('.cal-notyet-list .cal-month-pill').first();
    await post.locator('.cal-month-pill-name').click();
    await client.page.locator('#svReviewStage #oneBar .cal-preview-close').waitFor({ state: 'visible' });
    await client.page.waitForFunction(() => document.getElementById('svReviewStage').shadowRoot.activeElement?.classList.contains('cal-preview-close'));
    await client.page.keyboard.press('Escape');
    await client.page.waitForFunction(() => !document.getElementById('calView').inert);   // the window goes on the next frame
    expect(await post.evaluate(el => el.contains(document.activeElement)), 'client Escape returns to the same post');
    await client.page.locator('#rsTabs [data-tab="organizer"]').click();
    await content(client.page, 'Has a date');
    await jumpAndFilter(client.page, 'client', 'ru1');
    expect(!client.state.upserts.length && !client.state.gateway.length && !client.errors.length,
      'the private preview works without writes or errors');
    await client.ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\npolish-calendar-browser: ' + failures.length + ' of ' + checks + ' check(s) failed'); process.exit(1); }
  console.log('\npolish-calendar-browser: ' + checks + ' checks passed');
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });
