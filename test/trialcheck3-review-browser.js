'use strict';
/*
 * Trialcheck3 (third audit of the trial version card, 20 Nov 2026), the review pages. IN A REAL BROWSER, fully offline,
 * on the shared review fixture (fictional client, cards and tokens); trial-reels is answered by its own rules
 * (test/helpers/trialcheck-lib.js). On a v2 trial card:
 *   R1. approving ONE PART of Version B (its thumbnail) keeps Version B on screen while B still waits for this reviewer
 *       (SMM's Review tab, Kasper's Review Session, Kasper's second layout). Before, the page jumped to Version A, so
 *       the next "Approve caption" was Version A's;
 *   R2. the change box opened from a version's Thumbnail or Caption names that version, as the video's box does. In
 *       Kasper's second layout the box stays open when another version is put on stage, and its words still go to
 *       the version it was opened on: the box must say which;
 *   R3. on the client's link, a version the client approved stays in the version switch, marked approved. Before, it
 *       vanished from the switch as soon as it was approved;
 *   R4. a version that uses Version A's thumbnail and caption, once its video is approved by the SMM (or Kasper), does
 *       not read "With the team: the SMM looks at Version C first" to that same reviewer;
 *   R5. choosing a version with the keyboard (Enter on its tab) keeps the focus on that tab. Before, the focus fell
 *       back to the page body;
 *   R6. between a phone and a desktop width (a tablet upright, a phone on its side) the previous / next version arrows
 *       stay on the screen and the page does not scroll sideways;
 *   R7. a change sent for a version that was dropped elsewhere meanwhile: the page says so in plain words and reads
 *       the card again (the dropped version's tab goes). Before, it went on showing "Change asked on Version B";
 *   R8. Kasper's second layout at 1440: "Approve A's thumbnail" and "Approve A's caption" stay on one line inside
 *       their button (they were squeezed to three lines beside a 36px box);
 *   R9. Kasper's second layout at 1440: the change box's "Ask for change" button stays inside the box (any card).
 *   - no page errors.
 */
const PW = require('playwright');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const FX = require('./fixtures/review-stage-fixture.js');
const L = require('./helpers/trialcheck-lib');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const T0 = new Date(Date.now() - 3600000).toISOString();
const WORDS = 'Words typed for this version, fixture.';

(async () => {
  const R = await L.rules();
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await PW[ENGINE].launch(); } catch (e) {
    if (process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1') { console.error('FAIL  ' + ENGINE + ' could not start'); process.exit(1); }
    console.log('trialcheck3-review-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
  }
  const part = (...st) => Object.assign(R.V.emptyPart(), st.includes('smm') ? { smm_ok_at: T0 } : {}, st.includes('kasper') ? { kasper_ok_at: T0 } : {});
  const all = (...st) => ({ video: part(...st), thumbnail: part(...st), caption: part(...st) });
  const errors = [];
  /* o: width, height, layout2 (Kasper's second layout), inherit (letters that use Version A's thumbnail and caption). */
  async function board(mode, o) {
    o = o || {};
    const width = o.width || 1440;
    const flagValues = Object.assign({ trial_reels_pages: { clients: [FX.SLUG] }, trial_versions_v2: { clients: [FX.SLUG] } }, o.layout2 ? { review_stage_kasper_layout2: { all: true } } : {});
    const S = mode === 'smm' ? 'For SMM Approval' : mode === 'kasper' ? 'Kasper Approval' : 'Client Approval';
    const before = mode === 'smm' ? [] : mode === 'kasper' ? ['smm'] : ['smm', 'kasper'];
    const t = await FX.open(browser, origin, Object.assign({ stage: mode, flags: 'on', flagValues, linkedParts: true, width, height: o.height || (width < 600 ? 844 : 900) }, mode !== 'client' ? { staff: FX.STAFF } : {}));
    t.state.cards.forEach((c) => { const s = c.id === 'rs1' ? S : 'Approved'; c.status = s; c.video_status = s; c.graphic_status = s; c.caption_status = s; });
    const card = t.state.cards.find((c) => c.id === 'rs1');
    const M = L.trialModel(R, { postId: 'rs1', slug: FX.SLUG, card: () => card, mainLink: () => String(card.asset_url || '') });
    M.enabled = true;
    M.versions = ['A', 'B', 'C'].map((l, i) => M.row(l, i === 0 ? card.asset_url : L.LINK(l), Object.assign({ parts: all(...before), updated_at: T0 },
      l === 'A' || (o.inherit || []).includes(l) ? {} : { thumbnail_url: 'https://media.fixture.test/poster-l.png', caption: 'Version ' + l + ' own words, fixture.' })));
    t.M = M;
    t.page.on('pageerror', (e) => errors.push(mode + ' ' + width + ': ' + String(e && e.message || e).slice(0, 300)));
    await t.ctx.route('**/functions/v1/trial-reels', (route) => M.handle(route, mode === 'client' ? 'client' : 'staff'));
    if (mode === 'client') await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: FX.CLIENT, v: 'calendar', t: FX.TOKEN }), { waitUntil: 'domcontentloaded' });
    else if (mode === 'kasper') {
      await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate((name) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, FX.CLIENT);
    } else {
      await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate((name) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, FX.CLIENT);
      await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
      await t.page.evaluate(() => onCalViewChange('smmreview'));
    }
    // The trial read has landed once the version switch is drawn (the tiles' switch in Kasper's second layout).
    await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('[data-trv-go], [data-trk-go]')); }, null, { timeout: 30000 }).catch(() => {});
    await L.sleep(1500);
    t.st = t.page.locator('#svReviewStage');
    t.go = (l) => t.st.locator('[data-trv-go="' + l + '"], [data-trk-go="' + l + '"]').locator('visible=true').first();
    return t;
  }
  const step = async (t, name) => { await t.st.locator('button.stp').filter({ hasText: name }).first().click(); await L.sleep(700); };
  /* What is on screen: the version whose tab is pressed, every tab's accessible name, the stage's words, the change box. */
  const look = (t) => t.page.evaluate(() => {
    const r = document.getElementById('svReviewStage').shadowRoot;
    const vis = (e) => !!e && e.getClientRects().length > 0;
    const tx = (e) => (e ? (e.innerText || e.textContent || '') : '').replace(/\s+/g, ' ').trim();
    const tabs = [...r.querySelectorAll('[data-trv-go], [data-trk-go]')].filter(vis);
    const on = tabs.find((b) => b.getAttribute('aria-pressed') === 'true');
    const box = [...r.querySelectorAll('.cbox')].filter(vis).find((b) => b.querySelector('.b-send-chg'));
    const send = box && box.querySelector('.b-send-chg');
    let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    const ov = document.getElementById('confirmOverlay');
    return { on: on ? (on.dataset.trvGo || on.dataset.trkGo) : '', letters: [...new Set(tabs.map((b) => b.dataset.trvGo || b.dataset.trkGo))].join(''),
      names: Object.fromEntries(tabs.map((b) => [b.dataset.trvGo || b.dataset.trkGo, b.getAttribute('aria-label') || tx(b)])),
      text: tx(r.querySelector('.rs') || r), box: box ? tx(box) : null,
      sendPast: box && send ? Math.round(send.getBoundingClientRect().right - box.getBoundingClientRect().right) : null,
      focus: a ? (a.dataset && (a.dataset.trvGo || a.dataset.trkGo) ? 'tab ' + (a.dataset.trvGo || a.dataset.trkGo) : a.tagName.toLowerCase()) : '',
      partOk: [...r.querySelectorAll('[data-okp]')].filter(vis).map((b) => { const lbl = [...b.querySelectorAll('span')].filter(vis).pop() || b; const bb = b.getBoundingClientRect(), lb = lbl.getBoundingClientRect(); return { t: tx(b), h: Math.round(bb.height), spill: Math.round(lb.right - bb.right) }; }),
      arrows: [...r.querySelectorAll('.trv-arr')].filter(vis).map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }),
      wide: document.documentElement.scrollWidth - window.innerWidth,
      notice: ov && ov.classList.contains('active') ? tx(ov) : '' };
  });
  try {
    // ---- R1: one part of Version B approved; Version B stays on screen ----------------------------------------------
    for (const [mode, o] of [['smm', {}], ['smm', { width: 390 }], ['kasper', {}], ['kasper', { layout2: true }]]) {
      const label = (o.width || 1440) + 'px ' + mode + (o.layout2 ? ' second layout' : '');
      const t = await board(mode, o);
      await t.go('B').click(); await L.sleep(700);
      if (!o.layout2) await step(t, 'Thumbnail');
      const n = t.M.calls.length;
      await t.st.locator('[data-okp="graphic"]').locator('visible=true').first().click(); await L.sleep(2000);
      const call = t.M.calls.slice(n).find((c) => c.action === 'answer');
      const v = await look(t);
      ok(call && call.letter === 'B' && call.part === 'thumbnail', `${label} R1: "Approve Version B's thumbnail" approves that part of Version B (${call ? call.letter + ' ' + call.part : 'nothing sent'})`);
      ok(v.on === 'B', `${label} R1: Version B, which still waits for this reviewer, stays on screen after its thumbnail is approved (on ${v.on || 'none'})`);
      await t.ctx.close();
    }
    // ---- R2: the change box of a version's caption names the version ------------------------------------------------
    for (const [mode, o] of [['smm', {}], ['smm', { width: 390 }], ['client', {}]]) {
      const label = (o.width || 1440) + 'px ' + mode;
      const t = await board(mode, o);
      await t.go('B').click(); await L.sleep(700);
      await step(t, 'Caption');
      await t.st.locator('[data-chg="caption"]').locator('visible=true').first().click(); await L.sleep(800);
      const v = await look(t);
      ok(v.box !== null && /Version B/.test(v.box), `${label} R2: the change box opened on Version B's caption names Version B ("${String(v.box).slice(0, 60)}")`);
      await t.ctx.close();
    }
    {
      const t = await board('kasper', { layout2: true });
      await t.go('B').click(); await L.sleep(700);
      await t.st.locator('[data-chg="caption"]').locator('visible=true').first().click(); await L.sleep(800);
      await t.st.locator('textarea').locator('visible=true').first().fill(WORDS);
      await t.go('C').click(); await L.sleep(1500);
      const v = await look(t);
      const n = t.M.calls.length;
      await t.st.locator('.b-send-chg').locator('visible=true').first().click(); await L.sleep(1800);
      const call = t.M.calls.slice(n).find((c) => c.action === 'answer');
      ok(v.on === 'C' && v.box !== null && call && new RegExp('Version ' + call.letter).test(v.box),
        `1440px kasper second layout R2: with Version ${v.on} put on stage, the open caption box says which version its words go to (they went to Version ${call ? call.letter : '?'}; the box read "${String(v.box).slice(0, 50)}")`);
      // ---- R9 (same page): the box's send button is inside the box ----
      ok(v.sendPast !== null && v.sendPast <= 0, `1440px kasper second layout R9: the change box's Ask for change button is inside the box (${v.sendPast}px past its right edge)`);
      await t.ctx.close();
    }
    // ---- R3: the client's approved version stays in the switch ------------------------------------------------------
    for (const width of [1440, 390]) {
      const t = await board('client', { width });
      await t.go('B').click(); await L.sleep(700);
      await t.st.locator('[data-ok="video"]').locator('visible=true').first().click(); await L.sleep(2200);
      const v = await look(t);
      ok(t.M.versions.find((x) => x.letter === 'B').parts.video.client_ok_at, `${width}px client R3: Approve Version B approves Version B`);
      ok(/B/.test(v.letters) && /approved/i.test(v.names.B || ''), `${width}px client R3: the version the client approved stays in the switch, marked approved (switch shows ${v.letters || 'nothing'}${v.names.B ? ', B reads "' + v.names.B + '"' : ''})`);
      await t.ctx.close();
    }
    // ---- R4: a version that uses Version A's thumbnail and caption, approved by this reviewer ---------------------
    for (const mode of ['smm', 'kasper']) {
      const t = await board(mode, { inherit: ['C'] });
      await t.go('C').click(); await L.sleep(700);
      await t.st.locator('[data-ok="video"]').locator('visible=true').first().click(); await L.sleep(2200);
      await t.go('C').click(); await L.sleep(900);
      const v = await look(t);
      const said = (v.text.match(/With the team[^.]{0,40}/) || [''])[0];
      ok(v.on === 'C' && !said && !/with the team/i.test(v.names.C || ''), `1440px ${mode} R4: Version C, whose video this reviewer just approved, is not said to be "with the team" ("${said}", tab "${v.names.C || ''}")`);
      await t.ctx.close();
    }
    // ---- R5: the keyboard keeps its place on the version it chose --------------------------------------------------
    for (const [mode, o] of [['smm', {}], ['client', {}], ['kasper', { layout2: true }]]) {
      const t = await board(mode, o);
      await t.go('B').focus();
      await t.page.keyboard.press('Enter'); await L.sleep(1200);
      const v = await look(t);
      ok(v.on === 'B' && v.focus === 'tab B', `1440px ${mode}${o.layout2 ? ' second layout' : ''} R5: after Enter on Version B's tab the focus is still on it (on ${v.on}, focus on "${v.focus}")`);
      await t.ctx.close();
    }
    // ---- R6: a tablet upright and a phone on its side ----------------------------------------------------------------
    for (const mode of ['client', 'kasper']) for (const [width, height] of [[768, 1024], [844, 390]]) {
      const t = await board(mode, { width, height });
      const v = await look(t);
      const off = v.arrows.filter(([l, r]) => l < 0 || r > width);
      ok(v.wide <= 1, `${width}x${height} ${mode} R6: the page does not scroll sideways (${v.wide}px wider than the screen)`);
      ok(!off.length, `${width}x${height} ${mode} R6: the previous / next version arrows are on the screen, or not shown (${JSON.stringify(v.arrows)})`);
      await t.ctx.close();
    }
    // ---- R7: a change for a version that was dropped elsewhere meanwhile ---------------------------------------------
    for (const mode of ['smm', 'client']) {
      const t = await board(mode, {});
      await t.go('B').click(); await L.sleep(700);
      await t.st.locator('[data-chg="video"]').locator('visible=true').first().click(); await L.sleep(800);
      await t.st.locator('textarea').locator('visible=true').first().fill(WORDS);
      t.M.versions.find((x) => x.letter === 'B').status = 'dropped';
      await t.st.locator('.b-send-chg').locator('visible=true').first().click(); await L.sleep(4500);
      const v = await look(t);
      ok(!/B/.test(v.letters) && !/Change asked on Version B/.test(v.text), `1440px ${mode} R7: the card is read again, so the dropped version's tab and its "Change asked" line are gone (switch shows ${v.letters}; ${/Change asked on Version B/.test(v.text) ? 'still says Change asked on Version B' : 'no stale line'})`);
      ok(/Version B/.test(v.notice) && !/version_dropped|\(code/i.test(v.notice), `1440px ${mode} R7: the page says in plain words that Version B was not marked as changed ("${v.notice.slice(0, 90)}")`);
      await t.ctx.close();
    }
    // ---- R8: Kasper's second layout, the part buttons' words -------------------------------------------------------
    {
      const t = await board('kasper', { layout2: true });
      const v = await look(t);
      if (process.env.TRIALCHECK3_SHOT) await t.page.screenshot({ path: process.env.TRIALCHECK3_SHOT });
      ok(v.partOk.length === 2 && v.partOk.every((b) => b.h <= 40 && b.spill <= 0), `1440px kasper second layout R8: "Approve A's thumbnail" and "Approve A's caption" stand on one line inside their buttons (${JSON.stringify(v.partOk)})`);
      await t.ctx.close();
    }
    ok(!errors.length, `no page errors (${errors.join(' | ')})`);
  } catch (e) { failures.push('threw: ' + (e && e.stack || e)); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(`\ntrialcheck3-review-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
