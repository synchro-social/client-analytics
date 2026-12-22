'use strict';
/*
 * Trial version card, step 5b part 2 (plan docs/plans/2026-11-trial-version-card/plan.md, 2.2, 3.5, Q-V, H2; round 9
 * M5): Production's list rows and the issue page's Status on a v2 trial card show each version's own status, read with
 * trial-reels list_many readonly: true, once per listed client. IN A REAL BROWSER, fully offline. The list row shows
 * every version's least-advanced part; the video sub-issue's Status reads "Trial · 4 versions" with each version's video
 * part, the thumbnail sub-issue's with each one's thumbnail part; after a winner, or on a v1 card, today's row and
 * Status. At 1440 and 390, no sideways scroll, no page errors. On the page of the batch, from 1024 to 1440, the video's
 * own name keeps its place beside the versions' words. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 *
 * (Shared fixture with the step 5b part 1 test:
 * S5, M10, L4): the editor's and designer's side in Production, IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2 trial card:
 *   - the video sub-issue's Assets box: every version row shows that version's own video status; the card's row reads
 *     "Deliverable file · Version A, on the card"; a row whose video waits for a fix carries "New cut ready", which sends
 *     version_new_cut for that version's video; each waiting row has its own (no "Which version did you fix?" line since 18 Nov);
 *     saving the same link says "Same link: press New cut ready" and writes nothing; Edit on the card's approved row
 *     asks first;
 *   - the thumbnail sub-issue gets a row per version for the designer: its own thumbnail status, "New thumbnail ready"
 *     (version_new_cut, part thumbnail) and Edit (version_fields_set thumbnail_url);
 *   - after a winner, the other versions read "Not chosen";
 *   at 1440 and 390, no sideways scroll, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
const LINK = (l) => 'https://f.io/fixture-step5b-' + l.toLowerCase();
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
  const T = { winner: null, calls: [], rules: 'v2', many: [], v2Clients: ['fixtureclient'] };
  const versions = () => {
    const vs = [
      { id: 'vA', letter: 'A', status: 'waiting', parts: { video: okP(), thumbnail: okP(), caption: okP() } },
      { id: 'vB', letter: 'B', status: 'change asked', thumbnail_url: 'https://e.example/b.jpg', parts: { video: tw(), thumbnail: tw(), caption: okP() } },
      { id: 'vC', letter: 'C', status: 'on trial', thumbnail_url: 'https://e.example/c.jpg', parts: { video: okP(), thumbnail: okP(), caption: okP() } },
      { id: 'vD', letter: 'D', status: 'change asked', parts: { video: tw(), thumbnail: okP(), caption: okP() } },
    ].map((v) => Object.assign({ frame_url: LINK(v.letter), revision: 0, updated_at: T0, post_id: 'p_t1', caption: null, cta: null, client_pass_at: null }, v));
    if (T.winner) for (const v of vs) { v.status = v.letter === T.winner ? 'winner' : 'lost'; v.parts = { video: okP(), thumbnail: okP(), caption: okP() }; }
    return vs;
  };
  const mainLink = () => String(vid.file_url || card.asset_url || '');

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : k === 'trial_reels_pages' ? { all: true } : k === 'trial_versions_v2' ? { clients: T.v2Clients }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  const shapeNow = () => {
    const vs = versions();
    const cardF = { thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null };
    const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF, winnerLetter: T.winner });
    return Object.assign({ enabled: true, winner_letter: T.winner, video_deliverable_id: 'del_vid_1', graphic_deliverable_id: 'del_gra_1' },
      V.readShapeV2(base, vs, { client: false, cardLetter: T.winner || 'A', card: cardF, mainLink: mainLink() }), { swap: null });
  };
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    const reply = (obj, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    if (!['list', 'read', 'list_many'].includes(b.action)) T.calls.push(b);
    if (b.action === 'list_many') T.many.push(b);
    const shape = shapeNow();
    if (T.rules !== 'v2') { delete shape.rules; }
    if (b.action === 'list_many') return reply({ ok: true, clients: Object.fromEntries((b.clients || []).map((c) => [c, { cards: c === 'fixtureclient' ? { p_t1: shape } : {} }])) });
    if (b.action === 'list') return reply({ ok: true, cards: { p_t1: shape } });
    if (b.action === 'read') return reply(Object.assign({ ok: true }, shape,
      b.probe === true ? { link_states: Object.fromEntries(shape.versions.map((v) => [v.letter, { state: 'available', http_status: 200 }])) } : {}));
    return reply(Object.assign({ ok: true }, shape));
  });
  await S.ctx.route('**/functions/v1/production-write{,?*}', async (route) => {
    const r = route.request();
    let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
    if (r.method() !== 'POST' || b.action !== 'asset_access_read') return route.fallback();
    const file = b.id === 'del_vid_1' ? mainLink() : b.id === 'del_gra_1' ? 'https://e.example/a.jpg' : null;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: b.id === 'del_gra_1' ? 'graphics' : 'video', assets: [
      { slot: 'filming_plan', state: 'missing', url: null }, { slot: 'raw_footage', state: 'missing', url: null }, { slot: 'delivery_folder', state: 'missing', url: null },
      { slot: 'deliverable_file', state: file ? 'available' : 'missing', url: file, http_status: file ? 200 : undefined }] }) });
  });
  vid.file_url = LINK('A'); card.asset_url = LINK('A');

  const open = async (w, h, id) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openProduction(page);
    await sleep(1500);
    if (id) { await page.evaluate((x) => _prodOpenDeliverable(x), id); await sleep(1800); }
    return page;
  };
  const rowWords = (page, id) => page.evaluate((x) => {
    const n = document.querySelector('.prod-row[data-prod-row="' + x + '"] .trl-prod-roww');
    return n ? { text: [...n.querySelectorAll('.trl-prod-w')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' / '), tip: n.getAttribute('data-prod-tip'),
      label: n.getAttribute('aria-label'), native: n.hasAttribute('title'), shown: !!n.offsetParent } : null;
  }, id);
  const props = (page) => page.evaluate(() => {
    const b = document.querySelector('[data-prod-detail-card="properties"] [data-prod-prop="status"]');
    const w = document.querySelector('[data-prod-detail-card="properties"] .trl-prod-props');
    return { label: b ? b.textContent.replace(/\s+/g, ' ').trim() : '', words: w ? [...w.querySelectorAll('.trl-prod-w')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' / ') : '' };
  });
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const errs = [];
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    T.winner = null; T.rules = 'v2'; T.many = [];
    let page = await open(w, h, '');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    if (process.env.STEP5B_SHOTS) await page.screenshot({ path: path.join(process.env.STEP5B_SHOTS, 'list-' + w + '.png') });
    const rw = await rowWords(page, 'del_vid_1');
    ok(rw && rw.text === 'A OK / B Tweaks / C Trial / D Tweaks', `${label}: the list row shows each version's least-advanced status (${rw && rw.text})`);
    ok(rw && /^Trial · 4 versions: A · Approved, B · Tweaks Needed, C · Trial, D · Tweaks Needed$/.test(rw.tip || ''), `${label}: the row says it in full words on hover and to a screen reader (${rw && rw.tip})`);
    ok(rw && rw.label === rw.tip && !rw.native, label + ': the full label matches the branded hint without a browser title');
    if (w >= 960) {
      await page.locator('.prod-row[data-prod-row="del_vid_1"] .trl-prod-roww').hover();
      const hint = page.locator('#prodTip.show');
      await hint.waitFor({ state: 'visible', timeout: 5000 });
      ok((await hint.textContent()) === rw.tip, label + ': hovering the row shows the full trial status in the shared hint');
    }
    if (w < 600) {
      const more = await page.evaluate(() => { const n = document.querySelector('.prod-row[data-prod-row="del_vid_1"] .trl-prod-more'); return n && n.offsetParent ? n.textContent.trim() : ''; });
      ok(more === '+2', `${label}: a phone row shows two versions and "+2" (${more})`);
    }
    ok(T.many.length >= 1 && T.many.every((b) => b.readonly === true) && T.many.every((b) => (b.clients || []).filter((c) => c === 'fixtureclient').length === 1),
      `${label}: Production reads the versions with list_many readonly, once per client (${JSON.stringify(T.many.map((b) => [b.readonly, b.clients]))})`);
    ok(!(await wide(page)), `${label}: no sideways scroll on the list`);
    await page.close();
    page = await open(w, h, 'del_vid_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    if (process.env.STEP5B_SHOTS) await page.screenshot({ path: path.join(process.env.STEP5B_SHOTS, 'issue-' + w + '.png') });
    let p = await props(page);
    ok(p.label === 'Trial · 4 versions' && p.words === 'A · Approved / B · Tweaks Needed / C · Trial / D · Tweaks Needed',
      `${label}: the video sub-issue's Status names no overall status and shows each version's video status (${p.label}: ${p.words})`);
    await page.close();
    page = await open(w, h, 'del_gra_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    p = await props(page);
    ok(p.label === 'Trial · 4 versions' && p.words === 'A · Approved / B · Tweaks Needed / C · Trial',
      `${label}: the thumbnail sub-issue's Status shows each thumbnail's status, D shares Version A's and is not a thumbnail of its own (${p.words})`);
    ok(!(await wide(page)), `${label}: no sideways scroll on the issue page`);
    await page.close();
    // After a winner the line is gone: an ordinary work item.
    T.winner = 'B';
    page = await open(w, h, 'del_vid_1');
    p = await props(page);
    ok(!p.words && p.label !== 'Trial · 4 versions' && !(await rowWords(page, 'del_vid_1')), `${label}: after a winner, today's Status and row (${p.label})`);
    await page.close();
    // A client not on trial_versions_v2 (trial reels on for every client, as live): Production sends no list_many at
    // all, exactly as before step 5b (supervisor review of !22).
    T.v2Clients = ['someotherclient']; T.many = []; T.rules = 'v2';
    page = await open(w, h, 'del_vid_1');
    p = await props(page);
    await sleep(500);
    ok(T.many.length === 0 && !p.words && !(await rowWords(page, 'del_vid_1')), `${label}: a client not on trial_versions_v2 sends no list_many and keeps today's row and Status (${T.many.length} reads)`);
    await page.close();
    T.v2Clients = ['fixtureclient'];
    // A v1 trial card keeps today's row and Status.
    T.winner = null; T.rules = 'v1';
    page = await open(w, h, 'del_vid_1');
    p = await props(page);
    ok(!p.words && !(await rowWords(page, 'del_vid_1')), `${label}: a v1 card keeps today's Status and row (${p.label})`);
    await page.close();
  }
  // A small laptop window, on the page of the batch: the item's own name keeps its place beside the versions' words.
  T.winner = null; T.rules = 'v2'; vid.title = 'Video 1, why your morning routine fails';
  const small = await open(1440, 900, '');
  small.on('pageerror', (e) => errs.push('small window: ' + String(e && e.message || e)));
  await small.evaluate(() => _prodOpenBatch('b1'));
  for (const w of [1440, 1280, 1180, 1024]) {
    await small.setViewportSize({ width: w, height: 900 }); await sleep(400);
    const r = await small.evaluate(() => {
      const n = [...document.querySelectorAll('#prodRoot .trl-prod-roww')].find((x) => x.offsetParent), row = n && n.parentElement, name = row && row.querySelector('.prod-title');
      const end = n && n.getBoundingClientRect().right, words = n ? [...n.children].filter((x) => x.offsetParent) : [];
      return n && { name: Math.round(name.getBoundingClientRect().width), words: words.map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(' / '), cut: words.filter((x) => x.getBoundingClientRect().right > end + 0.5).length, sign: getComputedStyle(n).textOverflow, over: end > row.getBoundingClientRect().right + 0.5 };
    });
    ok(r && r.name >= 90 && (!r.cut || r.sign === 'ellipsis') && !r.over, `${w}px ${ENGINE}: on the batch page the video's own name keeps its place beside the versions' words (${JSON.stringify(r)})`);
  }
  await small.close();
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-step5b-list-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
