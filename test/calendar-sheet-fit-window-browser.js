'use strict';
/*
 * The Calendar Sheet fits the window, behind the runtime switch sheet_fit_v1 (owner, 2026-10-31, round 2 of
 * session Sheetzoom). Sidney, at the smallest card size on 1920 x 1200: the page scrolled down to a big blank
 * area, with the sideways scrollbar at the very bottom.
 *
 * With the switch naming the person (staff) or the client link:
 *  - at the smallest size every card fits the window with no page scroll, at real laptop and desktop inner
 *    window sizes (the browser's own bars taken off): Mac 1440x900, 1512x982, 1728x1117, 1280x800 with overlay
 *    scrollbars; Windows 1920x1080 at 100%, 1536x864 (125%), 1280x720 (150%), 1366x768 with classic scrollbars
 *    that take room; plus 1920x1200. The sideways scrollbar sits right under the cards. Title, thumbnail and the
 *    three status pills show.
 *  - at the small and default sizes on a laptop, the picture (and one caption line, if that is enough) gives way so
 *    whole cards show, and the wheel slides them.
 *  - at a big size, when the cards are taller than the window, the page scrolls as it always did, and so does
 *    the wheel.
 *  - a plain vertical wheel slides the cards sideways when nothing scrolls up or down, wherever the pointer is
 *    on the Calendar; never inside a field, a menu or anything that scrolls on its own; a gesture with any
 *    sideways movement (trackpad, Magic Mouse) and Shift+wheel are left to the browser.
 *  - the client link fits too, and its smallest size comes back.
 * Switch off (missing, unreadable, the wrong shape, someone else named): the page is exactly today's: the same
 * boxes and the same wheel. The phone layout is the same with the switch on.
 *
 * Engines: Chromium always; WebKit too when it is installed (CI sets SHEET_FIT_REQUIRE_WEBKIT=1, where a missing
 * WebKit fails the run). Fully offline, fictional clients and cards. SHEET_FIT_SHOT_DIR saves screenshots.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');
const T = path.join(__dirname, '..', 'docs/syncview-design/tests');
const clientFixture = require(path.join(T, 'client-phone-review-browser.js'));

const SLUG = 'fixtureclient';
const NAME = 'Test Client';
const ME = 'm1';
const SHOTS = process.env.SHEET_FIT_SHOT_DIR || '';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const failures = [];
let checks = 0;
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else { checks++; } }

// Inner window sizes: the screen minus the menu bar, the Dock-free Chrome bars (Mac, 111 px) or the taskbar and
// Chrome bars (Windows, 133 px).
const MAC = [['Mac 1440x900', 1440, 789], ['Mac 1512x982', 1512, 871], ['Mac 1728x1117', 1728, 1006], ['Mac 1280x800', 1280, 689],
  ['MacBook Air Chrome 1470x830', 1470, 830], ['Mac 1440x800', 1440, 800]];
const WIN = [['Windows Opera 1920x1000', 1920, 1000], ['Windows 1920x1080 100%', 1920, 947], ['Windows 1536x864 125%', 1536, 731], ['Windows 1280x720 150%', 1280, 587],
  ['Windows 1366x768', 1366, 635], ['1920x1200 (Windows bars)', 1920, 1067], ['1920x1200 (whole screen)', 1920, 1200]];

const note = (id, author, body) => ({ id, author, role: 'smm', body, created_at: '2026-10-20T10:00:00Z' });
const CARDS = Array.from({ length: 9 }, (_, i) => ({
  id: 'c' + (i + 1), client: SLUG, name: 'Test card ' + (i + 1), status: 'In Progress', order_index: i + 1,
  updated_at: '2026-10-08T12:00:00.000Z', scheduled_date: i % 2 ? '2026-11-0' + (i % 9 + 1) : '',
  video_status: 'In Progress', graphic_status: 'For SMM Approval', caption_status: 'Approved',
  caption: 'A test caption that runs to a few lines, the way a real one does, with a hashtag or two. #fixture #sheet',
  cta: i % 3 ? 'Link in bio' : '', thumbnail_url: 'https://example.invalid/thumb-' + i + '.png', asset_url: 'https://example.invalid/video-' + i + '.mp4',
  comments: i % 2 ? [note('n' + i, 'SMM', 'A note'), note('m' + i, 'Editor', 'A reply')] : [], graphic_comments: [], caption_comments: [],
}));
const THUMB = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="#c7b8ea"/></svg>';

const WIDE = '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#c7b8ea"/></svg>';

async function routeBackend(page, origin, flag) {
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname; const sp = u.searchParams;
    if (u.hostname === 'example.invalid' && /thumb/.test(p)) return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: /wide/.test(p) ? WIDE : THUMB });
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: ME, name: 'Browser Staff', role: 'admin', team: null } });
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/clients') return json([{ slug: SLUG, display_name: NAME, active: true, kind: 'video' }]);
    if (p === '/rest/v1/team_members') return json([{ id: ME, name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.flatMap(k => {
        if (k === 'sheet_fit_v1') return flag === undefined ? [] : [{ key: k, value: flag }];
        return [{ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : { enabled: false } }];
      }));
    }
    if (p === '/rest/v1/calendar_posts') {
      const one = String(sp.get('id') || '').replace(/^eq\./, '');
      return json(CARDS.filter(c => !one || c.id === one));
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p) || /n8n\.cloud$/.test(u.hostname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name.replace(/[^\w.-]+/g, '-') + '.png') });
}

// Count what every ResizeObserver is watching right now (observe adds, unobserve and disconnect take away), so a
  // case can say whether anything watches #calBody.
async function installRoSpy(ctx) {
  await ctx.addInitScript(() => {
    const Real = window.ResizeObserver;
    if (!Real) return;
    const live = new Map();
    window.__roWatching = () => [...live.values()].flatMap(set => [...set]).map(el => el.id || el.className || el.tagName);
    // Every callback that changed the size of a watched element while it ran (OPEN_REPAIRS 633): a change made inside
    // the observation to an element no deeper than the one just delivered is what WebKit reports as a loop.
    const size = el => { const r = el.getBoundingClientRect(); return r.width + 'x' + r.height; };
    const name = el => el.id || (typeof el.className === 'string' && el.className.split(' ')[0]) || el.tagName;
    window.__roSyncResizes = [];
    // And every write a callback made to the page while it ran (a class or style changed, OPEN_REPAIRS 640): a size
    // change shows only where the engine measures one (WebKit, from the strip's mask), but the write is the cause in
    // every engine, so this fails the same way in Chromium.
    window.__roSyncWrites = [];
    window.ResizeObserver = class extends Real {
      constructor(cb) {
        super((entries, o) => {
          const before = new Map();
          for (const set of live.values()) for (const el of set) before.set(el, size(el));
          const roots = new Set([document]);
          for (const set of live.values()) for (const el of set) roots.add(el.getRootNode());
          const mo = new MutationObserver(() => {});
          for (const r of roots) mo.observe(r, { attributes: true, attributeFilter: ['class', 'style'], subtree: true });
          cb(entries, o);
          const writes = mo.takeRecords(); mo.disconnect();
          const who = entries.map(e => name(e.target)).join(',');
          for (const w of writes) window.__roSyncWrites.push(who + ' -> ' + name(w.target) + ' ' + w.attributeName);
          for (const [el, was] of before) if (el.isConnected && size(el) !== was) window.__roSyncResizes.push(who + ' -> ' + name(el));
        });
      }
      observe(el, o) { if (!live.has(this)) live.set(this, new Set()); live.get(this).add(el); return super.observe(el, o); }
      unobserve(el) { if (live.has(this)) live.get(this).delete(el); return super.unobserve(el); }
      disconnect() { live.delete(this); return super.disconnect(); }
    };
  });
}

// A staff page on the Sheet with the given switch value and saved card size.
async function staffPage(browser, origin, { flag, zoom, viewport, mobile, reduced, userAgent }) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport, isMobile: !!mobile, hasTouch: !!mobile, reducedMotion: reduced ? 'reduce' : 'no-preference', ...(userAgent ? { userAgent } : {}) });
  if (zoom) await ctx.addInitScript(z => { try { localStorage.setItem('syncview_calendar_prefs', JSON.stringify({ zoom: z, view: 'organizer' })); } catch (e) {} }, zoom);
  await installRoSpy(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
  await seedStaffGate(page);
  await routeBackend(page, origin, flag);
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await page.evaluate(n => { _syncviewStaffIdentityVerified = true; _calSavePins([n]); calState.client = n; navTo('calendar'); }, NAME);
  await page.waitForFunction(() => document.querySelector('#calView'), null, { timeout: 15000 });
  await page.evaluate(() => { if (calState.view !== 'organizer') { calState.view = 'organizer'; _calRenderShell(); _calRenderBody(); } });
  await page.waitForSelector(mobile ? '#calView .thumb-grid-card, #calStrip .cal-card' : '#calStrip .cal-card', { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(() => typeof svRsFlagsLoaded !== 'function' || svRsFlagsLoaded(), null, { timeout: 8000 }).catch(() => {});
  await settle(page);
  return { ctx, page, errors };
}
async function settle(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120)))));
  await page.waitForTimeout(250);
}

// Does the Sheet fit the window? Page height, the cards' bottoms, the strip's scrollbar and what shows on a card.
function fitReport() {
  const de = document.scrollingElement || document.documentElement;
  const strip = document.getElementById('calStrip');
  const sr = strip.getBoundingClientRect();
  const cards = [...strip.querySelectorAll('.cal-card')];
  const vis = e => e && e.checkVisibility({ checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 0;
  const c = cards[0];
  return {
    fit: document.documentElement.classList.contains('sv-sheet-fit'),
    zoom: document.getElementById('calView').dataset.zoom,
    inner: innerHeight, pageH: de.scrollHeight, scrollY: Math.round(scrollY),
    cardBottom: Math.round(Math.max(...cards.map(e => e.getBoundingClientRect().bottom))),
    stripBottom: Math.round(sr.bottom),
    // The sideways scrollbar is the strip's own bottom edge: how far it sits under the tallest card.
    barGap: Math.round(sr.bottom - Math.max(...cards.map(e => e.getBoundingClientRect().bottom))),
    scrollbarH: strip.offsetHeight - strip.clientHeight,
    thumbH: Math.round(c.querySelector('.cal-card-thumb').getBoundingClientRect().height),
    title: vis(c.querySelector('.cal-fld-name')),
    pills: [...c.querySelectorAll('.cal-fld-substatus-trigger')].filter(vis).length,
    sideways: strip.scrollWidth > strip.clientWidth,
  };
}

async function viewportCases(engineName, browser, origin, list, scrollbars) {
  const first = list[0];
  const { ctx, page, errors } = await staffPage(browser, origin, { flag: { staff: [ME] }, zoom: 'xs', viewport: { width: first[1], height: first[2] } });
  for (const [label, width, height] of list) {
    await page.setViewportSize({ width, height });
    await settle(page);
    const r = await page.evaluate(fitReport);
    const L = `${engineName} ${label} (${width}x${height}, ${scrollbars} scrollbars)`;
    expect(r.fit && r.zoom === 'xs', `${L}: the switch is on at the smallest size (fit ${r.fit}, size ${r.zoom})`);
    if (label === list[0][0]) expect(await page.evaluate(() => window.__roWatching && window.__roWatching().includes('calBody')), `${L}: with the switch on, the fit watches #calBody`);
    expect(r.pageH <= r.inner, `${L}: the page does not scroll up or down (page ${r.pageH} for a ${r.inner} window)`);
    expect(r.cardBottom <= r.inner, `${L}: every card fits the window (lowest card edge ${r.cardBottom} of ${r.inner})`);
    expect(r.stripBottom <= r.inner && r.barGap <= 6 + r.scrollbarH, `${L}: the sideways scrollbar sits right under the cards (${r.barGap}px under them)`);
    expect(r.thumbH >= 64 && r.title && r.pills === 3, `${L}: thumbnail (${r.thumbH}px), title and three status pills show`);
    expect(r.sideways, `${L}: the cards still scroll sideways`);
    if (scrollbars === 'classic') expect(r.scrollbarH > 0, `${L}: the classic scrollbar takes room in this run (${r.scrollbarH}px)`);
    await shot(page, `${engineName}-fit-xs-${label}`);
  }
  const writes = await page.evaluate(() => window.__roSyncWrites.filter(s => s.startsWith('cal-fld-cap')));
  expect(writes.length === 0, `${engineName} ${scrollbars}: caption sizing waits until after resize delivery (${writes[0] || ''})`);
  expect(errors.length === 0, `${engineName} ${scrollbars}: no page errors (${errors.join(' | ')})`);
  await ctx.close();
}

// A WheelEvent the way the page receives one, so the handler's own decision can be read.
function wheelAt([sel, init]) {
  const el = document.querySelector(sel);
  const strip = document.getElementById('calStrip');
  const before = { left: strip.scrollLeft, y: scrollY };
  const ev = new WheelEvent('wheel', Object.assign({ bubbles: true, cancelable: true, deltaMode: 0 }, init));
  el.dispatchEvent(ev);
  return { prevented: ev.defaultPrevented, moved: strip.scrollLeft - before.left, y: scrollY - before.y };
}

// The default card size shows every card in full at the owner's 1920 x 1000 (Opera on Windows), and so does every
// smaller size; on a MacBook Air (1470 x 830) and 1440 x 800 the smallest size fits and the default is reported.
async function defaultSizeCases(engineName, browser, origin) {
  for (const [label, w, h, sizes] of [['Windows Opera 1920x1000', 1920, 1000, ['m', 's', 'xs']], ['MacBook Air Chrome 1470x830', 1470, 830, ['xs']], ['Mac 1440x800', 1440, 800, ['xs']]]) {
    const { ctx, page } = await staffPage(browser, origin, { flag: { staff: [ME] }, zoom: 'm', viewport: { width: w, height: h } });
    for (const z of ['m', 's', 'xs']) {
      await page.evaluate(z => { calState.zoom = z; _calApplyZoom(); }, z);
      await settle(page);
      const r = await page.evaluate(fitReport);
      const L = `${engineName} ${label}, size ${z}`;
      if (sizes.includes(z)) {
        expect(r.pageH <= r.inner && r.cardBottom <= r.inner, `${L}: every card shows in full down to its last status pill (lowest edge ${r.cardBottom} of ${r.inner}, page ${r.pageH})`);
        expect(r.pills === 3 && r.title, `${L}: title and three status pills show`);
      } else {
        console.log(`  ${L}: lowest card edge ${r.cardBottom} of ${r.inner}, thumbnail ${r.thumbH}px, page ${r.pageH} (reported, not required)`);
      }
      await shot(page, `${engineName}-${label}-${z}`);
    }
    await ctx.close();
  }
}

// The default and the small size on a laptop (Sidney, 27 Dec 2026): on the team's Sheet the picture gives up more, and in
// a window a few pixels short the closed captions give up one line, so whole cards show and a plain wheel slides them.
// The cards here have everything that takes room: both captions, notes, urgent marks, all buttons, a missing link, wide pictures.
async function laptopCases(engineName, browser, origin) {
  const was = CARDS.map(c => ({ ...c }));
  CARDS.forEach((c, i) => Object.assign(c, { youtube_title: i % 3 ? '' : 'A test title', video_status: 'Tweaks Needed', platforms: 'instagram,tiktok,facebook,youtube,linkedin',
    video_deliverable_id: 'v' + i, graphic_deliverable_id: 'g' + i, asset_url: i === 5 ? '' : 'https://f.io/madeup' + i, thumbnail_url: i % 4 === 1 ? '' : i % 4 === 2 ? 'https://example.invalid/thumb-wide-' + i + '.png' : c.thumbnail_url }));
  const { ctx, page, errors } = await staffPage(browser, origin, { flag: { all: true }, zoom: 'm', viewport: { width: 1440, height: 900 }, reduced: true });
  const networks = async n => {
    await page.evaluate(n => { calState.settings = { ...calState.settings, enabled_platforms: CAL_PLATFORMS.map(p => p.key).slice(0, n) }; _calRenderBody(); }, n);
    await settle(page);
  };
  await networks(5);
  const look = () => page.evaluate(() => {
    document.querySelectorAll('#calStrip .cal-thumb-play').forEach(b => { b.hidden = false; });   // its own switch is not part of this
    const view = document.getElementById('calView'), out = [];
    for (const card of document.querySelectorAll('#calStrip > .cal-card')) {
      const all = [...card.querySelectorAll('.cal-card-thumb button, .cal-card-thumb a, .cal-card-platforms > *, .cal-card-color-tag, .cal-smm-warn-overlay, .cal-card-grip, .cal-card-link, .cal-card-hist, .cal-card-del, .cal-card-dl')]
        .filter(e => !e.closest('.cal-smm-warn-overlay *') && (!e.matches('.cal-thumb-zoom') || view.hasAttribute('data-fit-short') && e.style.getPropertyValue('--zx'))).map(e => [e.className, e.getBoundingClientRect()]).filter(x => x[1].width > 4 && x[1].width < 300);
      all.forEach(([a, p], i) => all.slice(i + 1).forEach(([b, q]) => {
        if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(a + ' / ' + b);
      }));
    }
    return { shot: parseFloat(view.style.getPropertyValue('--cal-fit-thumb-h')), rows: Number(view.style.getPropertyValue('--cal-cap-rows')), over: [...new Set(out)] };
  });
  const at = async (w, h, zoom) => {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(z => { calState.zoom = z; _calApplyZoom(); }, zoom);
    await settle(page);
    return { ...await page.evaluate(fitReport), ...await look() };
  };
  // The page with the smallest picture and all five caption lines: every window below is measured from it.
  const low = await at(1440, 500, 'm');
  expect(low.shot === 118 && low.rows === 5 && low.pageH > low.inner, `${engineName} laptop: far too short a window keeps the caption's five lines, stops the picture at 118 and scrolls (${low.shot}, ${low.rows}, page ${low.pageH})`);
  const has = await page.evaluate(() => ['.cal-card-platforms > *', '.cal-thumb-play', '.cal-smm-warn-overlay', '.cal-linear-pile > *'].filter(q => !document.querySelector('#calStrip ' + q)));
  expect(!has.length, `${engineName} laptop: the cards carry everything that can stand on the picture (missing: ${has})`);
  const five = low.pageH;
  for (const zoom of ['m', 's']) {
    for (const [label, h, rows] of [['the most the old least picture left out', five + 59, 5], ['a middling window', five + 30, 5], ['the last with five lines', five, 5], ['a few pixels short', five - 10, 4], ['a line short', five - 17, 4]]) {
      const r = await at(1440, h, zoom), L = `${engineName} laptop, size ${zoom}, ${label} (1440x${h})`;
      expect(r.pageH <= r.inner && r.cardBottom <= r.inner && r.pills === 3, `${L}: whole cards show, down to the last status (${r.cardBottom} of ${r.inner}, page ${r.pageH})`);
      expect(r.shot >= 118 && r.shot < 178 && r.rows === rows, `${L}: the picture gave up height (${r.shot}) and the captions show ${rows} lines (${r.rows})`);
      expect(!r.over.length, `${L}: no button or warning on the picture lies on another (${r.over.slice(0, 3).join(' | ')})`);
      // Safari's letters are wider than Chromium's: Chromium looks again with that much room between the letters, so the
      // fault shows without Safari. Safari has its own wide letters, in every look here; adding room there would count it twice.
      const wide = engineName === 'Chromium' && await page.addStyleTag({ content: '#calStrip .cal-smm-warn-overlay { letter-spacing: 0.8px; }' });
      if (wide) {
        const spaced = await look();
        expect(!spaced.over.length, `${L}: nor when the letters are wider (${spaced.over.slice(0, 3).join(' | ')})`);
      }
      await networks(8);
      const all = await look(), icons = await page.evaluate(() => document.querySelector('#calStrip .cal-card-platforms').children.length);
      expect(icons === 8 && all.shot === r.shot && !all.over.length, `${L}: nor with all eight networks (${icons}, ${all.over.slice(0, 3).join(' | ')})`);
      if (wide) await wide.evaluate(e => e.remove());
      await networks(5);
      await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 0; });
      await realWheel(page, 'card', 0, 240);
      const after = await page.evaluate(() => [document.getElementById('calStrip').scrollLeft, scrollY]);
      expect(after[0] >= 200 && after[1] === 0, `${L}: a plain wheel slides the cards, not the page (${after})`);
      await shot(page, `${engineName}-laptop-${zoom}-${h}`);
    }
    const short = await at(1440, five - 60, zoom);
    expect(short.pageH > short.inner && short.rows === 5 && short.shot === 118, `${engineName} laptop, size ${zoom}, too short: five lines again and the page scrolls (${short.rows}, ${short.shot})`);
    const tall = await at(1440, five + 200, zoom);
    expect(tall.shot > 240 && tall.pageH <= tall.inner, `${engineName} laptop, size ${zoom}: in a tall window the picture is large again (${tall.shot})`);
  }
  expect(errors.length === 0, `${engineName} laptop: no page errors (${errors.join(' | ')})`);
  await ctx.close();
  CARDS.forEach((c, i) => { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, was[i]); });
}

// A WheelEvent the way the page receives one, so the handler's own decision can be read.
async function stripLeft(page) { return page.evaluate(() => document.getElementById('calStrip').scrollLeft); }
async function pointAt(page, where) {
  return page.evaluate(where => {
    const strip = document.getElementById('calStrip');
    const all = [...strip.querySelectorAll('.cal-card')];
    const box = e => e.getBoundingClientRect();
    // The card nearest the middle of the window, so the pointer is on screen wherever the strip is scrolled.
    const mid = innerWidth / 2;
    const i = all.reduce((best, c, k) => Math.abs(box(c).left + box(c).width / 2 - mid) < Math.abs(box(all[best]).left + box(all[best]).width / 2 - mid) ? k : best, 0);
    const card = all[i], next = all[Math.min(i + 1, all.length - 1)];
    if (where === 'card') { const r = box(card.querySelector('.cal-card-body')); return { x: r.left + r.width / 2, y: r.top + 60 }; }
    if (where === 'between') { const a = box(card), b = box(next); return { x: (a.right + b.left) / 2, y: a.top + 120 }; }
    if (where === 'caption') { const r = box(card.querySelector('textarea.cal-fld-cap')); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }   // the middle of the text: the corner now holds the caption tool buttons
    if (where === 'field') { const r = box(card.querySelector('input.cal-fld-name')); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    if (where === 'toolbar') { const r = box(document.querySelector('#calView .cal-toolbar')); return { x: r.left + r.width * 0.45, y: r.top + 4 }; }
    if (where === 'empty') { const r = box(strip); return { x: r.right - 8, y: r.top + 80 }; }
    return null;
  }, where);
}
// Where everything the wheel can move is: the page, the cards and an open caption.
function wheelPositions() {
  const strip = document.getElementById('calStrip'), cap = document.getElementById('fitCaptionUnderTest');
  return [scrollX, scrollY, strip ? strip.scrollLeft : 0, cap ? cap.scrollTop : 0].join(',');
}
// A real wheel, then wait until it has moved something (or 1.5 s pass), then a short settle. It used to wait a fixed
// 160 ms: WebKit scrolls after the page's own wheel listener returns, and on a busy runner that took longer, so the
// page read 0px at 160 ms and 120px 100 ms later (repair-checkpoint red on main, 1 Nov; 1 in 20 runs here under load).
// A check that nothing moved now waits the whole 1.5 s, a stronger proof than 160 ms.
async function realWheel(page, where, dx, dy, shift) {
  const pt = await pointAt(page, where);
  await page.mouse.move(pt.x, pt.y);
  const before = await page.evaluate(wheelPositions);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.wheel(dx, dy);
  if (shift) await page.keyboard.up('Shift');
  await page.waitForFunction(`(${wheelPositions})() !== ${JSON.stringify(before)}`, null, { timeout: 1500, polling: 20 }).catch(() => {});
  await page.waitForTimeout(80);
}

async function wheelCases(engineName, browser, origin) {
  // The wheel follows the gesture wherever the pointer is (owner, 2026-10-31, round 2).
  for (const [label, w, h] of [['Windows Opera 1920x1000', 1920, 1000], ['MacBook Air Chrome 1470x830', 1470, 830]]) {
    // Every card fits: sideways moves slide the cards from anywhere; a vertical wheel has nothing to scroll up or
    // down, so it slides them too (the round-2 fallback, kept on purpose).
    const L = `${engineName} wheel ${label}, cards fit`;
    const { ctx, page } = await staffPage(browser, origin, { flag: { staff: [ME] }, zoom: 'xs', viewport: { width: w, height: h }, reduced: true });
    const r = await page.evaluate(fitReport);
    expect(r.pageH <= r.inner, `${L}: nothing scrolls up or down`);
    for (const where of ['card', 'between', 'caption', 'field', 'empty', 'toolbar']) {
      await page.evaluate(() => { document.getElementById('calStrip').scrollLeft = 300; });
      const before = await stripLeft(page);
      await realWheel(page, where, 120, 0);
      const after = await stripLeft(page);
      expect(after - before >= 100, `${L}: a sideways wheel over the ${where} slides the cards right (${after - before}px)`);
      await realWheel(page, where, -120, 0);
      expect(after - (await stripLeft(page)) >= 100, `${L}: and back left over the ${where}`);
      const b2 = await stripLeft(page);
      await realWheel(page, where, 0, 120, true);
      expect((await stripLeft(page)) - b2 >= 100, `${L}: Shift+wheel over the ${where} slides the cards`);
      const b3 = await stripLeft(page);
      await realWheel(page, where, 0, 120);
      expect((await stripLeft(page)) - b3 >= 100, `${L}: a plain vertical wheel over the ${where} slides the cards (nothing scrolls up or down)`);
      expect(await page.evaluate(() => scrollY) === 0, `${L}: the page did not move up or down (${where})`);
    }
    // Mac trackpad: many small, fractional steps add up; nothing is rounded away.
    const t0 = await stripLeft(page);
    const sum = await page.evaluate(() => {
      const el = document.querySelector('#calStrip .cal-card .cal-card-body');
      let prevented = 0;
      for (let i = 0; i < 40; i++) { const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0.6, deltaY: 0.1 }); el.dispatchEvent(ev); if (ev.defaultPrevented) prevented++; }
      return prevented;
    });
    const t1 = await stripLeft(page);
    expect(sum === 40 && t1 - t0 >= 22 && t1 - t0 <= 25, `${L}: forty 0.6px trackpad steps move the cards about 24px (${t1 - t0}px, ${sum} handled)`);
    const shiftTrack = await page.evaluate(() => { const el = document.querySelector('#calView .cal-toolbar'); const s = document.getElementById('calStrip'); const b = s.scrollLeft; for (let i = 0; i < 10; i++) el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 2.5, shiftKey: true })); return s.scrollLeft - b; });
    expect(shiftTrack >= 24 && shiftTrack <= 26, `${L}: Shift with small trackpad steps over the toolbar slides the cards (${shiftTrack}px)`);
    // Left to the browser: Ctrl (zoom) and an open menu.
    const zoomGesture = await page.evaluate(wheelAt, ['#calStrip .cal-card .cal-card-thumb', { deltaY: 100, ctrlKey: true }]);
    expect(!zoomGesture.prevented && zoomGesture.moved === 0, `${L}: a pinch or Ctrl+wheel zoom is left to the browser`);
    await page.locator('#calView .cal-organize .dropdown-trigger').first().click();
    await page.waitForSelector('#calView .cal-organize .dropdown-menu.open', { timeout: 5000 }).catch(() => {});
    const menu = await page.evaluate(wheelAt, ['#calView .cal-organize .dropdown-menu.open .dropdown-item, #calView .cal-organize .dropdown-menu.open', { deltaY: 100 }]);
    expect(!menu.prevented && menu.moved === 0, `${L}: never inside an open menu`);
    // A sideways move over the same open menu still slides the cards (owner, 2026-12-16).
    const menuSide = await page.evaluate(wheelAt, ['#calView .cal-organize .dropdown-menu.open .dropdown-item, #calView .cal-organize .dropdown-menu.open', { deltaX: 100 }]);
    expect(menuSide.prevented && menuSide.moved >= 90, `${L}: a sideways wheel over an open menu still slides the cards`);
    // The Trial and status menus are appended to <body>, outside the page area: a sideways wheel over them slides the cards too.
    const bodyMenu = await page.evaluate(() => { const m = document.createElement('div'); m.className = 'cal-fld-status-menu trl-add-pop'; m.setAttribute('role', 'menu'); m.style.cssText = 'position:fixed;left:40px;top:40px;width:120px;height:60px'; m.id = 'bodyMenuUnderTest'; document.body.appendChild(m); return true; });
    const bodySide = await page.evaluate(wheelAt, ['#bodyMenuUnderTest', { deltaX: 100 }]);
    expect(bodySide.prevented && bodySide.moved >= 90, `${L}: a sideways wheel over a menu outside the page area slides the cards`);
    const bodyUp = await page.evaluate(wheelAt, ['#bodyMenuUnderTest', { deltaY: 100 }]);
    expect(!bodyUp.prevented && bodyUp.moved === 0, `${L}: an up and down wheel over that menu stays with the menu`);
    await page.evaluate(() => document.getElementById('bodyMenuUnderTest').remove());
    // A real mouse resting on any button in a card (with its hover tip showing) must not stop a sideways wheel.
    await page.evaluate(() => { const c = document.querySelector('#calStrip .cal-card'); const b = document.createElement('button'); b.type = 'button'; b.id = 'trialBtnUnderTest'; b.className = 'trl-menu-btn'; b.setAttribute('aria-label', 'Trial menu'); b.dataset.tip = 'Trial menu (trial reels: off)'; b.textContent = 'T'; c.querySelector('.cal-card-body').prepend(b); });
    const btnBtns = await page.evaluate(() => [...new Set([...document.querySelectorAll('#calStrip .cal-card button, #calStrip .cal-card [onclick]')].filter(e => e.getClientRects().length).map(e => e.tagName + '.' + String(e.className).split(' ')[0]))]);
    for (const sel of ['#trialBtnUnderTest', ...btnBtns.map(k => '#calStrip .cal-card ' + k.replace(/\.$/, '')).slice(0, 12)]) {
      const box = await page.evaluate(q => { const e = [...document.querySelectorAll(q)].find(x => x.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
      if (!box) continue;
      await page.mouse.move(box.x, box.y);
      await page.waitForTimeout(450);
      const before = await stripLeft(page);
      await page.mouse.wheel(120, 0);
      await page.waitForTimeout(200);
      expect((await stripLeft(page)) - before >= 100, `${L}: a sideways wheel with the pointer resting on ${sel} still slides the cards`);
      const before2 = await stripLeft(page);
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(200);
      expect((await stripLeft(page)) - before2 >= 100, `${L}: a plain up and down wheel (a mouse wheel) with the pointer resting on ${sel} slides the cards too`);
    }
    await page.evaluate(() => document.getElementById('trialBtnUnderTest').remove());
    await page.keyboard.press('Escape');
    // A caption that can scroll takes the wheel until its end, then the Sheet moves.
    await page.evaluate(() => {
      // The caption of the card nearest the middle of the window, where the pointer goes.
      const all = [...document.querySelectorAll('#calStrip .cal-card')];
      const d = c => Math.abs(c.getBoundingClientRect().left + c.getBoundingClientRect().width / 2 - innerWidth / 2);
      const card = all.reduce((a, c) => (d(c) < d(a) ? c : a));
      const ta = card.querySelector('textarea.cal-fld-cap');
      ta.id = 'fitCaptionUnderTest';
      ta.value = Array.from({ length: 60 }, (_, i) => 'Line ' + (i + 1) + ' of a very long caption').join('\n');
      // Opened the way a person opens it: focused, it grows to a screen-high box that scrolls inside.
      ta.focus();
      ta.scrollTop = 0;
    });
    await settle(page);
    expect(await page.evaluate(() => { const ta = document.getElementById('fitCaptionUnderTest'); return getComputedStyle(ta).overflowY === 'auto' && ta.scrollHeight > ta.clientHeight + 10; }), `${L}: the opened long caption scrolls inside`);
    const s0 = await stripLeft(page);
    await realWheel(page, 'caption', 0, 100);
    const cap1 = await page.evaluate(() => ({ top: document.getElementById('fitCaptionUnderTest').scrollTop, left: document.getElementById('calStrip').scrollLeft }));
    expect(cap1.top > 0 && cap1.left === s0, `${L}: a caption with room takes the wheel (caption ${cap1.top}px, cards ${cap1.left - s0}px)`);
    await page.evaluate(() => { const ta = document.getElementById('fitCaptionUnderTest'); ta.scrollTop = ta.scrollHeight; });
    await realWheel(page, 'caption', 0, 100);
    const cap2 = await page.evaluate(() => { const de = document.scrollingElement || document.documentElement; return { left: document.getElementById('calStrip').scrollLeft, y: scrollY, room: de.scrollHeight > de.clientHeight + 1 }; });
    // The opened caption can make its card taller than the window; then the Sheet scrolls down, else sideways.
    expect(cap2.room ? cap2.y > 0 : cap2.left - s0 >= 80, `${L}: at the caption's end the Sheet moves (${cap2.room ? 'down ' + cap2.y : 'sideways ' + (cap2.left - s0)}px)`);
    await shot(page, `${engineName}-wheel-${label}`);
    await ctx.close();
  }
  // The cards are taller than the window: a vertical wheel scrolls the page up and down wherever the pointer is,
  // and a sideways one still slides the cards.
  {
    const L = `${engineName} wheel, cards taller than the window`;
    const { ctx, page } = await staffPage(browser, origin, { flag: { staff: [ME] }, zoom: 'l', viewport: { width: 1366, height: 600 } });
    const r = await page.evaluate(fitReport);
    expect(r.pageH > r.inner, `${L}: the page scrolls up and down (page ${r.pageH}, window ${r.inner})`);
    for (const where of ['card', 'between', 'empty', 'toolbar']) {
      await page.evaluate(() => { window.scrollTo(0, 0); document.getElementById('calStrip').scrollLeft = 200; });
      await page.waitForTimeout(80);
      await realWheel(page, where, 0, 120);
      const v = await page.evaluate(() => ({ y: scrollY, left: document.getElementById('calStrip').scrollLeft }));
      expect(v.y > 0 && v.left === 200, `${L}: a vertical wheel over the ${where} scrolls the page down (${v.y}px) and leaves the cards (${v.left - 200}px)`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(80);
      await realWheel(page, where, 120, 0);
      const s = await page.evaluate(() => ({ y: scrollY, left: document.getElementById('calStrip').scrollLeft }));
      expect(s.left - 200 >= 100 && s.y === 0, `${L}: a sideways wheel over the ${where} slides the cards (${s.left - 200}px) and not the page (${s.y}px)`);
    }
    // Mac trackpad: small vertical steps scroll the page, never the cards.
    const tv = await page.evaluate(() => { const el = document.querySelector('#calStrip .cal-card .cal-card-body'); let prevented = 0; for (let i = 0; i < 10; i++) { const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 1.5, deltaX: 0.2 }); el.dispatchEvent(ev); if (ev.defaultPrevented) prevented++; } return prevented; });
    expect(tv === 0, `${L}: small vertical trackpad steps are left to the page (${tv} taken)`);
    await ctx.close();
  }
  // Off: today's wheel. Over the strip a vertical wheel slides the cards (the old strip handler); over the toolbar it
  // does nothing.
  {
    const L = `${engineName} wheel, switch off`;
    const { ctx, page } = await staffPage(browser, origin, { flag: undefined, zoom: 'xs', viewport: { width: 1440, height: 789 } });
    const strip = await page.evaluate(wheelAt, ['#calStrip .cal-card .cal-card-thumb', { deltaY: 100 }]);
    expect(strip.prevented && strip.moved === 100, `${L}: over the cards the wheel slides them as it did before (${strip.moved}px)`);
    const tb = await page.evaluate(wheelAt, ['#calView .cal-toolbar', { deltaY: 100 }]);
    expect(!tb.prevented && tb.moved === 0, `${L}: over the toolbar the wheel does nothing new`);
    const tbx = await page.evaluate(wheelAt, ['#calView .cal-toolbar', { deltaX: 100 }]);
    expect(!tbx.prevented && tbx.moved === 0, `${L}: a sideways wheel over the toolbar does nothing new`);
    await ctx.close();
  }
}

// With the switch on for everyone ({ "all": true }, live since 31 Oct 22:40 UTC), the #calBody watcher exists only on
// the Sheet: never on the client link's review stage (where WebKit reported a ResizeObserver loop next to the stage's
// own watcher, main red on 31 Oct) nor on the staff Review tab; it comes with the Sheet and goes when the view leaves.
async function reviewStageCases(engineName, browser, origin) {
  const fixture = require('./fixtures/review-stage-fixture');
  const watched = page => page.evaluate(() => (window.__roWatching ? window.__roWatching().includes('calBody') : null));
  {
    const L = `${engineName} client link review stage, switch on for all`;
    // More posts than the strip shows at once, so its right-edge fade (the strip watcher's class) comes on.
    const t = await fixture.open(browser, origin, { stage: 'client', flags: 'on', width: 1440, height: 900, extraCards: 4, flagValues: { sheet_fit_v1: { all: true } } });
    await installRoSpy(t.ctx);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: fixture.CLIENT, v: 'calendar', t: fixture.TOKEN }), { waitUntil: 'domcontentloaded' });
    await fixture.waitNew(t);
    await t.page.waitForTimeout(800);
    expect(await t.page.evaluate(() => document.documentElement.classList.contains('sv-sheet-fit')), `${L}: the switch is on for this link`);
    expect((await watched(t.page)) === false, `${L}: no ResizeObserver watches #calBody on the review stage`);
    // Request a change, the case that went red on main, and read the page's errors.
    await fixture.inS(t.page, '[data-chg="video"]').click().catch(() => {});
    await fixture.inS(t.page, 'textarea').fill('Fit switch check.').catch(() => {});
    await t.page.waitForTimeout(600);
    expect((await watched(t.page)) === false, `${L}: still nothing watches #calBody after opening a change`);
    expect(t.errors.filter(e => /ResizeObserver/i.test(e)).length === 0, `${L}: no ResizeObserver error (${t.errors.join(' | ')})`);
    // The loop's cause, measured every run rather than waiting for WebKit to report it: the stage's watcher on #view
    // wrote the player's size inside the observation (45 times in 20 WebKit runs on 2 Nov), and #fvHost sits inside #view.
    const sync = await t.page.evaluate(() => window.__roSyncResizes || null);
    expect(Array.isArray(sync) && sync.length === 0, `${L}: no ResizeObserver callback changes a watched element's size while it runs (${JSON.stringify((sync || []).slice(0, 6))})`);
    // A window wide enough that the strip no longer overflows, then back: only the strip watcher sees that change,
    // so on main its callback flips the fade class inside the observation.
    await t.page.setViewportSize({ width: 3600, height: 900 }); await t.page.waitForTimeout(500);
    const wideFade = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const sl = r && r.getElementById('skList'); return sl ? { more: sl.classList.contains('more-r'), over: sl.scrollWidth > sl.clientWidth + 1 } : null; });
    await t.page.setViewportSize({ width: 1440, height: 900 }); await t.page.waitForTimeout(500);
    expect(!!wideFade && wideFade.over === wideFade.more, `${L}: at 3600 wide the fade follows the overflow (${JSON.stringify(wideFade)})`);
    const fade = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const sl = r && r.getElementById('skList'); return sl ? { more: sl.classList.contains('more-r'), over: sl.scrollWidth > sl.clientWidth + 1 } : null; });
    expect(!!fade && fade.over && fade.more, `${L}: the strip overflows and its right-edge fade is on, so the strip watcher wrote (${JSON.stringify(fade)})`);
    const writes = await t.page.evaluate(() => window.__roSyncWrites || null);
    expect(Array.isArray(writes) && writes.length === 0, `${L}: no ResizeObserver callback writes a class or style while it runs (${JSON.stringify((writes || []).slice(0, 6))})`);
    await t.ctx.close();
  }
  {
    const L = `${engineName} staff, switch on for all`;
    const { ctx, page } = await staffPage(browser, origin, { flag: { all: true }, zoom: 'm', viewport: { width: 1440, height: 900 } });
    expect((await watched(page)) === true, `${L}: on the Sheet the fit watches #calBody`);
    await page.evaluate(() => onCalViewChange('smmreview'));
    await settle(page);
    expect((await watched(page)) === false, `${L}: leaving for the Review tab stops watching #calBody`);
    await page.evaluate(() => onCalViewChange('organizer'));
    await settle(page);
    expect((await watched(page)) === true, `${L}: back on the Sheet it watches again`);
    await page.setViewportSize({ width: 700, height: 900 });
    await settle(page);
    expect((await watched(page)) === false, `${L}: below 768 px nothing watches #calBody`);
    await ctx.close();
  }
}

// Switch off in every form: the same boxes as a page with no row at all, and today's spacing.
function boxes() {
  const q = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), cs.padding, cs.margin].join(' '); };
  const card = document.querySelector('#calStrip .cal-card');
  return {
    fit: document.documentElement.classList.contains('sv-sheet-fit'),
    zoom: document.getElementById('calView').dataset.zoom,
    pageH: (document.scrollingElement || document.documentElement).scrollHeight,
    main: q('#mainWrap'), view: q('#calView'), toolbar: q('#calView .cal-toolbar'), strip: q('#calStrip'), card: q('#calStrip .cal-card'),
    rows: card ? [...card.querySelectorAll('.cal-card-body > *, .cal-card-substatus-row > *')].map(e => Math.round(e.getBoundingClientRect().height)).join(',') : '',
    thumbVar: document.getElementById('calView').style.getPropertyValue('--cal-fit-thumb-h'),
  };
}
// The Claude app's built-in browser crashed on a Sheet of many cards when it could skip drawing the far ones
// (30 Dec 2026), so there every card is drawn; every other browser keeps the shortcut, and the Sheet fits in both.
async function claudeBrowserCase(browser, origin) {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ';
  for (const [label, userAgent, want] of [['Chrome', mac + 'Chrome/159.0.0.0 Safari/537.36', 'auto'],
    ["the Claude app's browser", mac + 'Claude/20.10192.1 Chrome/156.0.8078.159 Safari/537.36', 'visible']]) {
    const { ctx, page, errors } = await staffPage(browser, origin, { flag: { staff: [ME] }, zoom: 'xs', viewport: { width: 1440, height: 789 }, userAgent });
    const r = await page.evaluate(() => ({ fit: document.documentElement.classList.contains('sv-sheet-fit'), inner: innerHeight, pageH: document.documentElement.scrollHeight,
      cv: [...new Set([...document.querySelectorAll('#calStrip > .cal-card')].map(c => getComputedStyle(c).contentVisibility))] }));
    expect(r.cv.length === 1 && r.cv[0] === want, `${label}: far cards are ${want === 'auto' ? 'skipped' : 'all drawn'} (${r.cv})`);
    expect(r.fit && r.pageH <= r.inner, `${label}: the Sheet still fits the window (page ${r.pageH} of ${r.inner})`);
    expect(errors.length === 0, `${label}: no page errors (${errors.join(' | ')})`);
    await ctx.close();
  }
}

async function offCases(browser, origin) {
  const variants = [['no row', undefined], ['empty', {}], ['someone else', { staff: ['someone-else'] }], ['staff not a list', { staff: ME }],
    ['a list', [ME]], ['a string', 'on'], ['clients only', { clients: [SLUG] }], ['all is not true', { all: 'true' }], ['star', { staff: ['*'] }]];
  for (const zoom of ['xs', 'm']) {
    let ref = null;
    for (const [label, flag] of variants) {
      const { ctx, page } = await staffPage(browser, origin, { flag, zoom, viewport: { width: 1440, height: 789 } });
      const b = await page.evaluate(boxes);
      const L = `switch off (${label}), size ${zoom}`;
      expect(!b.fit && !b.thumbVar, `${L}: the page is not marked`);
      // Nothing watches the Calendar body with the switch off (a watcher there on every Calendar page made WebKit
      // report a ResizeObserver loop error next to the review stage's own watcher, 31 Oct).
      const watching = await page.evaluate(() => (window.__roWatching ? window.__roWatching() : null));
      expect(Array.isArray(watching) && !watching.includes('calBody'), `${L}: no ResizeObserver watches #calBody (${JSON.stringify(watching)})`);
      if (!ref) {
        ref = b;
        expect(/ 80px /.test(' ' + b.main.split(' ').slice(4).join(' ') + ' ') || b.main.includes('80px'), `${L}: today's page padding (${b.main})`);
        expect(b.toolbar.endsWith('0px 0px 8px'), `${L}: today's toolbar spacing (${b.toolbar})`);
        expect(b.strip.includes('10px 4px 6px 48px'), `${L}: today's strip spacing (${b.strip})`);
      } else {
        expect(JSON.stringify(b) === JSON.stringify(ref), `${L}: identical to a page with no switch row (${JSON.stringify(b)} vs ${JSON.stringify(ref)})`);
      }
      await ctx.close();
    }
  }
}

// The staff phone layout is the same with the switch on.
async function phoneCase(browser, origin) {
  const m = async flag => {
    const { ctx, page } = await staffPage(browser, origin, { flag, zoom: 'xs', viewport: { width: 390, height: 844 }, mobile: true });
    const r = await page.evaluate(() => ({ fit: document.documentElement.classList.contains('sv-sheet-fit'), pageH: document.documentElement.scrollHeight,
      first: (() => { const e = document.querySelector('#calView .thumb-grid-card, #calStrip .cal-card'); if (!e) return ''; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round).join(' '); })(),
      main: getComputedStyle(document.getElementById('mainWrap')).padding }));
    await ctx.close();
    return r;
  };
  const off = await m(undefined), on = await m({ staff: [ME] });
  expect(on.pageH === off.pageH && on.first === off.first && on.main === off.main, `staff phone 390: the same layout with the switch on (${JSON.stringify(on)} vs ${JSON.stringify(off)})`);
}

// The client link: named, it fits at its smallest size; not named, it is today's (three sizes, its old spacing).
async function clientCases(browser) {
  const server = await clientFixture.serve();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const open = async (flag, viewport) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    await clientFixture.installFixture(ctx, origin, { ...clientFixture.BASE_ROW, id: 'p_unused' }, [], 'calendar');
    await ctx.route('**/rest/v1/calendar_posts*', r => r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(Array.from({ length: 8 }, (_, i) => ({ ...clientFixture.BASE_ROW, id: 'p_c' + i, name: 'Client fixture ' + (i + 1), order_index: i + 1, status: 'Approved', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' }))) }));
    await ctx.route('**/rest/v1/syncview_runtime_flags*', r => {
      const u = new URL(r.request().url()); const raw = u.searchParams.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(keys.flatMap(k => k === 'sheet_fit_v1' ? (flag === undefined ? [] : [{ key: k, value: flag }]) : [{ key: k, value: k === 'prod_authority' ? { video: 'linear', graphics: 'linear' } : {} }])) });
    });
    await ctx.addInitScript(() => { try { localStorage.setItem('syncview_calendar_prefs', JSON.stringify({ zoom: 'xs' })); } catch (e) {} });
    const page = await ctx.newPage();
    await page.goto(origin + '/index.html?c=Phone+Fixture+Client&t=synthetic-phone-token&v=calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-cal-view="organizer"]', { timeout: 20000 });
    await page.click('[data-cal-view="organizer"]');
    await page.waitForSelector('#calStrip .cal-card', { timeout: 20000 });
    await page.waitForTimeout(800);
    await settle(page);
    return { ctx, page };
  };
  for (const [label, w, h] of [['Mac 1440x900', 1440, 789], ['Windows 1280x720 150%', 1280, 587]]) {
    const { ctx, page } = await open({ clients: ['phonefixtureclient'] }, { width: w, height: h });
    const r = await page.evaluate(() => ({ fit: document.documentElement.classList.contains('sv-sheet-fit'), zoom: document.getElementById('calView').dataset.zoom,
      inner: innerHeight, pageH: document.documentElement.scrollHeight, cardBottom: Math.max(...[...document.querySelectorAll('#calStrip .cal-card')].map(e => e.getBoundingClientRect().bottom)) }));
    const L = `client link ${label}, switch names it`;
    expect(r.fit && r.zoom === 'xs', `${L}: on, at its saved smallest size (${r.zoom})`);
    expect(r.pageH <= r.inner && r.cardBottom <= r.inner, `${L}: the cards fit with no page scroll (page ${r.pageH}, window ${r.inner})`);
    await shot(page, `client-fit-${label}`);
    await ctx.close();
  }
  for (const [label, flag] of [['no row', undefined], ['staff only', { staff: [ME] }], ['another client', { clients: ['someoneelse'] }]]) {
    const { ctx, page } = await open(flag, { width: 1440, height: 789 });
    const r = await page.evaluate(() => ({ fit: document.documentElement.classList.contains('sv-sheet-fit'), zoom: document.getElementById('calView').dataset.zoom,
      outOff: document.getElementById('calZoomOut').disabled, main: getComputedStyle(document.getElementById('mainWrap')).paddingBottom }));
    const L = `client link, switch off (${label})`;
    expect(!r.fit && r.zoom === 's' && r.outOff && r.main === '80px', `${L}: today's page: three sizes, the saved smallest reads as s, old spacing (${JSON.stringify(r)})`);
    await ctx.close();
  }
  server.close();
}

async function launchOptional(type, opts) {
  try { return await type.launch(opts); } catch (e) { return null; }
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  // Chromium with overlay scrollbars (the Mac default) and with classic ones that take room (Windows).
  const overlay = await chromium.launch();
  const classic = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  const wk = await launchOptional(webkit);
  if (!wk && process.env.SHEET_FIT_REQUIRE_WEBKIT === '1') expect(false, 'WebKit is required in this run but could not start');
  if (!wk) console.log('note: WebKit is not installed here; the WebKit cases run in CI (repair-checkpoint job)');
  try {
    await viewportCases('Chromium', overlay, origin, MAC, 'overlay');
    await viewportCases('Chromium', classic, origin, WIN, 'classic');
    if (wk) await viewportCases('WebKit', wk, origin, MAC.concat(WIN.slice(-1)), 'WebKit');
    await defaultSizeCases('Chromium', classic, origin);
    if (wk) await defaultSizeCases('WebKit', wk, origin);
    await laptopCases('Chromium', classic, origin);
    if (wk) await laptopCases('WebKit', wk, origin);
    await wheelCases('Chromium', classic, origin);
    if (wk) await wheelCases('WebKit', wk, origin);
    await reviewStageCases('Chromium', classic, origin);
    if (wk) await reviewStageCases('WebKit', wk, origin);
    await claudeBrowserCase(classic, origin);
    await offCases(classic, origin);
    await phoneCase(overlay, origin);
    await clientCases(classic);
  } finally {
    await overlay.close(); await classic.close(); if (wk) await wk.close();
    server.close();
  }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed, ${checks} passed.`); process.exit(1); }
  console.log(`\ncalendar sheet fits the window: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });
