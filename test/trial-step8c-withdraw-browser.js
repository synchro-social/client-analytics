'use strict';
/*
 * Trial version card, step 8 part 3 (plan docs/plans/2026-11-trial-version-card/plan.md, 3.6 and 16.3 M4), IN A REAL
 * BROWSER, fully offline (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2 trial card:
 *   - deleting the change note "Version B: Shorter hook" asks trial-reels change_withdraw for B's video with its words
 *     (that part reopens); deleting a plain note asks nothing;
 *   - the stale-board guard: a save stamped before a swap is refused ("This card is now Version B. Reload."), one
 *     during a swap too, and one with nothing moved goes on;
 *   at 1440 and 390, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const fs = require('fs');
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-step8c-' + l.toLowerCase();
const MEDIA = 'https://media.fixture.test/clip.webm';
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'frameio-viewer-clip.webm'));
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const S = await createEnv(ENGINE !== 'chromium' ? { engine: ENGINE } : {});
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const T0 = '2026-11-10T10:00:00.000Z';
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  const T = { bodies: [], calls: [], cardLetter: 'A', swapCount: 0, swap: null };
  const versions = () => ['A', 'B', 'C'].map((l) => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: LINK(l), revision: 0, updated_at: T0, post_id: 'p_t1',
    caption: null, cta: null, client_pass_at: null, parts: { video: okP(), thumbnail: okP(), caption: okP() } }));
  const mainLink = () => String(vid.file_url || card.asset_url || '');

  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] } : k === 'frame_viewer_clients' ? { all: true }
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
    const shape = Object.assign({ enabled: true, winner_letter: null }, V.readShapeV2(base, vs, { client: false, cardLetter: T.cardLetter, card: cardF, mainLink: mainLink() }), { swap: T.swap, swap_count: T.swapCount, card_letter: T.cardLetter });
    const body = b.action === 'list' ? { ok: true, cards: { p_t1: shape } }
      : b.action === 'list_many' ? { ok: true, clients: Object.fromEntries((b.clients || []).map((c) => [c, { cards: c === 'fixtureclient' ? { p_t1: shape } : {} }])) }
        : Object.assign({ ok: true }, shape);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  });
  await S.ctx.route('**/functions/v1/frameio-view*', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({
      ok: true, video: { url: MEDIA, renditions: { efficient: MEDIA, high_quality: MEDIA, original: MEDIA }, expires_at: new Date(Date.now() + 3600000).toISOString(), name: 'Fixture clip.webm', file_id: 'f1', duration_seconds: 4 },
      comments: [], comments_error: '', open_url: 'https://next.frame.io/share/00000000-0000-4000-8000-000000000001', fetched_at: new Date().toISOString() }) });
  });
  await S.ctx.route('https://media.fixture.test/**', (route) => route.fulfill({ status: 200, headers: Object.assign({ 'accept-ranges': 'bytes' }, CORS), contentType: 'video/webm', body: CLIP }));
  S.ctx.on('request', (r) => { if (r.method() === 'POST') { const d = r.postData() || ''; if (/fixture step6/i.test(d)) T.bodies.push(d); } });
  vid.file_url = LINK('A'); card.asset_url = LINK('A');
  // The card's notes (this fixture card's notes live on the card: its canonical thread is not linked): one for B's
  // video, one for B's thumbnail, one for C written with the old "Video" word, one with no prefix (Whole post).
  const note = (id, body, at) => ({ id, parent_id: null, author: 'Synchro Social', role: 'smm', body, created_at: at, done: false, done_at: '', done_by: '' });
  const seed = () => {
    card.video_tweaks = JSON.stringify([note('c1', 'Version B: trim the hook', '2026-11-10T10:01:00.000Z'), note('c3', 'Video C: the music is loud', '2026-11-10T10:03:00.000Z'),
      note('c4', 'Great post overall', '2026-11-10T10:04:00.000Z')]);
    card.graphic_tweaks = JSON.stringify([note('c2', 'Version B, thumbnail: brighter face', '2026-11-10T10:02:00.000Z')]);
    delete card.comments; delete card.graphic_comments;
  };

  const open = async (w, h) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    await sleep(1800);
    return page;
  };
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    seed(); T.calls = []; T.cardLetter = 'A'; T.swapCount = 0; T.swap = null;
    const page = await open(w, h);
    // Deleting B's change note withdraws that change; a plain note asks nothing.
    await page.evaluate(() => _calDeleteComment('c1', 'p_t1', true));
    await sleep(1200);
    const wd = T.calls.filter((c) => c.action === 'change_withdraw');
    ok(wd.length === 1 && wd[0].letter === 'B' && wd[0].part === 'video' && wd[0].note === 'trim the hook', `${label}: deleting "Version B: trim the hook" withdraws B's video change with its words (${JSON.stringify(wd)})`);
    T.calls = [];
    await page.evaluate(() => _calDeleteComment('c4', 'p_t1', true));
    await sleep(1000);
    ok(!T.calls.some((c) => c.action === 'change_withdraw'), `${label}: deleting a note with no version asks nothing`);
    await page.evaluate(() => _calDeleteComment('c2', 'p_t1', true));
    await sleep(1000);
    const wt = T.calls.filter((c) => c.action === 'change_withdraw');
    ok(wt.length === 1 && wt[0].letter === 'B' && wt[0].part === 'thumbnail' && wt[0].note === 'brighter face', `${label}: a thumbnail change note withdraws B's thumbnail change (${JSON.stringify(wt)})`);
    // The stale-board guard.
    const stamp = await page.evaluate(() => window.svTrialSwapStamp(calState.posts.find((p) => p.id === 'p_t1')));
    ok(stamp && stamp.letter === 'A' && stamp.count === 0, `${label}: the stamp is the card's version and swap counter (${JSON.stringify(stamp)})`);
    const guard = () => page.evaluate((st) => window.svTrialSwapGuard(calState.posts.find((p) => p.id === 'p_t1'), st), stamp);
    ok((await guard()) === '', `${label}: nothing moved: the save goes on`);
    T.cardLetter = 'B'; T.swapCount = 1;
    const moved = await guard();
    ok(/This card is now Version B\. Reload\./.test(moved), `${label}: after a swap elsewhere the save is refused (${moved})`);
    T.cardLetter = 'A'; T.swapCount = 0; T.swap = { state: 'pending', direction: 'pick', target: 'C' };
    const pending = await guard();
    ok(/Version C is being made the card/.test(pending), `${label}: during a swap the save waits (${pending})`);
    ok(!page.errors.length, `${label}: no page errors (${page.errors.join(' | ')})`);
    await page.close();
  }
  await S.close();
  console.log(`\ntrial-step8c-withdraw-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
