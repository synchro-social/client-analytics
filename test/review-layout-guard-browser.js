'use strict';
/*
 * THE REVIEW BOARDS' LAYOUT GUARD (Layoutpass, OPEN_REPAIRS 714). Real built app, fully offline (the shared review
 * fixture: fictional client, cards, people and token). On 6 Nov 2026 Sidney saw "RedApprove" on Kasper's Review Session:
 * at 1920 with 125% Windows scaling (1536 CSS px) the video's Redo slid under its Approve, because the decision row's
 * side column could shrink below its two buttons. The player's bar had the same fault (Mute under Forward 5 seconds).
 * This guard checks the class, not the one case: at every width a laptop or desktop offers (1280 to 2560) and at
 * browser zoom or Windows scaling of 110, 125 and 150 percent (the window's CSS width divided by the zoom, drawn at that
 * pixel ratio), in light and dark, it walks the whole page with test/fixtures/layout-guard.js and fails on
 *   - two pressable controls whose boxes cross (a split button's caret on its own Approve is the one allowed),
 *   - a control cut off by a box that hides its overflow, or past the window's edge,
 *   - a control or a one-line text cut short with no tooltip carrying its full words,
 *   - a page that scrolls sideways.
 * Surfaces: Kasper's Review Session in his second layout (a vertical and a wide video, the Approve menu open, the
 * conversation with notes, a trial card with its version tiles), his one-at-a-time page below 1360, Messages and the
 * More menu; the client link's Review, Sheet, Month and Week, a post opened from Month (its own review window, every part), the
 * card view the Sheet opens with Notes and About this post (a reel and a carousel), and a phone. The thumbnail zoom (#2623) at every width and zoom: the picture is pressable where it shows,
 * has the zoom-in cursor, opens a viewer that fits the window with its X (and a carousel's "Open in Drive") clear of
 * each other, and Esc closes it. LAYOUT_GUARD_ENGINES=chromium,webkit picks the engines (both by default); CI requires WebKit
 * with LAYOUT_GUARD_REQUIRE_WEBKIT=1 (Kasper reviews on a Mac in Safari). LAYOUT_GUARD_FULL=1 runs every width at every
 * zoom in both themes (the pass the guard was built from); the default is a smaller grid that still crosses every
 * step of the decision row and the player's bar. LAYOUT_GUARD_SHOTS=<dir> saves a screenshot per surface and width.
 * Dates follow the fixture's own (no month is hard-coded here; Month opens on today's month).
 */
const fs = require('node:fs');
const path = require('node:path');
const PW = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, TOKEN, STAFF, open, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');
const { layoutScan } = require('./fixtures/layout-guard.js');

const FULL = process.env.LAYOUT_GUARD_FULL === '1';
const SHOTS = process.env.LAYOUT_GUARD_SHOTS || '';
const WIDTHS = FULL ? [1280, 1366, 1440, 1536, 1600, 1920, 2560] : [1280, 1366, 1440, 1536, 1600, 1920, 2560];
const ZOOMS = FULL ? [1, 1.1, 1.25, 1.5] : [1, 1.25, 1.5];
const THEMES = FULL ? [false, true] : [false];
const POPUPS = ['.rv-menu', '.apmenu', '.kasper-more-menu', '.sv-tip', '#globalTooltip', '.cal-comments-overlay', '#svThumbZoom'];
const failures = [];
let engine = '';
let checks = 0;
function expect(v, m) { checks++; m = '[' + engine + '] ' + m; if (!v) { failures.push(m); console.error('FAIL  ' + m); } }
const sizeOf = (W, z) => ({ width: Math.round(W / z), height: Math.round(W * 0.625 / z) });
/* The page has settled: it has the window's size, and nothing on it has moved for eight frames in a row, no finite
   animation runs and no part is being swapped. Counted in drawn frames, not in milliseconds: the player gets its new
   height one frame after its box has (195 _rsFit), and on a busy runner that frame came more than 450 ms later, so the
   scan measured a page that was still to be drawn (WebKit, 24 Dec 2026). Two equal readings are not enough either: they
   can both be from before that frame. A page that never settles is a failure of its own. */
async function settled(page, limit = 15000) {
  const size = page.viewportSize();
  return page.evaluate(({ width, limit }) => new Promise(resolve => {
    const start = performance.now();
    let last = '', same = 0, over = false;
    const end = v => { if (!over) { over = true; resolve(v); } };
    setTimeout(() => end(false), limit);
    const frame = () => {
      if (over) return;
      const roots = [], marks = [scrollX, scrollY, innerWidth, innerHeight];
      (function walk(root) { roots.push(root); for (const e of root.querySelectorAll('*')) if (e.shadowRoot) walk(e.shadowRoot); })(document);
      let busy = innerWidth !== width && performance.now() - start < 2000;   // a phone page may be laid out wider
      for (const root of roots) {
        if (root.querySelector('.view.swap, .l2g.swap')) busy = true;
        for (const a of root.getAnimations()) if (a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity) busy = true;
        for (const e of root.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width) marks.push(r.left.toFixed(1), r.top.toFixed(1), r.width.toFixed(1), r.height.toFixed(1)); }
      }
      const now = marks.join();
      same = !busy && now === last ? same + 1 : 0;
      last = now;
      if (same >= 8) end(true); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), { width: size.width, limit });
}
async function scan(page, o) {
  const still = await settled(page);
  return Object.assign(await page.evaluate(layoutScan, Object.assign({ popups: POPUPS }, o || {})), { still });
}
async function shot(page, name) { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, engine + '-' + name + '.png') }); }
function judge(where, r) {
  expect(r.still, where + ': the page stands still within 15 seconds');
  expect(!r.overlap.length, where + ': no two controls overlap (' + r.overlap.slice(0, 3).join(' | ') + ')');
  expect(!r.clipped.length, where + ': no control is cut off by its box (' + r.clipped.slice(0, 3).join(' | ') + ')');
  expect(!r.outside.length, where + ': no control past the window\'s edge (' + r.outside.slice(0, 3).join(' | ') + ')');
  expect(!r.truncated.length, where + ': nothing cut short without a tooltip (' + r.truncated.slice(0, 3).join(' | ') + ')');
  expect(!r.hscroll, where + ': the page does not scroll sideways (' + r.hscroll + ' px)');
  expect(r.count > 3, where + ': the page drew its controls (' + r.count + ')');
}
/* The scan still sees what it is for. Small pages with one planted fault each: what a scrolled page has taken behind a
   solid bar is out of sight, and every other overlap counts, also one that looks almost the same. And the wait ends
   only when a late move has happened. */
async function selfCheck(type) {
  const browser = await type.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage();
    const draw = async ({ bar = 'position:sticky;top:0;z-index:5;background:#fff', num = '', scroll = 60, other = false }) => {
      await page.setContent('<body style="margin:0;height:3000px;font:16px sans-serif"><div style="height:60px"></div>'
        + '<div style="height:40px;' + bar + '">' + (other ? '<span>Wed</span>' : '<button style="position:absolute;left:0;top:0;width:200px;height:40px">Review</button>') + '</div>'
        + '<div style="height:60px;padding:22px 0 0 20px;box-sizing:border-box;' + num + '">' + (other ? '<button style="margin-left:-20px">A post</button>' : '<span>5</span>') + '</div>'
        + '<button>One</button><button>Two</button><button>Three</button></body>');
      await page.evaluate(y => scrollTo(0, y), scroll);
      return (await scan(page)).overlap.length;
    };
    expect(await draw({ scroll: 100 }) === 0, 'self check: a number scrolled behind a solid bar is out of sight');
    expect(await draw({ scroll: 100, bar: 'position:sticky;top:0;z-index:5' }) > 0, 'self check: behind a see-through bar it counts');
    expect(await draw({ scroll: 100, bar: 'position:sticky;top:0;z-index:5;background:rgba(255,255,255,.5)' }) > 0, 'self check: behind a half see-through bar it counts');
    expect(await draw({ scroll: 100, num: 'position:relative;z-index:9' }) > 0, 'self check: a number painted over the bar counts');
    expect(await draw({ scroll: 0, num: 'margin-top:-40px' }) > 0, 'self check: a number under the bar of a page that is not scrolled counts');
    expect(await draw({ scroll: 10, bar: 'position:relative;z-index:5;background:#fff', num: 'margin-top:-40px' }) > 0, 'self check: a number under a bar that scrolls with the page counts');
    // The other way round: a post scrolled behind the bar with the weekday names.
    expect(await draw({ scroll: 115, other: true }) === 0, 'self check: a post scrolled behind the words of a solid bar is out of sight');
    expect(await draw({ scroll: 115, other: true, bar: 'position:sticky;top:0;z-index:5' }) > 0, 'self check: behind the words of a see-through bar it counts');
    expect(await draw({ scroll: 115, other: true, num: 'position:relative;z-index:9' }) > 0, 'self check: a post painted over the bar\'s words counts');
    await page.setContent('<body><button id="late" style="position:absolute;left:0;top:0">Late</button></body>');
    await page.evaluate(() => { let n = 0; const f = () => { if (++n === 6) document.getElementById('late').style.left = '90px'; else requestAnimationFrame(f); }; requestAnimationFrame(f); });
    expect(await settled(page) && await page.evaluate(() => document.getElementById('late').getBoundingClientRect().left) === 90, 'self check: the wait outlasts a move that comes six frames late');
    await page.evaluate(() => { let n = 0; const f = () => { document.getElementById('late').style.left = (n++ % 50) + 'px'; requestAnimationFrame(f); }; f(); });
    expect(!await settled(page, 1000), 'self check: a page that never stands still is reported');
  } finally { await browser.close(); }
}
const shadow = (page, fn, arg) => page.evaluate(([src, a]) => (0, eval)('(' + src + ')')(document.getElementById('svReviewStage').shadowRoot, a), [fn.toString(), arg]);

/* Thumbnail zoom (#2623): the picture is pressable where it shows (nothing lies over its middle), it says so with the
   zoom-in cursor, a click opens the full-screen viewer, the viewer's picture fits the window, its X (and a carousel's
   "Open in Drive") sit inside the window clear of each other, and Esc closes it. `sel` is looked up in the review
   page's shadow root when `inShadow`, else in the document. */
async function zoomCheck(t, where, sel, inShadow) {
  // Reaching the picture may scroll the page; put it back after, so the next scan sees the page as it opened.
  const scrollY = await t.page.evaluate(() => scrollY);
  try { await zoomCheckAt(t, where, sel, inShadow); } finally { await t.page.evaluate(y => scrollTo(0, y), scrollY); await sleep(150); }
}
async function zoomCheckAt(t, where, sel, inShadow) {
  const target = await t.page.evaluate(([q, sh]) => {
    const root = sh ? document.getElementById('svReviewStage').shadowRoot : document;
    const img = [...root.querySelectorAll(q)].find(i => !i.hidden && i.getAttribute('src') && i.getBoundingClientRect().width > 4);
    if (!img) return null;
    img.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = img.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = root.elementFromPoint(x, y);
    return { x, y, cursor: getComputedStyle(img).cursor, onTop: top === img, top: top ? top.tagName.toLowerCase() + '.' + String(top.className || '') : 'nothing' };
  }, [sel, !!inShadow]);
  expect(!!target, where + ': the thumbnail is on screen to zoom');
  if (!target) return;
  expect(target.onTop, where + ': nothing lies over the thumbnail\'s middle, so a click reaches it (' + target.top + ')');
  expect(target.cursor === 'zoom-in', where + ': the thumbnail shows the zoom-in cursor (' + target.cursor + ')');
  await t.page.mouse.click(target.x, target.y);
  const opened = await t.page.waitForFunction(() => { const o = document.getElementById('svThumbZoom'); return !!(o && o.classList.contains('open')); }, null, { timeout: 5000 }).then(() => true).catch(() => false);
  expect(opened, where + ': a click on the thumbnail opens the full-screen viewer');
  if (!opened) return;
  await t.page.waitForFunction(() => { const i = document.querySelector('#svThumbZoom .sv-tz-img'); return !!(i && i.complete && i.naturalWidth); }, null, { timeout: 5000 }).catch(() => null);
  await sleep(200);
  const v = await t.page.evaluate(() => {
    const o = document.getElementById('svThumbZoom'), W = innerWidth, H = innerHeight;
    const box = el => { if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; };
    const img = box(o.querySelector('.sv-tz-img')), x = box(o.querySelector('.sv-tz-x')), link = box(o.querySelector('.sv-tz-open'));
    const inside = b => !b || (b.l >= -0.5 && b.t >= -0.5 && b.r <= W + 0.5 && b.b <= H + 0.5);
    const cross = (a, b) => !!(a && b && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1);
    const ob = o.getBoundingClientRect();
    return { W, H, img, x, link, imgIn: inside(img), xIn: inside(x), linkIn: inside(link), xLink: cross(x, link), covers: ob.left <= 0 && ob.top <= 0 && ob.right >= W && ob.bottom >= H, sx: document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth };
  });
  const B = b => b ? Math.round(b.l) + ',' + Math.round(b.t) + '-' + Math.round(b.r) + ',' + Math.round(b.b) : 'none';
  expect(v.covers, where + ', viewer: it covers the whole window');
  expect(v.img && v.imgIn, where + ', viewer: the picture fits the window (' + B(v.img) + ' in ' + v.W + 'x' + v.H + ')');
  expect(v.x && v.xIn && v.x.w >= 24 && v.x.h >= 24, where + ', viewer: the X is inside the window and big enough to press (' + B(v.x) + ')');
  expect(v.linkIn && !v.xLink, where + ', viewer: "Open in Drive" (when shown) is inside the window and clear of the X (' + B(v.link) + ')');
  expect(v.sx <= 1, where + ', viewer: the page does not scroll sideways under it (' + v.sx + ' px)');
  await t.page.keyboard.press('Escape'); await sleep(250);
  const closed = await t.page.evaluate(() => { const o = document.getElementById('svThumbZoom'); return !(o && o.classList.contains('open')); });
  expect(closed, where + ': Esc closes the viewer');
}

async function kasper(type, origin, z, opt) {
  const browser = await type.launch();
  const t = await open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, linkedParts: true, mergeComments: true, nativeReceipts: true, thread: true, width: 1440, height: 900, context: { deviceScaleFactor: z } }, opt));
  t.browser = browser;
  if (opt.trial) await trialRoute(t);
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(n => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([n]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const r = document.getElementById('svReviewStage')?.shadowRoot; return !!(r && r.querySelector('.dec button, .rv-col button')); }, null, { timeout: 30000 });
  await sleep(1500);
  return t;
}
// A trial card (three versions) for Kasper's board, answered locally like the trial-reels function's list.
async function trialRoute(t) {
  const v = l => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: 'https://f.io/fixture-trial-' + l.toLowerCase(), revision: 0, updated_at: '2026-11-03T09:00:00.000Z', smm_ok_at: '2026-11-03T08:00:00.000Z', kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null, thumbnail_url: null, caption: null });
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const versions = ['A', 'B', 'C'].map(v);
  await t.ctx.route('**/functions/v1/trial-reels', async route => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '' });
    const shape = Object.assign({ enabled: true }, L.readShape(versions, { client: false, mainLink: versions[0].frame_url, cardStatus: 'Kasper Approval', card: { thumbnail_url: null, caption: null } }));
    // One client's list, or every client's (clients: 'all', what Kasper's queue asks).
    const cards = { rs1: shape }, all = (r.postDataJSON() || {}).action === 'list_many';
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(all ? { ok: true, clients: { [SLUG]: { cards } } } : { ok: true, cards }) });
  });
}

async function runKasper(type, origin) {
  for (const z of ZOOMS) for (const dark of THEMES) for (const orient of z === 1 || FULL ? ['p', 'l'] : ['p']) {
    const t = await kasper(type, origin, z, { dark, orient });
    try {
      for (const W of WIDTHS) {
        const s = sizeOf(W, z);
        await t.page.setViewportSize(s); await sleep(200);
        const where = 'Kasper ' + (orient === 'l' ? 'wide video' : 'vertical video') + (dark ? ' dark' : '') + ' ' + W + ' at ' + Math.round(z * 100) + '% (' + s.width + ' CSS px)';
        judge(where, await scan(t.page));
        if (z === 1) await shot(t.page, 'kasper-' + orient + (dark ? '-dark' : '') + '-' + W);
        // The thumbnail zoom on every width and zoom: in his second layout and on the one-at-a-time page (open its
        // Thumbnail step first there).
        if (!dark) {
          await shadow(t.page, r => { const b = r.querySelector('[data-step="graphic"]'); if (b && b.offsetParent) b.click(); });
          await settled(t.page);
          await zoomCheck(t, where + ', thumbnail zoom', '#bigthumbImg', true);
          await shadow(t.page, r => { const b = r.querySelector('[data-step="video"]'); if (b && b.offsetParent) b.click(); });
          await sleep(250);
        }
        // The Approve menu open on the video (its items cover the page under them, never each other).
        const opened = await shadow(t.page, r => { const b = r.querySelector('[data-pd="video"] [data-rpop^="more"], .dec [data-menu]'); if (b && b.offsetParent) { b.click(); return true; } return false; });
        if (s.width >= 1360 && orient === 'p') expect(opened, where + ', More opens for the video');
        if (opened) {
          await sleep(250);
          judge(where + ', Approve menu open', await scan(t.page));
          await shadow(t.page, r => { const s = r.querySelector('.rv-row [data-rpop^="more"][aria-expanded="true"], .split.open .sarr'); if (s) s.click(); });
          await sleep(150);
        }
      }
      if (z === 1 && !dark && orient === 'p') {
        // Messages, and the More menu open, at a laptop's widths.
        for (const W of [1366, 1536, 1920]) {
          await t.page.setViewportSize(sizeOf(W, 1));
          await t.page.evaluate(() => _kasperGotoTab('replies')); await sleep(900);
          judge('Kasper Messages ' + W, await scan(t.page));
          await shot(t.page, 'kasper-messages-' + W);
          await t.page.locator('[data-kasper-more-trigger]').click(); await sleep(300);
          judge('Kasper More menu open ' + W, await scan(t.page));
          await t.page.keyboard.press('Escape'); await sleep(200);
          await t.page.evaluate(() => _kasperGotoTab('review')); await sleep(900);
        }
      }
      expect(!t.errors.length, 'Kasper at ' + z + ': no page errors (' + t.errors.join(' | ') + ')');
    } finally { await t.browser.close(); }
  }
  // A trial card: the version tiles on the video's part.
  const t = await kasper(type, origin, 1, { flagValues: { trial_reels_pages: { clients: [SLUG] }, trial_versions_v2: { clients: [SLUG] } }, trial: true });
  try {
    await t.page.waitForFunction(() => !!document.getElementById('svReviewStage').shadowRoot.querySelector('.trs [data-trk-go], .trk'), null, { timeout: 15000 }).catch(() => null);
    const tiles = await shadow(t.page, r => r.querySelectorAll('.trs [data-trk-go], .trk').length);
    expect(tiles > 0, 'Kasper trial card: the version tiles show (' + tiles + ')');
    for (const W of WIDTHS) {
      await t.page.setViewportSize(sizeOf(W, 1)); await sleep(200);
      judge('Kasper trial card ' + W, await scan(t.page));
      await shot(t.page, 'kasper-trial-' + W);
    }
    expect(!t.errors.length, 'Kasper trial card: no page errors (' + t.errors.join(' | ') + ')');
  } finally { await t.browser.close(); }
}

// The client link with the finished posts (and a carousel) dated in TODAY's month, so Month and Week show them whatever
// the date (the shared fixture's finished posts carry fixed dates).
const pad = n => String(n).padStart(2, '0');
const thisMonth = d => { const n = new Date(); return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(d); };
async function openClient(browser, origin, opt) {
  const t = await open(browser, origin, Object.assign({ stage: 'client' }, opt));
  const done = t.state.cards.filter(c => c.status === 'Approved');
  done.forEach((c, i) => { c.scheduled_date = thisMonth(9 + i * 3); });
  t.state.cards.push({ id: 'rcar', client: SLUG, name: 'A carousel of four', status: 'Approved', order_index: 9, updated_at: '2026-10-10T12:00:00.000Z', scheduled_date: thisMonth(11), video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', asset_url: '', thumbnail_url: FOLDER, caption: 'Four slides, one calm week. Save this for Sunday and send it to a friend who plans on Mondays. A long caption, so About this post offers Show more and the card has to hold all of it.', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]', comments: [], graphic_comments: [], caption_comments: [] });
  // One more finished post on the LAST day of today's Monday-start week, so Week always has a control in its last
  // column whatever the date. Without it the guard only saw an edge spill when the month's fixed days happened to
  // fall late in the current week (main red on Mon 9 Nov, OPEN_REPAIRS 715).
  const sun = new Date(); sun.setDate(sun.getDate() + (7 - sun.getDay()) % 7);
  t.state.cards.push(Object.assign({}, done[0], { id: 'rsun', name: 'End of the week', order_index: 10, scheduled_date: sun.getFullYear() + '-' + pad(sun.getMonth() + 1) + '-' + pad(sun.getDate()) }));
  t.reel = done[0].name;
  t.reelId = done[0].id;
  await carouselRoutes(t);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  return t;
}
async function clientTab(t, v) {
  await t.page.evaluate(x => onCalViewChange(x), v);
  await t.page.waitForFunction(x => typeof calState === 'object' && calState.view === x, v, { timeout: 15000 });
  await sleep(800);
}
// A carousel card on the client link: a Drive folder as its thumbnail and no video, answered like thumbnail-folder-resolve.
const FOLDER = 'https://drive.google.com/drive/folders/FixtureCarouselFolder01';
async function carouselRoutes(t) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#7c2d12"/></svg>';
  await t.ctx.route('https://drive.google.com/thumbnail**', r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg }));
  await t.ctx.route('**/functions/v1/thumbnail-folder-resolve', r => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '' })
    : r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: true, enabled: true, state: 'ok', count: 4, has_video: false, first_file_id: 'FixtureCarouselFile1' }) }));
}
// Month opens a post in the client's own review page, in a window (195 _rsOneSync).
async function openWindow(t, name) {
  await clientTab(t, 'month');
  const pill = t.page.locator('.cal-month-pill', { hasText: name }).first();
  if (!await pill.count()) { if (process.env.LAYOUT_GUARD_DEBUG) console.log('pills: ' + await t.page.evaluate(() => [...document.querySelectorAll('.cal-month-pill')].map(e => e.textContent.trim()).join(' | '))); return false; }
  await pill.locator('.cal-month-pill-thumb').click();
  await t.page.waitForSelector('#svReviewStage.one', { timeout: 10000 }).catch(() => null);
  await sleep(900);
  return await t.page.locator('#svReviewStage.one').isVisible();
}
async function closeWindow(t) {
  await t.page.keyboard.press('Escape');
  await t.page.waitForFunction(() => !document.querySelector('#svReviewStage.one'), null, { timeout: 5000 }).catch(() => null);
  await sleep(300);
}
// The card view with Notes and About this post is what the Sheet's Notes button opens.
async function openCard(t, name) {
  await clientTab(t, 'organizer');
  const card = t.page.locator('.cal-card[data-pid="' + (name === t.reel ? t.reelId : 'rcar') + '"]');
  if (!await card.count()) return false;
  await card.locator('.cal-foot-tweaks').click();
  await t.page.waitForSelector('#calCommentsModal.active, #calNotesShell', { timeout: 10000 }).catch(() => null);
  await sleep(900);
  return true;
}
async function closeCard(t) { const c = t.page.locator('.cal-comments-close'); if (await c.count() && await c.first().isVisible()) { await c.first().click(); await sleep(300); } }

async function runClient(type, origin) {
  for (const z of ZOOMS) for (const dark of THEMES) {
    const browser = await type.launch();
    const t = await openClient(browser, origin, { flags: 'on', tab: 'review', finished: true, thread: true, dark, width: 1440, height: 900, context: { deviceScaleFactor: z } });
    try {
      await waitNew(t); await sleep(1200);
      for (const v of ['review', 'organizer', 'month', 'week']) {
        await clientTab(t, v);
        for (const W of WIDTHS) {
          const s = sizeOf(W, z);
          await t.page.setViewportSize(s); await sleep(200);
          const where = 'client ' + (v === 'organizer' ? 'Sheet' : v[0].toUpperCase() + v.slice(1)) + (dark ? ' dark' : '') + ' ' + W + ' at ' + Math.round(z * 100) + '% (' + s.width + ' CSS px)';
          judge(where, await scan(t.page));
          if (z === 1) await shot(t.page, 'client-' + v + (dark ? '-dark' : '') + '-' + W);
          if (v === 'review' && !dark) {
            await shadow(t.page, r => { const b = r.querySelector('[data-step="graphic"]'); if (b && b.offsetParent) b.click(); });
            await settled(t.page);
            await zoomCheck(t, where + ', thumbnail zoom', '#bigthumbImg', true);
            await shadow(t.page, r => { const b = r.querySelector('[data-step="video"]'); if (b && b.offsetParent) b.click(); });
            await sleep(250);
          }
        }
      }
      // Month opened in a laptop's window, as a person opens it: late in a month it scrolls down to today's week, and the
      // weeks above go behind the bars at the top.
      await t.page.setViewportSize(sizeOf(1280, z));
      await clientTab(t, 'review');
      await clientTab(t, 'month');
      judge('client Month opened at 1280, ' + Math.round(z * 100) + '%' + (dark ? ' dark' : ''), await scan(t.page));
      await t.page.evaluate(() => scrollTo(0, 60));
      judge('client Month scrolled a little at 1280, ' + Math.round(z * 100) + '%' + (dark ? ' dark' : ''), await scan(t.page));
      expect(!t.errors.length, 'client at ' + z + ': no page errors (' + t.errors.join(' | ') + ')');
    } finally { await browser.close(); }
  }
  // A post opened from Month, on each of its parts, then the card view (a reel and a carousel) with Notes and About this post, at laptop widths and on a phone.
  for (const [W, phone] of [[1280, false], [1536, false], [1920, false], [390, true]]) {
    const browser = await type.launch();
    const t = await openClient(browser, origin, Object.assign({ flags: 'on', tab: 'review', finished: true, thread: true, width: W, height: phone ? 844 : Math.round(W * 0.625) }, phone ? { context: { isMobile: type.name() !== 'firefox', hasTouch: true, deviceScaleFactor: 3 } } : {}));
    try {
      await waitNew(t); await sleep(1200);
      if (phone) {
        judge('client Review on a phone', await scan(t.page));
        await shot(t.page, 'client-phone-review');
      }
      for (const name of [t.reel, 'A carousel of four']) {
        const kind = name.startsWith('A carousel') ? 'carousel' : 'reel';
        const win = await openWindow(t, name);
        expect(win, 'client window ' + W + ': "' + name + '" opens from Month');
        if (win) {
          const parts = await shadow(t.page, r => [...r.querySelectorAll('[data-step]')].filter(b => b.offsetParent).map(b => b.dataset.step));
          expect(parts.includes('graphic') && parts.includes('caption'), 'client window ' + W + ', ' + name + ': the picture and the caption are there (' + parts + ')');
          for (const part of parts) {
            await shadow(t.page, (r, k) => r.querySelector('[data-step="' + k + '"]').click(), part);
            await sleep(450);
            judge('client window ' + (phone ? 'phone' : W) + ', ' + name + ', ' + part, await scan(t.page));
            await shot(t.page, 'client-window-' + (phone ? 'phone' : W) + '-' + kind + '-' + part);
          }
          await closeWindow(t);
        }
        const opened = await openCard(t, name);
        expect(opened, 'client card view ' + W + ': "' + name + '" opens from the Sheet');
        if (!opened) continue;
        const about = await t.page.locator('.sv-car-about').count();
        expect(about === 1, 'client card view ' + W + ', ' + name + ': About this post shows (' + about + ')');
        judge('client card view ' + (phone ? 'phone' : W) + ', ' + name, await scan(t.page));
        await shot(t.page, 'client-card-' + (phone ? 'phone' : W) + '-' + (name.startsWith('A carousel') ? 'carousel' : 'reel'));
        if (name.startsWith('A carousel')) await zoomCheck(t, 'client card view ' + (phone ? 'phone' : W) + ', carousel, thumbnail zoom', '#calNotesStage .sv-car-frame img', false);
        const more = t.page.locator('.sv-car-more');
        if (await more.count() && await more.first().isVisible()) { await more.first().click(); await sleep(300); judge('client card view ' + (phone ? 'phone' : W) + ', ' + name + ', Show more', await scan(t.page)); }
        await closeCard(t);
      }
      expect(!t.errors.length, 'client card view ' + W + ': no page errors (' + t.errors.join(' | ') + ')');
    } finally { await browser.close(); }
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    const only = String(process.env.LAYOUT_GUARD_ENGINES || 'chromium,webkit').split(',').filter(Boolean);
    for (const name of only) {
      engine = name;
      const type = PW[name];
      let probe = null;
      try { probe = await type.launch(); } catch (e) { probe = null; }
      if (!probe) {
        if (name === 'webkit' && process.env.LAYOUT_GUARD_REQUIRE_WEBKIT === '1') expect(false, 'WebKit is required in this run but could not start');
        else console.log('(' + name + ' is not installed here: skipped)');
        continue;
      }
      await probe.close();
      console.log('===== ' + name + ' =====');
      const before = failures.length;
      await selfCheck(type);
      // Side by side: both mostly wait, and every scan waits for its own page to stand still, so a busy machine only makes
      // it slower. Kasper's boards and the client link share nothing but the file server.
      await Promise.all([runKasper(type, origin), runClient(type, origin)]);
      console.log(name + ': ' + (failures.length - before) + ' failure(s)');
    }
  } finally { server.close(); }
  console.log(checks + ' checks');
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });
