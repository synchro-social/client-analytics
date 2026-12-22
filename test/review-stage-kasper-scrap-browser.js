'use strict';
/*
 * KASPER'S SCRAP CLIP (owner's go 2026-12-08). Real browser, fully offline, the shared mocked backend of the review-stage
 * tests. In his second layout the top bar of a Calendar post carries "Scrap clip": it cannot be unsent, so the first press
 * only arms it in place ("Scrap it?") and writes nothing; a second press within four seconds writes one team-only
 * note "Kasper scrapped this clip." on the video and sets the video, thumbnail and caption to N/A (not Tweaks Needed, so no
 * editor gets work); left alone it disarms by itself. The client page, the SMM's page and the Alfred board never show it.
 */
const { chromium, webkit } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { SLUG, CLIENT, STAFF, open, openClient, inS, sleep } = require('./fixtures/review-stage-fixture.js');

const NOTE = 'Kasper scrapped this clip.';
const failures = [];
let engineName = '';
function expect(value, message) { message = '[' + engineName + '] ' + message; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function openKasper(type, origin, opt) {
  const browser = await type.launch();
  const t = await open(browser, origin, Object.assign({ stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, linkedParts: true, mergeComments: true, nativeReceipts: true }, opt || {}));
  t.browser = browser;
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && r.querySelector('[data-redo]')); }, null, { timeout: 30000 });
  await sleep(1200);
  return t;
}
const R = (page, fn, arg) => page.evaluate(([src, a]) => { const r = document.getElementById('svReviewStage').shadowRoot; return (0, eval)('(' + src + ')')(r, a); }, [fn.toString(), arg]);
const scrapOf = page => R(page, r => {
  const b = r.querySelector('#scrapBtn');
  if (!b) return null;
  const q = b.getBoundingClientRect(), close = r.querySelector('#closeBtn')?.getBoundingClientRect();
  return { label: b.getAttribute('aria-label') || b.textContent.replace(/\s+/g, ' ').trim(), armed: b.classList.contains('armed'), disabled: b.disabled, x: q.x, r: q.right, y: q.y, w: q.width, h: q.height, vw: innerWidth, closeBottom: close?.bottom, closeX: close?.x };
});
const card = t => t.state.cards.find(c => c.id === 'rs1');
const notes = t => ['video', 'graphic', 'caption'].flatMap(p => JSON.parse(card(t)[p + '_tweaks'] || '[]').filter(n => String(n.body || '').includes(NOTE)).map(n => Object.assign({ part: p }, n)));
const writes = t => t.state.upserts.length + t.state.gateway.length;

async function runEngine(type, origin) {
  {
    const t = await openKasper(type, origin, {});
    try {
      const b0 = await scrapOf(t.page);
      expect(!!b0 && /^Scrap clip$/.test(b0.label) && !b0.armed && !b0.disabled, 'Scrap clip is an icon at the top of the card (' + JSON.stringify(b0 && b0.label) + ')');
      expect(b0 && b0.x >= 0 && b0.r <= b0.vw + 0.5 && b0.h >= 24, 'it sits inside the window and is big enough to press');
      expect(b0 && Math.abs(b0.closeBottom - b0.y - b0.h) < 1 && b0.r < b0.closeX && b0.closeX - b0.r < 14, 'it sits just left of Close card, on one line');
      expect(await R(t.page, r => !r.querySelector('[data-rpop="card"]') && !/reviewed/.test(r.querySelector('#l2a').textContent)), 'no three dots menu and no count of reviewed parts');
      for (const [id, says] of [['closeBtn', /^Close card.*without approving or changing anything/], ['scrapBtn', /^Scrap clip.*to N\/A and tells the team/]]) {
        await t.page.mouse.move(5, 5); await sleep(300);
        const seen = () => R(t.page, (r, k) => { const c = r.querySelector('#' + k + 'Tip'), q = c.getBoundingClientRect(); return { on: getComputedStyle(c).visibility === 'visible', text: c.textContent, in: q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight }; }, id);
        const off = await seen(); await inS(t.page, '#' + id).hover(); await sleep(400); const on = await seen();
        expect(!off.on && on.on && on.in && says.test(on.text), id + ': the pointer on it says what it does (' + JSON.stringify(on) + ')');
      }
      const before = writes(t);
      await inS(t.page, '#scrapBtn').first().click();
      await sleep(700);
      const armed = await scrapOf(t.page);
      expect(armed && armed.armed && /Scrap it\?/.test(armed.label) && armed.r === b0.r && armed.closeX === b0.closeX, 'the first press arms it in place, and Close card does not move (' + JSON.stringify(armed && armed.label) + ')');
      expect(writes(t) === before && !notes(t).length, 'the first press writes nothing');
      await sleep(4400);
      const after = await scrapOf(t.page);
      expect(after && !after.armed && /^Scrap clip$/.test(after.label), 'left alone, it disarms by itself after four seconds');
      expect(writes(t) === before && !notes(t).length, 'a press that disarmed wrote nothing');
      for (const [where, away] of [
        ['the title', () => inS(t.page, '.l2h h2').first().click()],
        ['the page outside', () => t.page.mouse.click(3, 3)],
      ]) {
        await inS(t.page, '#scrapBtn').first().click(); await sleep(400);
        expect((await scrapOf(t.page)).armed, where + ': armed first');
        await away(); await sleep(300);
        expect(!(await scrapOf(t.page)).armed && writes(t) === before && !notes(t).length, 'a click on ' + where + ' takes the first press back');
      }
      await inS(t.page, '#scrapBtn').first().click(); await sleep(400);
      await inS(t.page, '#l2bar [data-chg="video"]').click(); await sleep(400);
      expect(!(await scrapOf(t.page)).armed && await R(t.page, r => !!r.querySelector('textarea')) && !notes(t).length, 'another button pressed in between does its own job, and Scrap starts over');
      await t.page.keyboard.press('Escape'); await sleep(400);
      await inS(t.page, '#scrapBtn').first().click(); await sleep(500);
      await inS(t.page, '#scrapBtn').first().click();
      for (let i = 0; i < 100 && !notes(t).length; i++) await sleep(100);
      await sleep(2000);
      const n = notes(t);
      expect(n.length === 1, 'the second press writes the note exactly once (' + n.length + ')');
      expect(n.length === 1 && n[0].part === 'video' && String(n[0].body).trim() === NOTE, 'the note is "Kasper scrapped this clip." on the video');
      expect(n.length === 1 && n[0].audience !== 'client' && !n[0].is_tweak, 'it is for the team only and is not a change request');
      const c = card(t);
      expect(c.video_status === 'N/A' && c.graphic_status === 'N/A' && c.caption_status === 'N/A', 'video, thumbnail and caption are all N/A (' + [c.video_status, c.graphic_status, c.caption_status].join(', ') + ')');
      expect(c.status === 'N/A', 'the card status reads N/A (' + c.status + ')');
      const nativeAll = Object.values(t.state.nativeRows || {}).map(r => r.status);
      expect(!nativeAll.includes('tweak'), 'no part went to Tweaks Needed (' + nativeAll.join(', ') + ')');
      const still = await R(t.page, r => !!r.querySelector('#scrapBtn') && !!r.querySelector('.finish'));
      await sleep(300);
      const _pop = await t.page.evaluate(() => Array.from(document.querySelectorAll('.sv-modal, [role="dialog"], .sv-notify-overlay')).filter(e => e.offsetParent !== null).map(e => e.className).join(','));
      expect(!_pop, 'no pop-up (' + _pop + ') is left to close after a scrap');
      expect(notes(t).length === 1, 'still one note after everything settled');
      expect(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    } finally { await t.browser.close(); }
  }
  // His one-at-a-time page (below 1360) and a phone: Scrap clip shows, fits inside the window, and works the same.
  for (const w of [1100, 390]) {
    const t = await openKasper(type, origin, { width: w });
    try {
      await sleep(500);
      const b0 = await scrapOf(t.page);
      expect(!!b0 && /^Scrap clip$/.test(b0.label), w + ' wide: Scrap clip shows (' + JSON.stringify(b0 && b0.label) + ')');
      expect(b0 && b0.x >= 0 && b0.r <= b0.vw + 0.5 && b0.h >= 24, w + ' wide: it sits inside the window and is big enough to press');
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(wide <= 1, w + ' wide: the page does not scroll sideways (' + wide + 'px)');
      await inS(t.page, '#scrapBtn').first().click(); await sleep(500);
      expect((await scrapOf(t.page)).armed && !notes(t).length, w + ' wide: the first press arms it and writes nothing');
      await inS(t.page, '#scrapBtn').first().click();
      for (let i = 0; i < 100 && !notes(t).length; i++) await sleep(100);
      await sleep(1500);
      expect(notes(t).length === 1 && card(t).video_status === 'N/A' && card(t).graphic_status === 'N/A' && card(t).caption_status === 'N/A', w + ' wide: the second press scraps the clip once');
      expect(!t.errors.length, w + ' wide: no page errors (' + t.errors.join(' | ') + ')');
    } finally { await t.browser.close(); }
  }
  // Keyboard: Enter arms, focus stays, a second Enter scraps once.
  {
    const t = await openKasper(type, origin, {});
    try {
      const before = writes(t);
      await inS(t.page, '#scrapBtn').focus();
      await t.page.keyboard.press('Enter'); await sleep(300); await t.page.keyboard.press('Escape'); await sleep(200);
      expect(!(await scrapOf(t.page)).armed && !notes(t).length && await R(t.page, r => !!r.activeElement && r.activeElement.id === 'scrapBtn'), 'Escape takes the first press back and stays on the button');
      await t.page.keyboard.press('Enter'); await sleep(500);
      const st = await R(t.page, r => { const a = r.activeElement; return { armed: r.querySelector('#scrapBtn').classList.contains('armed'), focused: !!(a && a.id === 'scrapBtn') }; });
      expect(st.armed && st.focused && writes(t) === before, 'keyboard: Enter arms it, focus stays, nothing is written (' + JSON.stringify(st) + ')');
      await t.page.keyboard.press('Enter');
      for (let i = 0; i < 100 && !notes(t).length; i++) await sleep(100);
      await sleep(1500);
      expect(notes(t).length === 1 && card(t).video_status === 'N/A', 'keyboard: a second Enter scraps once');
      expect(!t.errors.length, 'keyboard: no page errors (' + t.errors.join(' | ') + ')');
    } finally { await t.browser.close(); }
  }
  // Only Kasper's second layout: the client page and the SMM's never show it.
  {
    const browser = await type.launch();
    try {
      const c = await openClient(browser, origin, { flags: 'on' });
      await c.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('[data-ok]')); }, null, { timeout: 30000 }).catch(() => {});
      expect(await inS(c.page, '[data-ok]').count() > 0 && await inS(c.page, '#scrapBtn').count() === 0, 'client page: no Scrap clip');
      await c.ctx.close();
      const s = await open(browser, origin, { stage: 'smm', flags: 'on', staff: STAFF });
      await s.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
      await s.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await s.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
      await s.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
      await s.page.evaluate(() => onCalViewChange('smmreview'));
      await s.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('[data-ok]')); }, null, { timeout: 30000 }).catch(() => {});
      expect(await inS(s.page, '[data-ok]').count() > 0 && await inS(s.page, '#scrapBtn').count() === 0, 'SMM Review tab: no Scrap clip');
      await s.ctx.close();
    } finally { await browser.close(); }
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
      engineName = name;
      let probe = null;
      try { probe = await type.launch(); } catch (e) { probe = null; }
      if (!probe) {
        if (name === 'webkit' && process.env.KASPER_SCRAP_REQUIRE_WEBKIT === '1') expect(false, 'WebKit is required in this run but could not start');
        else console.log('(' + name + ' is not installed here: skipped)');
        continue;
      }
      await probe.close();
      console.log('===== ' + name + ' =====');
      await runEngine(type, origin);
    }
  } finally { server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });
