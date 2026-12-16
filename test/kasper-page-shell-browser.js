'use strict';
/*
 * KASPER'S TAB ON ITS OWN (owner request 2026-12-15).
 * Real browser, fully offline, the shared mocked backend of review-stage-browser.js (fictional client, cards, people).
 *
 *   - a hard refresh on #kasper never shows the SyncView header, the generic skeleton, the old Kasper page or the
 *     review page's grey tiles: a still screen first (the curtain), then the finished review page in one step;
 *   - the header lives in a side panel on the left, opened by the button in the thin rail; Escape, a click outside
 *     and a click on a nav item close it;
 *   - leaving Kasper's tab brings the normal header back at the top, coming back hides it again;
 *   - a client link never gets any of it, and a phone keeps its own header.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, openClient, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function expect(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

// Samples every frame from the first paint: what a person could see on that frame.
const FRAMES = () => {
  window.__frames = [];
  const vis = el => { if (!el) return false; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.right > 0 && b.left < innerWidth && b.bottom > 0 && b.top < innerHeight; };
  const tick = () => {
    const de = document.documentElement;
    const main = document.getElementById('mainWrap');
    const curtain = document.getElementById('svKCurtain');
    const curtainUp = !!curtain && vis(curtain) && !de.classList.contains('sv-kboot-out');
    const mainShown = !!main && document.body && getComputedStyle(main).visibility !== 'hidden' && !curtainUp;
    const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot;
    const app = r && r.getElementById('rsApp');
    const body = document.getElementById('kasperReviewBody');
    window.__frames.push({
      t: Math.round(performance.now()),
      header: vis(document.querySelector('header.header')),
      panelOpen: de.classList.contains('sv-kpanel-open'),
      curtainUp,
      curtainEl: !!curtain,
      mainShown,
      stageUp: !!(h && !h.hidden && r && r.querySelectorAll('.pn, #stepper > *').length),
      grey: !!(app && app.classList.contains('skel')),
      skeleton: !!(body && vis(body.querySelector('.sv-skel, [data-skeleton], .sv-loading-skeleton, [aria-label="Loading Kasper review"]'))),
      oldList: !!(body && vis(body.querySelector('#kasperWaitingWrap, .kasper-list, .kcard'))),
    });
    if (window.__frames.length < 900) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const stageUp = page => page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && !h.hidden && r.querySelectorAll('.pn, #stepper > *').length); }, null, { timeout: 30000 });
const headerBox = page => page.evaluate(() => { const b = document.querySelector('header.header').getBoundingClientRect(); return { x: Math.round(b.left), r: Math.round(b.right), y: Math.round(b.top), w: Math.round(b.width) }; });
const cls = page => page.evaluate(() => document.documentElement.className);

async function hardRefresh(browser, origin, o) {
  const t = await open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, expectNew: true, linkedParts: true, mergeComments: true }, o));
  // This browser has opened Kasper's tab before (what the head script reads to paint it before the admin check).
  await t.page.addInitScript(() => { try { localStorage.setItem('syncview_kasper_admin_seen', '1'); } catch (e) {} });
  await t.page.addInitScript(FRAMES);
  await t.page.goto(origin + '/index.html#kasper', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  if (!o.empty) await stageUp(t.page);
  await t.page.waitForFunction(() => !document.documentElement.classList.contains('sv-kboot'), null, { timeout: 15000 });
  await sleep(600);
  return t;
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      console.log('--- hard refresh on #kasper, ' + w + ' x ' + h + ' ---');
      const t = await hardRefresh(browser, origin, { width: w, height: h });
      const F = await t.page.evaluate(() => window.__frames);
      const firstMain = F.findIndex(f => f.mainShown);
      console.log('     frames: ' + F.length + ', still screen from frame ' + F.findIndex(f => f.curtainUp) + ', page shown from frame ' + firstMain + ' (' + (F[firstMain] ? F[firstMain].t : '-') + ' ms)');
      // A frame painted before the parser reaches the still screen shows only the page colour (the header is already
      // tucked away by then); from the first frame that has it, the still screen is up.
      const firstCurtain = F.findIndex(f => f.curtainEl);
      expect(F.length > 5 && firstCurtain >= 0 && F[firstCurtain].curtainUp && F.slice(0, firstCurtain).every(f => !f.header && !f.mainShown), w + ': the first frames are the still screen (or the bare page colour before it is parsed), not the app');
      expect(!F.some(f => f.header && !f.panelOpen), w + ': the SyncView header is never on screen during the boot');
      expect(firstMain > 0 && F[firstMain].stageUp, w + ': the page appears with the review page already drawn');
      const bad = F.filter(f => f.mainShown && (f.grey || f.skeleton || f.oldList || !f.stageUp));
      expect(bad.length === 0, w + ': once the page shows, no skeleton, grey tiles or old page on any frame (' + bad.length + ' frames: ' + JSON.stringify(bad[0] || null) + ')');
      expect(F.slice(firstMain).every(f => f.mainShown), w + ': the page never goes back under the still screen once shown');
      const c = await cls(t.page);
      expect(/\bsv-kpage\b/.test(c) && !/\bsv-kboot\b/.test(c), w + ': the page is marked as Kasper\'s own and the boot screen is gone (' + c + ')');
      expect(t.errors.length === 0, w + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    console.log('--- an empty queue: the still screen gives way to "All caught up", not to a skeleton ---');
    {
      const t = await hardRefresh(browser, origin, { empty: true, state: { cards: [], upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
      const F = await t.page.evaluate(() => window.__frames);
      const firstMain = F.findIndex(f => f.mainShown);
      const caught = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage')?.shadowRoot; return /All caught up/.test(((r && r.textContent) || '') + document.getElementById('mainWrap').textContent); });
      console.log('     page shown at ' + (F[firstMain] ? F[firstMain].t : '-') + ' ms');
      expect(firstMain > 0 && F[firstMain].t < 4000, 'empty: the still screen lifts within 4 s (' + (F[firstMain] ? F[firstMain].t : '-') + ' ms)');
      expect(caught, 'empty: the page says All caught up');
      expect(!F.some(f => f.mainShown && (f.grey || f.skeleton || f.oldList)), 'empty: no skeleton, grey tiles or old page once the page shows');
      expect(!F.some(f => f.header && !f.panelOpen), 'empty: the header never shows');
      expect(t.errors.length === 0, 'empty: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    console.log('--- the side panel ---');
    {
      const t = await hardRefresh(browser, origin, {});
      const p = t.page;
      let hb = await headerBox(p);
      expect(hb.r <= 0, 'closed: the header is off screen to the left (' + JSON.stringify(hb) + ')');
      const rail = await p.evaluate(() => { const b = document.getElementById('svKRailBtn').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), x: Math.round(b.left), expanded: document.getElementById('svKRailBtn').getAttribute('aria-expanded'), radius: getComputedStyle(document.getElementById('svKRailBtn')).borderTopLeftRadius }; });
      expect(rail.w > 20 && rail.h > 20 && rail.x >= 0 && rail.x < 40 && rail.expanded === 'false', 'the rail button is on screen at the left edge, collapsed (' + JSON.stringify(rail) + ')');
      expect(parseFloat(rail.radius) < rail.h / 2, 'the rail button is not a pill or a circle (' + rail.radius + ')');
      await p.click('#svKRailBtn');
      await sleep(400);
      hb = await headerBox(p);
      expect(hb.x >= 0 && hb.x < 20 && hb.w > 200, 'the button opens the header as a panel on the left (' + JSON.stringify(hb) + ')');
      expect(await p.evaluate(() => document.getElementById('svKRailBtn').getAttribute('aria-expanded')) === 'true', 'the button says the panel is open');
      const nav = await p.evaluate(() => { const a = document.getElementById('navCalendar').getBoundingClientRect(), b = document.getElementById('navToday').getBoundingClientRect(); return { stacked: a.top > b.top + 10 && Math.abs(a.left - b.left) < 4 }; });
      expect(nav.stacked, 'the nav items are stacked in the panel');
      await p.keyboard.press('Escape');
      await sleep(400);
      expect((await headerBox(p)).r <= 0, 'Escape closes the panel');
      await p.click('#svKRailBtn'); await sleep(400);
      await p.mouse.click(1000, 450); await sleep(400);
      expect((await headerBox(p)).r <= 0, 'a click outside the panel closes it');
      await p.click('#svKRailBtn'); await sleep(400);
      await p.click('#navCalendar'); await sleep(1200);
      hb = await headerBox(p);
      const c = await cls(p);
      expect(!/\bsv-kpage\b/.test(c) && !/\bsv-kpanel-open\b/.test(c), 'a nav item closes the panel and leaves Kasper\'s page (' + c + ')');
      expect(hb.x === 0 && hb.y <= 2 && hb.w > 1000, 'on another tab the normal header is back across the top (' + JSON.stringify(hb) + ')');
      expect(await p.evaluate(() => getComputedStyle(document.getElementById('svKRail')).display) === 'none', 'on another tab the rail is gone');
      await p.evaluate(() => navTo('kasper')); await sleep(1500);
      expect(/\bsv-kpage\b/.test(await cls(p)) && (await headerBox(p)).r <= 0, 'back on Kasper\'s tab the header is tucked away again, with no boot screen');
      expect(!/\bsv-kboot\b/.test(await cls(p)), 'switching tabs inside the app never brings the boot screen back');
      expect(t.errors.length === 0, 'panel: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    console.log('--- a phone keeps its own header ---');
    {
      const t = await hardRefresh(browser, origin, { width: 390, height: 844 });
      expect(await t.page.evaluate(() => getComputedStyle(document.getElementById('svKRail')).display) === 'none', '390 wide: no rail');
      expect(await t.page.evaluate(() => getComputedStyle(document.getElementById('mainWrap')).visibility) !== 'hidden', '390 wide: the page is never hidden behind a boot screen');
      expect(t.errors.length === 0, 'phone: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    console.log('--- a client link ---');
    {
      const t = await openClient(browser, origin, {});
      await sleep(2500);
      const c = await cls(t.page);
      expect(!/\bsv-kpage\b|\bsv-kboot\b/.test(c), 'a client link is never marked as Kasper\'s page (' + c + ')');
      expect(await t.page.evaluate(() => getComputedStyle(document.getElementById('svKRail')).display) === 'none', 'a client link has no rail');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\nkasper-page-shell: ' + checks + ' checks, ' + (failures.length ? failures.length + ' FAILED' : 'all passed'));
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
