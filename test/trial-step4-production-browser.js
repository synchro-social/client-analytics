'use strict';
/*
 * Trial version card, step 4 (plan docs/plans/2026-11-trial-version-card/plan.md, 3.5 and Q-V: "Production mirrors the
 * Calendar") IN A REAL BROWSER, fully offline (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2
 * trial card Production's video sub-issue shows each version's own video part, and the thumbnail sub-issue each
 * version's thumbnail part, in the block headed "Trial" after Assets (Sidney, 18 Nov: "Trial 3 versions", then a row
 * per version: A Approved, B Tweaks Needed, C Trial), at 1440 and 390, with no sideways scroll. A v1 card keeps
 * today's rows (no block). TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
const LINK = (l) => 'https://f.io/fixture-step4p-' + l.toLowerCase();
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const S = await createEnv(ENGINE !== 'chromium' ? { engine: ENGINE } : {});
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const T0 = '2026-11-10T10:00:00.000Z';
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const tw = () => Object.assign(V.emptyPart(), { change: { by: 'smm', note: 'Shorter', at: T0, needs_client: true }, rev: 1 });
  const T = { rules: 'v2', swap: null };
  const versions = () => [
    { id: 'vA', letter: 'A', status: 'waiting', parts: { video: okP(), thumbnail: okP(), caption: okP() } },
    { id: 'vB', letter: 'B', status: 'change asked', thumbnail_url: 'https://e.example/b.jpg', parts: { video: tw(), thumbnail: V.emptyPart(), caption: okP() } },
    { id: 'vC', letter: 'C', status: 'on trial', parts: { video: okP(), thumbnail: okP(), caption: okP() } },
  ].map((v) => Object.assign({ frame_url: LINK(v.letter), revision: 0, updated_at: T0, post_id: 'p_t1', caption: null, cta: null, client_pass_at: null }, v));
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
    const reply = (obj, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    const vs = versions();
    const cardF = { thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null };
    const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: T.rules === 'v2' ? null : card.video_status, card: cardF });
    const shape = Object.assign({ enabled: true, winner_letter: null }, T.rules === 'v2' ? V.readShapeV2(base, vs, { client: false, cardLetter: 'A', card: cardF, mainLink: mainLink() }) : base, { swap: T.swap });
    if (b.action === 'list') return reply({ ok: true, cards: { p_t1: shape } });
    if (b.action === 'read') return reply(Object.assign({ ok: true, video_deliverable_id: 'del_vid_1' }, T.rules === 'v2' ? { graphic_deliverable_id: 'del_gra_1' } : {}, shape,
      b.probe === true ? { link_states: Object.fromEntries(vs.map((v) => [v.letter, { state: 'available', http_status: 200 }])) } : {}));
    return reply({ ok: false, error: 'unknown_action' }, 400);
  });
  await S.ctx.route('**/functions/v1/production-write{,?*}', async (route) => {
    const r = route.request();
    let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
    if (r.method() !== 'POST' || b.action !== 'asset_access_read') return route.fallback();
    const file = b.id === 'del_vid_1' ? mainLink() : null;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: 'video', assets: [
      { slot: 'filming_plan', state: 'missing', url: null }, { slot: 'raw_footage', state: 'missing', url: null }, { slot: 'delivery_folder', state: 'missing', url: null },
      { slot: 'deliverable_file', state: file ? 'available' : 'missing', url: file, http_status: file ? 200 : undefined }] }) });
  });
  vid.file_url = LINK('A'); card.asset_url = LINK('A');

  const open = async (w, h, id) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openProduction(page);
    await page.evaluate((x) => _prodOpenDeliverable(x), id);
    await sleep(2200);
    return page;
  };
  const line = (page) => page.evaluate(() => {
    const n = [...document.querySelectorAll('.trl-prod-block')].find((x) => x.offsetParent);
    return { label: n ? n.querySelector('.prod-assets-head').innerText.replace(/\s+/g, ' ').trim() : '',
      words: n ? [...n.querySelectorAll('.trl-prod-row')].map((x) => x.querySelector('.prod-asset-label').textContent.trim().replace(/^Version /, '') + ' · ' + ((x.querySelector('.trl-prod-pw') || {}).textContent || '').trim()) : [],
      wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  const errs = [];
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    T.rules = 'v2';
    let page = await open(w, h, 'del_vid_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    let l = await line(page);
    ok(l.label === 'Trial 3 versions' && l.words.join(' / ') === 'A · Approved / B · Tweaks Needed / C · Trial',
      `${label}: the video sub-issue shows each version's own video status (${l.label}: ${l.words.join(' / ')})`);
    ok(!l.wide, `${label}: no sideways scroll on the video sub-issue`);
    await page.close();
    page = await open(w, h, 'del_gra_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    l = await line(page);
    ok(l.words.join(' / ') === 'A · Approved / B · For SMM Approval / C · Trial', `${label}: the thumbnail sub-issue shows each version's own thumbnail status (${l.words.join(' / ')})`);
    ok(!l.wide, `${label}: no sideways scroll on the thumbnail sub-issue`);
    await page.close();
    // Step 5 (16.3): while a winner is being picked, both sub-issues' card rows take no edit, and say why.
    T.swap = { state: 'pending', direction: 'pick', target: 'B' };
    page = await open(w, h, 'del_vid_1');
    const lock = await page.evaluate(() => ({ note: ((document.querySelector('.trl-prod-lock') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
      // The card's rows: the Deliverable file row and every version's row (other asset slots keep their Edit).
      edits: [...document.querySelectorAll('.prod-assets-list [data-prod-asset-slot="deliverable_file"] .prod-asset-edit, .prod-assets-list .trl-prod-v .prod-asset-edit')].filter((e) => e.offsetParent && !e.disabled).length }));
    ok(/Version B is being made the card: editing is paused/.test(lock.note) && lock.edits === 0, `${label}: while a pick is pending the video sub-issue's rows take no edit (${lock.note}; ${lock.edits} edit buttons)`);
    await page.close();
    T.swap = null;
    T.rules = null;
    page = await open(w, h, 'del_vid_1');
    l = await line(page);
    ok(!l.label && !l.words.length, `${label}: a v1 card keeps today's rows (no version line)`);
    await page.close();
  }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-step4-production-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
