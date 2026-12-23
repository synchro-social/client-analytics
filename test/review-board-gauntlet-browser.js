'use strict';
/*
 * KASPER'S REVIEW BOARD AND THE CLIENT LINK UNDER KASPER'S OWN CONDITIONS (OPEN_REPAIRS 626, session Reviewguard,
 * 2026-11-01). Kasper said he sometimes has to approve twice. Real browsers (Chromium, and WebKit, Mac Safari's
 * engine, wherever it is installed; CI requires it with REVIEW_GAUNTLET_REQUIRE_WEBKIT=1), fully offline on the shared
 * review-stage fixture (fictional client, cards and people), his live setup (the Review Session, second layout, fast
 * boot), server times close to the live ones (permission read 40 ms, each production-write 900 ms, the card write
 * 650 ms), and the database's own copy of a native status onto its card (`project`).
 *
 *  1. Three Approves in a row on one card (video, graphic, caption), as his second layout invites: all three reach the
 *     server, and a refresh does not bring the card back. FAILED ON MAIN: the caption stayed at Kasper Approval while
 *     the screen said Approved and the card left his list; the next refresh brought it back. Also caption then video.
 *  2. A double click on Approve: one status write and one card write.
 *  3. A slow line (6 s per write): the part says it is still waiting, then lands approved.
 *  4. A dropped answer (the card write lands, its answer is lost): the part is not left waiting after a refresh.
 *  5. A reload while the approve saves: after the reload the part does not wait, and the page reported the reload.
 *  6. Two tabs: the approve in one; the other, brought to the front, shows it approved and sends nothing again.
 *  7. A tab left open five hours, then used: the approve lands.
 *  8. A nearly full browser store: the approve lands; a refused save is reported with the store's fill (all of it),
 *     and Try again lands and is reported as landed_after_retry.
 *  9. An uncaught error on the board is reported by kind and place only, never its message.
 * 10. The client link: a double tap on Approve sends one approve; a refused approve is reported with its code.
 * 11. The same approves in a row while the server refuses the first save, because the database has just moved the card (as
 *     it does live): all of them reach the server; a change asked meanwhile too; a part somebody else moved is never
 *     overwritten, and he is told. FAILED ON MAIN: the part pressed during the refused save went back to waiting.
 * Every report: a signature of fixed words (board, action, code, part, store fill) plus ids the server hashes; never a
 * client name, a card title or typed words.
 */
const { chromium, webkit } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { CLIENT, STAFF, open, openClient, inS, waitNew, readAgain, sleep, pickReviewPart } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let engineName = '';
function expect(value, message) { const m = '[' + engineName + '] ' + message; if (!value) { failures.push(m); console.error('FAIL  ' + m); } else console.log('  ok  ' + m); }

const LIVE = { authorityDelay: 40, gatewayDelay: 900, writeDelay: 650 };
const KASPER = { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, fast: true, expectNew: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true };
const part = p => '[data-pd="' + p + '"]';
const rowText = (t, p) => inS(t.page, part(p)).first().innerText({ timeout: 1000 }).catch(() => '');
const card = (t, id) => t.state.cards.find(c => c.id === (id || 'rs1'));
const statusWrites = (t, from) => t.state.gateway.slice(from || 0).map(b => { try { return JSON.parse(b); } catch (e) { return {}; } }).filter(b => b.operation === 'status');

// Reports are caught where they arrive (a route), so one sent by a page that is going away is caught too.
async function watchBeacons(t) {
  const list = t.beacons = [];
  await t.ctx.route('**/functions/v1/write-diagnostics', route => {
    const r = route.request();
    if (r.method() === 'POST') { try { list.push(JSON.parse(r.postData() || '{}')); } catch (e) { list.push({ raw: r.postData() }); } }
    return route.fulfill({ status: r.method() === 'OPTIONS' ? 204 : 202, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS' }, contentType: 'application/json', body: r.method() === 'OPTIONS' ? '' : '{"ok":true}' });
  });
  return list;
}
async function goKasper(t, origin) {
  await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); const r = h && h.shadowRoot; return !!(r && r.querySelectorAll('#l2g .pn').length); }, null, { timeout: 30000 });
  await sleep(1800);
}
async function openKasper(browser, origin, o) {
  const t = await open(browser, origin, Object.assign({}, KASPER, o || {}));
  await watchBeacons(t);
  await goKasper(t, origin);
  Object.assign(t.state, LIVE);
  return t;
}
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return Date.now() - t0; await sleep(100); } return -1; }
async function refreshBoard(t) {
  await readAgain(t.page, 'kasper');
  await until(() => t.page.evaluate(() => !_kasperState.loading), 10000);
  await sleep(600);
}
const inList = (t, id) => t.page.evaluate(pid => _kasperState.items.some(i => i.post && i.post.id === pid), id || 'rs1');
// Give the filler back, so the retry's own recovery copy fits again.
const localStorage_free = t => t.page.evaluate(() => { try { localStorage.removeItem('fixture_full_store'); } catch (e) {} });
const noWords = (beacons) => !JSON.stringify(beacons).match(/Fixture Studio|first second matters|Why the first|calmer week|secret words/i);

async function burst(browser, origin, order) {
  const t = await openKasper(browser, origin);
  for (const p of order) { await pickReviewPart(t.page, p); await inS(t.page, part(p) + ' [data-ok]').first().click(); await sleep(250); }
  const done = await until(async () => order.every(p => card(t)[p + '_status'] === 'Client Approval') && !(await t.page.evaluate(() => _kasperState.items.some(i => i._persistChain && i._saving && Object.values(i._saving).some(Boolean)))), 15000);
  await sleep(1500);
  const c = card(t);
  expect(order.every(p => c[p + '_status'] === 'Client Approval'), '1 (' + order.join(', ') + '): every part approved reaches the server (server: video ' + c.video_status + ', graphic ' + c.graphic_status + ', caption ' + c.caption_status + '; ' + done + ' ms)');
  await refreshBoard(t);
  const back = await t.page.evaluate(parts => { const i = _kasperState.items.find(x => x.post.id === 'rs1'); return i ? parts.filter(p => i.post[p + '_status'] === 'Kasper Approval') : []; }, order);
  expect(!back.length, '1 (' + order.join(', ') + '): after a refresh no approved part waits for him again (' + back.join(', ') + ')');
  if (order.length === 3) expect(!(await inList(t)), '1: with every part approved the card does not come back to his list');
  expect(t.errors.length === 0, '1: no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

/* 11. The live server refuses the first save after a video or thumbnail approve: the database has just put that status on
   the card, so the card is newer than his screen. The page reads the card again and sends once more. A part he answered
   in between was put back to what the server held, with "Sent to the client" still on screen (test client, 23 Dec 2026). */
const STALE = { staleGuard: true };
const answered = (t, parts) => t.page.evaluate(list => { const i = _kasperState.items.find(x => x.post.id === 'rs1'); return list.map(p => i ? i.post[p + '_status'] : 'gone'); }, parts);
const alerts = t => t.page.evaluate(() => Object.values(_kasperState.saveAlerts || {}).map(a => a.text));
const settled = t => until(() => t.page.evaluate(() => !svKasperSaveBusy()), 20000);
async function press(t, p) { await pickReviewPart(t.page, p); await inS(t.page, part(p) + ' [data-ok]').first().click(); }
async function refusedBurst(browser, origin, order, gap) {
  const t = await openKasper(browser, origin, STALE);
  const name = '11 (' + order.join(', ') + ', ' + gap + ' ms apart): ';
  for (const p of order) { await press(t, p); await sleep(gap); }
  await settled(t); await sleep(500);
  const c = card(t);
  expect(t.state.refusedStale > 0, name + 'the server refused a save on the way');
  expect(order.every(p => c[p + '_status'] === 'Client Approval'), name + 'every part reaches the server (video ' + c.video_status + ', graphic ' + c.graphic_status + ', caption ' + c.caption_status + ')');
  expect(!(await alerts(t)).length, name + 'nothing is reported as not saved');
  if (order.length === 3) expect(c.status === 'Client Approval' && !!c.kasper_approved_at, name + 'the card is at Client Approval with his sign-off (' + c.status + ')');
  await t.ctx.close();
}
async function refusedMixed(browser, origin) {
  // A change asked on the caption while the video's approve saves.
  let t = await openKasper(browser, origin, STALE);
  await press(t, 'video'); await sleep(300);
  await t.page.evaluate(() => { const i = _kasperState.items.find(x => x.post.id === 'rs1'); (i._drafts = i._drafts || {}).caption = 'Shorter, please.'; _kasperRequestTweakComp('rs1', 'caption'); });
  await settled(t); await sleep(500);
  expect(card(t).video_status === 'Client Approval' && card(t).caption_status === 'Tweaks Needed' && /Shorter, please/.test(card(t).caption_tweaks), '11: a change asked while an approve saves lands with its words (video ' + card(t).video_status + ', caption ' + card(t).caption_status + ')');
  await t.ctx.close();

  // Somebody else sends the caption back while the video saves and he approves it: theirs stays, and he is told.
  t = await openKasper(browser, origin, STALE);
  await press(t, 'video'); await sleep(300);
  Object.assign(card(t), { caption_status: 'Tweaks Needed', updated_at: new Date(Date.now() + 1000).toISOString() });
  await press(t, 'caption');
  await settled(t); await sleep(500);
  expect(card(t).video_status === 'Client Approval' && card(t).caption_status === 'Tweaks Needed', '11: an approve never overwrites a part somebody else moved meanwhile (video ' + card(t).video_status + ', caption ' + card(t).caption_status + ')');
  expect((await alerts(t)).some(a => /caption is now at Tweaks Needed/.test(a)) && (await answered(t, ['caption']))[0] === 'Tweaks Needed', '11: ...and he is told, with the part as it is now (' + JSON.stringify(await alerts(t)) + ')');
  await t.ctx.close();

  // The same, and the card cannot be read again when his caption goes: theirs still stands after his next press, that press
  // lands, and once he reloads the card he can decide again.
  t = await openKasper(browser, origin, STALE);
  let reads = 0;
  await t.ctx.route(u => /\/rest\/v1\/calendar_posts$/.test(u.pathname) && u.searchParams.get('id') === 'eq.rs1' && /kasper_seen/.test(u.searchParams.get('select') || ''), route => {
    reads++;
    return reads === 2 ? route.abort('failed') : route.fallback();   // 1: the refused video save; 2: the question about the caption
  });
  await press(t, 'video'); await sleep(300);
  Object.assign(card(t), { caption_status: 'Tweaks Needed', updated_at: new Date(Date.now() + 1000).toISOString() });
  await press(t, 'caption');
  await settled(t); await sleep(500);
  expect(reads === 2 && (await alerts(t)).some(a => /could not be re-checked/.test(a)), '11: a caption that cannot be checked is not sent, and he is told (' + reads + ' reads, ' + JSON.stringify(await alerts(t)) + ')');
  await press(t, 'graphic');
  await settled(t); await sleep(500);
  expect(card(t).caption_status === 'Tweaks Needed' && card(t).graphic_status === 'Client Approval', '11: his next press lands and leaves the caption as somebody else set it (caption ' + card(t).caption_status + ', graphic ' + card(t).graphic_status + ')');
  Object.assign(card(t), { caption_status: 'Kasper Approval', status: 'Kasper Approval', updated_at: new Date(Date.now() + 2000).toISOString() });
  await t.page.evaluate(() => _kasperReloadCard('rs1')); await sleep(1500);
  await press(t, 'caption');
  await settled(t); await sleep(500);
  expect(card(t).caption_status === 'Client Approval' && !(await alerts(t)).length, '11: ...and after Reload card his new decision goes (caption ' + card(t).caption_status + ', ' + JSON.stringify(await alerts(t)) + ')');
  await t.ctx.close();

  // The first press is refused for good (the caption's words changed under it): the one pressed meanwhile still goes.
  t = await openKasper(browser, origin, STALE);
  Object.assign(card(t), { caption: 'Other words now.', updated_at: new Date().toISOString() });
  await press(t, 'caption'); await sleep(200);
  await press(t, 'graphic');
  await settled(t); await sleep(500);
  expect(card(t).caption_status === 'Kasper Approval' && (await alerts(t)).some(a => /caption was edited/.test(a)), '11: an approve of words that changed is refused and said so (' + JSON.stringify(await alerts(t)) + ')');
  expect(card(t).graphic_status === 'Client Approval' && !!card(t).kasper_approved_at, '11: ...and the thumbnail approved meanwhile still lands (' + card(t).graphic_status + ')');
  expect(t.errors.length === 0, '11: no page errors (' + t.errors.join(' | ') + ')');
  await t.ctx.close();
}

async function runEngine(browserType, origin) {
  const browser = await browserType.launch();
  try {
    // 1. three approves in a row (the bug), and caption before video
    console.log('--- 1. approves in a row on one card ---');
    await burst(browser, origin, ['video', 'graphic', 'caption']);
    await burst(browser, origin, ['caption', 'video']);

    console.log('--- 11. approves in a row while the server refuses the first save ---');
    // Each has a page and a server of its own, so they run side by side.
    await Promise.all([[['video', 'graphic', 'caption'], 100], [['video', 'graphic', 'caption'], 600], [['graphic', 'caption', 'video'], 900]].map(([order, gap]) => refusedBurst(browser, origin, order, gap)));
    await Promise.all([[['video', 'graphic', 'caption'], 1300], [['graphic', 'video'], 300]].map(([order, gap]) => refusedBurst(browser, origin, order, gap)));
    await refusedMixed(browser, origin);

    // 2. a double click
    console.log('--- 2. a double click on Approve ---');
    let t = await openKasper(browser, origin);
    let g0 = t.state.gateway.length, u0 = t.state.upserts.length;
    await inS(t.page, part('video') + ' [data-ok]').first().dblclick();
    await until(async () => card(t).video_status === 'Client Approval' && t.state.upserts.length > u0, 10000);
    await sleep(2500);
    expect(statusWrites(t, g0).length === 1, '2: one status write (' + statusWrites(t, g0).length + ')');
    expect(t.state.upserts.length - u0 === 1, '2: one card write (' + (t.state.upserts.length - u0) + ')');
    expect(/Approved/.test(await rowText(t, 'video')), '2: the video shows approved');
    await t.ctx.close();

    // 3. a slow line
    console.log('--- 3. a slow line ---');
    t = await openKasper(browser, origin);
    Object.assign(t.state, { gatewayDelay: 6000, writeDelay: 6000 });
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    const landed = await until(async () => card(t).video_status === 'Client Approval' && t.state.upserts.length > 0, 25000);
    await sleep(1500);
    expect(landed >= 0, '3: the approve lands on a slow line (' + landed + ' ms)');
    expect(/Approved/.test(await rowText(t, 'video')) && !(await inS(t.page, '[data-err]').count()), '3: the part shows approved, no error');
    await t.ctx.close();

    // 4. a dropped answer
    console.log('--- 4. the card write lands, its answer is lost ---');
    t = await openKasper(browser, origin);
    t.state.dropAfter = 1;
    await pickReviewPart(t.page, 'caption');
    await inS(t.page, part('caption') + ' [data-ok]').first().click();
    await until(async () => card(t).caption_status === 'Client Approval', 10000);
    await sleep(3000);
    await refreshBoard(t);
    const capAfter = await t.page.evaluate(() => { const i = _kasperState.items.find(x => x.post.id === 'rs1'); return i ? i.post.caption_status : 'gone'; });
    expect(card(t).caption_status === 'Client Approval', '4: the server holds the caption approved');
    expect(capAfter !== 'Kasper Approval', '4: after a refresh the caption is not waiting for him again (' + capAfter + ')');
    await t.ctx.close();

    // 5. a reload during the save
    console.log('--- 5. a reload while the approve saves ---');
    t = await openKasper(browser, origin);
    Object.assign(t.state, { gatewayDelay: 3000 });
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    await sleep(600);
    await goKasper(t, origin);
    // The board reads the cards again 4 s after it opens (then at 10 s); the slow server finished meanwhile.
    await until(() => t.page.evaluate(() => { const i = _kasperState.items.find(x => x.post.id === 'rs1'); return !i || i.post.video_status !== 'Kasper Approval'; }), 9000);
    const vAfter = await t.page.evaluate(() => { const i = _kasperState.items.find(x => x.post.id === 'rs1'); return i ? i.post.video_status : 'gone'; });
    expect(vAfter !== 'Kasper Approval', '5: after the reload the video is not waiting for him again (' + vAfter + ', server ' + card(t).video_status + ')');
    // The board names the reload too (195, code approve), sometimes before the press is taken up again (WebKit): the second is the one asked for.
    const taken = b => b.operation === 'review_reload_mid_save' && b.env && b.env.code === 'replayed';
    await until(async () => t.beacons.some(taken), 9000);
    const reloadRep = t.beacons.find(taken) || t.beacons.find(b => b.operation === 'review_reload_mid_save');
    expect(!!reloadRep && reloadRep.env && reloadRep.env.code === 'replayed' && reloadRep.message === 'approve' && reloadRep.env.board === 'kasper' && reloadRep.env.part === 'video' && !!(reloadRep.identifiers && reloadRep.identifiers.client_slug), '5: the reload during the save was reported (' + JSON.stringify(reloadRep || null) + ')');
    expect(noWords(t.beacons), '5: no names, titles or words in any report');
    await t.ctx.close();

    // 6. two tabs
    console.log('--- 6. two tabs ---');
    const a = await openKasper(browser, origin);
    const b = await open(browser, origin, Object.assign({}, KASPER, { state: a.state }));
    await watchBeacons(b);
    await goKasper(b, origin);
    await a.page.bringToFront();
    await inS(a.page, part('video') + ' [data-ok]').first().click();
    await until(async () => card(a).video_status === 'Client Approval' && a.state.upserts.length > 0, 10000);
    await sleep(1500);
    await b.page.bringToFront();
    // The board rations its background reads to one per 45 s (KASPER_BG_MIN_GAP_MS, OPEN_REPAIRS: ration background
    // reloads), so the tab that sat in the back is brought forward after that gap: its clock moves 46 s on.
    await b.page.evaluate(() => { const was = Date.now.bind(Date); Date.now = () => was() + 46000; document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
    const caught = await until(async () => /Approved/.test(await rowText(b, 'video')) || !(await inS(b.page, part('video') + ' [data-ok]').count()), 8000);
    expect(caught >= 0, '6: the other tab shows the video approved once it is in front (' + caught + ' ms: "' + (await rowText(b, 'video')).replace(/\s+/g, ' ') + '")');
    g0 = a.state.gateway.length; u0 = a.state.upserts.length;
    if (await inS(b.page, part('video') + ' [data-ok]').count()) { await inS(b.page, part('video') + ' [data-ok]').first().click({ timeout: 2000 }).catch(() => {}); }
    await sleep(2500);
    expect(statusWrites(a, g0).length === 0, '6: the other tab sends no second approve');
    await a.ctx.close(); await b.ctx.close();

    // 7. a tab left open for hours
    console.log('--- 7. a tab left open five hours ---');
    t = await openKasper(browser, origin, { clock: true });
    await t.page.clock.fastForward(5 * 3600000);
    await t.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
    for (let i = 0; i < 4; i++) { await t.page.clock.runFor(1000); await sleep(200); }
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    let ok7 = -1;
    for (let i = 0; i < 30 && ok7 < 0; i++) { await t.page.clock.runFor(500); await sleep(150); if (card(t).video_status === 'Client Approval' && t.state.upserts.length > 0) ok7 = i; }
    expect(ok7 >= 0, '7: after five hours open, the approve lands (server ' + card(t).video_status + ')');
    expect(t.errors.length === 0, '7: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();

    // 8. a nearly full store
    console.log('--- 8. a nearly full browser store ---');
    t = await openKasper(browser, origin);
    const filled = await t.page.evaluate(() => {
      // One key the page never frees, filled until the browser refuses more, then 8,000 characters given back (the
      // recovery copy of a save now carries the card's whole answer row, so it needs about 5,000 to 6,000).
      let chunk = 'x'.repeat(1 << 20), big = '';
      for (;;) { try { localStorage.setItem('fixture_full_store', big + chunk); big += chunk; } catch (e) { if (chunk.length <= 16) break; chunk = chunk.slice(0, chunk.length >> 1); } }
      localStorage.setItem('fixture_full_store', big.slice(0, Math.max(0, big.length - 8000)));
      return big.length;
    });
    await inS(t.page, part('video') + ' [data-ok]').first().click();
    const ok8 = await until(async () => card(t).video_status === 'Client Approval' && t.state.upserts.length > 0, 12000);
    expect(ok8 >= 0, '8: with the store nearly full (' + filled + ' characters of filler) the approve lands');
    t.state.writeRefuse = 1;   // a real refusal: a server that is down is asked again by itself (866)
    await pickReviewPart(t.page, 'caption');
    await inS(t.page, part('caption') + ' [data-ok]').first().click();
    const rep8 = await until(async () => t.beacons.some(x => x.operation === 'review_approve'), 15000);
    const r8 = t.beacons.find(x => x.operation === 'review_approve') || {};
    expect(rep8 >= 0 && r8.env && r8.env.storage_kc >= Math.floor(filled / 1000) - 10 && r8.env.storage_pct >= Math.min(99, Math.floor(filled / 5242880 * 100) - 1) && r8.env.code && r8.env.board === 'kasper' && r8.env.part === 'caption' && r8.identifiers && r8.identifiers.card === 'rs1' && r8.identifiers.component === 'caption', '8: the refused approve is reported with its code, board, part and the store\'s fill (' + JSON.stringify(r8.env || null) + ')');
    // Try again lands: a second report says so, for the watcher's "retry landed".
    await localStorage_free(t);
    const retry8 = inS(t.page, '[data-retry="caption"]').first();
    if (await retry8.count()) await retry8.click();
    const rl8 = await until(async () => t.beacons.some(x => x.operation === 'review_approve' && x.env && x.env.code === 'landed_after_retry' && x.env.part === 'caption'), 15000);
    expect(rl8 >= 0 && card(t).caption_status === 'Client Approval', '8: Try again lands and is reported as landed_after_retry (server ' + card(t).caption_status + ')');
    expect(noWords(t.beacons), '8: no names, titles or words in any report');
    await t.ctx.close();

    // 9. an uncaught error
    console.log('--- 9. an uncaught error on the board ---');
    t = await openKasper(browser, origin);
    await t.page.evaluate(() => { setTimeout(() => { throw new TypeError('secret words from a card title'); }, 0); });
    const rep9 = await until(async () => t.beacons.some(x => x.operation === 'review_uncaught'), 5000);
    const r9 = t.beacons.find(x => x.operation === 'review_uncaught') || {};
    expect(rep9 >= 0 && r9.env && r9.env.code === 'uncaught_error' && /^TypeError/.test(String(r9.message || '')), '9: the error is reported by kind and place (' + JSON.stringify({ message: r9.message, env: r9.env }) + ')');
    expect(noWords(t.beacons), '9: its message is not in the report');
    // OPEN_REPAIRS 645: the same shared helper on this board. A frameless rejection used to read "TypeError at
    // <page>:0:0"; now it says what it is, and an off-site frame keeps only its scheme, host and file name.
    await t.page.evaluate(() => { const e = new TypeError('Failed to fetch'); e.stack = 'TypeError: Failed to fetch'; Promise.reject(e); });
    await t.page.evaluate(() => { const e = new TypeError('secret words from a card title'); e.stack = 'TypeError: x\n    at Object.f (https://cdn.example.net/npm/lib/dist/lib.min.js?token=secret#frag:2:3)'; Promise.reject(e); });
    await until(async () => t.beacons.filter(x => x.operation === 'review_uncaught' && x.env && x.env.code === 'unhandled_rejection').length >= 2, 5000);
    const rj9 = t.beacons.filter(x => x.operation === 'review_uncaught' && x.env && x.env.code === 'unhandled_rejection').map(x => String(x.message || ''));
    expect(rj9.includes('TypeError failed_to_fetch') && rj9.includes('TypeError other at https cdn.example.net lib.min.js'), '9: a frameless rejection says what it is and an off-site one says where (' + JSON.stringify(rj9) + ')');
    expect(!/:0:0|token|frag|secret/.test(JSON.stringify(rj9)), '9: no invented place, query, fragment or message');
    await t.ctx.close();

    // 10. the client link
    console.log('--- 10. the client link ---');
    t = await openClient(browser, origin, { flags: 'on', polish: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true });
    await watchBeacons(t);
    await waitNew(t); await sleep(1500);
    Object.assign(t.state, LIVE);
    g0 = t.state.gateway.length; u0 = t.state.upserts.length;
    await inS(t.page, '#drow [data-ok]').first().dblclick();
    await until(async () => card(t).video_status === 'Approved', 10000);
    await sleep(2500);
    expect(card(t).video_status === 'Approved', '10: the client\'s approve lands');
    expect(statusWrites(t, g0).filter(b => b.status === 'approved' || /approv/.test(String(b.status))).length <= 1 && t.state.upserts.length - u0 <= 1, '10: a double tap sends one approve (' + statusWrites(t, g0).length + ' status, ' + (t.state.upserts.length - u0) + ' card writes)');
    t.state.refusal = { code: 'client_scope_mismatch', status: 403 };   // a lasting refusal (a passing one is retried and lands)
    const b10 = inS(t.page, '#drow [data-ok]').first();
    if (await b10.count()) await b10.click();
    const rep10 = await until(async () => t.beacons.some(x => x.operation === 'review_approve' && x.page === 'client_link'), 15000);
    const r10 = t.beacons.find(x => x.operation === 'review_approve') || {};
    expect(rep10 >= 0 && r10.env && r10.env.code && r10.env.board === 'client' && typeof r10.env.storage_pct === 'number', '10: a refused client approve is reported with its code and the store\'s fill (' + JSON.stringify(r10.env || null) + ')');
    expect(noWords(t.beacons), '10: no names, titles or words in any report');
    expect(t.errors.length === 0, '10: no page errors (' + t.errors.join(' | ') + ')');
    await t.ctx.close();
  } finally {
    await browser.close();
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    const engines = [['chromium', chromium], ['webkit', webkit]];
    const only = String(process.env.REVIEW_GAUNTLET_ENGINES || '').split(',').filter(Boolean);
    for (const [name, type] of engines) {
      if (only.length && !only.includes(name)) continue;
      engineName = name;
      let probe = null;
      try { probe = await type.launch(); } catch (e) { probe = null; }
      if (!probe) {
        if (name === 'webkit' && process.env.REVIEW_GAUNTLET_REQUIRE_WEBKIT === '1') expect(false, 'WebKit is required in this run but could not start');
        else console.log('(' + name + ' is not installed here: skipped)');
        continue;
      }
      await probe.close();
      console.log('===== ' + name + ' =====');
      await runEngine(type, origin);
    }
  } finally { server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nKasper\'s review board and the client link under his conditions: all passed');
})().catch(e => { console.error(e); process.exit(1); });
