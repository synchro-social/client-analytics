'use strict';
/*
 * THE ONE TRIAL MENU (Sidney, 7 Dec 2026), IN A REAL BROWSER, fully offline. The switch, the Trial reels button, the strip's
 * menu and Set all are one menu: the strip's "Trial · N versions" on a trial card, a "Trial" button by Notes on any other.
 * It holds Trial reels on or off, where the trial goes (the feed or trial only), Set all, and the strip's actions.
 * TRIAL_MENU_SHOTS=<dir> writes screenshots (fictional data only).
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
    console.log('trial-one-menu-browser: ' + ENGINE + ' could not start here; skipped'); process.exit(process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1' ? 1 : 0);
  }
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const T0 = '2026-11-10T10:00:00.000Z';
  const T = { versions: [], sw: {}, calls: [] };
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const fresh = () => {
    T.versions = ['A', 'B', 'C'].map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      thumbnail_url: null, caption: l === 'B' ? 'Version B words, fixture.' : null, cta: null, client_pass_at: null, trial_ends_at: null,
      parts: { video: okP(), thumbnail: okP(), caption: l === 'B' ? V.emptyPart() : okP() } }));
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
        scheduled_at: T.sw.scheduled_at, trial_closed: false, start_on: true, trial_only: T.sw.trial_only === true, enabled: T.sw.enabled !== false });
    };
    if (b.action === 'list') return reply({ ok: true, cards: T.sw.enabled === false ? {} : { p_t1: shape() } });
    if (b.action === 'feed_set') { T.sw.trial_only = b.trial_only === true; return reply({ ok: true, trial_only: T.sw.trial_only }); }
    if (b.action === 'switch_set') { T.sw.enabled = b.enabled === true; return reply({ ok: true, enabled: T.sw.enabled }); }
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
  const SHOTS = process.env.TRIAL_MENU_SHOTS || '';
  const shotCard = async (page, name) => { if (!SHOTS) return; require('fs').mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }).catch(() => {}); };
  const theme = async (page, th) => { await page.evaluate((x) => { document.documentElement.setAttribute('data-theme', x); try { localStorage.setItem('syncview_theme', x); } catch (e) {} }, th); await sleep(250); };
  const menuText = (page) => page.evaluate(() => { const m = document.querySelector('.trl-mm'); return m ? m.textContent.replace(/\s+/g, ' ').trim() : ''; });
  const press = async (page, sel) => { await page.evaluate((q) => { try { _calCloseStatusMenu(); } catch (e) {} const b = [...document.querySelectorAll(q)].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); }, sel); await sleep(400); await page.evaluate((q) => { const b = [...document.querySelectorAll(q)].filter((x) => x.getClientRects().length).pop(); if (b) b.click(); }, sel); await sleep(500); };
  const errs = [];
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    for (const th of ['light', 'dark']) {
      const label = w + 'px ' + th;
      // ---- a trial card: the strip is the menu ----
      fresh();
      let page = await open(w, h);
      page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
      await theme(page, th);
      await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-strip'), null, { timeout: 15000 }).catch(() => {});
      const gone = await page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return { sw: !!c.querySelector('.trl-sw-slot'), setall: !!c.querySelector('.trl-setall'), make: !!c.querySelector('.trm-btn'), btn: !!c.querySelector('.trl-menu-btn') }; });
      ok(!gone.sw && gone.setall && !gone.make && !gone.btn, `${label}: no separate switch or Trial reels button on a trial card, and the visible Set all is back (Sidney, 7 Dec) (${JSON.stringify(gone)})`);
      await press(page, '.cal-card[data-pid="p_t1"] .trl-strip-menu');
      let t = await menuText(page);
      ok(/Trial reels\s*On/i.test(t) && /Goes to the feed/i.test(t) && /Trial only/i.test(t) && /Set all versions/i.test(t), `${label}: the one menu holds on or off, where it goes and Set all (${t.slice(0, 160)})`);
      await shotCard(page, `menu-on-${w}-${th}`);
      const n0 = T.calls.length;
      await page.locator('.trl-mm .trl-mm-opt', { hasText: 'Trial only' }).click(); await sleep(700);
      ok(T.calls.slice(n0).some((c) => c.action === 'feed_set' && c.trial_only === true), `${label}: Trial only sends feed_set`);
      await press(page, '.cal-card[data-pid="p_t1"] .trl-strip-menu');
      ok(await page.evaluate(() => { const o = document.querySelector('.trl-mm .trl-mm-opt.is-on'); return !!o && /Trial only/.test(o.textContent); }), `${label}: the menu then shows Trial only as chosen`);
      await shotCard(page, `menu-only-${w}-${th}`);
      await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
      await sleep(300); await shotCard(page, `one-bar-${w}-${th}`);
      await press(page, '.cal-card[data-pid="p_t1"] .trl-strip-menu');
      ok(!/Pick the winner/i.test(await menuText(page)), `${label}: a Trial only card has no Pick the winner step`);
      await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} });
      await page.close();
      // ---- a card with trial reels off: the Trial button by Notes ----
      fresh(); T.sw.enabled = false;
      page = await open(w, h);
      page.on('pageerror', (e) => errs.push(label + ' off: ' + String(e && e.message || e)));
      await theme(page, th);
      const off = await page.evaluate(() => { const c = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((x) => x.offsetParent).pop(); return { btn: !!c.querySelector('.trl-menu-btn'), sw: !!c.querySelector('.trl-sw-slot') }; });
      ok(off.btn && !off.sw, `${label}: with trial reels off the card has one Trial button and no switch (${JSON.stringify(off)})`);
      await shotCard(page, `button-off-${w}-${th}`);
      await press(page, '.cal-card[data-pid="p_t1"] .trl-menu-btn');
      t = await menuText(page);
      ok(/Trial reels\s*Off/i.test(t) && !/Goes to the feed/i.test(t), `${label}: the menu says Off and offers only the switch (${t.slice(0, 100)})`);
      await shotCard(page, `menu-off-${w}-${th}`);
      await page.close();
    }
  }
  ok(!errs.length, 'no page errors (' + errs.join(' | ') + ')');
  await S.close();
  console.log(`trial-one-menu-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
