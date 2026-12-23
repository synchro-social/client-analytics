'use strict';
/*
 * PREVIOUS AND NEXT CARD IN THE NOTES VIEW (Sidney, 2026-12-14).
 *
 * "A left and right arrow to go to the next video in the calendar." In a real browser, fully offline (the review-stage
 * fixture, signed in as staff, the Sheet), this opens Notes on a card and asserts:
 *   - with the player, two arrows sit in the top corners of the video area (on a phone, halfway down its sides);
 *   - the right arrow opens the next card of the Sheet, the left one the card before, in the Sheet's own order;
 *   - on the first card the left arrow is greyed out, on the last the right one;
 *   - a card without a playable video gets the arrows in the Notes header instead;
 *   - opened from Month or Week (Sidney, 21 Dec 2026: Month is another way to see the Sheet), the arrows follow the small
 *     cards on screen, and not the days that wait out of sight beside the week or posts in a folded Unscheduled list;
 *   - no page errors.
 * SHOTS=<folder> also saves screenshots (desktop and phone, light and dark). Fails on main (no arrows).
 */
const path = require('node:path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, CLIENT, STAFF, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const SHOTS = process.env.SHOTS || '';

async function openSheet(browser, origin, o) {
  const t = await open(browser, origin, Object.assign({ stage: 'smm', staff: STAFF, flags: 'on', finished: true }, o));
  await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
  await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
  await t.page.evaluate(() => onCalViewChange('organizer'));
  await t.page.waitForFunction(() => document.querySelectorAll('#calStrip .cal-card[data-pid]').length > 2, null, { timeout: 15000 });
  return t;
}
const sheetOrder = page => page.evaluate(() => Array.from(document.querySelectorAll('#calStrip .cal-card[data-pid]:not(.is-blank)')).map(n => n.getAttribute('data-pid')));
const openPid = page => page.evaluate(() => { const m = document.getElementById('calCommentsModal'); return m ? m.getAttribute('data-feed-pid') : ''; });
const navState = page => page.evaluate(() => {
  const b = s => document.querySelector('#calCommentsOverlay.open .cal-notes-nav-btn[data-notes-step="' + s + '"]');
  const where = (document.querySelector('#calCommentsOverlay.open .cal-notes-nav') || { className: '' }).className;
  const prev = b(-1), next = b(1);
  const r = el => { if (!el) return null; const x = el.getBoundingClientRect(); return { x: Math.round(x.left), y: Math.round(x.top), w: Math.round(x.width), h: Math.round(x.height), radius: getComputedStyle(el).borderTopLeftRadius }; };
  const st = document.getElementById('calNotesStage'); const sr = st && !st.hidden ? st.getBoundingClientRect() : null;
  return { where, prev: prev ? { disabled: prev.disabled, box: r(prev) } : null, next: next ? { disabled: next.disabled, box: r(next) } : null, stage: sr ? { x: Math.round(sr.left), y: Math.round(sr.top), w: Math.round(sr.width), h: Math.round(sr.height) } : null };
});
async function openNotes(page, pid) {
  await page.evaluate(id => openCalComments(id), pid);
  await page.waitForFunction(id => { const m = document.getElementById('calCommentsModal'); return m && m.getAttribute('data-feed-pid') === id && document.querySelector('#calCommentsOverlay.open'); }, pid, { timeout: 8000 });
  await sleep(500);
}
async function theme(page, mode) { await page.evaluate(m => { document.documentElement.setAttribute('data-theme', m); try { localStorage.setItem('syncview_theme', m); } catch (e) {} if (typeof applyTheme === 'function') applyTheme(m); }, mode); await sleep(250); }
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    for (const [label, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
      console.log('--- staff Sheet, ' + label + ' ---');
      const t = await openSheet(browser, origin, { width: w, height: h });
      const order = await sheetOrder(t.page);
      expect(order.length >= 3, label + ': the Sheet shows ' + order.length + ' cards');
      // A card in the middle: both arrows, in the video area.
      await openNotes(t.page, order[1]);
      let s = await navState(t.page);
      expect(/is-stage/.test(s.where), label + ': with the player, the arrows are in the video area (' + s.where + ')');
      expect(s.prev && !s.prev.disabled && s.next && !s.next.disabled, label + ': a middle card has both arrows working');
      expect(s.prev && s.prev.box.radius !== '50%' && parseFloat(s.prev.box.radius) <= 8, label + ': square corners like the status bars, not a pill (' + (s.prev && s.prev.box.radius) + ')');
      if (s.stage && s.prev && s.next) {
        expect(s.prev.box.x < s.stage.x + 40 && s.next.box.x + s.next.box.w > s.stage.x + s.stage.w - 40, label + ': left arrow at the left edge, right arrow at the right edge');
        if (label === 'desktop') expect(s.prev.box.y < s.stage.y + 40 && s.next.box.y < s.stage.y + 40, label + ': both at the top of the video area');
      }
      await shot(t.page, label + '-light');
      await theme(t.page, 'dark'); await shot(t.page, label + '-dark'); await theme(t.page, 'light');
      // Next and previous follow the Sheet.
      await t.page.locator('.cal-notes-nav-btn[data-notes-step="1"]').click();
      await t.page.waitForFunction(id => { const m = document.getElementById('calCommentsModal'); return m && m.getAttribute('data-feed-pid') === id; }, order[2], { timeout: 8000 }).catch(() => {});
      expect(await openPid(t.page) === order[2], label + ': the right arrow opens the next card of the Sheet');
      await sleep(300);
      await t.page.locator('.cal-notes-nav-btn[data-notes-step="-1"]').click();
      await t.page.waitForFunction(id => { const m = document.getElementById('calCommentsModal'); return m && m.getAttribute('data-feed-pid') === id; }, order[1], { timeout: 8000 }).catch(() => {});
      expect(await openPid(t.page) === order[1], label + ': the left arrow goes back to the card before');
      // The ends.
      await t.page.evaluate(() => closeCalComments());
      await openNotes(t.page, order[0]);
      s = await navState(t.page);
      expect(s.prev && s.prev.disabled && s.next && !s.next.disabled, label + ': on the first card the left arrow is greyed out');
      await t.page.evaluate(() => closeCalComments());
      await openNotes(t.page, order[order.length - 1]);
      s = await navState(t.page);
      expect(s.next && s.next.disabled && s.prev && !s.prev.disabled, label + ': on the last card the right arrow is greyed out');
      // A card with no playable video: the arrows move into the Notes header.
      await t.page.evaluate(() => closeCalComments());
      await t.page.evaluate(id => { const p = calState.posts.find(x => x.id === id); p.asset_url = ''; p.thumbnail_url = ''; }, order[1]);
      await openNotes(t.page, order[1]);
      s = await navState(t.page);
      expect(/is-head/.test(s.where) && s.prev && s.next, label + ': without a video, the arrows are in the Notes header (' + s.where + ')');
      await shot(t.page, label + '-no-video-light');
      await theme(t.page, 'dark'); await shot(t.page, label + '-no-video-dark'); await theme(t.page, 'light');
      expect(t.errors.length === 0, label + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
    // Unscheduled is folded until somebody opens it (Sidney, 22 Dec 2026): its posts join the walk only while it is open.
    for (const [view, tray] of [['month', ''], ['month', 'open'], ['week', '']]) {
      console.log('--- staff ' + view + (tray && ', Unscheduled open') + ' ---');
      const t = await openSheet(browser, origin, { width: 1440, height: 900, unscheduled: 'approved' });
      const small = away => t.page.evaluate(away => [...document.querySelectorAll('#calBody [data-preview-post]')].filter(n => (!!n.closest('[inert]') || !n.getClientRects().length) === away).map(n => n.dataset.previewPost), away);
      // The fixture's cards are dated 23, 25 and 28 October 2026: the view opens on their own month and week.
      await t.page.evaluate(v => { calState.monthCursor = '2026-10-01'; calState.weekCursor = '2026-10-19'; onCalViewChange(v); }, view);
      await t.page.waitForFunction(() => document.querySelectorAll('#calBody [data-preview-post]').length > 1 && !document.querySelector('#calStrip .cal-card'), null, { timeout: 15000 });
      if (tray) { await t.page.locator('.cal-unscheduled .cal-notyet-tog').click(); await sleep(300); }
      const order = await small(false), away = await small(true);
      expect(order.length >= 2 && (tray ? away.length === 0 : away.length > 0), view + ': shows ' + order.length + ' cards, with ' + away.length + ' out of sight');
      await openNotes(t.page, order[0]);
      const seen = [await openPid(t.page)];
      expect((await navState(t.page)).prev.disabled, view + ': on the first card the left arrow is greyed out');
      while (seen.length < 40 && !(await navState(t.page)).next.disabled) {
        await t.page.locator('.cal-notes-nav-btn[data-notes-step="1"]').click();
        await t.page.waitForFunction(was => document.getElementById('calCommentsModal').getAttribute('data-feed-pid') !== was, seen[seen.length - 1], { timeout: 8000 });
        seen.push(await openPid(t.page));
      }
      expect(seen.join() === order.join(), view + ': the right arrow walks the cards on screen in their order, and no other (' + seen.join() + ')');
      expect(t.errors.length === 0, view + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nNotes previous and next card: all passed');
})().catch(e => { console.error(e); process.exit(1); });
