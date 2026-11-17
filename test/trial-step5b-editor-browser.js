'use strict';
/*
 * Trial version card, step 5b (plan docs/plans/2026-11-trial-version-card/plan.md, step 5b row; 2.2, 3.5, 3.6, Q-V, H7,
 * S5, M10, L4): the editor's and designer's side in Production, IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2 trial card:
 *   - the video sub-issue's Assets box: every version row shows that version's own video status; the card's row reads
 *     "Deliverable file · Version A, on the card"; a row whose video waits for a fix carries "New cut ready", which sends
 *     version_new_cut for that version's video; "Which version did you fix? B · D" offers exactly the rows' own action;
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
  const T = { winner: null, calls: [] };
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
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] }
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
    const shape = shapeNow();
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
    await page.evaluate((x) => _prodOpenDeliverable(x), id);
    await sleep(2200);
    return page;
  };
  // Each visible version row: its label, its status word, its buttons.
  const rows = (page) => page.evaluate(() => [...document.querySelectorAll('.prod-assets-list [data-trl-slot]')].filter((n) => n.offsetParent).map((n) => ({
    slot: n.getAttribute('data-trl-slot'),
    label: (n.querySelector('.prod-asset-label') || {}).textContent.trim(),
    word: ((n.querySelector('.trl-prod-pw') || {}).textContent || '').trim(),
    buttons: [...n.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()),
  })));
  const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const errs = [];
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    T.winner = null;
    // ---- The video sub-issue.
    let page = await open(w, h, 'del_vid_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    const shot = async (name) => { if (process.env.STEP5B_SHOTS) { const el = await page.$('.prod-assets-list'); if (el) await el.screenshot({ path: path.join(process.env.STEP5B_SHOTS, name + '-' + w + '.png') }); } };
    await shot('video');
    let rs = await rows(page);
    const by = (l) => rs.find((r) => r.slot === l) || {};
    ok(by('A').label === 'Deliverable file · Version A, on the card', `${label}: the card's row is "Version A, on the card" (${by('A').label})`);
    ok(['A:Approved', 'B:Tweaks Needed', 'C:Trial', 'D:Tweaks Needed'].every((x) => { const [l, wd] = x.split(':'); return by(l).word === wd; }),
      `${label}: every version row shows its own video status (${rs.map((r) => r.slot + '=' + r.word).join(', ')})`);
    ok(by('B').buttons.includes('New cut ready') && by('D').buttons.includes('New cut ready') && !by('A').buttons.includes('New cut ready') && !by('C').buttons.includes('New cut ready'),
      `${label}: New cut ready only on the rows waiting for a video fix (B, D)`);
    const which = await page.evaluate(() => { const n = document.querySelector('.trl-prod-which'); return n && n.offsetParent ? { text: n.textContent.replace(/\s+/g, ' ').trim(), btns: [...n.querySelectorAll('button')].map((b) => b.textContent.trim()) } : null; });
    ok(which && /Which version did you fix\?/.test(which.text) && which.btns.join(',') === 'B,D', `${label}: "Which version did you fix?" offers B and D (${which && which.text})`);
    T.calls = [];
    await page.locator('.prod-assets-list [data-trl-slot="B"] button', { hasText: 'New cut ready' }).click();
    await sleep(900);
    ok(T.calls.length === 1 && T.calls[0].action === 'version_new_cut' && T.calls[0].letter === 'B' && T.calls[0].part === 'video',
      `${label}: New cut ready on B's row sends version_new_cut B video (${JSON.stringify(T.calls.map((c) => [c.action, c.letter, c.part]))})`);
    T.calls = [];
    await page.locator('.trl-prod-which button', { hasText: 'D' }).click();
    await sleep(900);
    ok(T.calls.length === 1 && T.calls[0].action === 'version_new_cut' && T.calls[0].letter === 'D' && T.calls[0].part === 'video',
      `${label}: "Which version did you fix?" D is the row's own action (${JSON.stringify(T.calls.map((c) => [c.action, c.letter, c.part]))})`);
    // Same link: says so, writes nothing.
    T.calls = [];
    await page.locator('.prod-assets-list [data-trl-slot="B"] .prod-asset-edit').click();
    await sleep(300);
    await page.locator('[data-trl-editor="B"] input').fill(LINK('B'));
    await page.locator('[data-trl-editor="B"] button[type="submit"]').click();
    await sleep(700);
    const sameErr = await page.evaluate(() => ((document.querySelector('[data-trl-editor="B"] .prod-assets-error') || {}).textContent || '').trim());
    ok(/Same link: press New cut ready/.test(sameErr) && !T.calls.length, `${label}: the same link says "Same link: press New cut ready" and writes nothing (${sameErr}; ${T.calls.length} calls)`);
    await page.locator('[data-trl-editor="B"] button', { hasText: 'Cancel' }).click();
    await sleep(300);
    // The card's approved row asks before its link is replaced.
    await page.locator('.prod-assets-list [data-trl-slot="A"] .prod-asset-edit').click();
    await sleep(400);
    const ask = await page.evaluate(() => document.getElementById('confirmOverlay').classList.contains('active') ? document.getElementById('confirmMsg').textContent : '');
    ok(/Version A is approved/.test(ask), `${label}: Edit on the card's approved row asks first (${ask.slice(0, 100)})`);
    await page.evaluate(() => dismissConfirm());
    await sleep(300);
    ok(!(await page.$('.prod-assets-list .prod-assets-editor')), `${label}: a cancelled confirm opens no editor`);
    ok(!(await wide(page)), `${label}: no sideways scroll on the video sub-issue`);
    await page.close();

    // ---- The thumbnail sub-issue: a row per version for the designer.
    page = await open(w, h, 'del_gra_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    if (process.env.STEP5B_SHOTS) { const el = await page.$('.prod-assets-list'); if (el) await el.screenshot({ path: path.join(process.env.STEP5B_SHOTS, 'thumb-' + w + '.png') }); }
    rs = await rows(page);
    const tb = (l) => rs.find((r) => r.slot === 'thumb-' + l) || {};
    ok(['B', 'C', 'D'].every((l) => tb(l).label === 'Thumbnail · Version ' + l) && tb('B').word === 'Tweaks Needed' && tb('C').word === 'Trial' && tb('D').word === 'Approved',
      `${label}: the thumbnail sub-issue has a row per other version with its own thumbnail status (${rs.map((r) => r.slot + '=' + r.label + '/' + r.word).join(', ')})`);
    ok(tb('B').buttons.includes('New thumbnail ready') && !tb('D').buttons.includes('New thumbnail ready'), `${label}: New thumbnail ready only where the thumbnail waits for a fix`);
    T.calls = [];
    await page.locator('.prod-assets-list [data-trl-slot="thumb-B"] button', { hasText: 'New thumbnail ready' }).click();
    await sleep(900);
    ok(T.calls.length === 1 && T.calls[0].action === 'version_new_cut' && T.calls[0].letter === 'B' && T.calls[0].part === 'thumbnail',
      `${label}: New thumbnail ready sends version_new_cut B thumbnail (${JSON.stringify(T.calls.map((c) => [c.action, c.letter, c.part]))})`);
    T.calls = [];
    await page.locator('.prod-assets-list [data-trl-slot="thumb-D"] .prod-asset-edit').click();
    await sleep(300);
    await page.locator('[data-trl-editor="thumb-D"] input').fill('https://e.example/d-new.jpg');
    await page.locator('[data-trl-editor="thumb-D"] button[type="submit"]').click();
    await sleep(900);
    ok(T.calls.length === 1 && T.calls[0].action === 'version_fields_set' && T.calls[0].letter === 'D' && T.calls[0].thumbnail_url === 'https://e.example/d-new.jpg' && !('caption' in T.calls[0]),
      `${label}: the designer's Edit sets that version's own thumbnail only (${JSON.stringify(T.calls.map((c) => [c.action, c.letter, c.thumbnail_url]))})`);
    ok(!(await wide(page)), `${label}: no sideways scroll on the thumbnail sub-issue`);
    await page.close();

    // ---- After a winner: the others read Not chosen.
    T.winner = 'A';
    page = await open(w, h, 'del_vid_1');
    page.on('pageerror', (e) => errs.push(label + ': ' + String(e && e.message || e)));
    rs = await rows(page);
    ok(['B', 'C', 'D'].every((l) => (rs.find((r) => r.slot === l) || {}).word === 'Not chosen') && !rs.some((r) => r.buttons.includes('New cut ready')),
      `${label}: after a winner the other versions read "Not chosen" (${rs.map((r) => r.slot + '=' + r.word).join(', ')})`);
    await page.close();
  }
  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-step5b-editor-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
