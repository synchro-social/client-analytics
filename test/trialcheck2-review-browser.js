'use strict';
/*
 * Trialcheck2 (second audit of the trial version card, 20 Nov 2026), the review pages. IN A REAL BROWSER, fully offline,
 * on the shared review fixture (fictional client, cards and tokens); trial-reels is answered by its own rules
 * (test/helpers/trialcheck-lib.js). On a v2 trial card, at 1440 and 390:
 *   R1. the client's link: words typed as a change for Version B and not sent come back after a reload ON VERSION B
 *       (the version is on screen and named in the box), and sending them asks the change on Version B. Before, the
 *       page opened on Version A and sent Version B's words as a change on Version A;
 *   R2. words kept for a version the team has since taken out are still there, and are aimed at the version on screen,
 *       which the box names;
 *   R3. the SMM's Review tab, Kasper's Review Session and the client link: the "Version B" label in the change box
 *       stands inside the box (it sat on the box's edge, its first letter cut by the rounded corner);
 *   R4. on a phone the SMM's change box keeps its Ask for change button inside the box (it ran 30px off the screen,
 *       on any card);
 *   - no sideways scroll, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('node:path');
const PW = require('playwright');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const FX = require('./fixtures/review-stage-fixture.js');
const L = require('./helpers/trialcheck-lib');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const T0 = new Date(Date.now() - 3600000).toISOString();
const WORDS = 'Make the hook faster on this one, fixture.';

(async () => {
  const R = await L.rules();
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await PW[ENGINE].launch(); } catch (e) {
    if (process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1') { console.error('FAIL  ' + ENGINE + ' could not start'); process.exit(1); }
    console.log('trialcheck2-review-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
  }
  const part = (...st) => Object.assign(R.V.emptyPart(), st.includes('smm') ? { smm_ok_at: T0 } : {}, st.includes('kasper') ? { kasper_ok_at: T0 } : {});
  const all = (...st) => ({ video: part(...st), thumbnail: part(...st), caption: part(...st) });
  async function go(t, mode) {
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
    await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && !h.hidden && h.shadowRoot && h.shadowRoot.textContent.length > 20); }, null, { timeout: 30000 }).catch(() => {});
    // The trial read has landed once the version switch is drawn.
    await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('[data-trv-go]')); }, null, { timeout: 15000 }).catch(() => {});
    await L.sleep(1200);
  }
  async function board(mode, width, before) {
    const flagValues = { trial_reels_pages: { clients: [FX.SLUG] }, trial_versions_v2: { clients: [FX.SLUG] } };
    const S = mode === 'smm' ? 'For SMM Approval' : mode === 'kasper' ? 'Kasper Approval' : 'Client Approval';
    const t = await FX.open(browser, origin, Object.assign({ stage: mode, flags: 'on', flagValues, linkedParts: true, width: mode === 'kasper' && width >= 1360 ? 1280 : width, height: width < 600 ? 844 : 900 }   /* Kasper's desktop run checks his strip: from 1360 up his page is the second layout (permanent since 15 Dec 2026) */, mode !== 'client' ? { staff: FX.STAFF } : {}));
    t.state.cards.forEach((c) => { const s = c.id === 'rs1' ? S : 'Approved'; c.status = s; c.video_status = s; c.graphic_status = s; c.caption_status = s; });
    const card = t.state.cards.find((c) => c.id === 'rs1');
    const M = L.trialModel(R, { postId: 'rs1', slug: FX.SLUG, card: () => card, mainLink: () => String(card.asset_url || '') });
    M.enabled = true;
    M.versions = ['A', 'B', 'C'].map((l, i) => M.row(l, i === 0 ? card.asset_url : L.LINK(l), Object.assign({ parts: all(...before), updated_at: T0 },
      l === 'A' ? {} : { thumbnail_url: 'https://media.fixture.test/poster-l.png', caption: 'Version ' + l + ' own words, fixture.' })));
    t.M = M; t.errors2 = [];
    t.page.on('pageerror', (e) => t.errors2.push(String(e && e.message || e).slice(0, 300)));
    await t.ctx.route('**/functions/v1/trial-reels', (route) => M.handle(route, mode === 'client' ? 'client' : 'staff'));
    await go(t, mode);
    return t;
  }
  const click = async (t, sel) => { await t.page.evaluate((s) => { const r = document.getElementById('svReviewStage').shadowRoot; const el = [...r.querySelectorAll(s)].filter((b) => b.getClientRects().length)[0]; if (el) { el.scrollIntoView({ block: 'center' }); el.click(); } }, sel); await L.sleep(900); };
  const press = async (t, src) => { const hit = await t.page.evaluate((src) => { const re = new RegExp(src); const r = document.getElementById('svReviewStage').shadowRoot; const el = [...r.querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.disabled).find((b) => re.test((b.innerText || '').replace(/\s+/g, ' ').trim())); if (el) { el.scrollIntoView({ block: 'center' }); el.click(); return true; } return false; }, src); await L.sleep(900); return hit; };
  const type = (t, text) => t.page.evaluate((text) => { const r = document.getElementById('svReviewStage').shadowRoot; const ta = [...r.querySelectorAll('textarea')].filter((x) => x.getClientRects().length)[0]; ta.focus(); ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  const look = (t) => t.page.evaluate(() => {
    const r = document.getElementById('svReviewStage').shadowRoot;
    const vis = (e) => !!e && e.getClientRects().length > 0;
    const tabs = [...r.querySelectorAll('.trs-s')].filter(vis);
    const lbl = [...r.querySelectorAll('.trv-parts .lbl, .trv-parts [data-trv-for="one"]')].filter(vis)[0];   // on Kasper's page the name is the first of two buttons (All versions)
    const box = lbl && lbl.closest('.cbox, .compose, .composer, form') || (lbl && lbl.parentElement.parentElement);
    return { on: ((tabs.find((b) => b.getAttribute('aria-pressed') === 'true') || {}).textContent || '').replace(/\s+/g, '').replace(/^Version/, ''),
      words: [...r.querySelectorAll('textarea')].filter(vis).map((x) => x.value).join('|'), label: lbl ? lbl.textContent.trim() : '',
      inset: lbl && box ? Math.round(lbl.getBoundingClientRect().left - box.getBoundingClientRect().left) : null,
      send: (() => { const b = [...r.querySelectorAll('.b-send-chg')].filter(vis)[0]; const c = b && b.closest('.cbox'); return b && c ? Math.round(c.getBoundingClientRect().right - b.getBoundingClientRect().right) : null; })(),
      wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  try {
    for (const width of [1440, 390]) {
      const label = width + 'px ' + ENGINE;
      // ---- R1: the client's unsent words for Version B, after a reload --------------------------------------------
      {
        const t = await board('client', width, ['smm', 'kasper']);
        await click(t, '[data-trv-go="B"]');
        await press(t, '^Ask for a change$');
        await type(t, WORDS); await L.sleep(500);
        await go(t, 'client');
        const v = await look(t);
        ok(v.words === WORDS, `${label} R1: the words typed for Version B are still there after a reload ("${v.words.slice(0, 40)}")`);
        ok(v.on === 'B' && v.label === 'Version B', `${label} R1: the page is back on Version B, and the box names it (on ${v.on || 'none'}, box "${v.label}")`);
        const n = t.M.calls.length;
        await press(t, '^Ask for (a )?change$'); await L.sleep(1500);
        const call = t.M.calls.slice(n).find((c) => c.action === 'answer');
        ok(call && call.letter === 'B' && call.kind === 'change' && call.note === WORDS, `${label} R1: sending them asks the change on Version B (${call ? call.letter + ' ' + call.kind : 'nothing sent'})`);
        ok(!t.M.versions.find((x) => x.letter === 'A').parts.video.change_by, `${label} R1: Version A, which the client never wrote about, has no change asked`);
        ok(!v.wide && !t.errors2.length, `${label} R1: no sideways scroll, no page errors (${t.errors2.join(' | ')})`);
        await t.ctx.close();
      }
      // ---- R2: the version the words were for is gone by the next visit -------------------------------------------
      {
        const t = await board('client', width, ['smm', 'kasper']);
        await click(t, '[data-trv-go="B"]');
        await press(t, '^Ask for a change$');
        await type(t, WORDS); await L.sleep(500);
        t.M.versions.find((x) => x.letter === 'B').status = 'dropped';
        await go(t, 'client');
        const v = await look(t);
        ok(v.words === WORDS, `${label} R2: words kept for a version that was taken out are not lost ("${v.words.slice(0, 40)}")`);
        ok(/^[AC]$/.test(v.on) && v.label === 'Version ' + v.on, `${label} R2: the box names the version on screen, which they would go to (on ${v.on || 'none'}, box "${v.label}")`);
        await t.ctx.close();
      }
      // ---- R3: the version's name in the change box stands inside the box ------------------------------------------
      for (const [mode, before] of [['smm', []], ['kasper', ['smm']], ['client', ['smm', 'kasper']]]) {
        const t = await board(mode, width, before);
        await click(t, '[data-trv-go="B"]');
        await press(t, '^Ask for a change$');
        const v = await look(t);
        ok(v.label === 'Version B' && v.inset !== null && v.inset >= 10, `${label} R3 ${mode}: "Version B" in the change box stands inside it (${v.inset}px from its edge, "${v.label}")`);
        ok(v.send !== null && v.send >= 0, `${label} R4 ${mode}: the box's Ask for change button is inside the box (${v.send}px from its right edge)`);
        ok(!v.wide && !t.errors2.length, `${label} R3 ${mode}: no sideways scroll, no page errors (${t.errors2.join(' | ')})`);
        await t.ctx.close();
      }
    }
  } catch (e) { failures.push('threw: ' + (e && e.stack || e)); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(`\ntrialcheck2-review-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
