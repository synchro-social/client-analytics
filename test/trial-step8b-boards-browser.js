'use strict';
/*
 * Trial version card, step 8 part 2 (plan docs/plans/2026-11-trial-version-card/plan.md, 16.2: a staff send-back after
 * Scheduled; 16.3: "Your team is updating Version C"). In a real browser, fully offline, on the shared review fixture;
 * trial-reels is answered by its own rules (logic.mjs, v2.mjs). On a v2 trial card:
 *   - SMM, card Scheduled: Ask for a change on a version offers "Needs the client's OK again", off by default; sent off,
 *     the answer carries no needs_client (the server makes it team only); sent ticked, it carries needs_client: true;
 *   - client link: a version still with the team that will come to the client is named, "Your team is updating
 *     Version C.", while the versions waiting on the client keep their Approve;
 *   at 1440 and 390, no sideways scroll, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('node:path');
const PW = require('playwright');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, TOKEN, STAFF, cards, open, sleep } = require('./fixtures/review-stage-fixture.js');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-step8b-' + l.toLowerCase();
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
    console.log('trial-step8b-boards-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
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


  async function board({ mode, cardStatus, versions, width, scheduled }) {
    const flagValues = { trial_reels_pages: { clients: [SLUG] }, trial_versions_v2: { clients: [SLUG] } };
    const t = await open(browser, origin, Object.assign({ stage: mode, flags: 'on', flagValues, linkedParts: true }, mode !== 'client' ? { staff: STAFF } : {}, width ? { width, height: 844 } : {}));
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
        const res = V.answerPatchesV2(versions, { kind: b.kind, letter: b.letter, stage: b.stage || 'client', note: b.note, part: b.part || null, cardLetter: 'A', needsClient: b.needs_client === true }, T0);
        for (const p of (res && res.patches) || []) { const v = versions.find((x) => x.id === p.id || x.letter === p.letter); if (v) Object.assign(v, p.patch); }
      }
      if (!['list', 'list_many', 'read', 'answer'].includes(b.action)) t.calls.push(b);
      const cl = mode === 'client';
      const base = L.readShape(versions, { client: cl, mainLink: versions[0].frame_url, cardStatus: null, card });
      const shape = Object.assign({ enabled: true, winner_letter: null }, V.readShapeV2(base, versions, { client: cl, cardLetter: 'A' }), { scheduled: !!scheduled });
      const reply = (o) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(o) });
      if (b.action === 'list') return reply({ ok: true, cards: { rs1: shape } });
      if (b.action === 'list_many') return reply({ ok: true, clients: { [SLUG]: { cards: { rs1: shape } } } });
      return reply(Object.assign({ ok: true }, shape));
    });
    if (mode === 'client') await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    else if (mode === 'kasper') {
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

  const stageText = (t) => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { const el = c.parentElement; if (el && el.getClientRects().length && el.tagName !== 'STYLE') out.push(c.textContent); } else if (c.nodeType === 1 && c.tagName !== 'STYLE') walk(c); } }; walk(r); return out.join(' ').replace(/\s+/g, ' '); });
  try {
    for (const width of [1440, 390]) {
      const label = width + 'px ' + ENGINE;
      // SMM on a Scheduled card: B's video waits on the SMM again (it was sent back and fixed).
      for (const tick of [false, true]) {
        const vs = [ver('A', ALL), ver('B', { video: part(), thumbnail: part(stamped('smm', 'kasper', 'client')), caption: part(stamped('smm', 'kasper', 'client')) })];
        const t = await board({ mode: 'smm', cardStatus: 'Scheduled', versions: vs, width, scheduled: true });
        await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.querySelector('[data-chg="video"]').click());
        await sleep(600);
        const box = await t.page.evaluate(() => { const b = document.getElementById('svReviewStage').shadowRoot.getElementById('ncBox'); return b ? { shown: b.getClientRects().length > 0, checked: b.checked, label: b.parentElement.textContent.trim() } : null; });
        if (!tick) ok(box && box.shown && box.checked === false && /Needs the client's OK again/.test(box.label), `${label} SMM: a send-back on a Scheduled card offers "Needs the client's OK again", off by default (${JSON.stringify(box)})`);
        if (tick) await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.getElementById('ncBox').click());
        await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const ta = r.getElementById('ta'); ta.value = 'Trim the end'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
        await sleep(200);
        await t.page.evaluate(() => document.getElementById('svReviewStage').shadowRoot.getElementById('sendBtn').click());
        await sleep(1800);
        const ch = t.calls.find((c) => c.action === 'answer' && c.kind === 'change');
        ok(ch && ch.letter === 'B' && (tick ? ch.needs_client === true : !('needs_client' in ch)),
          `${label} SMM: ${tick ? 'ticked, the change carries needs_client: true' : 'left off, the change carries no needs_client (team only on the server)'} (${JSON.stringify(ch && { letter: ch.letter, nc: ch.needs_client })})`);
        ok(!t.errors.length, `${label} SMM: no page errors (${t.errors.join(' | ')})`);
        await t.ctx.close();
      }
      // Before Scheduled, the box is not offered (the route ends at the client as always).
      {
        const vs = [ver('A', ALL), ver('B', allP({}))];
        const t = await board({ mode: 'smm', cardStatus: 'For SMM Approval', versions: vs, width, scheduled: false });
        await t.page.evaluate(() => { const b = document.getElementById('svReviewStage').shadowRoot.querySelector('[data-chg="video"]'); if (b) b.click(); });
        await sleep(600);
        ok(!(await t.page.evaluate(() => !!document.getElementById('svReviewStage').shadowRoot.getElementById('ncBox'))), `${label} SMM: before Scheduled no checkbox is offered`);
        await t.ctx.close();
      }
      // The client link: A and B wait on the client; C is still with the team and will come to them.
      {
        const vs = [ver('A', allP(stamped('smm', 'kasper'))), ver('B', allP(stamped('smm', 'kasper'))), ver('C', { video: part(stamped('smm')), thumbnail: part(stamped('smm')), caption: part(stamped('smm')) })];
        const t = await board({ mode: 'client', cardStatus: 'Client Approval', versions: vs, width });
        const text = await stageText(t);
        ok(/Your team is updating Version C\./.test(text), `${label} client: "Your team is updating Version C." (${text.slice(0, 160)})`);
        ok(!(await t.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) && !t.errors.length, `${label} client: no sideways scroll, no page errors (${t.errors.join(' | ')})`);
        await t.ctx.close();
      }
      // Only the card's own version waits on them: to the client this is a card like any other, and no version is named
      // (OPEN_REPAIRS 860).
      {
        const vs = [ver('A', allP(stamped('smm', 'kasper'))), ver('C', { video: part(stamped('smm')), thumbnail: part(stamped('smm')), caption: part(stamped('smm')) })];
        const t = await board({ mode: 'client', cardStatus: 'Client Approval', versions: vs, width });
        const text = await stageText(t);
        ok(/Approve the video/.test(text) && !/Version [A-Z]|updating/.test(text), `${label} client: only their own version waits, so no version is named (${text.slice(0, 160)})`);
        await t.ctx.close();
      }
    }
  } catch (e) { failures.push('threw: ' + (e && e.stack || e)); console.error(e); }
  finally { await browser.close(); server.close(); }
  console.log(`\ntrial-step8b-boards-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
