'use strict';
/*
 * Trial version card, step 8 part 2, the card (plan docs/plans/2026-11-trial-version-card/plan.md, 16.2), IN A REAL
 * BROWSER, fully offline (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a Scheduled v2 trial card:
 *   - choosing Tweaks Needed on a version's part asks first, with "Needs the client's OK again" (off by default); left
 *     off, version_status_set carries no needs_client (team only on the server); ticked, needs_client: true;
 *   - before Scheduled, Tweaks Needed asks nothing (as before);
 *   - while a version waits on the client's OK, the strip says "Waiting for the client's OK on Version B.";
 *   at 1440 and 390, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-step8b-' + l.toLowerCase();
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
  const T = { winner: null, n: 3, scheduled: true, calls: [], bClient: false };
  const versions = () => {
    const vs = ['A', 'B', 'C', 'D', 'E'].slice(0, T.n).map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
      caption: null, cta: null, client_pass_at: null, parts: { video: l === 'B' && T.bClient ? Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0 }) : okP(), thumbnail: okP(), caption: okP() } }));
    if (T.winner) for (const v of vs) v.status = v.letter === T.winner ? 'winner' : 'lost';
    return vs;
  };
  const mainLink = () => String(vid.file_url || card.asset_url || '');

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    if (!['list', 'list_many', 'read'].includes(b.action)) T.calls.push(b);
    const vs = versions();
    const cardF = { thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null };
    const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF });
    const shape = Object.assign({ enabled: true, winner_letter: T.winner }, V.readShapeV2(base, vs, { client: false, cardLetter: T.winner || 'A', card: cardF, mainLink: mainLink() }), { swap: null, scheduled: T.scheduled, scheduled_at: T.scheduled ? T0 : null });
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
    await page.evaluate(() => { if (calState.view !== 'organizer') onCalViewChange('organizer'); });
    await sleep(1500);
    const listBtn = await page.$('[data-thumb-display="list"]');
    if (listBtn) { await listBtn.click(); await sleep(800); }
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .trl-row'), null, { timeout: 15000 }).catch(() => {});
    await sleep(300);
    return page;
  };
  const ask = (page) => page.evaluate(() => { const o = document.getElementById('confirmOverlay'); const w = document.getElementById('confirmCheckWrap');
    return o.classList.contains('active') ? { msg: document.getElementById('confirmTitle').textContent, box: !w.hidden, label: document.getElementById('confirmCheckLabel').textContent } : null; });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    T.scheduled = true; T.bClient = false; T.calls = [];
    let page = await open(w, h);
    const errs = []; page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
    for (const tick of [false, true]) {
      T.calls = [];
      await page.evaluate(() => { svTrialPartPick('p_t1', 'B', 'video', 'Tweaks Needed'); });
      await sleep(300);
      const a = await ask(page);
      if (!tick) ok(a && /Send Version B's video back\?/.test(a.msg) && a.box && /Needs the client's OK again/.test(a.label), `${label}: Tweaks Needed on a Scheduled card asks first, with "Needs the client's OK again" (${JSON.stringify(a)})`);
      if (tick) await page.click('#confirmCheck');
      await page.click('#confirmYes');
      await sleep(1200);
      const c = T.calls.find((x) => x.action === 'version_status_set');
      ok(c && c.letter === 'B' && c.part === 'video' && c.status === 'Tweaks Needed' && (tick ? c.needs_client === true : !('needs_client' in c)),
        `${label}: ${tick ? 'ticked: needs_client: true' : 'left off: no needs_client (team only)'} (${JSON.stringify(c)})`);
    }
    ok(!errs.length, `${label}: no page errors (${errs.join(' | ')})`);
    await page.close();
    // Before Scheduled: no question.
    T.scheduled = false; T.calls = [];
    page = await open(w, h);
    await page.evaluate(() => { svTrialPartPick('p_t1', 'B', 'video', 'Tweaks Needed'); });
    await sleep(1200);
    ok(!(await ask(page)) && T.calls.some((x) => x.action === 'version_status_set'), `${label}: before Scheduled, Tweaks Needed asks nothing (as before)`);
    await page.close();
    // B waits on the client's OK on a Scheduled card: the trial dropdown says so.
    T.scheduled = true; T.bClient = true;
    page = await open(w, h);
    await page.locator('.cal-card[data-pid="p_t1"] .trl-menu-btn').locator('visible=true').last().click();
    const line = await page.evaluate(() => [...document.querySelectorAll('.trl-dd .trl-dd-note')].map((x) => x.textContent.trim()).join(' | '));
    ok(/Waiting for the client's OK on Version B\./.test(line), `${label}: the dropdown says "Waiting for the client's OK on Version B." (${line})`);
    await page.close();
  }
  await S.close();
  console.log(`\ntrial-step8b-card-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
