'use strict';
/*
 * Kasper's answers on a trial card (Dec 2026): every press shows at once, lands once and is never lost. In a real
 * browser, fully offline, on the shared review fixture (fictional client, cards and people). trial-reels is answered by
 * its own rules (logic.mjs, v2.mjs) on the rows of one made-up card, and does one press (request_id) once.
 *   1. Approve on a slow line: the next version is on screen at once, a double click answers one version, the page does
 *      not move when the message with Undo shows, and Undo puts the version back, on the page and on the server.
 *   2. An answer whose reply is lost is sent again with the same id and counts once. A version of which only the
 *      thumbnail waits offers just its thumbnail.
 *   3. Three changes in a row (1440 and 390): each stays on its version, with its words once in the card's conversation.
 *   4. The page is reloaded while an answer is on its way: it lands once, and the version does not come back.
 *   5. Words the server refuses stay on the card with a Try again, which sends them once.
 *   6. A part that was replaced since he looked is not approved, and he is told.
 *   7. Scrap clip: the card leaves at the second press and the next one opens; one card_scrap, one note, parts at N/A.
 *   8. Drop at 390: Undo in time sends nothing; without it the version is dropped once.
 *   9. A trial that ended is an ordinary card: no versions, no version to answer.
 *  10. A press that was kept but not sent before the page closed is compared with the card as it is now: an approval of
 *      a thumbnail that was swapped, and a Drop of a version that was approved since, are not sent, and he is told.
 *  11. Undo after the client approved too leaves the client's OK alone, and he is told.
 *  12. The page is closed right after Scrap clip: it is finished on the next visit, with one note, reached the server or not.
 *  13. Words whose card is not at hand are tried less and less often, with nothing written meanwhile.
 *  14. A browser that stores nothing: leaving with an answer or a scrap on its way asks first.
 *  15. A card with a part that has no work item: his words for that part, and the scrap note, are saved with the card.
 *      The box names the part he picked.
 *  16. Alfred's step (switch trial_alfred_review): his board lists the versions that wait on him and answers in his name,
 *      Kasper reads "With the team: Alfred looks at", the SMM's Approve goes to Alfred or past him. Off: as before.
 *  17. The wide page has every part's buttons on screen: two parts approved one right after the other both count, a double
 *      click counts once, and Approve all is there only on a version whose parts are all its own.
 *  20. One change for All versions: who gets it is named before it goes, each version is asked once (a double click, a
 *      reload half way), an approved or dropped one is left alone, a shared thumbnail is asked where it belongs, and the
 *      versions that did not take it are named in one message.
 *  21. One change for the Whole card: every part he has not approved is asked once, where it belongs, also after a double
 *      click and a reload; the card leaves his list, and the words stand once on each work item and once on his page.
 * No page errors, nothing scrolls sideways. TRIAL_TABS_ENGINE=webkit runs it in WebKit.
 */
const path = require('node:path');
const PW = require('playwright');
const ENGINE = String(process.env.TRIAL_TABS_ENGINE || 'chromium').trim();
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, SLUG, STAFF, open, sleep, openReviewMenu } = require('./fixtures/review-stage-fixture.js');

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const PARTS = ['video', 'thumbnail', 'caption'];
const T0 = '2026-12-20T10:00:00.000Z';

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try { browser = await PW[ENGINE].launch(); } catch (e) {
    if (process.env.TRIAL_TABS_REQUIRE_WEBKIT === '1') { console.error('FAIL  ' + ENGINE + ' could not start'); process.exit(1); }
    console.log('trial-kasper-answers-browser: ' + ENGINE + ' is not installed here; skipped'); server.close(); process.exit(0);
  }
  console.log('engine: ' + ENGINE);

  const at = (...st) => Object.assign(V.emptyPart(), Object.fromEntries(st.map(s => [s + '_ok_at', T0])));
  const KASPER = () => at('smm'), DONE = () => at('smm', 'kasper', 'client');
  // Every version has its own thumbnail and caption, so each of its parts is its own.
  const version = (letter, video, thumbnail, caption) => ({ id: 'v' + letter, letter, status: 'waiting', frame_url: 'https://f.io/fixture-answers-' + letter.toLowerCase(), revision: 0, updated_at: T0, post_id: 'rs1',
    smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null,
    thumbnail_url: letter === 'A' ? null : 'https://e.example/fixture-answers-' + letter + '.jpg', caption: letter === 'A' ? null : 'Version ' + letter + ' words.', cta: null, parts: { video, thumbnail, caption } });
  const waiting = l => version(l, KASPER(), KASPER(), KASPER());

  /* trial-reels for one card. delay: how long an answer takes; lose: so many answers are done and then not heard; drop: so
     many never arrive; moved: runs before the next answer, as somebody else's press would. */
  function trials(t, rows, sw) {
    const T = { rows, sw: Object.assign({ letter: 'A', closed: false, on: true }, sw), calls: [], done: new Map(), delay: 0, lose: 0, drop: 0, moved: null };
    const card = () => t.state.cards.find(c => c.id === 'rs1');
    const at = () => ({ card: { thumbnail_url: card().thumbnail_url, caption: card().caption, cta: '' }, cardLetter: T.sw.letter, mainLink: T.rows.find(v => v.letter === T.sw.letter).frame_url });
    const seen = () => { const rows = V.skipClientStep(T.rows, T.sw.letter); return T.sw.alfred ? rows : V.skipAlfredStep(rows); };
    T.shape = () => {
      const o = at(), base = L.readShape(seen(), { client: false, mainLink: o.mainLink, cardStatus: null, card: o.card });
      return T.sw.on ? Object.assign({ enabled: true, winner_letter: null }, V.readShapeV2(base, seen(), Object.assign({ client: false }, o)), { trial_only: false, trial_closed: T.sw.closed, scheduled: false }, T.sw.alfred ? { alfred: true } : {}) : { enabled: false };
    };
    T.words = l => { const v = seen().find(x => x.letter === l); return v.status === 'dropped' ? 'dropped' : PARTS.map(p => V.ownPartWord(v, p)).join(', '); };
    T.of = action => T.calls.filter(b => b.action === action);
    const act = b => {
      if (b.request_id && T.done.has(b.request_id)) return { already: true };
      const now = new Date().toISOString();
      let r = { patches: [] };
      if (b.action === 'answer') r = V.answerPatchesV2(seen(), Object.assign({ stage: b.stage, kind: b.kind, letter: b.letter, part: b.part || null, note: b.note, expected: b.expected, alfred: !!T.sw.alfred, skipAlfred: b.skip_alfred === true }, at()), now);
      else if (b.action === 'version_status_set') { r = V.statusPatchV2(seen(), Object.assign({ letter: b.letter, status: b.status, part: b.part, alfred: !!T.sw.alfred }, at()), now); if (r.patch) r.patches = [{ letter: b.letter, patch: r.patch }]; }
      else if (b.action === 'version_drop') r = { patches: [{ letter: b.letter, patch: { status: 'dropped' } }] };
      else if (b.action === 'card_scrap') { T.sw.on = false; Object.assign(card(), { video_status: 'N/A', graphic_status: 'N/A', caption_status: 'N/A', status: 'N/A', updated_at: now }); r.scrapped = true; }
      else return { error: 'unknown_action' };
      if (r.error) return r;
      r.patches.forEach(p => Object.assign(T.rows.find(v => v.letter === p.letter), p.patch, { updated_at: now }));
      if (b.request_id) T.done.set(b.request_id, true);
      return r.scrapped ? { scrapped: true } : {};
    };
    T.route = async route => {
      const q = route.request();
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const b = JSON.parse(q.postData() || '{}');
      const say = (o, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(o) }).catch(() => {});
      const listed = () => (T.sw.on ? { rs1: T.shape() } : {});
      if (b.action === 'list') return say({ ok: true, cards: listed() });
      if (b.action === 'list_many') return say({ ok: true, clients: { [SLUG]: { cards: listed() } } });
      if (b.action === 'read') return say(Object.assign({ ok: true }, T.shape()));
      T.calls.push(Object.assign({ _at: Date.now() }, b));
      if (T.moved) { const m = T.moved; T.moved = null; m(); }
      if (T.drop > 0 && T.drop--) return route.abort('connectionreset').catch(() => {});
      const lose = T.lose > 0 && T.lose--, r = act(b);
      if (T.delay) await sleep(T.delay);
      if (lose) return route.abort('connectionreset').catch(() => {});
      return r.error ? say({ ok: false, error: r.error }, r.error === 'conflict' ? 409 : 400) : say(Object.assign({ ok: true, changed: [] }, T.shape(), r));
    };
    return T;
  }

  const inStage = (page, fn, arg) => page.evaluate(([src, a]) => { const h = document.getElementById('svReviewStage'); return h && h.shadowRoot ? (0, eval)('(' + src + ')')(h.shadowRoot, a) : null; }, [fn.toString(), arg]);
  // What is on screen: the version on stage, his answer buttons, the conversation, the message at the top, and where the parts are.
  const look = page => inStage(page, r => {
    const vis = b => { const q = b.getBoundingClientRect(); return q.width > 0 && q.height > 0 && getComputedStyle(b).visibility !== 'hidden'; }, t = b => (b ? b.innerText || b.textContent || '' : '').replace(/\s+/g, ' ').trim();
    const on = [...r.querySelectorAll('.trs-s, [data-trk-go], [data-trv-go]')].filter(vis).find(b => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-current') === 'true');
    const parts = [...r.querySelectorAll('#l2g, #stepper')].find(vis), toast = [...document.querySelectorAll('.sv-toast')].filter(vis).map(t).join(' / ');
    return { on: on ? (on.dataset.trkGo || on.dataset.trvGo || t(on)).slice(0, 1) : '', buttons: [...r.querySelectorAll('button')].filter(vis).map(b => b.closest('.rv-col') ? b.getAttribute('aria-label') || t(b) : t(b)).filter(Boolean), chat: t([...r.querySelectorAll('#tscroll, #chat')].find(vis)), toast,
      open: (r.querySelector('[data-id][aria-current="true"], [data-id].on') || { dataset: {} }).dataset.id || '', y: parts ? Math.round(parts.getBoundingClientRect().top) : null, wide: document.documentElement.scrollWidth > innerWidth + 1,
      kept: Object.keys(localStorage).filter(k => /trial_answer_pending/.test(k)).length };
  });
  const until = async (page, fn, ms) => { const end = Date.now() + (ms || 8000); for (;;) { const s = await look(page).catch(() => null); if (s && fn(s)) return Object.assign(s, { ms: 0 }); if (Date.now() > end) return Object.assign(s || {}, { late: true }); await sleep(40); } };
  // A real mouse click on the visible button with these words (or this selector).
  const press = async (page, what, o) => {
    const spot = await inStage(page, (r, a) => {
      const vis = b => { const q = b.getBoundingClientRect(); return q.width > 0 && q.height > 0 && getComputedStyle(b).visibility !== 'hidden' && !b.disabled; };
      const b = [...r.querySelectorAll(a.sel || 'button')].filter(vis).find(x => !a.re || new RegExp(a.re).test((x.innerText || x.textContent || '').replace(/\s+/g, ' ').trim()));
      if (!b) return null;
      b.scrollIntoView({ block: 'nearest' });
      const q = b.getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2];
    }, what instanceof RegExp ? { re: what.source } : { sel: what });
    if (!spot) { ok(false, 'a button to press: ' + what); return; }
    await page.mouse.click(spot[0], spot[1], o || {});
  };
  // Approve the version on stage: Kasper's wide page has it once, "All of A" under the parts (26 Dec 2026).
  const OK_ALL = '[data-trk-ok], .b-all[data-ok]', OK_ANY = '[data-trk-ok], .b-all[data-ok], [data-okp], [data-ok]';
  const toast = (page, re) => page.locator('.sv-toast button').filter({ hasText: re }).first().click({ timeout: 4000 });
  const notes = t => PARTS.flatMap(p => JSON.parse(t.state.cards.find(c => c.id === 'rs1')[(p === 'thumbnail' ? 'graphic' : p) + '_tweaks'] || '[]')).filter(n => n.role === 'kasper' || /kasper|owner/i.test(n.author || '')).map(n => n.body);

  async function kasper(rows, o) {
    o = o || {};
    const flagValues = { trial_reels_pages: { clients: [SLUG] }, trial_versions_v2: { clients: [SLUG] } };
    const t = await open(browser, origin, Object.assign({ stage: o.smm ? 'smm' : 'kasper', flags: 'on', flagValues, staff: STAFF, layout2: true, linkedParts: true, mergeComments: true, nativeReceipts: true }, o.width ? { width: o.width, height: 844 } : {}));
    t.state.cards.forEach(c => { if (o.alone && c.id !== 'rs1') ['status', 'video_status', 'graphic_status', 'caption_status'].forEach(k => { c[k] = 'Approved'; }); });
    (o.unlinked || []).forEach(k => { t.state.cards.find(c => c.id === 'rs1')[k + '_deliverable_id'] = ''; });
    if (o.status) { const c = t.state.cards.find(x => x.id === 'rs1'); ['status', 'video_status', 'graphic_status', 'caption_status'].forEach(k => { c[k] = o.status; }); }
    if (o.card) Object.assign(t.state.cards.find(x => x.id === 'rs1'), o.card);
    t.T = trials(t, rows, o.sw);
    await t.ctx.route('**/functions/v1/trial-reels', t.T.route);
    t.go = async () => {
      await t.page.goto(origin + '/index.html' + (o.board ? '?board=' + o.board : ''), { waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
      if (!o.smm) return t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
      await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, CLIENT);
      await t.page.waitForFunction(() => calState.posts.length > 0, null, { timeout: 20000 });
      await t.page.evaluate(() => onCalViewChange('smmreview'));
    };
    await t.go();
    await until(t.page, s => (o.sw && !o.sw.alfred ? s.buttons.some(b => /^Approve/.test(b)) : !!s.on), 20000);
    await sleep(900);
    return t;
  }
  const done = async (t, what) => {
    const s = await look(t.page);
    ok(!t.errors.length, what + ': no page errors' + (t.errors.length ? ' (' + t.errors.join(' | ').slice(0, 300) + ')' : ''));
    ok(!(s && s.wide), what + ': nothing scrolls sideways');
    await t.ctx.close();
  };
  // Ask for a change on the version on stage, at any width.
  async function change(t, words) {
    await press(t.page, '[data-trk-chg], [data-chg]'); await sleep(350);
    await press(t.page, '#ta'); await t.page.keyboard.type(words);
    await press(t.page, '#sendBtn');
  }

  try {
    /* ---- 1 and 2 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B'), version('C', DONE(), KASPER(), DONE())]), { page, T } = t;
      const before = await look(page);
      ok(before.on === 'A', 'the card opens on Version A (' + before.on + ')');
      const row = await inStage(page, r => ({ top: [...r.querySelectorAll('#l2trv .trs-acts button, #l2trv .trk-all')].map(b => (b.textContent || '').trim() || b.getAttribute('aria-label')), old: r.querySelectorAll('[data-trk-ok], [data-trk-chg]').length,
        parts: r.querySelectorAll('.rv-cols [data-okp], .rv-cols [data-ok]:not(.b-all)').length, all: [...r.querySelectorAll('.rv-cols .b-all')].map(b => b.innerText.trim()).join() }));
      ok(row.old === 0 && row.parts === 3 && /^(Approve all|All) of A$/.test(row.all), 'one set of approve buttons: each part its own, then all of Version A, and no second Approve or change beside the tabs (' + JSON.stringify(row) + ')');
      ok(row.top.join('|') === 'Drop Version A|Approve A, B and C', 'beside the tabs: only drop, and approving every waiting version, by name (' + row.top.join('|') + ')');
      T.delay = 1500;
      const t0 = Date.now();
      await press(page, OK_ALL, { clickCount: 2, delay: 20 });
      const next = await until(page, s => s.on === 'B', 3000);
      ok(next.on === 'B' && T.done.size <= 1 && Date.now() - t0 < 1400, 'Version B is on screen before the server has answered (' + (Date.now() - t0) + ' ms)');
      const said = await until(page, s => /Undo/.test(s.toast), 2000);
      ok(/Version A/.test(said.toast), 'the message names the version and offers Undo (' + said.toast + ')');
      ok(said.y === before.y, 'nothing moves when it shows (' + before.y + ', ' + said.y + ')');
      await sleep(300);
      ok(T.of('answer').length === 1 && T.calls[0].letter === 'A', 'a double click answers one version');
      ok(/^[\w-]{8,64}$/.test(T.calls[0].request_id || '') && PARTS.every(p => (T.calls[0].expected.A || {})[p] === 0), 'the press has its own id and names what was on screen');
      await toast(page, /Undo/);
      const back = await until(page, s => s.on === 'A' && s.buttons.some(b => /^Approve/.test(b)), 3000);
      ok(back.on === 'A' && !back.late, 'Undo shows Version A waiting again at once');
      await until(page, s => s.kept === 0, 12000);
      ok(T.words('A') === 'Kasper Approval, Kasper Approval, Kasper Approval', 'and so does the server (' + T.words('A') + ')');

      T.delay = 0; T.drop = 1; T.lose = 1;
      await sleep(800); await press(page, OK_ALL);
      await until(page, s => s.on === 'B', 3000);
      await until(page, s => s.kept === 0, 20000);
      const a = T.of('answer').slice(1), moves = T.done.size;
      ok(a.length === 2 && a[0].request_id === a[1].request_id, 'an answer that never arrived is sent again with the same id (' + a.length + ' tries)');
      ok(T.words('A') === 'Client Approval, Client Approval, Client Approval', 'one that arrived and was not heard counts once (' + T.words('A') + ')');
      await sleep(800); await press(page, OK_ALL);
      const c = await until(page, s => s.on === 'C', 3000);
      ok(c.on === 'C' && c.buttons.some(b => /^Approve Version C.s thumbnail$/.test(b)), 'Version C, of which only the thumbnail waits, offers just its thumbnail (' + c.buttons.filter(b => /^Approve/.test(b)).join(', ') + ')');
      await until(page, s => s.kept === 0, 12000);
      ok(T.done.size === moves + 1 && T.words('B') === 'Approved, Approved, Approved', 'after Kasper a version that is not the card\u2019s own is approved (' + T.words('B') + ')');
      await done(t, 'approve');
    }

    /* ---- 3 ---- */
    for (const width of [1440, 390]) {
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], width === 390 ? { width } : {}), { page, T } = t;
      T.delay = 900; t.state.gatewayDelay = 500;
      const asked = { A: 'A stronger first line', B: 'Shorter in the middle', C: 'Hold the last shot' };
      for (const l of ['A', 'B', 'C']) {
        await press(page, new RegExp('^(Version )?' + l + '$')); await until(page, s => s.on === l, 2000);
        await change(t, asked[l]);
        const s = await until(page, x => x.chat.includes(asked[l]), 1500);
        ok(!s.late, width + ': the request for Version ' + l + ' is in the conversation at the press');
        await sleep(750);
      }
      await until(page, s => s.kept === 0, 20000); await sleep(400);
      ok(T.rows.every(v => v.parts.video.change && v.parts.video.change.note === asked[v.letter]), width + ': each version has its own request (' + T.rows.map(v => v.letter + ': ' + (v.parts.video.change || {}).note).join('; ') + ')');
      ok(notes(t).length === 3 && Object.values(asked).every(w => notes(t).filter(n => n.includes(w)).length === 1), width + ': and the card has the words of each, once (' + notes(t).join(' / ') + ')');
      ok(T.of('answer').map(b => b.letter).join('') === 'ABC', width + ': they were sent in the order he pressed');
      await done(t, width + ', three changes');
    }

    /* ---- 4 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      T.delay = 1500;
      await press(page, OK_ALL); await sleep(250);
      ok((await look(page)).kept === 1, 'an answer on its way is kept in the browser');
      T.delay = 0;
      await t.go();
      const s = await until(page, x => !!x.on, 20000);
      ok(s.on === 'B', 'after a reload in the middle of the save, Version B is the one that waits (' + s.on + ')');
      await until(page, x => x.kept === 0, 20000);
      ok(T.words('A') === 'Client Approval, Client Approval, Client Approval' && T.done.size === 1, 'and the answer landed once (' + T.words('A') + ')');
      await done(t, 'reload');
    }

    /* ---- 5 and 6 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      t.state.refusal = { code: 'operation_forbidden', status: 403 };
      await change(t, 'Words / that must not get lost');
      const s = await until(page, x => /Try again/.test(x.chat), 20000);
      ok(!s.late && /Words \/ that must not get lost/.test(s.chat), 'refused words stay on the card with a Try again');
      ok(T.rows[0].parts.video.change && T.rows[0].parts.video.change.note === 'Words / that must not get lost', 'the version has the request all the same');
      t.state.refusal = null;
      await press(page, /^Try again$/);
      await until(page, x => !/Try again/.test(x.chat), 8000); await until(page, x => x.kept === 0, 12000);
      ok(notes(t).filter(n => /must not get lost/.test(n)).length === 1, 'Try again saves them, once');

      await press(page, /^(Version )?B$/); await until(page, x => x.on === 'B', 2000); await sleep(800);
      T.moved = () => { T.rows[1].parts.video = Object.assign(V.emptyPart(), { smm_ok_at: T0, rev: 1 }); };
      await press(page, OK_ALL);
      const told = await until(page, x => /Version B/.test(x.toast) && !/Undo/.test(x.toast), 12000);
      ok(!told.late, 'a cut that was replaced since he looked: he is told (' + told.toast + ')');
      await until(page, x => x.kept === 0, 12000);
      ok(V.ownPartWord(T.rows[1], 'video') === 'Kasper Approval', 'and the new cut is not approved');
      await done(t, 'refusals');
    }

    /* ---- 7 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      await openReviewMenu(page, 'card');
      await press(page, '#scrapBtn'); await sleep(500);
      ok(!T.calls.length, 'the first press on Scrap clip sends nothing');
      T.delay = 1200;
      await press(page, '#scrapBtn');
      const gone = await until(page, s => !s.on && s.buttons.some(b => /^Approve/.test(b)), 1100);
      ok(!gone.late, 'at the second press the card is gone and the next one is open');
      for (let i = 0; i < 80 && !notes(t).length; i++) await sleep(100);
      await sleep(1200);
      const c = t.state.cards.find(x => x.id === 'rs1');
      ok(T.of('card_scrap').length === 1 && [c.video_status, c.graphic_status, c.caption_status].every(s => s === 'N/A'), 'the trial is closed once and its parts read N/A');
      ok(notes(t).filter(n => /Kasper scrapped this clip/.test(n)).length === 1, 'the team reads it once');
      await done(t, 'scrap');
    }

    /* ---- 8 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], { width: 390 }), { page, T } = t;
      await press(page, /^(Version )?B$/); await until(page, s => s.on === 'B', 2000); await sleep(800);
      await press(page, '[data-tdrop]');
      await until(page, s => /Undo/.test(s.toast), 3000);
      await toast(page, /Undo/); await sleep(7500);
      ok(!T.of('version_drop').length && T.words('B') !== 'dropped', 'Drop with an Undo in time sends nothing');
      await press(page, /^(Version )?B$/); await sleep(800);
      await press(page, '[data-tdrop]');
      for (let i = 0; i < 100 && !T.of('version_drop').length; i++) await sleep(100);
      await until(page, s => s.kept === 0, 5000);
      ok(T.of('version_drop').length === 1 && T.words('B') === 'dropped', 'without it the version is dropped, once');
      await done(t, 'drop');
    }

    /* ---- 9 ---- */
    {
      const t = await kasper([version('A', KASPER(), KASPER(), KASPER()), version('B', DONE(), DONE(), DONE())], { sw: { closed: true } }), s = await look(t.page);
      ok(!s.on && !s.buttons.some(b => /Version [A-G]/.test(b)) && s.buttons.some(b => /^Approve/.test(b)), 'a trial that ended is an ordinary card (' + s.buttons.filter(b => /^Approve|Version/.test(b)).join(', ') + ')');
      await done(t, 'ended');
    }

    /* ---- 10 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      T.drop = 99;
      await press(page, OK_ALL); await until(page, s => s.on === 'B', 3000); await sleep(800);
      await press(page, OK_ALL); await sleep(300);
      ok((await look(page)).kept === 2, 'both answers are kept while the line is down');
      // B's press never went out, and a minute has passed before he is back.
      await page.goto(origin + '/version.json');
      await page.evaluate(() => Object.keys(localStorage).filter(k => /trial_answer_pending/.test(k)).forEach(k => { const j = JSON.parse(localStorage[k]); j.at -= 60000; localStorage[k] = JSON.stringify(j); }));
      T.drop = 0; T.calls.length = 0;
      T.rows[1].thumbnail_url = 'https://e.example/fixture-answers-B-new.jpg';
      await t.go();
      const told = await until(page, s => /Version B/.test(s.toast) && /changed since/.test(s.toast), 20000);
      ok(!told.late, 'an approval kept for a thumbnail that was swapped since: he is told (' + told.toast + ')');
      await until(page, s => s.kept === 0, 20000);
      ok(!T.of('answer').some(b => b.letter === 'B') && V.ownPartWord(T.rows[1], 'thumbnail') === 'Kasper Approval', 'and it is not sent');
      ok(T.words('A') === 'Client Approval, Client Approval, Client Approval', 'the one that still stands is (' + T.words('A') + ')');
      await done(t, 'kept approval');
    }
    {
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], { width: 390 }), { page, T } = t;
      T.drop = 99;
      await press(page, /^(Version )?B$/); await until(page, s => s.on === 'B', 2000); await sleep(800);
      await press(page, '[data-tdrop]');
      for (let i = 0; i < 100 && !T.of('version_drop').length; i++) await sleep(100);
      await page.goto('about:blank');
      T.drop = 0; T.calls.length = 0;
      T.rows[1].parts = { video: DONE(), thumbnail: DONE(), caption: DONE() };
      await t.go();
      const told = await until(page, s => /Version B/.test(s.toast) && /changed since/.test(s.toast), 20000);
      ok(!told.late && !T.of('version_drop').length && T.words('B') === 'Approved, Approved, Approved', 'a kept Drop of a version that was approved since is not sent, and he is told (' + told.toast + ')');
      await done(t, 'kept drop');
    }

    /* ---- 11 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      await press(page, OK_ALL);
      for (let i = 0; i < 30 && !T.done.size; i++) await sleep(50);
      await until(page, s => /Undo/.test(s.toast), 2000); await sleep(300);
      PARTS.forEach(p => { T.rows[0].parts[p] = Object.assign({}, T.rows[0].parts[p], { client_ok_at: new Date().toISOString() }); });
      const was = T.words('A');
      await toast(page, /Undo/);
      const told = await until(page, s => /Version A/.test(s.toast) && !/Undo/.test(s.toast), 12000);
      await until(page, s => s.kept === 0, 12000);
      ok(was === 'Approved, Approved, Approved' && T.words('A') === was && !told.late, 'Undo after the client approved too leaves the client\u2019s OK, and he is told (' + T.words('A') + '; ' + told.toast + ')');
      await done(t, 'late undo');
    }

    /* ---- 12 ---- */
    for (const reached of [true, false]) {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t, how = reached ? 'the trial was closed, the note not written' : 'nothing had arrived';
      await openReviewMenu(page, 'card');
      if (reached) T.delay = 4000; else T.drop = 99;
      await press(page, '#scrapBtn'); await sleep(500); await press(page, '#scrapBtn'); await sleep(400);
      ok(!notes(t).length, 'Scrap, then the page closed at once: ' + how);
      await page.goto('about:blank');
      T.delay = 0; T.drop = 0;
      await t.go();
      for (let i = 0; i < 200 && !notes(t).length; i++) await sleep(100);
      await sleep(1200);
      const c = t.state.cards.find(x => x.id === 'rs1'), kept = await page.evaluate(() => Object.keys(localStorage).filter(k => /kasper_press_v1/.test(k)).length);
      ok(!T.sw.on && [c.video_status, c.graphic_status, c.caption_status].every(s => s === 'N/A') && kept === 0, 'the next visit finishes it: parts at N/A (' + [c.video_status, c.graphic_status, c.caption_status] + '), nothing kept');
      ok(notes(t).filter(n => /Kasper scrapped this clip/.test(n)).length === 1, 'and the team reads it once (' + notes(t).length + ')');
      ok(!(await look(page)).on, 'the card is not in his list');
      await done(t, 'scrap cut off');
    }

    /* ---- 13 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      // The page says it does not hold the card, as on a list that is still the saved one.
      await page.evaluate(() => {
        window.__tries = []; window.__writes = 0;
        window._kasperTrialNote = async () => { window.__tries.push(Date.now()); return false; };
        const put = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (/trial_answer_pending/.test(k) && window.__tries.length) window.__writes++; return put.call(this, k, v); };
      });
      await change(t, 'Words for a card that is away');
      await sleep(12000);
      const seen = await page.evaluate(() => ({ gaps: window.__tries.slice(1).map((x, i) => x - window.__tries[i]), writes: window.__writes }));
      ok(seen.gaps.length >= 2 && seen.gaps.length <= 4 && seen.gaps.every((g, i) => !i || g > seen.gaps[i - 1] * 1.5), 'words whose card is away are tried less and less often (' + seen.gaps.join(', ') + ' ms)');
      ok(seen.writes <= 1, 'and nothing is written meanwhile (' + seen.writes + ')');
      ok((await look(page)).kept === 1, 'they stay kept');
      await done(t, 'away');
    }

    /* ---- 14 ---- */
    for (const what of ['answer', 'scrap']) {
      const t = await kasper([waiting('A'), waiting('B')]), { page, T } = t;
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
      T.delay = 2500;
      const asks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      if (what === 'answer') await press(page, OK_ALL);
      else { await openReviewMenu(page, 'card'); await press(page, '#scrapBtn'); await sleep(500); await press(page, '#scrapBtn'); }
      await sleep(300);
      ok(await asks(), 'a browser that stores nothing: leaving with ' + (what === 'answer' ? 'an answer' : 'a scrap') + ' on its way asks first');
      await sleep(5500);
      ok(!(await asks()), 'and not once it is saved');
      await done(t, 'no storage, ' + what);
    }

    /* ---- 15 ---- */
    for (const width of [1440, 390]) {
      const t = await kasper([waiting('A'), waiting('B')], Object.assign({ unlinked: ['graphic'] }, width === 390 ? { width } : {})), { page, T } = t;
      await press(page, '[data-trk-chg], [data-chg]'); await sleep(350);
      const box = () => inStage(page, r => { const c = r.querySelector('#compose'); return [c.querySelector('.tochip').textContent.trim(), c.querySelector('#ta').placeholder].join(' | '); });
      ok(await box() === 'Change to the video | What should change on the video?', width + ': the box opens on the video (' + await box() + ')');
      await press(page, '[data-trv-part="thumbnail"]'); await sleep(200);
      ok(await box() === 'Change to the thumbnail | What should change on the thumbnail?', width + ': with Thumbnail picked it says so (' + await box() + ')');
      await press(page, '#ta'); await page.keyboard.type('A brighter picture'); await press(page, '#sendBtn');
      await until(page, s => /A brighter picture/.test(s.chat), 1500);
      const s = await until(page, x => x.kept === 0 || /Try again/.test(x.chat), 20000); await sleep(600);
      const c = t.state.cards.find(x => x.id === 'rs1');
      ok(!s.late && !/Try again/.test(s.chat), width + ': words about a thumbnail with no work item are not refused');
      ok(notes(t).filter(n => /A brighter picture/.test(n)).length === 1 && /A brighter picture/.test(c.graphic_tweaks || ''), width + ': they are on the card once, on the thumbnail');
      ok((T.rows[0].parts.thumbnail.change || {}).note === 'A brighter picture', width + ': and the version has the request');
      await done(t, width + ', no work item, change');
    }
    // The SMM's words about such a part, on the SMM's own review page.
    {
      const smm = l => version(l, V.emptyPart(), V.emptyPart(), V.emptyPart());
      const t = await kasper([smm('A'), smm('B')], { unlinked: ['graphic'], smm: true }), { page, T } = t;
      await press(page, '[data-trk-chg], [data-chg]'); await sleep(350);
      await press(page, '[data-trv-part="thumbnail"]'); await sleep(200);
      await press(page, '#ta'); await page.keyboard.type('The SMM wants another picture'); await press(page, '#sendBtn');
      const s = await until(page, x => T.of('answer').length > 0 && (x.kept === 0 || /Try again/.test(x.chat)), 20000); await sleep(600);
      const said = JSON.parse(t.state.cards.find(x => x.id === 'rs1').graphic_tweaks || '[]').filter(n => /another picture/.test(n.body));
      ok(!s.late && !/Try again/.test(s.chat) && said.length === 1, 'the SMM\u2019s words about it are saved too, once (' + said.length + ')');
      await done(t, 'no work item, SMM');
    }
    for (const unlinked of [['video'], ['graphic'], ['video', 'graphic']]) {
      const t = await kasper([waiting('A'), waiting('B')], { unlinked }), { page, T } = t, how = 'no work item for ' + unlinked.join(' and ');
      await openReviewMenu(page, 'card');
      await press(page, '#scrapBtn'); await sleep(500); await press(page, '#scrapBtn');
      for (let i = 0; i < 80 && !notes(t).length; i++) await sleep(100);
      await sleep(1200);
      const s = await look(page), c = t.state.cards.find(x => x.id === 'rs1'), said = await page.evaluate(() => /not saved|incomplete/i.test(document.body.innerText));
      ok(notes(t).filter(n => /Kasper scrapped this clip/.test(n)).length === 1, 'Scrap, ' + how + ': the team reads it once (' + notes(t).length + ')');
      ok(T.of('card_scrap').length === 1 && [c.video_status, c.graphic_status, c.caption_status].every(x => x === 'N/A') && !said && !s.on, 'and no window says it was not saved');
      await done(t, 'scrap, ' + how);
    }

    /* ---- 16 ---- */
    const toAlfred = l => { const p = () => Object.assign(at('smm'), { alfred_wait: true }); return version(l, p(), p(), p()); };
    const fresh = l => version(l, V.emptyPart(), V.emptyPart(), V.emptyPart());
    const listed = page => inStage(page, r => [...r.querySelectorAll('[data-id]')].map(b => b.dataset.id).filter((x, i, a) => a.indexOf(x) === i));
    const inList = page => page.evaluate(() => _kasperState.items.map(x => x.post.id).join());
    const ALFRED = { sw: { alfred: true }, board: 'alfred', status: 'Tweaks Needed' };
    for (const width of [1440, 390]) {
      const t = await kasper([fresh('A'), toAlfred('B'), waiting('C')], Object.assign({}, ALFRED, width === 390 ? { width } : {})), { page, T } = t;
      const s = await look(page);
      ok(s.on === 'B' && String(await listed(page)) === 'rs1', width + ": Alfred's board lists the card for the version that waits on him, and opens on it (" + s.on + ', ' + await listed(page) + ')');
      ok(!s.buttons.some(b => /^Drop/.test(b)) && !await inStage(page, r => !!r.querySelector('[data-trk-drop], [data-tdrop]')), width + ': and offers him no Drop');
      await press(page, OK_ANY);
      const told = await until(page, x => /Undo/.test(x.toast), 4000);
      for (let i = 0; i < 40 && await inList(page); i++) await sleep(100);
      const b = T.of('answer')[0] || {};
      ok(b.stage === 'alfred' && b.kind === 'approve' && b.letter === 'B' && T.words('B') === 'Kasper Approval, Kasper Approval, Kasper Approval', width + ': his approve is his and goes to Kasper (' + b.stage + ', ' + T.words('B') + ')');
      ok(await inList(page) === '', width + ': the card leaves his list, though another version waits on Kasper');
      if (/Undo/.test(told.toast)) {
        await toast(page, /Undo/);
        const back = await until(page, x => x.on === 'B' && x.kept === 0 && x.buttons.some(b => /^Approve/.test(b)), 8000);
        for (let i = 0; i < 30 && !await inList(page); i++) await sleep(100);   // its exit is over first
        ok(!back.late && await inList(page) === 'rs1' && T.words('B') === 'Alfred Review, Alfred Review, Alfred Review', width + ': Undo brings it back to him (' + T.words('B') + ')');
      } else ok(false, width + ': the approve offers an Undo');
      await done(t, width + ", Alfred's board, approve");
    }
    {
      const t = await kasper([fresh('A'), toAlfred('B')], ALFRED), { page, T } = t;
      await press(page, '[data-trk-chg], [data-chg]'); await sleep(350);
      await press(page, '[data-trv-part="caption"]'); await sleep(200);
      await press(page, '#ta'); await page.keyboard.type('Shorter words please'); await press(page, '#sendBtn');
      await until(page, x => x.kept === 0 && T.of('answer').length > 0, 15000); await sleep(600);
      const b = T.of('answer')[0] || {}, said = JSON.parse(t.state.cards.find(x => x.id === 'rs1').caption_tweaks || '[]').filter(n => /Shorter words/.test(n.body));
      ok(b.stage === 'alfred' && b.kind === 'change' && b.part === 'caption' && T.words('B') === 'Alfred Review, Alfred Review, Tweaks Needed', 'his change is his, on the part he picked (' + T.words('B') + ')');
      ok(said.length === 1 && said[0].author === 'Alfred', 'his words are on the card once, under his name');
      ok((await look(page)).on === 'B', 'the card stays while the rest of the version waits on him');
      await done(t, "Alfred's board, change");
    }
    {
      const rows = [waiting('A'), toAlfred('B')], t = await kasper(rows, { sw: { alfred: true } }), { page } = t;
      ok((await look(page)).on === 'A', "Kasper's page opens on the version that waits on him");
      await press(page, '[data-trv-go="B"], [data-trk-go="B"]'); await sleep(500);
      const s = await look(page), say = await inStage(page, r => r.textContent.replace(/\s+/g, ' '));
      ok(s.on === 'B' && /With the team: Alfred looks at Version B/.test(say) && !s.buttons.some(b => /^Approve/.test(b)), 'and one that waits on Alfred has no Approve and says so (' + s.buttons.filter(b => /^Approve/.test(b)) + ')');
      await done(t, "Kasper's page, one version at Alfred");
    }
    for (const past of [false, true]) {
      const t = await kasper([fresh('A'), fresh('B')], { sw: { alfred: true }, smm: true }), { page, T } = t;
      ok((await look(page)).buttons.some(b => /^Approve to Alfred/.test(b)), "the SMM's button says Approve to Alfred");
      if (past) { await press(page, '[data-menu="video"]'); await sleep(250); await press(page, /^Send to Kasper anyway$/); }
      else await press(page, '[data-ok="video"]');
      for (let i = 0; i < 60 && !T.of('answer').length; i++) await sleep(100);
      await until(page, x => x.kept === 0, 6000);
      const b = T.of('answer')[0] || {}, want = past ? 'Kasper Approval' : 'Alfred Review';
      ok(b.stage === 'smm' && (b.skip_alfred === true) === past && T.words('A') === [want, want, want].join(', '), (past ? 'Send to Kasper anyway' : 'the approve') + ' sends it to ' + want + ' (' + T.words('A') + ')');
      ok((await look(page)).on === 'B', 'and Version B is next');
      await done(t, 'the SMM, Alfred on' + (past ? ', past him' : ''));
    }
    {
      const t = await kasper([fresh('A'), fresh('B')], { smm: true }), { page } = t, s = await look(page);
      ok(s.buttons.some(b => /^Approve to Kasper/.test(b)) && !await inStage(page, r => !!r.querySelector('[data-menu="video"]')), 'with the step off the button says Approve to Kasper, with no other way beside it');
      await done(t, 'the SMM, Alfred off');
    }
    /* ---- 17 ---- */
    {
      const t = await kasper([waiting('A'), waiting('B')], { width: 1440 }), { page, T } = t;
      T.delay = 600;
      const has = sel => inStage(page, (r, q) => [...r.querySelectorAll(q)].some(b => b.getBoundingClientRect().width > 0), sel);
      ok(await has('.b-all[data-ok]'), 'Version A has parts of its own only, so it offers Approve all');
      await press(page, '[data-okp="thumbnail"], [data-okp="graphic"]', { clickCount: 2, delay: 20 }); await sleep(120);
      await press(page, '[data-okp="caption"]');
      await until(page, s => T.of('answer').length > 1 && s.kept === 0, 12000);
      ok(T.of('answer').map(b => b.part).join() === 'thumbnail,caption', 'two parts approved within a moment both count, each once (' + T.of('answer').map(b => b.part).join() + ')');
      ok(T.words('A') === 'Kasper Approval, Client Approval, Client Approval', 'and the server has both (' + T.words('A') + ')');
      await done(t, 'two parts in a row');
    }
    {
      const b = Object.assign(waiting('B'), { thumbnail_url: null, caption: null, parts: { video: KASPER(), thumbnail: V.emptyPart(), caption: V.emptyPart() } });
      const t = await kasper([waiting('A'), b], { width: 1440 }), { page, T } = t;
      await press(page, '[data-trk-go="B"], [data-trv-go="B"]'); await until(page, s => s.on === 'B', 3000);
      ok(!await inStage(page, r => !!r.querySelector('.b-all')), 'Version B shows Version A\u2019s thumbnail and caption, so it has no Approve all');
      await press(page, '[data-okp="caption"]');
      await until(page, s => T.of('answer').length > 0 && s.kept === 0, 12000);
      ok(T.of('answer').map(x => x.letter + ' ' + x.part).join() === 'A caption', 'and its caption is approved where it belongs (' + T.of('answer').map(x => x.letter + ' ' + x.part).join() + ')');
      await done(t, 'shared parts');
    }
    /* ---- 18: Alfred's note is his on Kasper's page and Kasper's on his board; what the page says as a card leaves; Escape ---- */
    const said = (id, author, body) => ({ id, parent_id: null, author, role: 'kasper', is_tweak: false, round: 1, audience: 'internal', body, created_at: '2026-12-20T10:00:00.000Z', updated_at: '2026-12-20T10:00:00.000Z', done: false });
    const bothNotes = { video_tweaks: JSON.stringify([said('c_n1', 'Alfred', 'Note from Alfred.'), said('c_n2', 'Kasper', 'Note from Kasper.')]) };
    for (const [page_, opts, rows, want] of [['Kasper', { sw: { alfred: true } }, [waiting('A')], 'Alfred: Alfred, Kasper: You'], ['Alfred', ALFRED, [toAlfred('A')], 'Alfred: You, Kasper: Kasper'],
      ['the SMM', { sw: { alfred: true }, smm: true }, [fresh('A')], 'Alfred: Alfred review, Kasper: Kasper review']]) {
      const t = await kasper(rows, Object.assign({ card: bothNotes }, opts));
      const got = await inStage(t.page, r => [...r.querySelectorAll('.cpm, .bub')].filter(b => /Note from/.test(b.textContent)).map(b => /Note from (\w+)/.exec(b.textContent)[1] + ': ' + (b.querySelector('b, .bm') || {}).textContent).sort().join(', '));
      ok(got === want, 'whose note it is, on the page of ' + page_ + ' (' + got + ')');
      await done(t, 'whose note, ' + page_);
    }
    {
      const sent = l => { const v = toAlfred(l); v.status = 'change asked'; v.parts.video = Object.assign(V.emptyPart(), { rev: 1, change: { by: 'alfred', note: 'Shorter', at: '2026-12-20T10:00:00.000Z', needs_client: true } }); return v; };
      const t = await kasper([toAlfred('A'), sent('B')], ALFRED), { page, T } = t;
      for (let n = 0; n < 4 && await inList(page); n++) { const s = await look(page); if (!s.buttons.some(b => /^Approve/.test(b))) break; await press(page, OK_ANY); await until(page, x => x.kept === 0, 6000); await sleep(700); }
      for (let i = 0; i < 40 && await inList(page); i++) await sleep(100);
      const say = await inStage(page, r => r.textContent.replace(/\s+/g, ' ')), line = (/[^.]*left your list[^.]*\./.exec(say) || [''])[0].trim();
      ok(T.words('A').startsWith('Kasper Approval') && !/Sent to the editors/.test(say) && /^(.*)Answered, so it has left your list\.$/.test(line), 'one version passed on, one with the editors: the line does not say it went to the editors (' + line + ')');
      await done(t, 'the line as a mixed card leaves');
    }
    {
      const t = await kasper([waiting('A'), waiting('B')]), { page } = t, finish = () => inStage(page, r => !!r.querySelector('#finishBtn'));
      await change(t, 'Shorter'); await until(page, x => x.kept === 0, 8000); await sleep(600);
      for (let n = 0; n < 8 && !await finish(); n++) {
        const s = await look(page);
        if (s.buttons.some(x => /^Approve(?! all| the rest)/.test(x))) await press(page, OK_ANY); else await page.keyboard.press('Escape');
        await until(page, x => x.kept === 0, 6000); await sleep(600);
      }
      await press(page, '#finishBtn'); await sleep(300);
      const say = await inStage(page, r => (r.getElementById('rsToast') || {}).textContent || '');
      ok(/^Answered/.test(say), 'Finish on a card with one version approved and one sent back says Answered (' + say + ')');
      await done(t, 'Finish on a mixed card');
    }
    {
      const t = await kasper([fresh('A'), fresh('B')], { sw: { alfred: true }, smm: true }), { page } = t, menu = () => inStage(page, r => !!r.querySelector('.apmenu'));
      await press(page, '[data-menu="video"]'); await sleep(250);
      const open = await menu(); await page.keyboard.press('Escape'); await sleep(250);
      ok(open && !await menu(), "Escape closes the menu beside the SMM's Approve");
      await done(t, 'Escape');
    }
    /* ---- 19: the edit bot's board (/video_review): a trial card is answered by the card's own file, before the SMM, never by its versions ---- */
    for (const rows of [[fresh('A')], [fresh('A'), waiting('B')]]) {
      const what = 'the video board, ' + rows.length + ' version' + (rows.length > 1 ? 's' : '');
      const t = await kasper(rows, { board: 'video', sw: {}, alone: true, card: { video_status: 'Video Review', graphic_status: 'In Progress', caption_status: 'In Progress', status: 'In Progress' } }), { page, T } = t;
      const s = await look(page), text = await inStage(page, r => r.textContent.replace(/\s+/g, ' '));
      ok(s.buttons.some(b => /^Approve to SMM/.test(b)) && s.buttons.some(b => /^(Ask for a|Request) change/.test(b)) && !/With the team|in another window/.test(text), what + ': the video waits for an answer (' + s.buttons.join(', ') + ')');
      await press(page, /^Approve to SMM/);
      const card = () => t.state.cards.find(c => c.id === 'rs1');
      for (let i = 0; i < 60 && card().video_status !== 'For SMM Approval'; i++) await sleep(100);
      ok(card().video_status === 'For SMM Approval' && !T.calls.length, what + ': Approve sends the card to the SMM and answers no version (' + card().video_status + ', ' + T.calls.length + ')');
      await done(t, what);
    }
    /* ---- 20: one change for all versions ---- */
    const pick = (page, k) => press(page, '[data-trv-for="' + k + '"]');
    const forRow = page => inStage(page, r => { const c = r.querySelector('#compose'), b = [...r.querySelectorAll('[data-trv-for]')]; return { opts: b.map(x => x.textContent.trim() + (x.getAttribute('aria-pressed') === 'true' ? ' (on)' : '')).join(', '), says: c ? (c.querySelector('.why') || {}).textContent || '' : '', text: (r.querySelector('#ta') || {}).value || '' }; });
    const openBox = async (t, words, sel) => { await press(t.page, sel || '[data-trk-chg], [data-chg="video"], [data-chg]'); await sleep(350); await press(t.page, '#ta'); await t.page.keyboard.type(words); };
    const settled = (t, n) => until(t.page, x => x.kept === 0 && t.T.of('answer').length >= n, 20000);
    const approved = l => version(l, DONE(), DONE(), DONE());
    for (const width of [1440, 390]) {
      const gone = Object.assign(waiting('E'), { status: 'dropped' });
      const t = await kasper([waiting('A'), waiting('B'), version('C', V.emptyPart(), V.emptyPart(), V.emptyPart()), approved('D'), gone], { width }), { page, T } = t, at_ = width + ': ';
      T.delay = 400;
      await openBox(t, 'Cut the first three seconds');
      let f = await forRow(page);
      ok(f.opts === 'Version A (on), All versions, Whole card' && !/Goes to/.test(f.says), at_ + 'the box is for the version on screen until he says otherwise (' + JSON.stringify(f) + ')');
      await pick(page, 'all'); await sleep(250);
      f = await forRow(page);
      ok(f.opts === 'Version A, All versions (on), Whole card' && f.says === 'Goes to Versions A, B and C. Version D stays approved' && f.text === 'Cut the first three seconds', at_ + 'All versions says who gets it and who does not, and keeps his words (' + JSON.stringify(f) + ')');
      if (width === 1440) {
        await sleep(300); await t.go(); await until(page, s => !!s.on, 20000); await sleep(900);
        f = await forRow(page);
        ok(/All versions \(on\)/.test(f.opts) && f.text === 'Cut the first three seconds', 'after a refresh the words are back, still for all versions (' + JSON.stringify(f) + ')');
      }
      await press(page, '#sendBtn', { clickCount: 2, delay: 20 });
      const s = await until(page, x => /Versions A, B and C: Cut the first/.test(x.chat), 1500);
      ok(!s.late, at_ + 'it shows at once, as one message (' + s.chat.slice(-160) + ')');
      await settled(t, 3); await sleep(300);
      ok(T.of('answer').map(b => b.letter + b.part[0] + b.kind[0]).join() === 'Avc,Bvc,Cvc' && new Set(T.of('answer').map(b => b.request_id)).size === 3, at_ + 'a double click asks it once on each version (' + T.of('answer').map(b => b.letter + ' ' + b.kind).join() + ')');
      ok(['A', 'B', 'C'].every(l => T.words(l).startsWith('Tweaks Needed')) && T.words('D') === 'Approved, Approved, Approved' && T.words('E') === 'dropped', at_ + 'the approved and the dropped version are left alone (' + 'ABCDE'.split('').map(T.words).join(' | ') + ')');
      ok(notes(t).sort().join('|') === ['A', 'B', 'C'].map(l => 'Version ' + l + ': Cut the first three seconds').join('|'), at_ + 'his words are on the card once under each version (' + notes(t).join('|') + ')');
      const chat = (await look(page)).chat;
      ok((chat.match(/Cut the first three seconds/g) || []).length === 1, at_ + 'and still one message once saved (' + chat.slice(-200) + ')');
      await done(t, at_ + 'all versions');
    }
    {
      // Just one version still works, and the next box starts from one version again.
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], { width: 1440 }), { page, T } = t;
      await openBox(t, 'Only here'); await pick(page, 'all'); await sleep(150); await pick(page, 'one'); await sleep(150);
      await press(page, '#sendBtn'); await settled(t, 1); await sleep(400);
      ok(T.of('answer').map(b => b.letter).join() === 'A' && notes(t).join() === 'Version A: Only here' && !/Tweaks/.test(T.words('B') + T.words('C')), 'back to one version: only that one is asked (' + T.of('answer').map(b => b.letter).join() + ')');
      await press(page, '[data-trk-go="B"], [data-trv-go="B"]'); await until(page, s => s.on === 'B', 3000);
      await openBox(t, 'x');
      ok(/^Version B \(on\), All versions, Whole card$/.test((await forRow(page)).opts), 'a new box starts on its own version (' + (await forRow(page)).opts + ')');
      await done(t, 'one version');
    }
    {
      // B follows Version A's thumbnail, C has its own: the shared one is asked once, on A.
      const b = Object.assign(waiting('B'), { thumbnail_url: null, parts: { video: KASPER(), thumbnail: V.emptyPart(), caption: KASPER() } });
      const t = await kasper([waiting('A'), b, waiting('C')], { width: 1440 }), { page, T } = t;
      await openBox(t, 'Bigger title', '[data-chg="graphic"], [data-chg="thumbnail"]');
      let f = await forRow(page);
      ok(f.opts === 'Versions A and B (on), All versions, Whole card', 'the box on a shared thumbnail names both versions (' + JSON.stringify(f) + ')');
      await pick(page, 'all'); await sleep(200); f = await forRow(page);
      ok(f.says === 'Goes to Versions A, B and C', 'and all versions names every one that shows it (' + f.says + ')');
      await press(page, '#sendBtn'); await settled(t, 2); await sleep(300);
      ok(T.of('answer').map(x => x.letter + ' ' + x.part).join() === 'A thumbnail,C thumbnail' && notes(t).sort().join('|') === 'Version A, thumbnail: Bigger title|Version C, thumbnail: Bigger title', 'a shared thumbnail is asked once, where it belongs (' + T.of('answer').map(x => x.letter + ' ' + x.part).join() + ' / ' + notes(t).join('|') + ')');
      await done(t, 'shared thumbnail, all versions');
    }
    {
      // The thumbnail follows Version A: there is no second one to change, only the rest of the card.
      const b = Object.assign(waiting('B'), { thumbnail_url: null, parts: { video: KASPER(), thumbnail: V.emptyPart(), caption: KASPER() } });
      const t = await kasper([waiting('A'), b], { width: 1440 });
      await openBox(t, 'x', '[data-chg="graphic"], [data-chg="thumbnail"]');
      ok((await forRow(t.page)).opts === 'Versions A and B (on), Whole card', 'one thumbnail for every version: only the whole card is a choice (' + (await forRow(t.page)).opts + ')');
      await done(t, 'one thumbnail');
    }
    {
      // B is dropped by somebody else as it goes out: A and C have it, and he is told about B alone.
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], { width: 1440 }), { page, T } = t;
      await openBox(t, 'Louder music'); await pick(page, 'all'); await sleep(150);
      T.moved = () => { T.rows.find(v => v.letter === 'B').status = 'dropped'; };
      await press(page, '#sendBtn');
      const s = await until(page, x => /was not marked/.test(x.toast), 8000);
      ok(/Version B was not marked as changed/.test(s.toast) && !/Version(s)? [AC]/.test(s.toast), 'one version that did not take it is named, once (' + s.toast + ')');
      await until(page, x => x.kept === 0, 12000);
      ok(T.words('A').startsWith('Tweaks') && T.words('C').startsWith('Tweaks') && T.words('B') === 'dropped', 'the others have it (' + 'ABC'.split('').map(T.words).join(' | ') + ')');
      await done(t, 'one version moved');
    }
    {
      // Two versions are refused for good (the server's own no): the third still goes, and he is told once, by name.
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], { width: 1440 }), { page, T } = t;
      await t.ctx.route('**/functions/v1/trial-reels', async route => {
        const b = JSON.parse(route.request().postData() || '{}');
        if (b.action === 'answer' && ['A', 'B'].includes(b.letter)) return route.fulfill({ status: 400, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'note_too_long' }) });
        return route.fallback();
      });
      await openBox(t, 'Softer colours'); await pick(page, 'all'); await sleep(150); await press(page, '#sendBtn');
      const s = await until(page, x => /marked as changed/.test(x.toast), 8000);
      ok(/Versions A and B were not marked as changed/.test(s.toast) && !/ \/ .*marked/.test(s.toast), 'two refused versions are named in one message (' + s.toast + ')');
      await until(page, x => x.kept === 0, 12000);
      ok(T.words('C').startsWith('Tweaks') && !/Tweaks/.test(T.words('A') + T.words('B')), 'and the third has it (' + 'ABC'.split('').map(T.words).join(' | ') + ')');
      await done(t, 'two versions refused');
    }
    {
      // The page is reloaded after the first version's answer, with the second one's lost on the line.
      const t = await kasper([waiting('A'), waiting('B'), waiting('C')], { width: 1440 }), { page, T } = t;
      await openBox(t, 'Tighter ending'); await pick(page, 'all'); await sleep(150);
      T.delay = 700; await press(page, '#sendBtn');
      for (let i = 0; i < 60 && T.of('answer').length < 2; i++) await sleep(50);
      await t.go(); await until(page, s => !!s.on, 20000);
      T.delay = 0;
      await until(page, x => x.kept === 0 && ['A', 'B', 'C'].every(l => T.words(l).startsWith('Tweaks')), 45000); await sleep(500);
      const revs = T.rows.map(v => v.parts.video.rev);
      ok(['A', 'B', 'C'].every(l => T.words(l).startsWith('Tweaks')) && new Set(revs).size === 1, 'a reload half way: every version is asked, each once (' + revs.join() + ')');
      ok(notes(t).sort().join('|') === ['A', 'B', 'C'].map(l => 'Version ' + l + ': Tighter ending').join('|'), 'and his words are there once each (' + notes(t).join('|') + ')');
      await done(t, 'all versions, reloaded');
    }
    /* ---- 21: one change for the whole card ---- */
    const WORDS = 'Same notes for all of them, in this video message';
    const cardNotes = t => ['video', 'graphic', 'caption'].map(p => JSON.parse(t.state.cards.find(c => c.id === 'rs1')[p + '_tweaks'] || '[]').filter(n => /^Whole card:/.test(n.body || '')).length).join();
    for (const width of [1440, 390]) {
      // B follows Version A's thumbnail, D is dropped, and a video already has a change that nobody wrote words for.
      const a = Object.assign(waiting('A'), { parts: { video: Object.assign(KASPER(), { change: { at: T0, by: 'smm', note: null }, rev: 1 }), thumbnail: KASPER(), caption: KASPER() } });
      const b = Object.assign(waiting('B'), { thumbnail_url: null, parts: { video: KASPER(), thumbnail: V.emptyPart(), caption: KASPER() } });
      const t = await kasper([a, b, waiting('C'), Object.assign(waiting('D'), { status: 'dropped' })], { width }), { page, T } = t, at_ = width + ', whole card: ';
      await press(page, '[data-trk-go="B"], [data-trv-go="B"]'); await until(page, s => s.on === 'B', 3000);
      await openBox(t, WORDS); await pick(page, 'card'); await sleep(250);
      let f = await forRow(page);
      const parts = () => inStage(page, r => r.querySelectorAll('#compose [data-trv-part]').length);
      ok(f.opts === 'Version B, All versions, Whole card (on)' && f.says === 'Every video, thumbnail and caption goes back to the team' && f.text === WORDS && await parts() === 0, at_ + 'the box says what goes back, and asks for no part (' + JSON.stringify(f) + ')');
      if (width === 1440) {
        await sleep(300); await t.go(); await until(page, s => !!s.on, 20000); await sleep(900);
        f = await forRow(page);
        ok(/Whole card \(on\)/.test(f.opts) && f.text === WORDS, 'after a refresh the words are back, still for the whole card (' + JSON.stringify(f) + ')');
      }
      await press(page, '#sendBtn', { clickCount: 2, delay: 20 });
      await settled(t, 8); await sleep(400);
      ok(T.of('answer').map(x => x.letter + x.part[0]).sort().join() === 'Ac,At,Av,Bc,Bv,Cc,Ct,Cv' && T.of('answer').every(x => x.kind === 'change' && x.note === WORDS), at_ + 'every part is asked once, a shared thumbnail where it belongs (' + T.of('answer').map(x => x.letter + x.part[0]).join() + ')');
      ok(T.shape().versions.every(v => v.status === 'dropped' || !v.waits.kasper), at_ + 'nothing on the card waits on him any more');
      ok(T.words('D') === 'dropped', at_ + 'a dropped version is left alone');
      ok(cardNotes(t) === '1,1,0', at_ + 'his words are once on the video and once on the thumbnail (' + cardNotes(t) + ')');
      const s = await until(page, x => x.open !== 'rs1', 3000);
      const listed = await inStage(page, r => r.querySelectorAll('[data-id="rs1"]').length);
      console.log('  note  after sending: open ' + s.open + ', rows of this card ' + listed);
      if (width === 1440 && s.open === 'rs1') ok((s.chat.match(/Same notes for all/g) || []).length === 1, at_ + 'one message on his page (' + s.chat.slice(-160) + ')');
      await done(t, at_ + 'sent');
    }
    {
      // What he approved stays approved, and the box says so.
      const t = await kasper([version('A', KASPER(), DONE(), KASPER()), waiting('B'), waiting('C')], { width: 1440 }), { page, T } = t;
      await openBox(t, WORDS); await pick(page, 'card'); await sleep(200);
      ok((await forRow(page)).says === 'Everything you have not approved goes back to the team', 'with one part approved the box says so (' + (await forRow(page)).says + ')');
      await press(page, '#sendBtn'); await settled(t, 8); await sleep(300);
      ok(T.words('A') === 'Tweaks Needed, Approved, Tweaks Needed' && !T.of('answer').some(x => x.letter === 'A' && x.part === 'thumbnail'), 'and that part is left alone (' + T.words('A') + ')');
      await done(t, 'whole card, one part approved');
    }
    {
      // B shows Version A's thumbnail and caption, and A's video is approved: no other version for any part, still a whole card.
      const b = Object.assign(waiting('B'), { thumbnail_url: null, caption: null, cta: null, parts: { video: KASPER(), thumbnail: V.emptyPart(), caption: V.emptyPart() } });
      const t = await kasper([version('A', DONE(), KASPER(), KASPER()), b], { width: 1440 }), { page, T } = t;
      await press(page, '[data-trk-go="B"], [data-trv-go="B"]'); await until(page, s => s.on === 'B', 3000);
      await openBox(t, WORDS); let f = await forRow(page);
      ok(f.opts === 'Version B (on), Whole card', 'shared parts and one approved video: the whole card is still a choice (' + JSON.stringify(f) + ')');
      await pick(page, 'card'); await sleep(200); await press(page, '#sendBtn'); await settled(t, 3); await sleep(300);
      ok(T.of('answer').map(x => x.letter + x.part[0]).sort().join() === 'Ac,At,Bv' && T.words('A').startsWith('Approved'), 'and sends back what is left (' + T.of('answer').map(x => x.letter + x.part[0]).join() + ')');
      await done(t, 'whole card, shared parts');
    }
    {
      // A part that had a change with its own words shows the newer words of the whole card, on every part.
      const t = await kasper([waiting('A'), waiting('B')], { width: 390 }), { page } = t; // the phone page quotes the words beside each part
      const banner = () => inStage(page, r => [...r.querySelectorAll('.dq')].filter(x => x.getBoundingClientRect().width > 0).map(x => x.textContent.trim()).join('|'));
      await openBox(t, 'Old words'); await press(page, '#sendBtn'); await settled(t, 1); await sleep(400);
      await press(page, '[data-trk-go="B"], [data-trv-go="B"]'); await until(page, s => s.on === 'B', 3000);
      await openBox(t, WORDS); await pick(page, 'card'); await sleep(200); await press(page, '#sendBtn'); await settled(t, 7); await sleep(500);
      for (const l of ['A', 'B']) {
        if (!(await look(page)).on) await press(page, '[data-id="rs1"]').catch(() => {});
        await press(page, '[data-trk-go="' + l + '"], [data-trv-go="' + l + '"]').catch(() => {}); await sleep(400);
        const q = await banner();
        ok(q.includes(WORDS) && !q.includes('Old words'), 'Version ' + l + ' shows the words for the whole card, not older ones (' + q + ')');
      }
      await done(t, 'whole card, newer words');
    }
    {
      // The page is reloaded while the answers are still going out.
      const t = await kasper([waiting('A'), waiting('B')], { width: 1440 }), { page, T } = t;
      await openBox(t, WORDS); await pick(page, 'card'); await sleep(150);
      T.delay = 500; await press(page, '#sendBtn');
      for (let i = 0; i < 60 && T.of('answer').length < 2; i++) await sleep(50);
      await t.go(); T.delay = 0;
      for (let i = 0; i < 400 && !['A', 'B'].every(l => T.words(l) === 'Tweaks Needed, Tweaks Needed, Tweaks Needed'); i++) await sleep(100);
      await until(page, x => x.kept === 0, 12000); await sleep(400);
      const revs = T.rows.flatMap(v => PARTS.map(p => v.parts[p].rev));
      ok(['A', 'B'].every(l => T.words(l) === 'Tweaks Needed, Tweaks Needed, Tweaks Needed') && new Set(revs).size === 1 && cardNotes(t) === '1,1,0', 'a reload half way: every part is asked, each once, with his words once (' + revs.join() + ' / ' + cardNotes(t) + ')');
      await done(t, 'whole card, reloaded');
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' of ' + (failures.length + passed) + ' checks failed'); process.exit(1); }
  console.log('\ntrial-kasper-answers-browser: ' + passed + ' checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
