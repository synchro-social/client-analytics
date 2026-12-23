'use strict';
/*
 * The Trial block of a SyncLinear issue, as an editor uses it (21 Dec 2026), IN A REAL BROWSER, fully offline
 * (docs/syncview-design/tests/lost-work-lib.js; fictional data). trial-reels is a small copy that keeps its rows and
 * changes them with the function's own rules (v2.mjs), so a press, a lost answer and a second person behave as live:
 *   1. a change shows at the click and is sent once, whatever the connection does (double click, a request that never
 *      left, an answer that never came back, was cut off or said the function failed), always under the same request id;
 *      leaving the page before it is confirmed asks first;
 *   2. a refusal takes it off again and says why; the same press by somebody else is not a refusal; with the keyboard, a
 *      press that takes the button away goes on from the row's Edit;
 *   3. a link that was typed is never lost: another row's Edit, a refresh, a refusal; Escape closes that box only; one
 *      that was saved while the page was gone does not come back over a newer link;
 *   4. the sub-issue's own status: handing it over moves the versions still In Progress at the click, a refused move puts
 *      them back, a lost read still applies it, the menu says what it moves, and a version added later has its own
 *      "Ready for review";
 *   5. the trial bot's fix is not asked of the editor; a trial switched on elsewhere shows in the block and in the Status
 *      words at once; a Posted card's approved versions read Posted; nothing is cut off on a phone.
 */
const crypto = require('crypto');
const path = require('path');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const CORS = { 'access-control-allow-origin': '*' };
const LINK = (l) => 'https://f.io/fixture-saves-' + l.toLowerCase();
const T0 = '2026-12-10T10:00:00.000Z';

(async () => {
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const S = await createEnv();
  const card = S.card('p_t1'), vid = S.deliv.find((d) => d.id === 'del_vid_1'), gra = S.deliv.find((d) => d.id === 'del_gra_1');
  vid.file_url = LINK('A'); card.asset_url = LINK('A');

  // ---- The copy of trial-reels.
  const T = { on: true, rows: [], bot: '', calls: [], seen: {}, delay: 0, fail: [], lose: false };
  const part = (word, rev = 1) => Object.assign(V.emptyPart(), { rev },
    word === 'In Progress' ? { held: true } : word === 'Tweaks Needed' ? { change: { by: 'smm', note: 'Shorter', at: T0, needs_client: true } }
      : word === 'Kasper Approval' ? { smm_ok_at: T0 } : word === 'Approved' ? { smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 } : {});
  // One version: its video's word, its thumbnail's (with a picture of its own), and the rest approved.
  const row = (letter, video, thumb) => ({ id: 'v' + letter, letter, post_id: 'p_t1', status: 'waiting', frame_url: LINK(letter), revision: 0, updated_at: T0, caption: null, cta: null, client_pass_at: null,
    thumbnail_url: thumb ? 'https://e.example/' + letter + '.jpg' : null, parts: { video: part(video), thumbnail: part(thumb || 'Approved'), caption: part('Approved') } });
  const start = (words, column = 'in_progress') => {
    T.rows = Object.entries(words).map(([l, w]) => row(l, ...[].concat(w)));
    Object.assign(T, { on: true, bot: '', calls: [], seen: {}, delay: 0, fail: [], lose: false });
    Object.assign(vid, { status: column, file_url: LINK('A') }); gra.status = 'in_progress'; S.behave = {};
    S.setCardField('p_t1', { asset_url: LINK('A'), video_status: S.SLUG_STATUS[column] });
  };
  const at = (l) => T.rows.find((v) => v.letter === l);
  const word = (l, p = 'video') => V.ownPartWord(at(l), p);
  const shape = () => {
    if (!T.on) return { enabled: false };
    const cardF = { thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null }, mainLink = String(vid.file_url || '');
    const s = V.readShapeV2(L.readShape(T.rows, { client: false, mainLink, cardStatus: null, card: cardF, winnerLetter: null }), T.rows, { client: false, cardLetter: 'A', card: cardF, mainLink });
    s.versions.forEach((v) => { v.made_by = { bot: v.letter === T.bot, name: 'Fixture' }; });
    return Object.assign({ enabled: true, winner_letter: null, swap: null, video_deliverable_id: 'del_vid_1', graphic_deliverable_id: 'del_gra_1' }, s);
  };
  const tell = (page) => page.evaluate((h) => window.__rtChannels.filter((c) => c.name === 'trial-reels').forEach((c) => c._cbs.forEach((x) => x.cb({ payload: { h } }))),
    crypto.createHash('sha256').update('p_t1').digest('hex').slice(0, 12));
  function write(b) {
    if (b.request_id && T.seen[b.request_id]) return [200, Object.assign({ ok: true, already: true }, shape())];
    const v = at(b.letter), p = b.action === 'version_new_cut' ? b.part : b.action === 'version_fields_set' ? 'thumbnail' : 'video';
    if (b.expected_revision && b.expected_revision.rev !== V.partRecord(v, p).rev) return [409, { ok: false, error: 'conflict' }];
    const r = b.action === 'version_new_cut' ? V.newCutPatchV2(T.rows, b.letter, p, { cardLetter: 'A' })
      : b.action === 'version_link_set' ? V.linkPatchV2(T.rows, b.letter, b.link, { cardLetter: 'A' })
        : V.fieldsPatchV2(T.rows, { letter: b.letter, thumbnail_url: b.thumbnail_url, cardLetter: 'A', card: {}, mainLink: vid.file_url });
    if (r.error) return [400, { ok: false, error: r.error }];
    Object.assign(v, r.patch || {}, { updated_at: new Date().toISOString() });
    if (b.request_id) T.seen[b.request_id] = true;
    return [200, Object.assign({ ok: true, changed: [b.letter] }, shape())];
  }
  // A person's move of the sub-issue, applied to the versions when a page asks for the settled card (map, rule 15).
  function settle() {
    if (vid.status !== 'smm_approval') return;
    T.rows.forEach((v) => { if (word(v.letter) === 'In Progress' && v.frame_url) v.parts = Object.assign({}, v.parts, { video: part('For SMM Approval', 9) }); });
  }
  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const raw = new URL(route.request().url()).searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.slice(4, -1).split(',') : [raw.replace(/^eq\./, '')];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients').map((k) => ({ key: k,
      value: k === 'trial_reels_switch_staff' ? { all: true } : ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] }
        : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }))) });
  });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}'), read = ['list', 'list_many', 'read'].includes(b.action);
    const reply = ([status, json]) => route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(json) }).catch(() => {});
    if (!read || b.settle) T.calls.push(b);
    if (b.action === 'list') return reply([200, { ok: true, cards: T.on ? { p_t1: shape() } : {} }]);
    if (b.action === 'list_many') return reply([200, { ok: true, clients: { fixtureclient: { ok: true, cards: T.on ? { p_t1: shape() } : {} } } }]);
    if (b.action === 'read') {
      if (b.settle && T.lose) { T.lose = false; return route.abort('failed').catch(() => {}); }
      if (b.settle) settle();
      if (T.bare) return reply([200, { ok: true }]);
      return reply([200, Object.assign({ ok: true }, shape(), b.probe && T.on ? { link_states: Object.fromEntries(T.rows.map((v) => [v.letter, { state: 'available', http_status: 200 }])) } : {})]);
    }
    // 'dropped': the request never reaches the function. The others: it does its work, and the answer never comes back
    // ('lost'), is cut off on the way ('cut'), or says that something failed after the save ('failed').
    const how = T.fail.shift();
    if (how === 'dropped') return route.abort('failed').catch(() => {});
    const answer = write(b);
    if (T.delay) await sleep(T.delay);
    if (how === 'cut') return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '{"ok":tr' }).catch(() => {});
    return how === 'lost' ? route.abort('failed').catch(() => {}) : reply(how === 'failed' ? [500, { ok: false, error: 'write_failed' }] : answer);
  });
  await S.ctx.route('**/functions/v1/production-write{,?*}', async (route) => {
    const r = route.request();
    let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
    if (r.method() !== 'POST' || b.action !== 'asset_access_read') return route.fallback();
    const file = b.id === 'del_vid_1' ? vid.file_url : b.id === 'del_gra_1' ? 'https://e.example/a.jpg' : null;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: b.id === 'del_gra_1' ? 'graphics' : 'video', assets: [
      { slot: 'filming_plan', state: 'missing', url: null }, { slot: 'raw_footage', state: 'missing', url: null }, { slot: 'delivery_folder', state: 'missing', url: null },
      { slot: 'deliverable_file', state: file ? 'available' : 'missing', url: file, http_status: file ? 200 : undefined }] }) });
  });

  // ---- What the page shows.
  const errs = [];
  const open = async (id = 'del_vid_1', view) => {
    const page = await S.newPage();
    page.on('pageerror', (e) => errs.push(String((e && e.message) || e)));
    if (view) await page.setViewportSize(view);
    await S.openProduction(page);
    await page.evaluate((x) => _prodOpenDeliverable(x), id);
    if (T.on) await page.waitForSelector('[data-trl-block]', { timeout: 15000 });
    await sleep(500);
    return page;
  };
  // One row: its status word, its buttons, its link, its open box.
  const see = (page, slot) => page.evaluate((x) => {
    const n = document.querySelector('[data-trl-block] [data-trl-slot="' + x + '"]'), box = document.querySelector('[data-trl-editor="' + x + '"]');
    return !n ? {} : { word: (n.querySelector('.trl-prod-pw') || { textContent: '' }).textContent.trim(), act: (n.querySelector('.trl-prod-fix') || { textContent: '' }).textContent.trim(),
      href: (n.querySelector('.prod-asset-value a') || {}).href || '', typed: box ? box.querySelector('input').value : null, error: box ? (box.querySelector('.prod-assets-error') || { textContent: '' }).textContent : '' };
  }, slot);
  const words = (page) => page.evaluate(() => [...document.querySelectorAll('[data-trl-block] .trl-prod-row')].map((n) => n.dataset.trlSlot.slice(-1) + ' ' + n.querySelector('.trl-prod-pw').textContent.trim()).join(', '));
  const side = (page) => page.evaluate(() => (document.querySelector('[data-trl-props]') || { innerText: '' }).innerText.replace(/\s*\n\s*/g, ', '));
  const said = (page) => page.evaluate(() => (window.__seen || []).filter((x) => x.kind === 'prodToast').map((x) => x.a).slice(-1)[0] || '');
  const until = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(40); } };
  const press = (page, slot, key) => { const b = page.locator('[data-trl-block] [data-trl-slot="' + slot + '"] [data-trl-fix]'); return key ? b.press(key) : b.click(); };
  const keys = (page) => page.evaluate(() => { const a = document.activeElement; return (a.dataset || {}).trlEdit || a.tagName; });   // the row whose Edit has the keyboard
  const edit = async (page, l, text) => {
    await page.locator('[data-trl-edit="' + l + '"]').click();
    if (text != null) await page.locator('[data-trl-editor="' + l + '"] input').fill(text);
  };
  const pick = async (page, name) => {
    await page.locator('[data-prod-prop="status"]').click();
    await page.locator('#prodLayer [data-prod-pick]', { hasText: name }).first().click();
  };
  const cuts = () => T.calls.filter((c) => c.action === 'version_new_cut');
  // What the page asks of the browser for each action: a write has to outlive a closed tab. Whether it then does cannot
  // be seen here, where requests are answered inside the browser (OPEN_REPAIRS 853 has the measurement).
  await S.ctx.addInitScript(() => { const was = window.fetch; window.__kept = {}; window.fetch = (u, o) => { if (/\/trial-reels/.test(String(u))) window.__kept[JSON.parse(o.body).action] = !!o.keepalive; return was(u, o); }; });
  // Does the page ask first when its tab is closed? Asked with the browser's own event, not page.close(): Playwright stops
  // answering a page's requests from the moment that is called, also when the page stays (1.56).
  const leave = (page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

  // ---- 1. One press.
  start({ A: 'Kasper Approval', B: 'Tweaks Needed', C: 'For SMM Approval' }, 'tweak');
  let page = await open(), s, r;
  T.delay = 900;
  await page.locator('[data-trl-slot="B"] [data-trl-fix]').dblclick();
  s = await see(page, 'B');
  ok(s.word === 'For SMM Approval' && !s.act && !(await said(page)), `a press shows at the click, before the answer (${s.word}, button "${s.act}")`);
  r = [await leave(page), await page.evaluate(() => svTrialProdBusy()), !!(await said(page))];
  ok(r[0] && r[1] && !r[2], `closing the tab before the answer asks first, and it does not reload itself (${r[0]}, ${r[1]})`);
  await until(async () => /new cut is ready/.test(await said(page)));
  r = await page.evaluate(() => window.__kept);
  ok(r.version_new_cut === true && r.read === false && r.list_many === false, `a write is sent to outlive the page, a read is not (${JSON.stringify(r)})`);
  ok(cuts().length === 1 && cuts()[0].letter === 'B' && cuts()[0].part === 'video' && /^[A-Za-z0-9_-]{8,64}$/.test(cuts()[0].request_id || ''), `a double click sends it once, with a request id (${cuts().length}: ${(cuts()[0] || {}).request_id})`);
  ok(word('B') === 'For SMM Approval' && await said(page) === 'Version B\'s new cut is ready: it goes back to the SMM.', `it is saved and said (${await said(page)})`);

  for (const how of ['dropped', 'lost', 'cut', 'failed']) {
    start({ A: 'Kasper Approval', B: 'Tweaks Needed' }, 'tweak');
    await tell(page); await until(async () => (await see(page, 'B')).act);
    T.fail = [how];
    await press(page, 'B');
    if (how === 'dropped') {
      s = await until(async () => { const x = await see(page, 'B'); return x.act && x; });
      ok(s && s.word === 'For SMM Approval' && s.act === 'Not saved yet, trying again', `a request that never left: the row says so and keeps the change (${s && s.act})`);
    }
    await until(async () => word('B') === 'For SMM Approval' && !(await see(page, 'B')).act);
    await sleep(500);
    s = await see(page, 'B');
    ok(word('B') === 'For SMM Approval' && s.word === 'For SMM Approval' && !s.act && new Set(cuts().map((c) => c.request_id)).size === 1 && at('B').revision === 1 && !/changed|not/i.test(await said(page)),
      `${how}: it is saved once, under one id, and no error is said (${cuts().length} sent, revision ${at('B').revision}, "${await said(page)}")`);
  }

  // ---- 2. Refusals, and two people.
  start({ A: 'Kasper Approval', B: 'Tweaks Needed', C: 'Tweaks Needed' }, 'tweak');
  await tell(page); await until(async () => (await see(page, 'C')).act);
  at('B').status = 'dropped';
  T.delay = 300;
  await press(page, 'B', 'Enter');
  r = [(await see(page, 'B')).act, await keys(page)];
  ok(!r[0] && r[1] === 'B', `Enter on New cut ready: the button goes, and the keyboard goes on from the row's Edit (${r[1]})`);
  await until(async () => (await see(page, 'B')).word === 'Dropped');
  T.delay = 0;
  s = await see(page, 'B');
  ok(s.word === 'Dropped' && !s.act, `refused: the row shows what is true now (${s.word})`);
  Object.assign(at('C'), { parts: Object.assign({}, at('C').parts, { video: part('Kasper Approval', 4) }) });
  await press(page, 'C');
  await until(async () => /already sent/.test(await said(page)));
  s = await see(page, 'C');
  ok(await said(page) === 'Version C was already sent to the SMM.' && s.word === 'Kasper Approval', `somebody else was first: said as done, with the version's own status (${await said(page)}; ${s.word})`);

  // ---- 3. Links.
  start({ A: 'Kasper Approval', B: 'Tweaks Needed', C: 'For SMM Approval' }, 'tweak');
  await tell(page); await until(async () => (await see(page, 'B')).act);
  T.delay = 900;
  await edit(page, 'B', LINK('b2'));
  await page.keyboard.press('Enter');
  s = await see(page, 'B'); r = await keys(page);
  ok(s.href === LINK('b2') && s.typed === null && s.word === 'For SMM Approval' && !s.act && r === 'B', `a link saved with Enter shows at once, its box closes, and the keyboard is on the row's Edit (${s.href.slice(-10)}, ${s.word}, ${r})`);
  await until(() => at('B').frame_url === LINK('b2') && T.calls.length); await sleep(1100);
  r = T.calls.filter((c) => c.action === 'version_link_set');
  ok(r.length === 1 && r[0].link === LINK('b2') && r[0].expected_revision && r[0].expected_revision.part === 'video' && r[0].expected_revision.rev === 1, `sent once, with the link's own number (${JSON.stringify(r.map((c) => c.expected_revision))})`);

  T.delay = 0;
  await edit(page, 'B', LINK('mine'));
  await edit(page, 'C');
  s = await see(page, 'B');
  ok(s.typed === LINK('mine') && (await see(page, 'C')).typed === LINK('C'), `another row's Edit keeps what was typed (${s.typed && s.typed.slice(-6)})`);
  await page.keyboard.press('Escape');
  r = await page.evaluate(() => ({ open: !!document.querySelector('[data-trl-block]'), focus: (document.activeElement && document.activeElement.dataset.trlEdit) || '' }));
  ok(r.open && r.focus === 'C' && (await see(page, 'C')).typed === null && (await see(page, 'B')).typed === LINK('mine'), `Escape closes that box only and goes back to its Edit (${JSON.stringify(r)})`);
  await S.openProduction(page);   // the page again from the start, in the same tab
  await page.evaluate(() => _prodOpenDeliverable('del_vid_1'));
  await page.waitForSelector('[data-trl-editor="B"]', { timeout: 15000 }).catch(() => {});
  s = await see(page, 'B');
  ok(s.typed === LINK('mine'), `a refresh keeps what was typed (${s && s.typed})`);
  // Somebody else saves another link meanwhile.
  Object.assign(at('B'), { frame_url: LINK('theirs'), parts: Object.assign({}, at('B').parts, { video: part('For SMM Approval', 7) }) });
  await page.locator('[data-trl-editor="B"] [type="submit"]').click();
  s = await until(async () => { const x = await see(page, 'B'); return x.error && x.href === LINK('theirs') && x; });
  ok(s && s.typed === LINK('mine') && /changed while you were typing/.test(s.error) && at('B').frame_url === LINK('theirs'), `two people on one link: theirs stays, mine is still in the box, and it says so (${s && s.error})`);
  await page.locator('[data-trl-editor="B"] [type="submit"]').click();
  await until(async () => at('B').frame_url === LINK('mine') && (await see(page, 'B')).typed === null);
  s = await see(page, 'B');
  ok(at('B').frame_url === LINK('mine') && s.typed === null && s.href === LINK('mine'), `Save again is meant (${s.href.slice(-6)})`);
  T.calls = [];
  await edit(page, 'B', LINK('C'));
  await page.keyboard.press('Enter');
  s = await see(page, 'B');
  ok(/Another version already has this link/.test(s.error) && !T.calls.length, `another version's link is refused before anything is sent (${s.error})`);
  // A save that landed while the page was being refreshed: the typed link comes back, and goes once the card has it. When
  // somebody else then saves another one, it stays away, also after one more refresh.
  await page.locator('[data-trl-editor="B"] input').fill(LINK('kept'));
  const again = async (wait) => { await S.openProduction(page); await page.evaluate(() => _prodOpenDeliverable('del_vid_1')); await page.waitForSelector(wait, { timeout: 15000 }).catch(() => {}); };
  const saves = async (link, rev) => { Object.assign(at('B'), { frame_url: link, parts: Object.assign({}, at('B').parts, { video: part('For SMM Approval', rev) }) }); await tell(page); await until(async () => (await see(page, 'B')).href === link); };
  await again('[data-trl-editor="B"]');
  r = [(await see(page, 'B')).typed];
  await saves(LINK('kept'), 11); r.push((await see(page, 'B')).typed);
  await saves(LINK('newer'), 12); r.push((await see(page, 'B')).typed);
  await again('[data-trl-block]'); await sleep(500); s = await see(page, 'B'); r.push(s.typed);
  ok(r[0] === LINK('kept') && r[1] === null && r[2] === null && r[3] === null && s.href === LINK('newer'), `a link saved while the page was gone does not come back over a newer one (${JSON.stringify(r)})`);
  ok(!(await leave(page)), 'with everything saved, the tab closes without a question');

  // ---- 4. The sub-issue's own status.
  start({ A: 'In Progress', B: 'In Progress', C: 'Kasper Approval', D: 'Approved' });
  page = await open();
  await page.locator('[data-prod-prop="status"]').click();
  r = await page.evaluate(() => document.querySelector('#prodLayer').innerText.replace(/\s+/g, ' '));
  ok(r.includes('Moves only the sub-issue. For SMM approval also sends Versions A and B.'), `the status menu says what it moves (${(/Moves.{0,90}/.exec(r) || [''])[0]})`);
  await page.keyboard.press('Escape');
  S.behave['gw:status'] = { delay: 800 };
  await pick(page, 'For SMM approval');
  r = await words(page);
  ok(r === 'A For SMM Approval, B For SMM Approval, C Kasper Approval, D Approved' && word('A') === 'In Progress', `handing over: the versions still In Progress move at the click (${r})`);
  await until(() => T.calls.some((c) => c.action === 'read' && c.settle)); await sleep(400);
  r = await words(page);
  ok(vid.status === 'smm_approval' && word('B') === 'For SMM Approval' && r === 'A For SMM Approval, B For SMM Approval, C Kasper Approval, D Approved', `and it is saved so (${r}; sub-issue ${vid.status})`);
  // A version added now cannot go with the column any more: it is at For SMM approval already.
  T.rows.push(row('E', 'In Progress'));
  await tell(page);
  s = await until(async () => { const x = await see(page, 'E'); return x.act && x; });
  ok(s && s.act === 'Ready for review', `a version added after the hand-over has its own way on (${s && s.act})`);
  await press(page, 'E');
  await until(async () => /Version E is ready/.test(await said(page)));
  ok(word('E') === 'For SMM Approval' && await said(page) === 'Version E is ready: it goes to the SMM.', `and it goes to the SMM (${await said(page)})`);
  await page.close();

  // Changes asked on two versions: the move cannot say which cut is done, so the page asks (22 Dec 2026; it sent nothing
  // and said nothing). The ticked ones go as their own row's button sends them; the sub-issue is not moved by itself.
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    start({ A: 'Tweaks Needed', B: 'Approved', C: 'Tweaks Needed', D: 'In Progress' }, 'tweak');
    at('A').parts.video.change.note = 'Please cut the first two seconds'; at('C').parts.video.change.note = 'The music is too loud at the end';
    page = await open('del_vid_1', { width: w, height: h });
    const box = () => page.evaluate(() => { const o = document.getElementById('confirmOverlay'), y = document.getElementById('confirmYes');
      return !o.classList.contains('active') ? null : { t: document.getElementById('confirmTitle').textContent, m: document.getElementById('confirmMsg').textContent, yes: y.textContent, off: y.disabled, no: y.previousElementSibling.textContent,
        rows: [...o.querySelectorAll('.confirm-box-pick')].map((l) => (l.querySelector('input').checked ? 'x ' : '- ') + l.querySelector('b').textContent + ': ' + l.querySelector('span').textContent) }; });
    if (w > 600) {
      await page.locator('[data-prod-prop="status"]').click();
      r = await page.evaluate(() => document.querySelector('#prodLayer').innerText.replace(/\s+/g, ' '));
      ok(r.includes('For SMM approval asks which new cuts are ready.'), `the status menu says that it will ask (${(/Moves.{0,90}/.exec(r) || [''])[0]})`);
      await page.keyboard.press('Escape');
    }
    const choose = () => page.evaluate(() => _prodRunPickerWrite('status', ['del_vid_1'], 'smm'));
    await choose(); s = await until(box);
    ok(s && s.t === 'Which new cuts are ready?' && s.m === 'Changes were asked on Versions A and C. The ones you tick go to the SMM to look at.' && s.yes === 'Send 3 to the SMM' && s.no === 'Not yet'
      && s.rows.join() === 'x Version A: Please cut the first two seconds,x Version C: The music is too loud at the end,x Version D: First cut', `${w}: it asks, with what was asked on each (${JSON.stringify(s)})`);
    if (process.env.TRIALS_SHOTS) await page.screenshot({ path: process.env.TRIALS_SHOTS + '/which-cuts-' + w + '.png' });
    await page.locator('#confirmOverlay button', { hasText: 'Not yet' }).click();
    ok(!(await box()) && !T.calls.length && vid.status === 'tweak' && word('A') === 'Tweaks Needed', `${w}: Not yet sends nothing`);
    await choose(); await until(box);
    for (const l of ['A', 'C', 'D']) await page.locator('.confirm-box-pick', { hasText: 'Version ' + l }).click();
    s = await box();
    ok(s.off && s.yes === 'Send to the SMM', `${w}: with nothing ticked there is nothing to send (${s.yes})`);
    await page.locator('.confirm-box-pick', { hasText: 'Version A' }).click(); await page.locator('.confirm-box-pick', { hasText: 'Version D' }).click();
    await page.locator('#confirmYes').click();
    r = await words(page);
    ok(r === 'A For SMM Approval, B Approved, C Tweaks Needed, D For SMM Approval', `${w}: the ticked ones move at the click (${r})`);
    await until(async () => /go to the SMM/.test(await said(page)));
    ok(cuts().map((c) => c.letter).join() === 'A,D' && word('A') === 'For SMM Approval' && word('C') === 'Tweaks Needed' && word('D') === 'For SMM Approval' && vid.status === 'tweak'
      && await said(page) === 'Versions A and D go to the SMM.', `${w}: only those are sent, and it says so (${cuts().map((c) => c.letter)}; ${await said(page)})`);
    await page.evaluate(() => showConfirm('Another question?', 'x', () => {})); s = await box();
    ok(!s.rows.length && !s.off, `${w}: the next question has no list left over`);
    await page.close();
  }

  // The read that applies the move is lost, and somebody else's change makes the page read again before its next try.
  start({ A: 'In Progress', B: 'In Progress' });
  page = await open();
  T.lose = true;
  await pick(page, 'For SMM approval');
  await until(() => !T.lose); await tell(page);
  await until(() => word('B') === 'For SMM Approval', 1500); await sleep(300);
  r = [word('A'), word('B'), await words(page)];
  ok(r.join() === 'For SMM Approval,For SMM Approval,A For SMM Approval, B For SMM Approval', `the read that applies the move is lost: the next one applies it (${r.join(' | ')})`);
  await page.close();

  start({ A: 'In Progress', B: 'In Progress' });
  page = await open();
  ok(!(await see(page, 'B')).act, 'before the hand-over no row asks for anything: the status menu says it');
  S.behave['gw:status'] = { mode: 'http', status: 400, body: { ok: false, error: 'invalid_status' }, commit: false, delay: 500 };
  await pick(page, 'For SMM approval');
  r = [await words(page)];
  await until(async () => /In Progress/.test(await words(page))); r.push(await words(page));
  ok(r[0] === 'A For SMM Approval, B For SMM Approval' && r[1] === 'A In Progress, B In Progress' && vid.status === 'in_progress', `a refused move puts the versions back (${r.join(' then ')})`);
  // No connection for longer than any answer may take, then a refresh: the move waits in the save line (235), and the
  // versions wait with it.
  S.behave['gw:status'] = { mode: 'reject' };
  await pick(page, 'For SMM approval');
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 30000; });
  await tell(page); await sleep(500); await page.evaluate(() => _prodRender());
  r = [await words(page)];
  await again('[data-trl-block]');
  await until(async () => /^A For SMM/.test(await words(page))); r.push(await words(page));
  ok(r[0] === 'A For SMM Approval, B For SMM Approval' && r[1] === r[0] && vid.status === 'in_progress' && word('B') === 'In Progress', `a move that waits for the connection stays on the versions, also after a refresh (${r.join(' then ')})`);
  delete S.behave['gw:status'];
  await until(() => word('B') === 'For SMM Approval', 9000); await sleep(400);
  r = [vid.status, word('A'), word('B'), await words(page)];
  ok(r.join() === 'smm_approval,For SMM Approval,For SMM Approval,A For SMM Approval, B For SMM Approval', `and it reaches the versions once it is saved (${r.join(' | ')})`);
  await page.close();
  start({ A: 'In Progress', B: 'In Progress' });
  page = await open();
  // A step no version is at (Todo here; Rocio approval and Alfred review alike) is said, or the menu seems to do nothing.
  delete S.behave['gw:status'];
  r = [await side(page)];
  await pick(page, 'Todo');
  await until(async () => (await side(page)) !== r[0], 2000); r.push(await side(page));
  await until(() => vid.status === 'todo'); await sleep(300); r.push(await side(page));
  ok(r[0] === 'A · In Progress, B · In Progress' && r[1] === 'Sub-issue · Todo, ' + r[0] && r[2] === r[1], `where the sub-issue stands is said when no version is there (${r[1]})`);
  await page.close();

  // ---- 5. The bot, the live message, a Posted card, a phone.
  start({ A: 'Kasper Approval', B: 'Tweaks Needed', C: 'Tweaks Needed' }, 'tweak'); T.bot = 'B';
  page = await open();
  r = [await see(page, 'B'), await see(page, 'C')];
  ok(r[0].act === 'The trial bot is on it' && r[0].word === 'Tweaks Needed' && r[1].act === 'New cut ready', `the bot's own fix is not asked of the editor (B "${r[0].act}", C "${r[1].act}")`);
  await page.close();

  start({ A: 'Approved', B: 'Approved', C: 'For SMM Approval' }, 'approved'); T.on = false;
  page = await open();
  r = [await page.locator('[data-trl-block]').count(), await side(page)];
  T.on = true; await tell(page);
  await until(async () => (await page.locator('[data-trl-block]').count()) && await side(page), 3000);
  r.push(await words(page), await side(page));
  ok(r[0] === 0 && !r[1] && r[2] === 'A Approved, B Approved, C For SMM Approval' && /C · For SMM Approval/.test(r[3]), `a trial switched on elsewhere: the block and the Status words come together (${r[2]} | ${r[3]})`);
  await page.close();

  start({ A: 'Approved', B: 'Approved' }, 'posted');
  page = await open();
  r = await words(page);
  ok(r === 'A Posted, B Posted', `a Posted card: its approved versions read Posted, as on the calendar card (${r})`);
  await page.close();

  // What the block cuts off, and what sticks out of it.
  const fits = (page) => page.evaluate(() => {
    const b = document.querySelector('[data-trl-block]'), all = [...b.querySelectorAll(':is(.prod-asset-label, .prod-asset-value > *, .trl-prod-pw, button)')].filter((n) => n.offsetParent), said = (n) => n.textContent.trim();
    return { cut: all.filter((n) => n.scrollWidth > n.clientWidth + 1).map(said), out: all.filter((n) => n.getBoundingClientRect().right > b.getBoundingClientRect().right + 0.5).map(said), wide: document.documentElement.scrollWidth - window.innerWidth };
  });
  start({ A: 'In Progress', B: ['Approved', 'Tweaks Needed'], C: 'Approved' });
  page = await open('del_gra_1', { width: 390, height: 844 });
  r = await fits(page); s = await page.locator('[data-trl-slot="thumb-C"] .prod-asset-value').innerText();
  ok(!r.cut.length && !r.out.length && r.wide <= 1 && s.trim() === 'Same as Version A', `390px: nothing in the block is cut off (${JSON.stringify(r)})`);
  await page.close();
  start({ A: 'Kasper Approval', B: 'Tweaks Needed', C: 'For SMM Approval' }, 'tweak');
  page = await open('del_vid_1', { width: 360, height: 800 });
  r = await fits(page);
  ok(!r.cut.length && !r.out.length && r.wide <= 1, `360px: every row keeps its link, its status and its buttons inside the block (${JSON.stringify(r)})`);
  await page.close();

  // An answer without versions: the column still changes, and the page stands.
  start({ A: 'In Progress', B: 'In Progress' });
  page = await open();
  T.bare = true;
  await tell(page);
  await until(async () => !/B In Progress/.test(await words(page).catch(() => '')));
  await pick(page, 'For SMM approval');
  await until(() => vid.status === 'smm_approval'); await sleep(300);
  ok(vid.status === 'smm_approval' && await page.locator('.prod-detail-title').count() === 1, 'an answer without versions does not break the page (' + vid.status + ')');
  T.bare = false;
  await page.close();

  ok(!errs.length, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await S.close();
  console.log(`\ntrial-production-saves-browser: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
