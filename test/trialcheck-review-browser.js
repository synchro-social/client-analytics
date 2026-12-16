'use strict';
/*
 * Trialcheck 8 (audit of 19 Nov 2026): on the SMM's Review tab, Kasper's Review Session and the client link, the
 * Thumbnail and Caption steps of a v2 trial card say which version they show and keep the version switch. IN A REAL
 * BROWSER, fully offline, on the shared review fixture; trial-reels is answered by its own rules (test/helpers/
 * trialcheck-lib.js). At 1440 and 390:
 *   - on step 2 (Thumbnail) and step 3 (Caption) the A / B / C switch is there, with the version on screen selected;
 *   - the Approve button (the SMM's and Kasper's) names the version and the part in words a person sees ("Approve
 *     Version B's thumbnail");
 *   - picking another version there stays on the same step and shows that version;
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

(async () => {
  const R = await L.rules();
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await PW[ENGINE].launch(); } catch (e) {
    if (process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1') { console.error('FAIL  ' + ENGINE + ' could not start'); process.exit(1); }
    console.log('trialcheck-review-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
  }
  const part = (...st) => Object.assign(R.V.emptyPart(), st.includes('smm') ? { smm_ok_at: T0 } : {}, st.includes('kasper') ? { kasper_ok_at: T0 } : {});
  const all = (...st) => ({ video: part(...st), thumbnail: part(...st), caption: part(...st) });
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
    t.errors2 = [];
    t.page.on('pageerror', (e) => t.errors2.push(String(e && e.message || e).slice(0, 300)));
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
    await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && !h.hidden && h.shadowRoot && h.shadowRoot.textContent.length > 20); }, null, { timeout: 30000 }).catch(() => {});
    await L.sleep(2800);
    return t;
  }
  const click = async (t, sel) => { await t.page.evaluate((s) => { const r = document.getElementById('svReviewStage').shadowRoot; const el = [...r.querySelectorAll(s)].filter((b) => b.getClientRects().length)[0]; if (el) { el.scrollIntoView({ block: 'center' }); el.click(); } }, sel); await L.sleep(900); };
  const look = (t) => t.page.evaluate(() => {
    const r = document.getElementById('svReviewStage').shadowRoot;
    const vis = (e) => !!e && e.getClientRects().length > 0;
    const tabs = [...r.querySelectorAll('.trs-s')].filter(vis);
    const okp = [...r.querySelectorAll('[data-okp]')].filter(vis)[0];
    return { tabs: tabs.map((b) => b.textContent.replace(/\s+/g, '').replace(/^Version/, '')).join(''), on: ((tabs.find((b) => b.getAttribute('aria-pressed') === 'true') || {}).textContent || '').replace(/\s+/g, '').replace(/^Version/, ''),
      okp: okp ? okp.innerText.replace(/\s+/g, ' ').trim() : '', step: ((r.querySelector('.stp.cur, .stp[aria-current="step"], .stp[aria-current="true"]') || {}).dataset || {}).step || '',
      caption: [...r.querySelectorAll('*')].filter((e) => vis(e) && !e.children.length && /own words, fixture|decide in the first second/.test(e.textContent)).map((e) => e.textContent.trim().slice(0, 40))[0] || '',
      wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  try {
    for (const width of [1440, 390]) {
      for (const [mode, before] of [['smm', []], ['kasper', ['smm']], ['client', ['smm', 'kasper']]]) {
        const label = width + 'px ' + ENGINE + ' ' + mode;
        const t = await board(mode, width, before);
        await click(t, '[data-trv-go="B"]');
        await click(t, '[data-step="graphic"]');
        let v = await look(t);
        ok(v.tabs === 'ABC' && v.on === 'B', `${label}: the Thumbnail step keeps the version switch, on Version B (${JSON.stringify(v)})`);
        // The client's step offers no Approve of its own for a part here (theirs is "Approve Version B" on the video).
        const names = (l, w) => (mode === 'client' && !v.okp) || (new RegExp('Version ' + l).test(v.okp) && new RegExp(w).test(v.okp));
        ok(names('B', 'thumbnail'), `${label}: its Approve names the version and the part ("${v.okp}")`);
        await click(t, '[data-trv-go="C"]');
        v = await look(t);
        ok(v.on === 'C' && v.step === 'graphic' && names('C', 'thumbnail'), `${label}: picking Version C there stays on the Thumbnail step ("${v.okp}", on ${v.on})`);
        await click(t, '[data-step="caption"]');
        v = await look(t);
        ok(v.tabs === 'ABC' && v.on === 'C' && /Version C own words/.test(v.caption) && names('C', 'caption'), `${label}: the Caption step too, showing Version C's caption (${JSON.stringify(v)})`);
        await click(t, '[data-trv-go="B"]');
        v = await look(t);
        ok(v.on === 'B' && /Version B own words/.test(v.caption), `${label}: and Version B's when B is picked there (${v.caption})`);
        ok(!v.wide && !t.errors2.length, `${label}: no sideways scroll, no page errors (${t.errors2.join(' | ')})`);
        await t.ctx.close();
      }
    }
  } catch (e) { failures.push('threw: ' + (e && e.stack || e)); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(`\ntrialcheck-review-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
