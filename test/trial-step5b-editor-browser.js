'use strict';
/*
 * Trial version card, step 5b (plan docs/plans/2026-11-trial-version-card/plan.md, step 5b row; 2.2, 3.5, 3.6, Q-V, H7,
 * S5, M10, L4): the editor's and designer's side in Production, IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2 trial card:
 *   - the video sub-issue (Sidney, 18 Nov: "separate the trial from Assets"): Assets holds the normal assets only (its
 *     Deliverable file row is today's); right after it a small block headed "Trial" has one row per version (its
 *     letter, its link, its own video status); a row whose video waits for a fix carries "New cut ready", which sends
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
    const shot = async (name) => {
      if (!process.env.STEP5B_SHOTS) return;
      await page.screenshot({ path: path.join(process.env.STEP5B_SHOTS, name + '-' + w + '.png') });
      const el = await page.$('.trl-prod-block');
      if (el) { await el.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.STEP5B_SHOTS, name + '-trial-' + w + '.png') }); }
    };
    // Sidney, 18 Nov: Assets is the normal assets only; the versions are their own block right after it, headed Trial.
    const blocks = () => page.evaluate(() => {
      const a = document.querySelector('section.prod-assets[data-prod-assets]'), t = document.querySelector('.trl-prod-block');
      const main = a && a.querySelector('[data-prod-asset-slot="deliverable_file"]');
      return { assetsTrial: a ? a.querySelectorAll('[data-trl-slot], .trl-prod-pw, .trl-prod-line').length : -1, assetsText: a ? a.innerText.replace(/\s+/g, ' ') : '',
        mainLabel: main ? (main.querySelector('.prod-asset-label') || {}).textContent.trim() : '', after: !!(a && t && a.nextElementSibling === t),
        head: t ? (t.querySelector('.prod-assets-head') || {}).innerText.replace(/\s+/g, ' ').trim() : '', rows: t ? t.querySelectorAll('.trl-prod-row').length : 0,
        cut: t ? [...t.querySelectorAll('.prod-asset-label, .trl-prod-pw, button, .trl-prod-row .prod-asset-value, .trl-prod-row .prod-asset-value a')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim()) : [] };
    });
    const bl = await blocks();
    ok(bl.assetsTrial === 0 && !/Trial|Version [A-G]/.test(bl.assetsText) && bl.mainLabel === 'Deliverable file', `${label}: Assets holds the normal assets only, its file row reads "Deliverable file" (${bl.mainLabel}; ${bl.assetsTrial} trial parts)`);
    ok(bl.after && bl.head === 'Trial 4 versions' && bl.rows === 4, `${label}: a block headed "Trial" comes right after Assets with one row per version ("${bl.head}", ${bl.rows} rows)`);
    ok(!bl.cut.length, `${label}: nothing in the Trial block is cut off (${JSON.stringify(bl.cut)})`);
    await shot('video');
    let rs = await rows(page);
    const by = (l) => rs.find((r) => r.slot === l) || {};
    ok(['A', 'B', 'C', 'D'].every((l) => by(l).label === 'Version ' + l), `${label}: each row is named by its letter alone (${rs.map((r) => r.label).join(', ')})`);
    ok(['A:Approved', 'B:Tweaks Needed', 'C:Trial', 'D:Tweaks Needed'].every((x) => { const [l, wd] = x.split(':'); return by(l).word === wd; }),
      `${label}: every version row shows its own video status (${rs.map((r) => r.slot + '=' + r.word).join(', ')})`);
    ok(by('B').buttons.includes('New cut ready') && by('D').buttons.includes('New cut ready') && !by('A').buttons.includes('New cut ready') && !by('C').buttons.includes('New cut ready'),
      `${label}: New cut ready only on the rows waiting for a video fix (B, D)`);
    // Sidney, 18 Nov: no "Which version did you fix?" line; each waiting row's own New cut ready is the one way.
    const which = await page.evaluate(() => document.querySelectorAll('.trl-prod-which').length + (/Which version did you fix/.test((document.querySelector('.trl-prod-block') || {}).innerText || '') ? 1 : 0));
    ok(which === 0, `${label}: the Trial block has no "Which version did you fix?" line (${which})`);
    T.calls = [];
    await page.locator('.prod-assets-list [data-trl-slot="B"] button', { hasText: 'New cut ready' }).click();
    await sleep(900);
    ok(T.calls.length === 1 && T.calls[0].action === 'version_new_cut' && T.calls[0].letter === 'B' && T.calls[0].part === 'video',
      `${label}: New cut ready on B's row sends version_new_cut B video (${JSON.stringify(T.calls.map((c) => [c.action, c.letter, c.part]))})`);
    T.calls = [];
    await page.locator('.prod-assets-list [data-trl-slot="D"] button', { hasText: 'New cut ready' }).click();
    await sleep(900);
    ok(T.calls.length === 1 && T.calls[0].action === 'version_new_cut' && T.calls[0].letter === 'D' && T.calls[0].part === 'video',
      `${label}: New cut ready on D's row sends version_new_cut D video (${JSON.stringify(T.calls.map((c) => [c.action, c.letter, c.part]))})`);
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
    if (process.env.STEP5B_SHOTS) { const el = await page.$('.trl-prod-block'); if (el) await el.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.STEP5B_SHOTS, 'thumb-' + w + '.png') }); }
    const gb = await page.evaluate(() => { const a = document.querySelector('section.prod-assets[data-prod-assets]'), t = document.querySelector('.trl-prod-block');
      return { assetsTrial: a ? a.querySelectorAll('[data-trl-slot], .trl-prod-pw').length : -1, after: !!(a && t && a.nextElementSibling === t), head: t ? (t.querySelector('.prod-assets-head') || {}).innerText.replace(/\s+/g, ' ').trim() : '' }; });
    ok(gb.assetsTrial === 0 && gb.after && gb.head === 'Trial 4 versions', `${label}: on the thumbnail sub-issue too, Assets is the normal assets and the Trial block follows it (${JSON.stringify(gb)})`);
    rs = await rows(page);
    const tb = (l) => rs.find((r) => r.slot === 'thumb-' + l) || {};
    ok(['A', 'B', 'C', 'D'].every((l) => tb(l).label === 'Version ' + l) && tb('B').word === 'Tweaks Needed' && tb('C').word === 'Trial' && tb('D').word === 'Approved',
      `${label}: the thumbnail sub-issue has a row per version with its own thumbnail status (${rs.map((r) => r.slot + '=' + r.label + '/' + r.word).join(', ')})`);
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
