'use strict';
/*
 * Trial version card, STEP 5 PART 2 (plan 3.2, 21.7, 16.3) IN A REAL BROWSER, on the step-4 harness: on a v2 trial card
 * the old versions list is gone. The Video row's arrow opens a Versions menu (change the selected version's link, its
 * new cut, drop it, bring a dropped one back, add one, import from Frame); New cut ready sits on the selected version's
 * Video row when its video has a change asked; a v1-style list never draws. At 1440 and 390.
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
    console.log('trial-step5-menu-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const T0 = '2026-11-10T10:00:00.000Z';
  const T = { versions: [], sw: {}, calls: [] };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const fresh = () => {
    T.versions = ['A', 'B', 'C', 'D'].map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      thumbnail_url: null, caption: l === 'B' ? 'Version B words, fixture.' : null, cta: null, client_pass_at: null, trial_ends_at: null,
      parts: { video: l === 'C' ? Object.assign(V.emptyPart(), { change: { by: 'smm', note: 'Shorter', at: T0, needs_client: true }, rev: 1 }) : okP(), thumbnail: okP(), caption: okP() } }));
    T.versions.find((x) => x.letter === 'D').status = 'dropped';
    T.versions.forEach((v) => { v.status = V.statusFromParts(v, T.versions, { cardLetter: 'A' }); });
    T.sw = { enabled: true, rules: 'v2', card_letter: 'A', scheduled_at: null, trial_closed_at: null, winner_letter: null };
    T.calls = [];
    Object.assign(card, { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', status: 'Approved', scheduled_date: iso(5),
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
      const out = V.readShapeV2(base, vs, { client: false, cardLetter: 'A', card: cardF(), mainLink: mainLink() });
      return Object.assign({ enabled: true, winner_letter: null }, out, { scheduled: V.isScheduled(T.sw, card), gate: V.gate(vs, { cardLetter: 'A', current: current() }),
        scheduled_at: T.sw.scheduled_at, trial_closed: false, start_on: true });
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
    if (b.action === 'version_drop' || b.action === 'version_restore') {
      const x = vs.find((y) => y.letter === b.letter);
      x.status = b.action === 'version_drop' ? 'dropped' : 'waiting';
      return reply(Object.assign({ ok: true, changed: [b.letter] }, shape()));
    }
    if (b.action === 'version_new_cut') {
      const res = V.newCutPatchV2(vs, b.letter, b.part || 'video', { cardLetter: 'A' });
      if (res.error) return reply({ ok: false, error: res.error }, 400);
      Object.assign(vs.find((y) => y.letter === b.letter), res.patch);
      return reply(Object.assign({ ok: true, changed: [b.letter] }, shape()));
    }
    return reply({ ok: false, error: 'unknown_action' }, 400);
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
  const vis = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).length, sel);
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    fresh();
    const page = await open(w, h);
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
    ok(await vis(page, '.cal-card[data-pid="p_t1"] .trl-list') === 0, `${label}: no versions list on a v2 card`);
    // Version C: its video has a change asked: New cut ready sits on its Video row.
    await pickRow(page, 'C');
    await sleep(400);
    ok(await vis(page, '.cal-card[data-pid="p_t1"] .trl-newcut') === 1, `${label}: New cut ready is on Version C's Video row`);
    const n0 = T.calls.length;
    await page.locator('.cal-card[data-pid="p_t1"] .trl-newcut').last().click();
    await sleep(900);
    const nc = T.calls.slice(n0).find((c) => c.action === 'version_new_cut');
    ok(nc && nc.letter === 'C', `${label}: it sends version_new_cut for Version C (${JSON.stringify(nc || null)})`);
    // The Versions menu.
    await page.locator('.cal-card[data-pid="p_t1"] .trl-vmenu').last().click();
    await sleep(300);
    const items = await page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item')].map((b) => b.textContent.trim() + (b.disabled ? ' (off)' : '')));
    // 17 Nov polish (item 6): the link is the row's pencil and Add is the + after the tabs, so neither is in this menu.
    ok(!items.some((t) => /link/.test(t)) && items.includes('Drop Version C') && items.includes('Bring back Version D') && !items.includes('Add a version'),
      `${label}: the Versions menu has Drop and Bring back, no link change and no Add (${items.join(' | ')})`);
    const n1 = T.calls.length;
    await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Bring back Version D$/ }).last().click();
    await sleep(900);
    ok(T.calls.slice(n1).some((c) => c.action === 'version_restore' && c.letter === 'D'), `${label}: Bring back sends version_restore for D`);
    // Add (the + after the tabs): only the paste row opens, never the whole list.
    await page.keyboard.press('Escape');
    await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
    await page.locator('.cal-card[data-pid="p_t1"] .trl-tabs .trl-tab-add').last().click();
    await sleep(500);
    // 18 Nov: with a version on the card the + offers two choices; "Paste a link" is the paste row.
    if (await page.$('.trl-add-pop')) { await page.locator('.trl-add-pop [role=menuitem]', { hasText: 'Paste a link' }).click(); await sleep(500); }
    ok(await vis(page, '.cal-card[data-pid="p_t1"] .trl-list .trl-link-input') === 1 && await vis(page, '.cal-card[data-pid="p_t1"] .trl-list .trl-v:not(.trl-add)') === 0,
      `${label}: Add opens only the paste row`);
    // The menu on the card's version: Drop is offered (part 3: it runs the drop swap behind the Q-T confirm,
    // covered in trial-step5-swaps-browser.js).
    await page.keyboard.press('Escape');
    await pickRow(page, 'A');
    await sleep(400);
    await page.locator('.cal-card[data-pid="p_t1"] .trl-vmenu').last().click();
    await sleep(300);
    const items2 = await page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item')].map((b) => b.textContent.trim() + (b.disabled ? ' (off)' : '')));
    ok(items2.includes('Drop Version A'), `${label}: the version on the card offers Drop (the drop swap) (${items2.join(' | ')})`);
    ok(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${label}: no sideways scroll`);
    await page.close();
  }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-step5-menu-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
