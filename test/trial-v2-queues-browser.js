'use strict';
/*
 * Trial version card, step 1b (plan docs/plans/2026-11-trial-version-card/plan.md, 2.2 and the step 1b row): on a card
 * trial-reels reads as rules 'v2', the SMM Review tab, Kasper's Review Session and the client's review link decide "does
 * this wait on me" from the versions' own parts, whatever the card's status says, Scheduled included. In a real
 * browser, fully offline, on the shared review fixture (fictional clients, cards and tokens). trial-reels is answered
 * by its own rules (logic.mjs readShape, then v2.mjs readShapeV2 for a v2 switch row).
 *
 * Each case runs twice: rules 'v2' (the new reading) and rules null (v1, today's reading, which must not change, 21.5).
 *   1. SMM, card Scheduled, Version C's video back at For SMM Approval: v2 lists the card; v1 does not (today's gap).
 *   2. Kasper, card at Client Approval, Version B at Kasper: v2 lists it for Kasper.
 *   3. Client, card at Client Approval, no version through the team: v2 lists nothing for the client (not even the
 *      thumbnail or caption, which v1 still offers from the card's status).
 *   4. Client, card at Kasper Approval, Version A through the team: v2 lists it for the client.
 *   5. SMM, card at For SMM Approval, every version past the SMM: v2 does not list it (the card's status is not read).
 * At 1440 and 390 wide; nothing scrolls sideways; no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 * TRIAL_V2_SHOTS=<dir> saves a screenshot of every board.
 */
const path = require('node:path');
const PW = require('playwright');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const SHOTS = process.env.TRIAL_V2_SHOTS || '';
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, TOKEN, STAFF, cards, open, sleep } = require('./fixtures/review-stage-fixture.js');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-trial-v2-' + l.toLowerCase();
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
    console.log('trial-v2-queues-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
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

  async function run({ mode, cardStatus, versions, rules, width, trialDelayMs, scheduled }) {
    const flagValues = { trial_reels_pages: { clients: [SLUG] }, trial_versions_v2: { clients: [SLUG] } };
    const t = await open(browser, origin, Object.assign({ stage: mode === 'client' ? 'client' : mode, flags: 'on', flagValues, linkedParts: true },
      mode !== 'client' ? { staff: STAFF } : {}, width ? { width, height: 844 } : {}));
    // rs1 is the trial card; every other card is done, so the board shows rs1 exactly when rs1 waits on this reviewer.
    t.state.cards.forEach((c) => { const s = c.id === 'rs1' ? cardStatus : 'Approved'; c.status = s; c.video_status = s; c.graphic_status = s; c.caption_status = s; });
    const errors = [];
    t.page.on('pageerror', (e) => { errors.push(String(e && e.message || e)); if (process.env.QDEBUG) console.log('STACK', e && e.stack); });
    await t.ctx.route('**/functions/v1/trial-reels', async (route) => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const b = JSON.parse(r.postData() || '{}');
      const client = mode === 'client';
      const sw = { enabled: true, rules, card_letter: rules === 'v2' ? 'A' : null };
      const card = { thumbnail_url: null, caption: 'The card caption.' };
      const base = L.readShape(versions, { client, mainLink: versions[0].frame_url, cardStatus: rules === 'v2' ? null : cardStatus, card });
      const shape = Object.assign({ enabled: true, winner_letter: null }, rules === 'v2' ? V.readShapeV2(base, versions, { client, cardLetter: 'A' }) : base);
      // Step 4 (#2648): trial-reels says whether a v2 card is scheduled (its switch row's scheduled_at, or the card's status).
      if (rules === 'v2') shape.scheduled = !!scheduled || ['Scheduled', 'Posted'].includes(cardStatus);
      const reply = (o) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(o) });
      // A slow trial read (live, 10 Nov: about 7 s for every client at once, past Kasper's 4 s wait).
      if (trialDelayMs && (b.action === 'list' || b.action === 'list_many')) await sleep(trialDelayMs);
      if (b.action === 'list') return reply({ ok: true, cards: { rs1: shape } });
      if (b.action === 'list_many') return reply({ ok: true, clients: { [SLUG]: { cards: { rs1: shape } } } });
      if (b.action === 'read') return reply(Object.assign({ ok: true }, shape));
      return route.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: '{"ok":false,"error":"unknown_action"}' });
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
    // The board draws once, then again when the versions arrive: wait for the stage, then for the versions' answer.
    await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && !h.hidden && h.shadowRoot && h.shadowRoot.textContent.length > 20); }, null, { timeout: 30000 }).catch(() => {});
    await sleep(2500 + (trialDelayMs ? trialDelayMs + 2000 : 0));
    const seen = await t.page.evaluate((title) => {
      const h = document.getElementById('svReviewStage'), r = h && h.shadowRoot;
      // Only what is on screen: the stage keeps hidden copies of earlier posts in its DOM.
      const seen = [];
      const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { const el = c.parentElement; if (el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') seen.push(c.textContent); } else if (c.nodeType === 1) walk(c); } };
      if (r) walk(r);
      const text = seen.join(' ').replace(/\s+/g, ' ');
      // The Review badge a person sees: the stage's own tab bar when it shows one (the client link at 1440), else the
      // Calendar's toolbar. Both must say the same; a hidden one counts too, so it is checked below as well.
      const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0;
      const stageBadge = r ? r.getElementById('rsBadge') : null;
      const calBadges = [...document.querySelectorAll('.cal-view-btn .cal-view-badge')];
      const badge = visible(stageBadge) ? stageBadge.textContent.trim() : calBadges.filter(visible).map((b) => b.textContent.trim()).join(',');
      const calBadge = calBadges.map((b) => b.textContent.trim()).join(',');
      const on = r ? [...r.querySelectorAll('.trs-s')].find((b) => b.getAttribute('aria-pressed') === 'true') : null;
      const approve = r ? [...r.querySelectorAll('button')].some((b) => b.getClientRects().length && /^\s*Approve\b/.test(b.textContent || '')) : false;
      const shown = (sel) => r ? [...r.querySelectorAll(sel)].some((b) => b.getClientRects().length) : false;
      // The stage's own Ask for a change, and the message box's (#sendBtn), both count.
      const ask = shown('[data-chg]') || shown('#sendBtn'), pass = shown('[data-pass]');
      return { listed: text.includes(title), badge, calBadge, approve, ask, pass, opens: on ? (on.dataset.trvGo || on.dataset.trkGo || '') : '', wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
    }, TITLE);
    if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, ['v2queue', ENGINE, mode, String(rules || 'v1'), cardStatus.replace(/\s+/g, ''), width || 1440].join('-') + '.png') });
    await t.ctx.close();
    return Object.assign(seen, { errors });
  }

  const CASES = [
    { name: 'SMM, card Scheduled, C sent back to the SMM', mode: 'smm', cardStatus: 'Scheduled',
      versions: [ver('A', ALL), ver('B', ALL), ver('C', { video: part(), thumbnail: ALL.thumbnail, caption: ALL.caption })], v2: true, v1: false, opens: 'C' },
    { name: 'Kasper, card at Client Approval, B at Kasper', mode: 'kasper', cardStatus: 'Client Approval',
      versions: [ver('A', allP(stamped('smm', 'kasper'))), ver('B', allP(stamped('smm')))], v2: true, v1: true, opens: 'B' },
    // Found live on 10 Nov (a restored test card): Kasper's queue read only the card's status, so a v2 card In Progress
    // with Version A at Kasper never reached him. His queue now reads the versions' parts on a v2 card.
    { name: 'Kasper, card In Progress, A at Kasper', mode: 'kasper', cardStatus: 'In Progress',
      versions: [ver('A', allP(stamped('smm'))), ver('B', allP())], v2: true, v1: false, opens: 'A' },
    // Found live on 10 Nov after #2643: the trial read landed after the queue stopped waiting for it (4 s), the queue
    // was cut by status alone and never again, so the card above was missed until he came back to the board.
    { name: 'Kasper, card In Progress, A at Kasper, trial read slower than his wait', mode: 'kasper', cardStatus: 'In Progress', trialDelayMs: 6000,
      versions: [ver('A', allP(stamped('smm'))), ver('B', allP())], v2: true, v1: null, opens: 'A' },
    { name: 'Kasper, card at Kasper Approval, every version past him', mode: 'kasper', cardStatus: 'Kasper Approval',
      versions: [ver('A', allP(stamped('smm', 'kasper'))), ver('B', allP(stamped('smm', 'kasper')))], v2: false, v1: true },
    { name: 'client, card at Client Approval, no version through the team', mode: 'client', cardStatus: 'Client Approval',
      versions: [ver('A', allP()), ver('B', allP())], v2: false, v1: true },
    { name: 'client, card at Kasper Approval, A through the team', mode: 'client', cardStatus: 'Kasper Approval',
      versions: [ver('A', allP(stamped('smm', 'kasper'))), ver('B', allP())], v2: true, v1: null },
    // S1 and Q1 (plan step 1b): on a Scheduled v2 card the client link takes notes only; B, sent back to the client,
    // still has its Approve, and nothing offers a change or "Not this one".
    // (The client link shows B alone here, the one version waiting on them, so there are no version tabs to open on.)
    { name: 'client, card Scheduled, B sent back to the client', mode: 'client', cardStatus: 'Scheduled', notesOnly: true,
      versions: [ver('A', ALL), ver('B', allP(stamped('smm', 'kasper'))), ver('C', ALL)], v2: true, v1: null, approve: true },
    // Step 4 (#2648, found live on 10 Nov): Schedule writes scheduled_at before the card's status says Scheduled. The
    // client link must read the server's `scheduled`, or it offers a change the server refuses (card_scheduled).
    { name: 'client, card Approved, scheduled from the strip, B sent back to the client', mode: 'client', cardStatus: 'Approved', scheduled: true, notesOnly: true,
      versions: [ver('A', ALL), ver('B', allP(stamped('smm', 'kasper'))), ver('C', ALL)], v2: true, v1: null, approve: true },
    { name: 'SMM, card Approved, only B\'s caption restarted (video approved)', mode: 'smm', cardStatus: 'Approved',
      versions: [ver('A', ALL), ver('B', { video: ALL.video, thumbnail: ALL.thumbnail, caption: part() })], v2: true, v1: null, opens: 'B', approve: true },
    { name: 'SMM, card at For SMM Approval, every version past the SMM', mode: 'smm', cardStatus: 'For SMM Approval',
      versions: [ver('A', allP(stamped('smm'))), ver('B', allP(stamped('smm')))], v2: false, v1: true },
  ];

  try {
    for (const width of [1440, 390]) {
      for (const c of CASES) {
        const a = await run({ mode: c.mode, cardStatus: c.cardStatus, versions: c.versions, rules: 'v2', width: width === 1440 ? 0 : width, trialDelayMs: c.trialDelayMs, scheduled: c.scheduled });
        ok(a.listed === c.v2, `${width} v2 ${c.name}: ${c.v2 ? 'listed' : 'not listed'} (${a.listed ? 'listed' : 'not listed'})`);
        if (c.approve) ok(a.approve, `${width} v2 ${c.name}: an Approve is on screen for the waiting part`);
        if (c.notesOnly) ok(!a.ask && !a.pass, `${width} v2 ${c.name}: no Ask for a change and no "Not this one" (ask ${a.ask}, pass ${a.pass})`);
        if (c.opens) ok(a.opens === c.opens, `${width} v2 ${c.name}: the board opens on the version that waits, Version ${c.opens} (${a.opens || 'none'})`);
        if (c.mode !== 'kasper') ok(c.v2 ? a.badge === '1' : a.badge === '', `${width} v2 ${c.name}: the Review badge on screen agrees with the list ("${a.badge}")`);
        if (c.mode !== 'kasper') ok(c.v2 ? a.calBadge === '1' : a.calBadge === '', `${width} v2 ${c.name}: the Calendar's own badge agrees too, shown or not ("${a.calBadge}")`);
        ok(!a.wide && !a.errors.length, `${width} v2 ${c.name}: no sideways scroll, no page errors ${a.errors.slice(0, 2).join(' | ')}`);
        if (c.v1 === null) continue;
        const b = await run({ mode: c.mode, cardStatus: c.cardStatus, versions: c.versions.map((v) => Object.assign({}, v, { parts: null,
          smm_ok_at: v.parts.video.smm_ok_at, kasper_ok_at: v.parts.video.kasper_ok_at, client_ok_at: v.parts.video.client_ok_at,
          status: v.parts.video.client_ok_at ? 'approved' : 'waiting' })), rules: null, width: width === 1440 ? 0 : width });
        ok(b.listed === c.v1, `${width} v1 (rules null) ${c.name}: today's reading unchanged, ${c.v1 ? 'listed' : 'not listed'} (${b.listed ? 'listed' : 'not listed'})`);
      }
    }
  } catch (e) {
    failures.push('crashed: ' + (e && e.stack || e));
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\ntrial-v2-queues-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
