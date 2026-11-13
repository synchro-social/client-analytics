'use strict';
/*
 * CLIENT LINK SAFETY: a kept trial change never undoes what happened since (trial version card, step 1c; plan 16.6,
 * round 10 M4). src/index/194-review-trial-versions.js.part, in a real browser, fully offline, on the review page's
 * shared fixture (test/fixtures/review-stage-fixture.js: fictional clients, cards and tokens). trial-reels is answered
 * by its own rules (logic.mjs) over an in-memory card, and holds expected_revision as the function does (v2.mjs
 * revisionCheck: a client link that sent an older revision is refused version_moved, 409).
 *
 * Proves, on the client link:
 *   1. a change asked on Video C carries C's revision as expected_revision;
 *   2. the plan's test: a change that could not be sent is kept; the team approves a new cut of C meanwhile; the client
 *      opens the link again later: the kept change is not sent (C stays approved), it leaves storage, and one line
 *      says C changed since it was asked;
 *   3. a change sent against a version that moved after the page read it is refused version_moved: dropped, the same
 *      line, C unchanged;
 *   4. card_scheduled (the post is scheduled, notes only): dropped with its own line, never retried;
 *   5. kept changes belong to who asked them: one kept by a staff member waits in storage and is not sent from the
 *      client link; one kept before this step (no `who`) is sent as before;
 *   6. a version's Approve the connection lost (step 1c part 2, as 185 keeps the card's): kept, C stays approved on
 *      screen, and sent once the connection is back after a fresh read; not sent if C changed meanwhile (one line);
 *      kept in the page only, so a reload never leaves a stuck card; a refusal is not kept (as before); one older
 *      than 30 minutes is not sent; one found in storage is not sent; a v2 card's is not kept at all (Codex on #2655);
 *   7. no page errors.
 * HELD_ENGINE=webkit runs it in WebKit, HELD_WIDTH=390 at phone width (default Chromium, 1440); HELD_SHOTS=<dir> writes
 * a screenshot of the line the client sees (fictional data only).
 */
const path = require('node:path');
const playwright = require('playwright');
const ENGINE = process.env.HELD_ENGINE === 'webkit' ? 'webkit' : 'chromium';
const WIDTH = Number(process.env.HELD_WIDTH) || 1440;
const SHOTS = process.env.HELD_SHOTS || '';
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, TOKEN, open, inS, waitNew, sleep } = require('./fixtures/review-stage-fixture.js');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const KEY = 'syncview_trv_pending_v1';

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[ENGINE].launch();
  const fresh = () => ['A', 'B', 'C'].map(l => ({ id: 'v' + l, letter: l, status: 'waiting', frame_url: 'https://f.io/fixture-held-' + l.toLowerCase(),
    revision: 0, updated_at: '2026-11-01T09:00:00.000Z', hook: '', smm_ok_at: '2026-11-01T08:00:00.000Z', kasper_ok_at: '2026-11-01T08:30:00.000Z', client_ok_at: null }));

  async function start(T) {
    const t = await open(browser, origin, { stage: 'client', flags: 'on', width: WIDTH, height: WIDTH < 600 ? 844 : 900, flagValues: { trial_reels_pages: { clients: [SLUG] } } });
    t.T = T;
    T.calls = T.calls || [];
    await t.ctx.route('**/functions/v1/trial-reels', async route => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const b = JSON.parse(r.postData() || '{}');
      T.calls.push(b);
      const shape = () => Object.assign({ enabled: true, winner_letter: null }, L.readShape(T.versions, { client: true, mainLink: T.versions[0].frame_url, cardStatus: 'Client Approval' }));
      // A v2 card (6g): each version carries its parts, where it waits and each part's rev, as readShapeV2 gives them.
      const shapeOf = () => { const o = shape(); if (T.v2) o.versions = o.versions.map(v => Object.assign({}, v, { parts: { video: 'Client Approval', thumbnail: 'Client Approval', caption: 'Client Approval' }, waits: { smm: false, kasper: false, client: v.status === 'waiting' }, revs: { video: 0, thumbnail: 0, caption: 0 } })); return o; };
      const reply = (o, s) => route.fulfill({ status: s || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(o) });
      if (b.action === 'list') return reply({ ok: true, cards: { rs1: shapeOf() } });
      if (b.action === 'answer') {
        if (T.down > 0) { T.down--; return reply({ ok: false, error: 'write_failed' }, 500); }
        if (b.kind === 'approve' && T.lost > 0) { T.lost--; return reply({ ok: false, error: 'unavailable' }, 503); }
        if (b.kind === 'approve' && T.refuseApprove) return reply({ ok: false, error: T.refuseApprove }, 400);
        if (T.refuse) return reply({ ok: false, error: T.refuse }, 409);
        const v = T.versions.find(x => x.letter === b.letter);
        if (b.expected_revision !== undefined && v && b.expected_revision !== v.revision) return reply({ ok: false, error: 'version_moved' }, 409);
        const res = L.answerPatches(T.versions, { stage: 'client', kind: b.kind, letter: b.letter, note: b.note, cardStatus: 'Client Approval' }, new Date().toISOString());
        if (res.error) return reply({ ok: false, error: res.error }, 400);
        for (const p of res.patches) Object.assign(T.versions.find(x => x.id === p.id), p.patch);
        return reply(Object.assign({ ok: true }, shape()));
      }
      return reply({ ok: false, error: 'unknown_action' }, 400);
    });
    if (T.seed) await t.ctx.addInitScript(([k, v]) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } } catch (e) {} }, [KEY, JSON.stringify(T.seed)]);
    await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
    await waitNew(t);
    await sleep(1500);
    return t;
  }
  const kept = t => t.page.evaluate(k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return 'err'; } }, KEY);
  const notice = t => t.page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return o && o.classList.contains('active') ? ((document.getElementById('confirmTitle') || {}).textContent + ' | ' + (document.getElementById('confirmMsg') || {}).textContent) : ''; });
  // What the page shows for Video C: its dot in the version bar (ok, chg or wait).
  const dotC = t => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const d = r && [...r.querySelectorAll('.trv .trv-dot')].find(x => x.textContent.trim() === 'C');
    return !d ? '' : d.classList.contains('ok') ? 'ok' : d.classList.contains('chg') ? 'chg' : 'wait'; });
 const approves = T => T.calls.filter(c => c.action === 'answer' && c.kind === 'approve');
  async function approveC(t) {
    await inS(t.page, '.trv [data-trv-go="C"]').click();
    await sleep(500);
    await inS(t.page, '[data-ok="video"]').click();
  }
  const changes = T => T.calls.filter(c => c.action === 'answer' && c.kind === 'change');
  async function askChangeOnC(t, words) {
    await inS(t.page, '.trv [data-trv-go="C"]').click();
    await sleep(500);
    await inS(t.page, '[data-chg="video"]').click();
    await inS(t.page, '#ta').fill(words);
    await inS(t.page, '#sendBtn').click();
  }

  try {
    // 1. the revision goes with the change
    let T = { versions: fresh() };
    T.versions[2].revision = 3;
    let t = await start(T);
    await askChangeOnC(t, 'Shorter intro, please.');
    for (let i = 0; i < 50 && !changes(T).length; i++) await sleep(100);
    const c1 = changes(T)[0] || {};
    ok(c1.letter === 'C' && c1.expected_revision === 3, 'a change on Video C carries its revision as expected_revision (' + JSON.stringify(c1.expected_revision) + ')');
    ok(T.versions[2].status === 'change asked', 'and C is marked changed when the revision still matches');
    ok(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // 2. the plan's test: kept, the team approves a new cut, the client comes back later
    T = { versions: fresh(), down: 99 };
    t = await start(T);
    await askChangeOnC(t, 'Brighter colours.');
    for (let i = 0; i < 50 && !changes(T).length; i++) await sleep(100);
    let k = await kept(t);
    ok(Array.isArray(k) && k.length === 1 && k[0].who === 'client' && k[0].expect === 0, 'a change that could not be sent is kept, with who asked it and the revision (' + JSON.stringify(k) + ')');
    // Meanwhile the team uploads a new cut of C and everyone approves it.
    Object.assign(T.versions[2], { revision: 1, status: 'approved', client_ok_at: '2026-11-02T10:00:00.000Z' });
    T.down = 0;
    const n2 = changes(T).length;
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    await waitNew(t);
    await sleep(2500);
    k = await kept(t);
    ok(changes(T).length === n2, 'days later: the kept change is not sent again (' + (changes(T).length - n2) + ' more)');
    ok(T.versions[2].status === 'approved', 'C stays approved (' + T.versions[2].status + ')');
    ok(Array.isArray(k) && k.length === 0, 'the kept change leaves storage (' + JSON.stringify(k) + ')');
    const n2txt = await notice(t);
    ok(/Video C has changed since you asked/.test(n2txt), 'one line says C changed since it was asked (' + n2txt.slice(0, 160) + ')');
    if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, 'held-change-moved-' + ENGINE + '-' + WIDTH + '.png') });
    ok(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // 3. moved after the page read it: the function refuses, the page drops it
    T = { versions: fresh() };
    t = await start(T);
    Object.assign(T.versions[2], { revision: 2, status: 'approved', client_ok_at: '2026-11-02T10:00:00.000Z' });
    await askChangeOnC(t, 'Cut the last line.');
    for (let i = 0; i < 50 && !changes(T).length; i++) await sleep(100);
    await sleep(800);
    k = await kept(t);
    const n3txt = await notice(t);
    ok(changes(T).length === 1 && changes(T)[0].expected_revision === 0, 'a change against an older cut goes once, with the old revision');
    ok(T.versions[2].status === 'approved' && Array.isArray(k) && k.length === 0, 'refused version_moved: C stays approved and nothing is kept (' + T.versions[2].status + ', ' + JSON.stringify(k) + ')');
    ok(/Video C has changed since you asked/.test(n3txt), 'and the client is told in one line (' + n3txt.slice(0, 160) + ')');
    // Codex on #2654: the page had already marked C changed; the drop reads it again, so the page shows C approved.
    let d3 = '';
    for (let i = 0; i < 40 && (d3 = await dotC(t)) !== 'ok'; i++) await sleep(100);
    ok(d3 === 'ok', 'and the page shows C approved again, not the refused change (' + d3 + ')');
    await sleep(3500);
    ok(changes(T).length === 1, 'never retried (' + changes(T).length + ' sends)');
    await t.ctx.close();

    // 4. card_scheduled: notes only, dropped with its own line
    T = { versions: fresh(), refuse: 'card_scheduled' };
    t = await start(T);
    await askChangeOnC(t, 'Swap the music.');
    for (let i = 0; i < 50 && !changes(T).length; i++) await sleep(100);
    await sleep(800);
    k = await kept(t);
    const n4txt = await notice(t);
    ok(Array.isArray(k) && k.length === 0 && /scheduled, so it takes notes only/.test(n4txt), 'card_scheduled: dropped, and the line says the post takes notes only (' + n4txt.slice(0, 160) + ')');
    let d4 = '';
    for (let i = 0; i < 40 && (d4 = await dotC(t)) !== 'wait'; i++) await sleep(100);
    ok(d4 === 'wait', 'and the page shows C waiting as the server has it, not changed (' + d4 + ')');
    await sleep(3500);
    ok(changes(T).length === 1, 'card_scheduled is never retried (' + changes(T).length + ' sends)');
    await t.ctx.close();

    // 5. kept changes belong to who asked them
    const job = (who, letter, note) => Object.assign({ slug: SLUG, pid: 'rs1', stage: 'client', letter, note, at: Date.now() }, who ? { who } : {});
    T = { versions: fresh(), seed: [job('staff:member-x', 'A', 'Staff words.'), job('', 'B', 'Older words.')] };
    t = await start(T);
    await sleep(1500);
    k = await kept(t);
    const sent = changes(T).map(c => c.letter + ':' + c.note);
    ok(!sent.some(x => /^A:/.test(x)) && Array.isArray(k) && k.some(j => j.letter === 'A' && j.who === 'staff:member-x'), 'a change a staff member kept is not sent from the client link and waits in storage (' + JSON.stringify(sent) + ')');
    ok(sent.includes('B:Older words.') && T.versions[1].status === 'change asked', 'a change kept before this step (no who) is sent as before (' + JSON.stringify(sent) + ')');
    ok(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // 6a. the connection lost the approve: kept in the page (never in storage), shown approved, sent when it is back
    T = { versions: fresh(), lost: 1 };
    t = await start(T);
    await approveC(t);
    for (let i = 0; i < 50 && !approves(T).length; i++) await sleep(100);
    await sleep(600);
    k = await kept(t);
    const n6 = await notice(t);
    ok(Array.isArray(k) && !k.length, 'a lost approve is kept in the page only, never in storage (' + JSON.stringify(k) + ')');
    ok(/approval is not saved yet/.test(n6) && (await dotC(t)) === 'ok', 'C stays approved on screen, and one line says it is kept (' + n6.slice(0, 120) + ')');
    if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, 'held-approve-kept-' + ENGINE + '-' + WIDTH + '.png') });
    for (let i = 0; i < 80 && T.versions[2].status !== 'approved'; i++) await sleep(100);
    ok(T.versions[2].status === 'approved' && approves(T).length === 2, 'once the connection is back it is sent again and C is approved (' + approves(T).length + ' sends, ' + T.versions[2].status + ')');
    ok(approves(T)[1] && approves(T)[1].expected_revision === 0 && !('note' in approves(T)[1]), 'the re-sent approve carries the revision and no note');
    const reads6 = T.calls.filter(c => c.action === 'list').length;
    ok(reads6 >= 2, 'it was decided on a fresh read from the server (' + reads6 + ' reads)');
    ok(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // 6b. Codex on #2655 (P1): A and B already approved, C's approve lost, then a reload. Never a stuck card: no approve
    // lands without the rest of today's approve; C waits again with its Approve, or the card is approved.
    T = { versions: fresh(), lost: 99 };
    ['A', 'B'].forEach((l, i) => Object.assign(T.versions[i], { status: 'approved', client_ok_at: '2026-11-02T09:00:00.000Z' }));
    t = await start(T);
    await approveC(t);
    for (let i = 0; i < 50 && !approves(T).length; i++) await sleep(100);
    await sleep(600);
    T.lost = 0;
    const u6b = t.state.upserts.length, a6b = approves(T).length;
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    await waitNew(t);
    await sleep(3000);
    const cardOk = t.state.upserts.slice(u6b).some(u => u.video_status === 'Approved');
    const btn = await inS(t.page, '[data-ok="video"]').innerText().catch(() => '');
    const d6b = await dotC(t);
    ok(cardOk || (T.versions[2].status === 'waiting' && d6b === 'wait' && /Approve/.test(btn)), 'after a reload the card is never stuck: C waits with its Approve, or the card is approved (C ' + T.versions[2].status + ', dot ' + d6b + ', button "' + btn + '", card approved ' + cardOk + ')');
    ok(approves(T).length === a6b, 'and no approve from before the reload is sent (' + (approves(T).length - a6b) + ' more)');
    await t.ctx.close();

    // 6c. kept, and C changed meanwhile (the team asked a change on another device): decided on a fresh read, not sent
    T = { versions: fresh(), lost: 1 };
    t = await start(T);
    await approveC(t);
    for (let i = 0; i < 50 && !approves(T).length; i++) await sleep(100);
    Object.assign(T.versions[2], { status: 'change asked', change_by: 'smm', change_note: 'Fictional note', change_at: '2026-11-02T10:00:00.000Z' });
    await sleep(5000);
    const n6c = await notice(t);
    ok(approves(T).length === 1 && T.versions[2].status === 'change asked', 'C changed meanwhile: the kept approve is not sent (' + approves(T).length + ' sends, ' + T.versions[2].status + ')');
    ok(/has changed since you approved it/.test(n6c), 'one line says why (' + n6c.slice(0, 140) + ')');
    let d6 = '';
    for (let i = 0; i < 40 && (d6 = await dotC(t)) !== 'chg'; i++) await sleep(100);
    ok(d6 === 'chg', 'the page shows C as the server has it (' + d6 + ')');
    await t.ctx.close();

    // 6d. a refusal is not kept, as before
    T = { versions: fresh(), refuseApprove: 'not_ready' };
    t = await start(T);
    await approveC(t);
    for (let i = 0; i < 50 && !approves(T).length; i++) await sleep(100);
    await sleep(800);
    const n6d = await notice(t);
    ok(/was not approved/.test(n6d), 'a refused approve is not kept and says so (' + n6d.slice(0, 120) + ')');
    await sleep(3500);
    ok(approves(T).length === 1, 'and is never sent again (' + approves(T).length + ')');
    await t.ctx.close();

    // 6e. one kept for longer than 30 minutes is not sent (the page's clock moved on 31 minutes)
    T = { versions: fresh(), lost: 99 };
    t = await start(T);
    await approveC(t);
    for (let i = 0; i < 50 && !approves(T).length; i++) await sleep(100);
    await sleep(400);
    await t.page.evaluate(() => { const real = Date.now.bind(Date); Date.now = () => real() + 31 * 60 * 1000; });
    T.lost = 0;
    const a6e = approves(T).length;
    await sleep(5000);
    const n6e = await notice(t);
    ok(approves(T).length === a6e && /could not be sent in time/.test(n6e), 'an approve kept over 30 minutes is not sent, and says to approve again (' + (approves(T).length - a6e) + ' more; ' + n6e.slice(0, 140) + ')');
    ok(!t.errors.length, 'no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // 6f. an approve found in storage (an older page) is not sent
    T = { versions: fresh(), seed: [{ kind: 'approve', slug: SLUG, pid: 'rs1', stage: 'client', letter: 'C', note: '', at: Date.now(), who: 'client', expect: 0, was: 'waiting', w: 'Video ' }] };
    t = await start(T);
    await sleep(1500);
    ok(!approves(T).length && T.versions[2].status === 'waiting', 'an approve found in storage is not sent (' + approves(T).length + ')');
    await t.ctx.close();

    // 6g. Codex on #2655 (P1): a v2 card's approve covers every part, so a lost one is not kept, put back as before
    T = { versions: fresh(), lost: 99, v2: true };
    t = await start(T);
    await approveC(t);
    for (let i = 0; i < 50 && !approves(T).length; i++) await sleep(100);
    await sleep(800);
    const n6g = await notice(t);
    ok(/was not approved/.test(n6g) && !/not saved yet/.test(n6g), 'a v2 card: a lost approve is not kept, and says it was not approved (' + n6g.slice(0, 120) + ')');
    await sleep(3500);
    ok(approves(T).length === 1, 'and is never sent again (' + approves(T).length + ')');
    await t.ctx.close();
  } catch (e) {
    failures.push('threw: ' + (e && e.stack || e));
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('trial-reels-held-change-browser (' + ENGINE + ', ' + WIDTH + '): ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})();
