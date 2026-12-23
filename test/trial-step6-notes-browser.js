'use strict';
/*
 * Trial version card, step 6 (plan docs/plans/2026-11-trial-version-card/plan.md, 5 and Q-C: Notes per version), IN A
 * REAL BROWSER, fully offline (docs/syncview-design/tests/lost-work-lib.js; fictional data). On a v2 trial card:
 *   - the Notes switch reads "Version A B C" plus "Whole post", and opens on the version selected on the card's tab;
 *   - with Version B chosen, only B's notes show ("Version B: ...", "Video B: ...", "Version B, thumbnail: ..."); a note
 *     with no prefix is a Whole post note and shows only under Whole post; Whole post shows every note;
 *   - a client's note names no version (their page shows them one card, no letters), so it shows on every version: until
 *     22 Dec 2026 the team saw it only after picking Whole post;
 *   - picking C in Notes moves the card's tab to C; picking a tab on the card moves the Notes switch;
 *   - a change written on C is asked of Version C and its note reads "Version C: ...", a thumbnail note "Version C,
 *     thumbnail: ...", a plain comment under Whole post has no prefix, and a change there names the version on the card;
 *   - a version with no notes says so and points to Whole post;
 *   at 1440 and 390, no sideways scroll, no page errors. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const fs = require('fs');
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-step6-' + l.toLowerCase();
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
  const T = { bodies: [] };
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
    const vs = versions();
    const cardF = { thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null };
    const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF });
    const shape = Object.assign({ enabled: true, winner_letter: null }, V.readShapeV2(base, vs, { client: false, cardLetter: 'A', card: cardF, mainLink: mainLink() }), { swap: null });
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
  // video, one for B's thumbnail, one for C written with the old "Video" word, one with no prefix (Whole post), and, when
  // `client` is set, one from the client, who names no version.
  let client = false;
  const note = (id, body, at, role) => ({ id, parent_id: null, author: role ? 'Fixture Client' : 'Synchro Social', role: role || 'smm', body, created_at: at, done: false, done_at: '', done_by: '' });
  const seed = () => {
    card.video_tweaks = JSON.stringify([note('c1', 'Version B: trim the hook', '2026-11-10T10:01:00.000Z'), note('c3', 'Video C: the music is loud', '2026-11-10T10:03:00.000Z'),
      note('c4', 'Great post overall', '2026-11-10T10:04:00.000Z')].concat(client ? note('c5', 'Can it start faster', '2026-11-10T10:05:00.000Z', 'client') : []));
    card.graphic_tweaks = JSON.stringify([note('c2', 'Version B, thumbnail: brighter face', '2026-11-10T10:02:00.000Z')]);
    delete card.comments; delete card.graphic_comments;
  };

  const open = async (w, h, tab) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    await sleep(1500);
    // A phone's Sheet opens as a grid of pictures: its List view shows the cards with their letters.
    const listBtn = await page.$('[data-thumb-display="list"]');
    if (listBtn) { await listBtn.click(); await sleep(800); }
    if (tab) { await page.evaluate((l) => svTrialTab('p_t1', l), tab); await sleep(300); }
    await page.evaluate(() => openCalComments('p_t1'));
    await sleep(2200);
    return page;
  };
  const look = (page) => page.evaluate(() => {
    const sw = document.querySelector('#calNotesShell .trl-notes-sw');
    const feed = (document.getElementById('calCommentsFeed') || {}).innerText || '';
    return {
      cap: sw ? ((sw.querySelector('.cal-cm-audience-cap') || {}).textContent || '').trim() : '',
      seg: sw ? [...sw.querySelectorAll('.cal-cm-aud-btn')].map((b) => b.textContent.trim()).join('|') : '',
      active: sw ? ((sw.querySelector('.is-active') || {}).textContent || '').trim() : '',
      notes: ['trim the hook', 'brighter face', 'the music is loud', 'Great post overall', 'Can it start faster'].filter((t) => feed.includes(t)),
      feed,
      wide: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  const pick = (page, label) => page.locator('#calNotesShell .trl-notes-sw .cal-cm-aud-btn', { hasText: label }).first().click().then(() => sleep(1200));

  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = w + 'px ' + ENGINE;
    seed();
    // Opened while the card's tab is on B: Notes opens on B, B's notes only.
    let page = await open(w, h, 'B');
    let v = await look(page);
    if (process.env.STEP6_SHOTS) await page.screenshot({ path: path.join(process.env.STEP6_SHOTS, 'notes6-' + w + '.png') });
    ok(v.cap === 'Version' && v.seg === 'A|B|C|Whole post', `${label}: the switch reads "Version A B C" and "Whole post" (${v.cap}: ${v.seg})`);
    ok(v.active === 'B', `${label}: Notes opens on the version selected on the card's tab (B; ${v.active})`);
    ok(v.notes.join('|') === 'trim the hook|brighter face', `${label}: with B chosen, only B's notes show, its thumbnail note too (${v.notes.join('|')})`);
    // Whole post: every note, the unprefixed one included.
    await pick(page, 'Whole post');
    v = await look(page);
    ok(v.active === 'Whole post' && v.notes.length === 4, `${label}: Whole post shows every note, the one with no prefix too (${v.notes.join('|')})`);
    // C: its note written with the old word counts.
    await pick(page, 'C');
    v = await look(page);
    ok(v.notes.join('|') === 'the music is loud', `${label}: "Video C:" counts as C's note; no-prefix notes are not C's (${v.notes.join('|')})`);
    const tab = await page.evaluate(() => ((document.querySelector('.cal-card[data-pid="p_t1"] .trl-tab.on') || {}).textContent || '').trim().slice(0, 1));
    ok(tab === 'C', `${label}: picking C in Notes moves the card's tab to C (${tab})`);
    // A: no notes, said so.
    await pick(page, 'A');
    v = await look(page);
    ok(!v.notes.length && /No notes on Version A yet/.test(v.feed) && /Whole post shows every note/.test(v.feed), `${label}: a version with no notes says so and points to Whole post`);
    ok(!v.wide, `${label}: no sideways scroll`);
    if (w === 1440) {
      // A note written on C names C; under Whole post it names nothing.
      await pick(page, 'C');
      T.bodies = [];
      // Enter asks for a change. Since OPEN_REPAIRS 901 that is asked of the version itself first (trial-reels), under
      // Whole post of the version on the card, and then filed as the note that names it. A plain comment asks nobody.
      const came = async (test) => { for (let i = 0; i < 60 && !T.bodies.some((b) => test(b)); i++) await sleep(100); return T.bodies.some((b) => test(b)); };
      const asked = (letter, words) => (b) => { try { const x = JSON.parse(b); return x.action === 'answer' && x.kind === 'change' && x.letter === letter && x.note === words; } catch (e) { return false; } };
      const filed = (words) => (b) => !/"action":"answer"/.test(b) && b.includes(words);
      await page.fill('#calCommentComposer', 'fixture step6 note on C');
      await page.keyboard.press('Enter');
      ok(await came(asked('C', 'fixture step6 note on C')), `${label}: a change written on C is asked of Version C`);
      ok(await came(filed('Version C: fixture step6 note on C')), `${label}: a note written on C reads "Version C: ..."`);
      await sleep(800);
      await pick(page, 'Whole post');
      T.bodies = [];
      await page.fill('#calCommentComposer', 'fixture step6 whole post note');
      await page.click('#calCommentsModal .cal-cm-send-more');
      await page.click('#calCommentsModal .cal-cm-send-menu button');
      ok(await came(filed('fixture step6 whole post note')) && T.bodies.every((b) => !/Version [A-E]: fixture step6 whole/.test(b)), `${label}: a note under Whole post has no version prefix`);
      ok(!T.bodies.some((b) => /"action":"answer"/.test(b)), `${label}: and asks no version for a change`);
      await sleep(800);
      T.bodies = [];
      await page.fill('#calCommentComposer', 'fixture step6 whole post change');
      await page.keyboard.press('Enter');
      ok(await came(asked('A', 'fixture step6 whole post change')) && await came(filed('Version A: fixture step6 whole post change')), `${label}: a change under Whole post is asked of the version on the card, and names it`);
      // The body rule for a thumbnail note on C (the boards' own form).
      const thumb = await page.evaluate(() => { svTrialNotesPick('p_t1', 'C'); return svTrialNotesBody(calState.posts.find((p) => p.id === 'p_t1'), 'darker', 'graphic'); });
      ok(thumb === 'Version C, thumbnail: darker', `${label}: a thumbnail note on C reads "Version C, thumbnail: ..." (${thumb})`);
    }
    ok(!page.errors.length, `${label}: no page errors (${page.errors.join(' | ')})`);
    // Let the last note finish saving. A page closed sooner keeps it in the browser and sends it again on the next page
    // (so nothing typed is lost), and on a busy machine that put this note on the 390px card.
    await page.waitForFunction(() => !Object.keys(localStorage).some((k) => !k.startsWith('syncview_calCache') && /fixture step6/.test(localStorage.getItem(k) || '')), null, { timeout: 15000 });
    await page.close();
    // The card's tab moves the Notes switch.
    seed();
    page = await open(w, h, 'A');
    await page.evaluate(() => svTrialTab('p_t1', 'C'));
    await sleep(1200);
    v = await look(page);
    ok(v.active === 'C' && v.notes.join('|') === 'the music is loud', `${label}: a tab picked on the card moves the Notes switch to C (${v.active}: ${v.notes.join('|')})`);
    await page.close();
  }
  // The client's own words, on every version. Last: this browser remembers a note it has seen.
  client = true; seed();
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const label = `${w}px ${ENGINE}`;
    const page = await open(w, h, 'A');
    const seen = [];
    for (const l of ['A', 'B', 'Whole post']) { if (l !== 'A') await pick(page, l); seen.push(l + ': ' + (await look(page)).notes.join('|')); }
    ok(seen.join(' / ') === 'A: Can it start faster / B: trim the hook|brighter face|Can it start faster / Whole post: trim the hook|brighter face|the music is loud|Great post overall|Can it start faster',
      `${label}: a client's note shows on every version, each of the team's stays on its own (${seen.join(' / ')})`);
    await page.close();
  }
  await S.close();
  console.log(`\ntrial-step6-notes-browser (${ENGINE}): ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
