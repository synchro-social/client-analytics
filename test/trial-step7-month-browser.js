'use strict';
/*
 * Trial version card, step 7 (plan docs/plans/2026-11-trial-version-card/plan.md, 4: Month, Week and phone), IN A REAL
 * BROWSER, fully offline (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2 trial card:
 *   - Month and Week show one dot per live version, coloured by its least-advanced part (B, whose video needs tweaks,
 *     is a Tweaks dot even though its overall status says nothing), named in words;
 *   - hovering or focusing the pill opens the grid in a small popover (read only, no buttons), Escape closes it;
 *   - after a winner the card is an ordinary card: no dots, no popover;
 *   - on a phone the grid is one line of pips that opens the grid in a sheet (focus on Close, a row picks that version
 *     and closes it, focus back on the pips; Escape closes); five tabs scroll sideways inside their row;
 *   at 1440 and 390, no sideways page scroll, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-step7-' + l.toLowerCase();
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const S = await createEnv(ENGINE !== 'chromium' ? { engine: ENGINE } : {});
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const T0 = '2026-11-10T10:00:00.000Z';
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const tw = () => Object.assign(V.emptyPart(), { change: { by: 'smm', note: 'Shorter', at: T0, needs_client: true }, rev: 1 });
  const T = { winner: null, n: 3 };
  const versions = () => {
    const vs = ['A', 'B', 'C', 'D', 'E'].slice(0, T.n).map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      caption: null, cta: null, client_pass_at: null, parts: { video: l === 'B' ? tw() : okP(), thumbnail: okP(), caption: okP() } }));
    if (T.winner) for (const v of vs) v.status = v.letter === T.winner ? 'winner' : 'lost';
    return vs;
  };
  const mainLink = () => String(vid.file_url || card.asset_url || '');

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    const vs = versions();
    const cardF = { thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null };
    const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF });
    const shape = Object.assign({ enabled: true, winner_letter: T.winner }, V.readShapeV2(base, vs, { client: false, cardLetter: T.winner || 'A', card: cardF, mainLink: mainLink() }), { swap: null });
    const body = b.action === 'list' ? { ok: true, cards: { p_t1: shape } }
      : b.action === 'list_many' ? { ok: true, clients: Object.fromEntries((b.clients || []).map((c) => [c, { cards: c === 'fixtureclient' ? { p_t1: shape } : {} }])) }
        : Object.assign({ ok: true }, shape);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  });
  vid.file_url = LINK('A'); card.asset_url = LINK('A');
  card.scheduled_date = iso(3);

  const open = async (w, h) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    // The view is remembered across pages: start every page on the card list.
    await page.evaluate(() => { if (calState.view !== 'organizer') onCalViewChange('organizer'); });
    await sleep(1800);
    return page;
  };
  const toView = async (page, v) => {
    await page.evaluate(([vv, d]) => { if (vv === 'month') calState.monthCursor = d.slice(0, 8) + '01'; else if (vv === 'week') calState.weekCursor = d; onCalViewChange(vv); }, [v, card.scheduled_date]);
    await sleep(1500);
  };
  const marks = (page) => page.evaluate(() => {
    const m = document.querySelector('.trl-mk');
    return m ? { tones: [...m.querySelectorAll('.trl-mk-v')].map((x) => x.getAttribute('data-tone')), name: m.getAttribute('aria-label') } : null;
  });
  const pop = (page) => page.evaluate(() => {
    const p = document.getElementById('trlMkPop');
    if (!p || p.hidden) return null;
    const pill = document.querySelector('.cal-month-pill:has(.trl-mk), .cal-week-card:has(.trl-mk)');
    return { rows: [...p.querySelectorAll('tbody tr')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()), buttons: p.querySelectorAll('button').length,
      described: !!(pill && pill.getAttribute('aria-describedby') === 'trlMkPop'), inView: (() => { const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1; })() };
  });
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const pillSel = '.cal-month-pill:has(.trl-mk), .cal-week-card:has(.trl-mk)';

  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    T.winner = null; T.n = 3;
    let page = await open(w, h);
    // A phone's card list may open as a grid of tiles: its List view shows the cards themselves.
    const listBtn = await page.$('[data-thumb-display="list"]');
    if (listBtn) { await listBtn.click(); await sleep(800); }
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
    await sleep(300);
    if (w < 600) {
      // The phone: the grid is one line of pips; it opens the grid in a sheet.
      const pips = await page.evaluate(() => { const g = document.querySelector('.cal-card[data-pid="p_t1"] .trl-v2 > .trl-grid'), p = document.querySelector('.cal-card[data-pid="p_t1"] .trl-pips');
        return { grid: !!(g && g.offsetParent), pips: !!(p && p.offsetParent), versions: p ? p.querySelectorAll('.trl-pips-v').length : 0, name: p ? p.getAttribute('aria-label') : '' }; });
      ok(!pips.grid && pips.pips && pips.versions === 3 && /Version B: Video Tweaks Needed/.test(pips.name), `${label}: the grid is one line of pips, named in words (${JSON.stringify(pips)})`);
      if (process.env.STEP7_SHOTS) { const c = await page.$('.cal-card[data-pid="p_t1"] .trl-v2'); if (c) await c.screenshot({ path: path.join(process.env.STEP7_SHOTS, 'pips-' + w + '.png') }); }
      await page.locator('.cal-card[data-pid="p_t1"] .trl-pips').click();
      await sleep(400);
      if (process.env.STEP7_SHOTS) await page.screenshot({ path: path.join(process.env.STEP7_SHOTS, 'sheet-' + w + '.png') });
      let sh = await page.evaluate(() => { const d = document.querySelector('#trlGridSheet [role="dialog"]'); return d ? { rows: d.querySelectorAll('tbody tr').length, focus: document.activeElement && document.activeElement.textContent.trim(), fits: d.getBoundingClientRect().width <= window.innerWidth + 1 } : null; });
      ok(sh && sh.rows === 3 && sh.focus === 'Close' && sh.fits, `${label}: the pips open the grid in a sheet, focus on Close (${JSON.stringify(sh)})`);
      await page.locator('#trlGridSheet .trl-grid-v', { hasText: 'C' }).click();
      await sleep(600);
      sh = await page.evaluate(() => ({ open: !!document.getElementById('trlGridSheet'), tab: ((document.querySelector('.cal-card[data-pid="p_t1"] .trl-tab.on') || {}).textContent || '').trim().slice(0, 1),
        focus: !!(document.activeElement && document.activeElement.classList.contains('trl-pips')) }));
      ok(!sh.open && sh.tab === 'C' && sh.focus, `${label}: a row in the sheet picks that version and closes it, focus back on the pips (${JSON.stringify(sh)})`);
      await page.locator('.cal-card[data-pid="p_t1"] .trl-pips').click(); await sleep(300);
      await page.keyboard.press('Escape'); await sleep(300);
      ok(!(await page.$('#trlGridSheet')), `${label}: Escape closes the sheet`);
      await page.close();
      // Five versions: the tabs scroll sideways in their own row; the page does not.
      T.n = 5;
      page = await open(w, h);
      const list5 = await page.$('[data-thumb-display="list"]');
      if (list5) { await list5.click(); await sleep(800); }
      await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'), null, { timeout: 15000 }).catch(() => {});
      const tabs = await page.evaluate(() => { const r = document.querySelector('.cal-card[data-pid="p_t1"] .trl-tabs'); return r ? { n: r.querySelectorAll('.trl-tab').length, scrolls: r.scrollWidth > r.clientWidth || getComputedStyle(r).overflowX === 'auto' } : null; });
      ok(tabs && tabs.n === 5 && tabs.scrolls && !(await wide(page)), `${label}: five tabs scroll sideways in their row, the page does not (${JSON.stringify(tabs)})`);
    } else {
      const g = await page.evaluate(() => { const g = document.querySelector('.cal-card[data-pid="p_t1"] .trl-v2 > .trl-grid'), p = document.querySelector('.cal-card[data-pid="p_t1"] .trl-pips'); return { grid: !!(g && g.offsetParent), pips: !!(p && p.offsetParent) }; });
      ok(g.grid && !g.pips, `${label}: on a wide screen the grid shows, not the pips`);
    }
    await page.close();
    T.n = 3;
    page = await open(w, h);
    for (const v of ['month', 'week']) {
      await toView(page, v);
      const m = await marks(page);
      ok(m && m.tones.join(',') === 'ok,chg,ok' && /Version B change asked/.test(m.name), `${label} ${v}: a dot per version by its least-advanced part (B's video needs tweaks), named in words (${JSON.stringify(m)})`);
      if (w >= 600) {
        await page.hover(pillSel);
        await sleep(400);
        let p = await pop(page);
        if (process.env.STEP7_SHOTS) await page.screenshot({ path: path.join(process.env.STEP7_SHOTS, 'pop-' + v + '-' + w + '.png') });
        ok(p && p.rows.length === 3 && /^B .*Tweaks/.test(p.rows[1]) && p.buttons === 0 && p.described && p.inView, `${label} ${v}: hovering the pill opens the grid in a popover, read only, on screen (${JSON.stringify(p)})`);
        await page.mouse.move(2, 2); await sleep(300);
        ok(!(await pop(page)), `${label} ${v}: moving away closes the popover`);
      }
      await page.evaluate((sel) => document.querySelector(sel).focus(), pillSel);
      await sleep(300);
      let p = await pop(page);
      ok(p && p.rows.length === 3 && p.described, `${label} ${v}: focusing the pill opens the popover (keyboard)`);
      await page.keyboard.press('Escape'); await sleep(200);
      ok(!(await pop(page)), `${label} ${v}: Escape closes the popover`);
      ok(!(await wide(page)), `${label} ${v}: no sideways scroll`);
    }
    ok(!page.errors.length, `${label}: no page errors (${page.errors.join(' | ')})`);
    await page.close();
    // After a winner: an ordinary card on Month, no dots and no popover.
    T.winner = 'B'; T.n = 3;
    page = await open(w, h);
    await toView(page, 'month');
    ok(!(await marks(page)), `${label}: after a winner Month shows an ordinary card, no dots`);
    await page.close();
  }
  await S.close();
  console.log(`\ntrial-step7-month-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
