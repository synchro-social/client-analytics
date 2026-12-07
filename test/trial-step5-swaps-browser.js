'use strict';
const tglMenu = async (page) => { await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} }); await page.click('.cal-card .trl-menu-btn, .cal-card .trl-strip-menu'); await new Promise((r) => setTimeout(r, 400)); await page.click('.trl-mm .trl-mm-sw'); }; // the one Trial menu (7 Dec 2026) replaced the switch

/*
 * Trial version card, STEP 5 PART 3 (Q-T, 23.1) IN A REAL BROWSER: dropping the card's own version makes the next one the card (the Drop swap, Sidney's confirm line); switching a v2 trial off asks which version stays on the card and runs that swap. Built on the step-5 harness, on the step-4 harness: a running v2
 * trial on the staff card. Pick the winner (menu, confirm) sends swap_begin, attaches the winner's link to the video
 * sub-issue, saves the card's thumbnail, caption and call to action, reports each step, then winner_set; the card then
 * reads Posted with Clear winner, its own status pills back. Clear winner runs the reverse and the trial strip returns.
 * End without a winner closes the trial. At 1440 and 390; no sideways scroll, no page errors.
 * Below, the step-4 header kept for the harness it shares:
 *
 * Trial version card, step 4 (plan docs/plans/2026-11-trial-version-card/plan.md, 3.1, 3.4, section 4) IN A REAL
 * BROWSER: on a v2 trial card the staff Calendar card shows no card status pills; it shows the card-wide trial strip
 * ("Trial · N versions", Schedule / Unschedule / Start trial with the gate's one reason), the selected version's three
 * part pills (each with its own menu, stopping at Approved) and the grid of every version's parts. Fully offline: the
 * trial-reels function is answered by its own rules (logic.mjs readShape, v2.mjs readShapeV2, gate, statusPatchV2,
 * scheduleCheckV2, trialStartPatchesV2). Proves, at 1440 and 390 wide:
 *   - no card status pill or "Set all to" on the v2 trial card; the strip, the pills and the grid are there;
 *   - Version B's caption waits on the SMM: Schedule is greyed and says so; the grid's B row reads SMM in Caption;
 *   - a grid row picks that version's tab; B's Caption pill opens a menu that stops at Approved, and Approved there sends
 *     version_status_set for B's caption only; the gate then passes;
 *   - Schedule asks for the date, sends schedule, and the strip reads Scheduled with Unschedule and Start trial;
 *   - Start trial sends trial_start; the strip reads Trial and every tab says Trial; no card status pill appears;
 *   - nothing scrolls sideways, no page errors.
 * TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
const LINK = (l) => 'https://f.io/fixture-step4-' + l.toLowerCase();
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  let S;
  try { S = await createEnv(ENGINE !== 'chromium' ? { engine: ENGINE } : {}); } catch (e) {
    console.log('trial-step5-swaps-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const T0 = '2026-11-10T10:00:00.000Z';
  const T = { versions: [], sw: {}, calls: [] };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const fresh = () => {
    T.versions = ['A', 'B', 'C'].map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      thumbnail_url: null, caption: l === 'B' ? 'Version B words, fixture.' : null, cta: l === 'B' ? 'B call to action' : null, client_pass_at: null, trial_ends_at: null,
      parts: { video: okP(), thumbnail: okP(), caption: okP() } }));
    T.versions.forEach((v) => { v.status = 'on trial'; });
    T.sw = { enabled: true, rules: 'v2', card_letter: 'A', scheduled_at: new Date().toISOString(), trial_closed_at: null, winner_letter: null, swap_record: null };
    T.calls = [];
    Object.assign(card, { video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled', status: 'Scheduled', scheduled_date: iso(-1), cta: '',
      thumbnail_url: 'https://e.example/fixture-card-thumb.jpg', caption: 'The card caption, fixture.' });
    vid.file_url = LINK('A'); card.asset_url = LINK('A');
  };
  const mainLink = () => String(vid.file_url || card.asset_url || '');
  const cardF = () => ({ thumbnail_url: card.thumbnail_url, caption: card.caption, cta: card.cta || null });

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2', 'trial_versions_v2_start'].includes(k) ? { clients: ['fixtureclient'] }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    T.calls.push(b);
    const reply = (obj, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    const vs = T.versions;
    const current = () => Object.fromEntries(vs.map((v) => [v.letter, V.currentValues(v, vs, { card: cardF(), cardLetter: 'A', mainLink: mainLink() })]));
    const shape = () => {
      const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF() });
      const out = V.readShapeV2(base, vs, { client: false, cardLetter: T.sw.card_letter || 'A', card: cardF(), mainLink: mainLink() });
      return Object.assign({ enabled: true, winner_letter: null }, out, { scheduled: V.isScheduled(T.sw, card), gate: V.gate(vs, { cardLetter: 'A', current: current() }),
        scheduled_at: T.sw.scheduled_at, trial_closed: !!T.sw.trial_closed_at, start_on: true, winner_letter: T.sw.winner_letter || null, rules: 'v2', card_letter: T.sw.card_letter || 'A',
        swap: T.sw.swap_record ? Object.assign({}, T.sw.swap_record, { stalled: false }) : null, settle_due: !!T.settleDue });
    };
    if (b.action === 'list') return reply({ ok: true, cards: { p_t1: shape() } });
    if (b.action === 'read') return reply(Object.assign({ ok: true }, shape()));
    if (b.action === 'version_status_set') {
      const res = V.statusPatchV2(vs, { letter: b.letter, status: b.status, part: b.part || null, card: cardF(), cardLetter: 'A', mainLink: mainLink() }, new Date().toISOString());
      if (res.error) return reply({ ok: false, error: res.error }, 400);
      Object.assign(vs.find((x) => x.letter === b.letter), res.patch);
      return reply(Object.assign({ ok: true, changed: [b.letter] }, shape()));
    }
    if (b.action === 'schedule' || b.action === 'unschedule') {
      const res = V.scheduleCheckV2(vs, { schedule: b.action === 'schedule', sw: T.sw, card, cardLetter: 'A', current: current(), now: new Date().toISOString() });
      if (res.error) return reply({ ok: false, error: res.error, gate: res.gate || null }, 409);
      Object.assign(T.sw, res.patch);
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    if (b.action === 'trial_start') {
      const res = V.trialStartPatchesV2(vs, { now: new Date().toISOString(), cardLetter: 'A', current: current() });
      if (res.error) return reply({ ok: false, error: res.error, gate: res.gate || null }, 409);
      for (const c of res.patches) Object.assign(vs.find((x) => x.id === c.id), c.patch);
      T.sw.scheduled_at = T.sw.scheduled_at || new Date().toISOString();
      return reply(Object.assign({ ok: true, changed: res.patches.map((c) => c.letter) }, shape()));
    }
    if (b.action === 'swap_begin') {
      const res = V.swapBeginCheck(vs, T.sw, { direction: b.direction, letter: b.letter, attemptId: b.attempt_id, by: 'x', now: new Date().toISOString(), cardLetter: T.sw.card_letter || 'A', current: current() });
      if (res.error) return reply({ ok: false, error: res.error }, 409);
      if (b.direction === 'pick') { const f = V.fileCardFieldsPatch(vs, T.sw.card_letter || 'A', cardF()); if (f) Object.assign(vs.find((x) => x.letter === (T.sw.card_letter || 'A')), f); }
      T.sw.swap_record = res.record;
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    if (b.action === 'swap_step') { T.sw.swap_record.steps_done.push(b.step); return reply(Object.assign({ ok: true, changed: [] }, shape())); }
    if (b.action === 'winner_set' || b.action === 'winner_undo') {
      const rec = T.sw.swap_record;
      if (!rec || rec.attempt_id !== b.attempt_id) return reply({ ok: false, error: 'attempt_not_current' }, 409);
      const ch = b.action === 'winner_set' ? V.winnerPatchesV2(vs, rec.target) : V.clearPatchesV2(vs);
      for (const c of ch) Object.assign(vs.find((x) => x.id === c.id), c.patch);
      if (b.action === 'winner_set') Object.assign(T.sw, { winner_letter: rec.target, card_letter: rec.target }); else Object.assign(T.sw, { winner_letter: null, card_letter: rec.before.card_letter, scheduled_at: null });
      rec.state = 'done';
      Object.assign(card, b.action === 'winner_set' ? { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' } : { video_status: 'For SMM Approval', graphic_status: 'For SMM Approval', caption_status: 'For SMM Approval', status: 'For SMM Approval' });
      return reply(Object.assign({ ok: true, changed: ch.map((c) => c.letter) }, shape()));
    }
    if (b.action === 'swap_finish') {
      const rec = T.sw.swap_record;
      if (!rec || rec.attempt_id !== b.attempt_id) return reply({ ok: false, error: 'attempt_not_current' }, 409);
      if (rec.direction === 'drop') { vs.find((x) => x.letter === rec.dropping).status = 'dropped'; T.sw.card_letter = rec.target; }
      if (rec.direction === 'settle') T.settleDue = false;
      rec.state = 'done';
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    if (b.action === 'switch_set') {
      const rec = T.sw.swap_record;
      if (b.attempt_id) { if (!rec || rec.attempt_id !== b.attempt_id) return reply({ ok: false, error: 'attempt_not_current' }, 409); T.sw.card_letter = rec.target; rec.state = 'done'; }
      T.sw.enabled = b.enabled === true;
      return reply({ ok: true, enabled: T.sw.enabled });
    }
    if (b.action === 'trial_end') {
      const res = V.endTrialPatchesV2(vs);
      if (res.error) return reply({ ok: false, error: res.error }, 409);
      for (const c of res.patches) Object.assign(vs.find((x) => x.id === c.id), c.patch);
      T.sw.trial_closed_at = new Date().toISOString();
      return reply(Object.assign({ ok: true, changed: [] }, shape()));
    }
    return reply({ ok: false, error: 'unknown_action' }, 400);
  });
  // The winner's link onto the video sub-issue (Production's attach), as the Calendar sends it.
  T.attach = [];
  await S.ctx.route('**/functions/v1/production-write{,?*}', async (route) => {
    const r = route.request();
    let pb = {}; try { pb = JSON.parse(r.postData() || '{}'); } catch (e) {}
    if (r.method() !== 'POST' || pb.operation !== 'attachment') return route.fallback();
    T.attach.push(pb.file_url);
    vid.file_url = pb.file_url; card.asset_url = pb.file_url; vid.updated_at = new Date().toISOString();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, native_committed: true, row: { updated_at: vid.updated_at } }) });
  });
  const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await S.ctx.route('https://e.example/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PNG1 }));

  const open = async (w, h) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    if (w < 600) { await page.getByText(card.name).first().click(); await sleep(1000); }
    await sleep(1800);
    return page;
  };
  // 17 Nov polish (items 3 and 4): the card has no grid (a version is picked on its tab) and the strip's actions are in
  // the menu its one line opens; these helpers read and press them there.
  const pickRow = async (page, l) => {
    await page.evaluate((x) => { const t = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab:not(.trl-tab-add)')].filter((b) => b.getClientRects().length).find((b) => b.textContent.trim().replace(/Trial$/, '') === x); if (t) t.click(); }, l);
    await sleep(300);
  };
  const stripMenu = async (page) => {
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    // A scroll closes an open menu (as every house menu does), so the line is brought into view first.
    const has = await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip-menu')].filter((x) => x.getClientRects().length).pop(); if (!b) return false; b.scrollIntoView({ block: 'center' }); return true; });
    if (!has) return false;
    await sleep(250);
    await page.evaluate(() => { const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip-menu')].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); });
    await sleep(350);
    return has;
  };
  const stripRead = async (page) => {
    if (!(await stripMenu(page))) return { btns: [], note: '' };
    const r = await page.evaluate(() => ({
      btns: [...document.querySelectorAll('.trl-strip-pop .trl-sbtn')].map((b) => ({ t: (b.querySelector('.trl-sbtn-t') || b).textContent.trim(), on: !b.disabled, tip: b.getAttribute('data-tip') || '' })),
      note: ((document.querySelector('.trl-strip-pop .trl-strip-note') || {}).textContent || '').trim() }));
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    return r;
  };
  const stripClick = async (page, re) => {
    await stripMenu(page);
    await page.locator('.trl-strip-pop .trl-sbtn', { hasText: re }).last().click();
  };
  const view = async (page) => {
    const v = await viewNow(page);
    if (!v) return v;
    const r = await stripRead(page);
    v.btns = r.btns; v.line = v.line || r.note;
    return v;
  };
  // What the visible copy of the card shows.
  const viewNow = (page) => page.evaluate(() => {
    const cards = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent);
    const c = cards[cards.length - 1];
    if (!c) return null;
    const vis = (el) => !!el && el.getClientRects().length > 0;
    const strip = c.querySelector('.trl-strip');
    const btns = strip ? [...strip.querySelectorAll('.trl-sbtn')].filter(vis).map((b) => ({ t: b.textContent.trim(), on: !b.disabled, tip: b.getAttribute('data-tip') || '' })) : [];
    const pills = [...c.querySelectorAll('.trl-parts .cal-fld-substatus-trigger')].filter(vis).map((b) => b.getAttribute('aria-label') || '');
    const grid = [...c.querySelectorAll('.trl-grid tbody tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((x) => x.textContent.trim()).join('|'));
    return {
      cardPills: [...c.querySelectorAll('.cal-fld-substatus-wrap[class*="cal-comp-"]')].filter(vis).length,
      setAll: vis(c.querySelector('.cal-fld-setall')),
      stripLbl: strip ? (strip.querySelector('.trl-strip-lbl') || {}).textContent : '',
      stripPill: strip && strip.querySelector('.trl-spill') ? strip.querySelector('.trl-spill').textContent.trim() : '',
      line: strip && strip.querySelector('.trl-strip-line') ? strip.querySelector('.trl-strip-line').textContent.trim() : '',
      btns, pills, grid,
      tabs: [...c.querySelectorAll('.trl-tabs .trl-tab')].filter(vis).map((t) => t.textContent.trim()),
      wide: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  const errs = [];
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    fresh(); T.attach = [];
    T.versions.forEach((x) => { x.status = 'waiting'; });
    T.sw.scheduled_at = null;
    let page = await open(w, h);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
    // Drop Version A (the card's) from the Versions menu: Sidney's line, then the swap.
    await pickRow(page, 'A');
    await sleep(400);
    await page.locator('.cal-card[data-pid="p_t1"] .trl-vmenu').last().click();
    await sleep(300);
    await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Drop Version A$/ }).last().click();
    await page.waitForSelector('#confirmOverlay.active', { timeout: 5000 }).catch(() => {});
    const msg = await page.evaluate(() => (document.getElementById('confirmMsg') || {}).textContent || '');
    ok(msg === 'Dropping Version A makes Version B the primary version (the one on the card).', `${label}: Q-T: the confirm says which version becomes the card ("${msg}")`);
    const n0 = T.calls.length;
    await page.click('#confirmYes');
    await sleep(2500);
    const seq = T.calls.slice(n0).map((c) => c.action + (c.step ? ':' + c.step : '') + (c.direction ? ':' + c.direction : '')).filter((a) => !/^(list|read)/.test(a));
    ok(seq.join(' > ') === 'swap_begin:drop > swap_step:link > swap_step:fields > swap_finish', `${label}: Q-T: the Drop swap runs in order (${seq.join(' > ')})`);
    ok(T.attach[T.attach.length - 1] === LINK('B') && T.sw.card_letter === 'B' && T.versions.find((x) => x.letter === 'A').status === 'dropped', `${label}: Q-T: B's link is on the card, B is the card, A is dropped`);
    await page.close();
    // Switch off choosing a version (23.1).
    fresh(); T.attach = [];
    T.versions.forEach((x) => { x.status = 'waiting'; });
    T.sw.scheduled_at = null;
    page = await open(w, h);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
    await tglMenu(page);
    await sleep(300);
    const items = await page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item')].map((b) => b.textContent.trim()));
    ok(items[0] === 'Keep Version A (on the card)' && items.includes('Version C'), `${label}: 23.1: switching off asks which version stays (${items.join(' | ')})`);
    const n1 = T.calls.length;
    await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Version C$/ }).last().click();
    await sleep(2500);
    const seq2 = T.calls.slice(n1).map((c) => c.action + (c.step ? ':' + c.step : '') + (c.direction ? ':' + c.direction : '') + (c.attempt_id && c.action === 'switch_set' ? ':attempt' : '')).filter((a) => !/^(list|read)/.test(a));
    ok(seq2.join(' > ') === 'swap_begin:off > swap_step:link > swap_step:fields > switch_set:attempt', `${label}: 23.1: the switch-off swap runs, ending with switch_set off (${seq2.join(' > ')})`);
    ok(T.sw.enabled === false && T.sw.card_letter === 'C' && T.attach[T.attach.length - 1] === LINK('C'), `${label}: 23.1: the trial is off and Version C is on the card`);
    ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${label}: no sideways scroll`);
    await page.close();
    // The one-time settle (2.2): a staff page runs it by itself, once.
    fresh(); T.versions.forEach((x) => { x.status = 'waiting'; }); T.sw.scheduled_at = null; T.settleDue = true; T.sw.card_letter = 'B';
    const n2 = T.calls.length;
    page = await open(w, h);
    await sleep(3000);
    const seq3 = T.calls.slice(n2).map((c) => c.action + (c.direction ? ':' + c.direction : '')).filter((a) => /^swap/.test(a));
    ok(seq3[0] === 'swap_begin:settle' && seq3[seq3.length - 1] === 'swap_finish' && seq3.filter((a) => a === 'swap_begin:settle').length === 1 && !T.settleDue,
      `${label}: 2.2: a staff page runs the one-time settle once (${seq3.join(' > ')})`);
    await page.close();
  }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-step5-swaps-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
