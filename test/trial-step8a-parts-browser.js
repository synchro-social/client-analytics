'use strict';
/*
 * Trial version card, step 8 part 1 (plan docs/plans/2026-11-trial-version-card/plan.md, 6 and Q4: "each part approves
 * by itself; one Approve Version B stays"; 3.6: Redo keyed by the version, only on the video row). In a real browser,
 * fully offline, on the shared review fixture (fictional clients, cards and tokens); trial-reels is answered by its own
 * rules (logic.mjs readShape, v2.mjs readShapeV2 and answerPatchesV2). On a v2 trial card:
 *   - SMM: Version B's thumbnail and caption wait on the SMM (its video is past them): each row has its own Approve
 *     beside Ask for a change, and the video row keeps "Approve Version B";
 *   - Approve thumbnail sends trial-reels answer for B's thumbnail only; the row then reads "Version B's thumbnail
 *     approved" while the caption still has its Approve;
 *   - Kasper: Redo shows on the video row only; a Redo armed on one version and pressed again after the page moved to
 *     another version arms that one and sends nothing;
 *   - at 1440 and 390 nothing scrolls sideways; no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('node:path');
const PW = require('playwright');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, TOKEN, STAFF, cards, open, sleep, inS, openReviewMenu, pickReviewPart } = require('./fixtures/review-stage-fixture.js');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-step8a-' + l.toLowerCase();
const T0 = '2026-11-08T10:00:00.000Z';
const TITLE = cards('smm')[0].name;

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await PW[ENGINE].launch(); } catch (e) {
    if (process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1') { console.error('FAIL  ' + ENGINE + ' could not start'); process.exit(1); }
    console.log('trial-step8a-parts-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
  }
  console.log('engine: ' + ENGINE);

  const part = (o) => Object.assign(V.emptyPart(), o || {});
  const stamped = (...st) => Object.assign({}, st.includes('smm') ? { smm_ok_at: T0 } : {}, st.includes('kasper') ? { kasper_ok_at: T0 } : {}, st.includes('client') ? { client_ok_at: T0 } : {});
  const allP = (o) => ({ video: part(o), thumbnail: part(o), caption: part(o) });
  // B and C carry their own thumbnail and caption, so their parts are their own.
  const ver = (l, parts) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'rs1',
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null,
    thumbnail_url: l === 'A' ? null : 'https://e.example/fixture-v2-' + l + '.jpg', caption: l === 'A' ? null : 'Version ' + l + ' words.', parts });
  const ALL = allP(stamped('smm', 'kasper', 'client'));


  async function board({ mode, cardStatus, versions, width }) {
    const flagValues = { trial_reels_pages: { clients: [SLUG] }, trial_versions_v2: { clients: [SLUG] } };
    const t = await open(browser, origin, Object.assign({ stage: mode, flags: 'on', flagValues, linkedParts: true }, { staff: STAFF }, width ? { width, height: 844 } : {}));
    t.state.cards.forEach((c) => { const s = c.id === 'rs1' ? cardStatus : 'Approved'; c.status = s; c.video_status = s; c.graphic_status = s; c.caption_status = s; });
    t.errors = []; t.calls = [];
    t.page.on('pageerror', (e) => t.errors.push(String(e && e.message || e)));
    await t.ctx.route('**/functions/v1/trial-reels', async (route) => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const b = JSON.parse(r.postData() || '{}');
      const card = { thumbnail_url: null, caption: 'The card caption.' };
      if (b.action === 'answer') {
        t.calls.push(b);
        const res = V.answerPatchesV2(versions, { kind: b.kind, letter: b.letter, stage: b.stage, part: b.part || null, cardLetter: 'A', needsClient: true }, T0);
        for (const p of (res && res.patches) || []) { const v = versions.find((x) => x.id === p.id || x.letter === p.letter); if (v) Object.assign(v, p.patch); }
      }
      if (!['list', 'list_many', 'read', 'answer'].includes(b.action)) t.calls.push(b);
      const base = L.readShape(versions, { client: false, mainLink: versions[0].frame_url, cardStatus: null, card });
      const shape = Object.assign({ enabled: true, winner_letter: null }, V.readShapeV2(base, versions, { client: false, cardLetter: 'A' }), { scheduled: false });
      const reply = (o) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(o) });
      if (b.action === 'list') return reply({ ok: true, cards: { rs1: shape } });
      if (b.action === 'list_many') return reply({ ok: true, clients: { [SLUG]: { cards: { rs1: shape } } } });
      return reply(Object.assign({ ok: true }, shape));
    });
    if (mode === 'kasper') {
      await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate((name) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
    } else {
      await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
      await t.page.evaluate((name) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
      await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
      await t.page.evaluate(() => onCalViewChange('smmreview'));
    }
    await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && !h.hidden && h.shadowRoot && h.shadowRoot.textContent.length > 20); }, null, { timeout: 30000 }).catch(() => {});
    await sleep(2500);
    return t;
  }
  // What the stage shows, per part row: its visible buttons and status words.
  const look = (t) => t.page.evaluate(() => {
    const r = document.getElementById('svReviewStage').shadowRoot;
    const vis = (e) => !!e && e.getClientRects().length > 0;
    const btn = (sel) => [...r.querySelectorAll(sel)].filter(vis).map((b) => (b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim());
    const text = [...r.querySelectorAll('.dst')].filter(vis).map((e) => e.textContent.replace(/\s+/g, ' ').trim());
    return { okp: btn('[data-okp]'), ok: btn('[data-ok]'), chg: btn('[data-chg]'), redo: [...r.querySelectorAll('[data-redo]')].filter(vis).map((b) => b.dataset.redo), dst: text,
      on: ((([...r.querySelectorAll('.trs-s')].find((b) => b.getAttribute('aria-pressed') === 'true')) || {}).textContent || '').replace(/\s+/g, ''),
      wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });

  try {
    for (const width of [1440, 390]) {
      const label = width + 'px ' + ENGINE;
      // SMM: A is past the SMM; B's video is too, its own thumbnail and caption wait on the SMM.
      const vs = [ver('A', ALL), ver('B', { video: part(stamped('smm')), thumbnail: part(), caption: part() }), ver('C', ALL)];
      let t = await board({ mode: 'smm', cardStatus: 'For SMM Approval', versions: vs, width });
      let v = await look(t);
      ok(v.on === 'VersionB' || /B$/.test(v.on), `${label} SMM: the board opens on Version B (${v.on})`);
      ok(v.ok.length === 1, `${label} SMM: the video step keeps its one Approve for the version (${JSON.stringify(v.ok)})`);
      // The SMM's board is a stepper: Video, Thumbnail, Caption.
      const step = (name) => t.page.evaluate((n) => { const r = document.getElementById('svReviewStage').shadowRoot; const b = [...r.querySelectorAll('button')].find((x) => x.getClientRects().length && x.textContent.replace(/\s+/g, ' ').trim().replace(/^\d\s*/, '') === n); if (b) b.click(); return !!b; }, name);
      ok(await step('Thumbnail'), `${label} SMM: the Thumbnail step opens`);
      await sleep(700);
      v = await look(t);
      ok(v.okp.some((x) => /Approve Version B's thumbnail/.test(x)) && v.chg.length >= 1, `${label} SMM: the thumbnail has its own Approve beside Ask for a change (${JSON.stringify(v.okp)} ${JSON.stringify(v.chg)})`);
      await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.querySelector('[data-okp="graphic"]').click());
      await sleep(1500);
      ok(t.calls.length === 1 && t.calls[0].action === 'answer' && t.calls[0].kind === 'approve' && t.calls[0].letter === 'B' && t.calls[0].part === 'thumbnail' && t.calls[0].stage === 'smm',
        `${label} SMM: Approve thumbnail answers B's thumbnail only (${JSON.stringify(t.calls.map((c) => [c.action, c.kind, c.letter, c.part, c.stage]))})`);
      await step('Thumbnail'); await sleep(500);
      v = await look(t);
      // The thumbnail no longer waits on the SMM: its row says so ("Version B's thumbnail approved", or the board's own
      // "Approved to Kasper" once no version's thumbnail waits on them) and offers no Approve.
      ok(v.dst.some((x) => /Version B's thumbnail approved|Approved to Kasper/.test(x)) && !v.okp.length, `${label} SMM: the thumbnail now reads approved (${JSON.stringify(v.dst)})`);
      ok(await step('Caption'), `${label} SMM: the Caption step opens`);
      await sleep(700);
      v = await look(t);
      ok(v.okp.some((x) => /Approve Version B's caption/.test(x)), `${label} SMM: the caption still has its own Approve (${JSON.stringify(v.okp)})`);
      ok(!v.wide && !t.errors.length, `${label} SMM: no sideways scroll, no page errors (${t.errors.join(' | ')})`);
      await t.ctx.close();

      // Kasper: Redo only on the video row of a v2 card; keyed by the version on screen.
      const vk = [ver('A', ALL), ver('B', allP(stamped('smm'))), ver('C', allP(stamped('smm')))];
      t = await board({ mode: 'kasper', cardStatus: 'Kasper Approval', versions: vk, width });
      const shared = width >= 1360;
      if (shared) {
        // Every part's controls are on a wide card. Check each, even inside its closed menu.
        for (const key of ['graphic', 'caption']) {
          await pickReviewPart(t.page, key);
          ok(!(await inS(t.page, '[data-redo="' + key + '"]').count()), label + ': no Redo for the trial ' + key);
        }
        await pickReviewPart(t.page, 'video');
        await openReviewMenu(t.page, 'more');
      }
      v = await look(t);
      ok(v.redo.length && v.redo.every((k) => k === 'video'), `${label} Kasper: Redo shows on the video row only (${JSON.stringify(v.redo)})`);
      if (v.redo.length) {
        const r = async () => {
          if (shared) await openReviewMenu(t.page, 'more');
          await inS(t.page, '[data-redo="video"]').click();
        };
        await r(); await sleep(400);
        // The page moves to the other version before the second press.
        await t.page.evaluate(() => { const rr = document.getElementById('svReviewStage').shadowRoot; const b = [...rr.querySelectorAll('.trs-s, [data-trk-go]')].find((x) => x.getAttribute('aria-pressed') !== 'true' && /C/.test(x.textContent || '')); if (b) b.click(); });
        await sleep(600);
        const before = t.calls.length;
        await r(); await sleep(800);
        const armed = await t.page.evaluate(() => { const b = document.getElementById('svReviewStage').shadowRoot.querySelector('[data-redo="video"]'); return b ? b.classList.contains('armed') : null; });
        ok(t.calls.length === before && armed === true, `${label} Kasper: a Redo armed on B and pressed again on C arms C and sends nothing (${t.calls.length - before} sent, armed ${armed})`);
      }
      ok(!t.errors.length, `${label} Kasper: no page errors (${t.errors.join(' | ')})`);
      await t.ctx.close();
    }
  } catch (e) { failures.push('threw: ' + (e && e.stack || e)); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(`\ntrial-step8a-parts-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
