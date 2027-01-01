'use strict';
/*
 * KASPER'S TAB ON ITS OWN (owner request 2026-12-15).
 * Real browser, fully offline, the shared mocked backend of review-stage-browser.js (fictional client, cards, people).
 *
 *   - a hard refresh on #kasper never shows the SyncView header, the generic skeleton, the old Kasper page or the
 *     review page's grey tiles: a loading frame first (the curtain), then the finished review page in one step;
 *   - the header lives in a side panel on the left, opened by the button in the thin rail; Escape, a click outside
 *     and a click on a nav item close it;
 *   - leaving Kasper's tab brings the normal header back at the top, coming back hides it again;
 *   - a client link never gets any of it, and a phone keeps its own header.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, openClient, readAgain, sleep } = require('./fixtures/review-stage-fixture.js');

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
    const box = el => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return [b.left, b.top, b.right, b.bottom].map(Math.round);
    };
    window.__frames.push({
      t: Math.round(performance.now()),
      header: vis(document.querySelector('header.header')),
      panelOpen: de.classList.contains('sv-kpanel-open'),
      curtainUp,
      tabIcons: curtainUp && Array.from(curtain.querySelectorAll('.sv-kc-tab:not(.sv-kc-more) svg')).filter(vis).length,
      player: box(curtainUp ? curtain.querySelector('.sv-kc-clip') : r?.querySelector('.fv-player')),
      art: curtainUp && Array.from(curtain.querySelectorAll('.sv-kc-preview svg')).filter(vis).length,
      motion: curtainUp && ['.sv-kc-thumb', '.sv-kc-preview > div', '.sv-kc-input'].every(sel => {
        const tile = Array.from(curtain.querySelectorAll(sel)).find(vis);
        return tile && getComputedStyle(tile, '::after').animationName === 'sv-shimmer-sweep';
      }),
      // This base is also the permanent visible color when motion is reduced.
      tone: curtainUp && ['.sv-kc-chat', '.sv-kc-input'].map(s => getComputedStyle(curtain.querySelector(s)).backgroundColor),
      stageTop: curtainUp ? curtain.querySelector('.sv-kc-stage')?.getBoundingClientRect().top : r?.querySelector('.card')?.getBoundingClientRect().top,
      card: box(curtainUp ? curtain.querySelector('.sv-kc-stage') : r?.querySelector('.card')),
      chat: box(curtainUp ? curtain.querySelector('.sv-kc-chat') : r?.querySelector('.chat')),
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
    for (const [w, h] of [[1440, 900], [1280, 800], [1359, 800], [1360, 800], [1024, 768], [960, 842]]) {
      console.log('--- hard refresh on #kasper, ' + w + ' x ' + h + ' ---');
      const t = await hardRefresh(browser, origin, { width: w, height: h });
      const F = await t.page.evaluate(() => window.__frames);
      const firstMain = F.findIndex(f => f.mainShown);
      console.log('     frames: ' + F.length + ', loading frame from frame ' + F.findIndex(f => f.curtainUp) + ', page shown from frame ' + firstMain + ' (' + (F[firstMain] ? F[firstMain].t : '-') + ' ms)');
      // A frame painted before the parser reaches the loading frame shows only the page colour (the header is already
      // tucked away by then); from the first frame that has it, the loading frame is up.
      const firstCurtain = F.findIndex(f => f.curtainEl);
      const waiting = F.filter(f => f.curtainUp);
      expect(waiting.length && waiting.every(f => f.tabIcons === 2 && f.art === (w >= 1360 ? 3 : 1) && f.motion),
        w + ': real inline icons and moving placeholders in all three areas from the first board frame');
      expect(Math.abs(waiting[0]?.stageTop - F[firstMain]?.stageTop) <= 1, w + ': the stage top edge stays put');
      for (const key of ['card', 'chat']) {
        const from = waiting[0]?.[key], to = F[firstMain]?.[key];
        expect(from && to && from.every((v, i) => Math.abs(v - to[i]) <= 1),
          w + ': the ' + key + ' keeps all four edges (' + from + ' to ' + to + ')');
      }
      expect(F.length > 5 && firstCurtain >= 0 && F[firstCurtain].curtainUp && F.slice(0, firstCurtain).every(f => !f.header && !f.mainShown), w + ': the first frames are the loading frame (or the bare page colour before it is parsed), not the app');
      expect(!F.some(f => f.header && !f.panelOpen), w + ': the SyncView header is never on screen during the boot');
      expect(firstMain > 0 && F[firstMain].stageUp, w + ': the page appears with the review page already drawn');
      const bad = F.filter(f => f.mainShown && (f.grey || f.skeleton || f.oldList || !f.stageUp));
      expect(bad.length === 0, w + ': once the page shows, no skeleton, grey tiles or old page on any frame (' + bad.length + ' frames: ' + JSON.stringify(bad[0] || null) + ')');
      expect(F.slice(firstMain).every(f => f.mainShown), w + ': the page never goes back under the loading frame once shown');
      const order = await t.page.evaluate(() => {
        const root = document.getElementById('svReviewStage').shadowRoot;
        const box = selector => root.querySelector(selector)?.getBoundingClientRect();
        const ask = box('[data-chg="video"]'), ok = box('[data-ok="video"]');
        return ask && ok && ask.right <= ok.left && Math.abs(ask.top - ok.top) <= 1;
      });
      expect(order, w + ': Request change and Approve stay together in reading order');
      const c = await cls(t.page);
      expect(/\bsv-kpage\b/.test(c) && !/\bsv-kboot\b/.test(c), w + ': the page is marked as Kasper\'s own and the boot screen is gone (' + c + ')');
      expect(t.errors.length === 0, w + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    for (const board of ['rocio', 'alfred']) {
      const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, fast: true, linkedParts: true, mergeComments: true, width: 1440, height: 900, dark: true });
      for (const c of t.state.cards) {
        c.status = board === 'rocio' ? 'Rocio Approval' : 'Alfred Review';
        c.graphic_status = c.status;
        c.caption_status = c.video_status = board === 'rocio' ? 'Approved' : c.status;
        c.graphic_url = c.thumbnail_url;
      }
      if (board === 'alfred') await t.page.emulateMedia({ reducedMotion: 'reduce' });
      await t.page.addInitScript(FRAMES);
      await t.page.addInitScript(name => {
        const timer = setInterval(() => { if (typeof wlMergeClientsFromSheet === 'function') { wlMergeClientsFromSheet([name]); clearInterval(timer); } }, 10);
      }, CLIENT);
      await t.page.goto(origin + '/index.html?board=' + board + '#kasper', { waitUntil: 'domcontentloaded' });
      await stageUp(t.page);
      await t.page.waitForFunction(() => !document.documentElement.classList.contains('sv-kboot'));
      const F = await t.page.evaluate(() => window.__frames);
      const first = F.find(f => f.curtainUp);
      expect(first && !!first.art && first.motion === (board !== 'alfred'), board + ': artwork on first frame, follows reduced motion');
      expect(first && first.header === (board === 'alfred'), board + ': keeps the correct header');
      const [panel, hint] = first.tone.map(rgb => rgb.match(/\d+/g).slice(0, 3).map(Number));
      expect(hint.every((v, i) => v >= panel[i] + 14), board + ': dark shapes stand out from the panel before the sweep starts');
      expect(!t.errors.length, board + ': no page errors');
      await t.ctx.close();
    }

    console.log('--- an empty queue: the loading frame gives way to "All caught up", not to a skeleton ---');
    {
      const t = await hardRefresh(browser, origin, { empty: true, state: { cards: [], upserts: [], gateway: [], flagReads: 0, orient: 'p', writeDelay: 0, writeFail: 0, native: {}, receipts: {}, writeAttempts: 0 } });
      const F = await t.page.evaluate(() => window.__frames);
      const firstMain = F.findIndex(f => f.mainShown);
      const caught = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage')?.shadowRoot; return /All caught up/.test(((r && r.textContent) || '') + document.getElementById('mainWrap').textContent); });
      console.log('     page shown at ' + (F[firstMain] ? F[firstMain].t : '-') + ' ms');
      expect(firstMain > 0 && F[firstMain].t < 4000, 'empty: the loading frame lifts within 4 s (' + (F[firstMain] ? F[firstMain].t : '-') + ' ms)');
      expect(caught, 'empty: the page says All caught up');
      expect(!F.some(f => f.mainShown && (f.grey || f.skeleton || f.oldList)), 'empty: no skeleton, grey tiles or old page once the page shows');
      expect(!F.some(f => f.header && !f.panelOpen), 'empty: the header never shows');
      const stage = t.page.locator('#svReviewStage');
      await t.page.setViewportSize({ width: 1600, height: 900 });
      await stage.locator('.ql-empty').waitFor({ timeout: 5000 });
      const heading = stage.locator('#recap h3');
      await t.page.evaluate(() => { _kasperState.rosterPending = true; _kasperPaintReview(); });
      await heading.filter({ hasText: /Checking for cards/ }).waitFor({ timeout: 4000 });
      expect(!/All caught up/.test(await heading.innerText()), 'pending: no false all clear before the roster arrives');
      await t.page.evaluate(() => { _kasperState.rosterPending = false; _kasperState.unloaded = ['fixture']; _kasperPaintReview(); });
      const retry = stage.locator('[data-qretry]');
      await retry.waitFor({ timeout: 4000 });
      expect(/load every card/.test(await heading.innerText()) && /missing/.test(await stage.locator('.ql-empty').innerText()), 'partial read: neither panel claims an empty queue');
      await retry.click();
      await stage.getByText('All caught up.').waitFor({ timeout: 6000 });
      expect(!await retry.count() && !t.state.upserts.length, 'retry: a fresh empty answer clears the warning without a write');
      expect(t.errors.length === 0, 'empty: no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    console.log('--- the first read fails: one message, not two ---');
    {
      const t = await open(browser, origin, { stage: 'kasper', layout2: true, flags: 'on', staff: STAFF, linkedParts: true });
      await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof navTo === 'function');
      await t.ctx.route('**/*', route => (['fetch', 'xhr'].includes(route.request().resourceType()) && /calendar|rest\/v1/.test(route.request().url()) ? route.abort() : route.fallback()));
      await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} wlMergeClientsFromSheet([name]); navTo('kasper'); }, CLIENT);
      await t.page.locator('#svReviewStage [data-qretry]').waitFor({ timeout: 30000 });
      await t.page.waitForFunction(() => !_kasperState.loading && _kasperState.error);
      const old = await t.page.evaluate(() => document.getElementById('kasperReviewBody').innerText.trim());
      expect(!/load the queue/i.test(old), 'first read fails: the Review Session says it, with no second message above it (' + old.slice(0, 60) + ')');
      await t.ctx.close();
    }

    console.log('--- a second read just after an empty answer ---');
    {
      const t = await open(browser, origin, { stage: 'kasper', layout2: true, flags: 'on', staff: STAFF, linkedParts: true });
      const cards = t.state.cards.splice(0);
      await t.page.addInitScript(FRAMES);
      await t.page.addInitScript(() => { localStorage.setItem('syncview_kasper_admin_seen', '1'); });
      await t.page.goto(origin + '/index.html#kasper', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => !!document.getElementById('svReviewStage')?.shadowRoot?.querySelector('#recap:not([hidden]) .rc-card') && !_kasperState.loading);
      t.state.cards.push(...cards);
      await t.page.evaluate(name => wlMergeClientsFromSheet([name]), CLIENT);
      await readAgain(t.page, 'kasper');
      await stageUp(t.page);
      await t.page.waitForFunction(() => !document.documentElement.classList.contains('sv-kboot'));
      const shown = await t.page.evaluate(() => window.__frames.filter(f => f.mainShown));
      expect(shown.length && shown.every(f => f.stageUp), 'second read: no flash of a false empty answer before the cards');
      await t.ctx.close();
    }

    for (const count of [1, 2]) {
      const t = await open(browser, origin, { stage: 'kasper', layout2: true, flags: 'on', staff: STAFF, linkedParts: true, width: 1440, height: 900 });
      for (const c of t.state.cards) {
        c.caption_status = 'Approved';
        c.graphic_status = count === 1 ? 'Approved' : c.status;
      }
      await t.page.addInitScript(FRAMES);
      await t.page.addInitScript(name => {
        localStorage.setItem('syncview_kasper_admin_seen', '1');
        const timer = setInterval(() => { if (typeof wlMergeClientsFromSheet === 'function') { wlMergeClientsFromSheet([name]); clearInterval(timer); } }, 10);
      }, CLIENT);
      await t.page.goto(origin + '/index.html#kasper', { waitUntil: 'domcontentloaded' });
      await stageUp(t.page);
      const hint = await t.page.evaluate(() => sessionStorage.getItem('sv-review-panes'));
      expect(hint === (count === 1 ? 'v' : 'vg'), count + ' part refresh: only the shape is remembered');
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await stageUp(t.page);
      await t.page.waitForFunction(() => !document.documentElement.classList.contains('sv-kboot'));
      await t.page.waitForFunction(() => window.__frames.some(f => f.mainShown && f.player && f.player[2] > f.player[0]));
      const f = await t.page.evaluate(() => window.__frames);
      const first = f.find(x => x.curtainUp);
      const last = f[f.length - 1];
      expect(first && first.art === count && last.stageUp && first.player.every((v, i) => Math.abs(v - last.player[i]) <= 1),
        count + ' part refresh: the right number of placeholders and the same player edges (' + first?.player + ' to ' + last.player + ')');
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
