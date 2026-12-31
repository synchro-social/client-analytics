'use strict';
const path = require('path');
const fs = require('fs');
/*
 * Kasper's review board in a REAL page: cards that are at Kasper Approval and urgent must
 * be on his screen (OPEN_REPAIRS 316).
 *
 * Run:  node test/kasper-board-browser.js
 *
 * THE REPORT. Two cards for one client sat at Kasper Approval and were marked urgent from
 * 15:26 to 17:14 UTC on 2026-10-01, and were not on Kasper's board. The client is in the
 * page's own client list, both rows come back from the paged read, the server stamps were
 * clean (not finished, not closed), the video file, thumbnail and caption were all there.
 * So the data path was fine and the cause is state kept in his browser. Two ways that state
 * can hide a card for good are reproduced here, on the test client, in the real page:
 *
 *   1. A Finish / Close mark saved only in his browser. It never expired and ignored urgent
 *      pings, so a card whose write never landed was hidden from Waiting AND Urgent for as
 *      long as it stayed at Kasper Approval. (Cached up to 24 hours, rewritten on every save.)
 *   2. The live refresh held back by an unsent draft anywhere on the board, so a card that
 *      became urgent while his page was open never arrived.
 *
 * And trial cards (review of PR 146, 22 Dec 2026): a version can wait on him while the card's own status says nothing, so
 * the board reads the trial versions again with every reload, and a trial change alone brings the card in.
 *
 * Fully offline: a verified admin identity, the rows the test client would return (the
 * paged read of calendar_posts answered locally), a stand-in for supabase-js whose realtime
 * callback the test fires, everything else answered empty. Nothing reaches a live backend.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, analyticsReadAnswer } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
const CACHE_KEY = 'syncview_kasper_review_cache_v1';

function row(id, over) {
  return Object.assign({
    id, client: 'sidneylaruel', name: 'Fixture ' + id, status: 'Kasper Approval',
    video_status: 'Kasper Approval', graphic_status: 'Client Approval', caption_status: 'Kasper Approval', title_status: null,
    asset_url: 'https://example.invalid/v.mp4', thumbnail_url: 'https://example.invalid/t.jpg', caption: 'A caption',
    scheduled_date: '2026-10-05', video_deliverable_id: 'del_v_' + id, graphic_deliverable_id: 'del_g_' + id,
    video_tweaks: '', graphic_tweaks: '', caption_tweaks: '', title_tweaks: '',
    video_status_at: '2026-09-30 19:38:51.555501+00', caption_status_at: '2026-09-30 19:38:52+00', updated_at: '2026-10-01T15:00:00.000Z', order_index: '1',
    kasper_finished_at: null, kasper_closed_at: null,
  }, over || {});
}
const urgent = (id, over) => row(id, Object.assign({
  kasper_urgent_pinged_at: '2026-10-01 15:26:27.11+00', kasper_urgent_comp: 'video',
  kasper_urgent_status_at: '2026-09-30 19:38:51.555501+00', kasper_urgent_by: 'Sam Staff',
}, over || {}));

// Realtime callbacks are kept by channel name; the page opens several (Kasper's calendar queue is 'kasper-cal').
const FAKE_SUPABASE = "window.__rts={};window.supabase={createClient:function(){return{channel:function(name){var ch={on:function(t,f,cb){window.__rts[name]=cb;return ch;},subscribe:function(){return ch;}};return ch;},removeChannel:function(){}};}};";

// `off`: trial cards the board's own read does not find, answered by id. `trials`: every client's trial cards, as trial-reels answers.
async function openBoard(browser, server, { rows, seedCache, off = [], trials = {} }) {
  const state = { rows, off, trials, fullReads: 0, trialReads: 0 };
  const context = await browser.newContext();
  // A page clock the test can move forward: background reloads are rationed (one per 10 s, none while he works).
  await context.clock.install();
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const req = route.request();
    const url = req.url();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/supabase-js/.test(url)) return route.fulfill({ status: 200, contentType: 'application/javascript', headers: cors, body: FAKE_SUPABASE });
    if (/\/rest\/v1\/syncview_runtime_flags\?/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(state.off.length ? [{ key: 'trial_reels_pages', value: { all: true } }] : []) });
    if (/[?&]id=in\./.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(state.off.filter(r => decodeURIComponent(url).includes('"' + r.id + '"'))) });
    if (/\/rest\/v1\/calendar_posts\?/.test(url) && !/id\.gt\./.test(url)) {
      if (/_status\.ilike\./.test(url)) state.fullReads++;   // the board's own read (Today, fetched ahead, reads cards too)
      const body = /client=eq\./.test(url) && !/client=eq\.sidneylaruel/.test(url) ? [] : state.rows;
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    }
    // (A trial list that could not be read is asked for again every 20 s, with the board.)
    if (/\/functions\/v1\/trial-reels/.test(url)) {
      const ask = JSON.parse(req.postData() || '{}');
      if (ask.clients === 'all') state.trialReads++;
      const answer = ask.action === 'list' ? { ok: true, cards: state.trials[ask.client] || {} }
        : { ok: true, all: true, clients: Object.fromEntries(Object.entries(state.trials).map(([slug, cards]) => [slug, { cards }])) };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(answer) });
    }
    // The client list: the board reads again once it is in, and quiet() below waits for that.
    if (/\/functions\/v1\/analytics-read/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(analyticsReadAnswer(req.postDataJSON())) });
    const empty = /\/rest\/v1\//.test(url) ? '[]' : '{}';
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: empty });
  });
  await seedStaffIdentity(context, ADMIN);
  await context.route('**/functions/v1/key-verify', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: 'admin', member: ADMIN }) });
  });
  if (seedCache) {
    // The storage steward (006) clears every rebuildable cache on the first load of a browser that has not seen its
    // current epoch. A real returning visitor has, so this one has too. Read from source so a new epoch cannot break it.
    const epoch = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '006-storage-steward.html.part'), 'utf8').match(/var EPOCH = '([^']+)'/) || [])[1];
    if (!epoch) throw new Error('EPOCH not found in 006-storage-steward.html.part');
    await context.addInitScript(([key, cache, epoch]) => {
      try { cache.savedAt = Date.now(); localStorage.setItem(key, JSON.stringify(cache)); localStorage.setItem('syncview_store_epoch_v1', epoch); } catch (e) {}
    }, [CACHE_KEY, seedCache, epoch]);
  }
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/?Kasper=1#kasper`, { waitUntil: 'domcontentloaded' });
  // Kasper's tab is always his review page now (permanent since 15 Dec 2026): the board is its list of chips, inside
  // the page's own shadow root, and an urgent card's chip carries .urgc.
  await page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('.chipp, .rc')); }, null, { timeout: 20000 }).catch(() => {});
  return { context, page, state };
}
const CHIP = (id, urg) => '.chipp' + (urg ? '.urgc' : '') + '[data-id="' + id + '"]';
const stageHas = (sel) => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector(sel)); };
// A card is expected, so wait for it (the first paint can be the saved copy, before the read lands).
const eventually = (page, sel) => page.waitForFunction(stageHas, sel, { timeout: 12000 }).then(() => true, () => false);
const onBoard = (page, id) => eventually(page, CHIP(id));
const inUrgent = (page, id) => eventually(page, CHIP(id, true));
/* The board's opening reads are over (it reads again once its trial and client lists are in) and the gap after the last of them has passed, so a
   change is read at once. Asked of the page's own clock, so it holds on a slow machine too. Returns how long ago the last read landed (ms). */
async function quiet(page) {
  for (let i = 0; i < 60; i++) {
    const since = await page.evaluate(() => (_kasperState.loading || !_kasperState.lastLoaded || !wlRosterIsReady() ? 0 : Date.now() - _kasperState.lastLoaded));
    if (since > 10500) return since;
    if (since) await page.clock.fastForward(10600 - since);
    await page.waitForTimeout(150);
  }
  return 0;
}
const emptyCache = extra => Object.assign({ items: [], history: [], dismissed: {}, closed: {}, smmByClient: [], sxrRepairs: [] }, extra || {});

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const results = [];
  const record = (label, ok, note) => { results.push({ label, ok, note }); console.log((ok ? 'ok  ' : 'FAIL') + ' - ' + label + (note ? ' (' + note + ')' : '')); };
  try {
    /* Control: nothing hidden, an urgent card at Kasper Approval is shown in Urgent. */
    {
      const { context, page } = await openBoard(browser, server, { rows: [urgent('p_urgent_ctrl')] });
      record('control: an urgent card at Kasper Approval is in the Urgent section', await inUrgent(page, 'p_urgent_ctrl'));
      await context.close();
    }
    /* 1a. A Close mark saved only in his browser (older versions stored `true`). */
    {
      const { context, page } = await openBoard(browser, server, { rows: [urgent('p_urgent_closed')], seedCache: emptyCache({ closed: { p_urgent_closed: true } }) });
      record('a leftover browser-only Close mark does not hide an urgent card at Kasper Approval', await inUrgent(page, 'p_urgent_closed'));
      await context.close();
    }
    /* 1b. A Finish mark saved only in his browser. */
    {
      const { context, page } = await openBoard(browser, server, { rows: [urgent('p_urgent_done')], seedCache: emptyCache({ dismissed: { p_urgent_done: true } }) });
      record('a leftover browser-only Finish mark does not hide an urgent card at Kasper Approval', await inUrgent(page, 'p_urgent_done'));
      await context.close();
    }
    /* 1c. The same marks hide a NON-urgent card that is merely waiting: after the window it must show too. */
    {
      const { context, page } = await openBoard(browser, server, { rows: [row('p_wait_closed')], seedCache: emptyCache({ closed: { p_wait_closed: true }, dismissed: { p_wait_closed: true } }) });
      record('a leftover browser-only mark does not hide a waiting card either', await onBoard(page, 'p_wait_closed'));
      await context.close();
    }
    /* 3. A refused decision's alert survives a reload (Codex P2, PR 1916). */
    {
      const alert = { pid: 'p_alert_1', name: 'Fixture p_alert_1', client: 'Test Client', kind: 'conflict', text: 'Not saved: someone else changed this card after your screen loaded.', at: Date.now() };
      const { context, page } = await openBoard(browser, server, { rows: [row('p_alert_1')], seedCache: emptyCache({ saveAlerts: { p_alert_1: alert } }) });
      const shown = await page.waitForFunction(() => !!document.querySelector('[data-kasper-alerts]'), null, { timeout: 12000 }).then(() => true, () => false);
      record('an unsaved-change alert is still on screen after a reload', shown);
      await context.close();
    }
    /* 2a. Control for 2: with NO draft anywhere the same realtime refresh brings the card in (so the
          failure below is the draft, not the harness). */
    {
      const { context, page, state } = await openBoard(browser, server, { rows: [row('p_nodraft_a')] });
      await page.waitForFunction(() => typeof (window.__rts && window.__rts['kasper-cal']) === 'function', null, { timeout: 15000 });
      state.rows = [row('p_nodraft_a'), urgent('p_nodraft_b')];
      await page.evaluate(() => window.__rts['kasper-cal']({}));
      await page.clock.fastForward(50000);   // past the gap since the board's own load, and 30 s without a press
      record('control: with no draft, a card that turns urgent arrives', await inUrgent(page, 'p_nodraft_b'));
      await context.close();
    }
    /* 2b. A busy team must not make the board read again for every change (9 Dec 2026: one full read and redraw every
          30 to 40 s froze Alfred's board, and saves timed out; the read is his own cards only since 21 Dec, about 60
          instead of 2,000, and the gap is 10 s instead of 45). A change after a quiet while is read at once. Ten more
          changes and two window focuses inside the gap make no read at all; once the gap is over, exactly one catch-up
          read runs and brings the new card in. */
    {
      const { context, page, state } = await openBoard(browser, server, { rows: [row('p_burst_a')] });
      await page.waitForFunction(() => typeof (window.__rts && window.__rts['kasper-cal']) === 'function', null, { timeout: 15000 });
      const still = await quiet(page);
      const opened = state.fullReads;
      await page.evaluate(() => window.__rts['kasper-cal']({}));
      await page.clock.fastForward(1600);   // changes 1.5 s apart or less count as one
      for (let i = 0; i < 40 && state.fullReads === opened; i++) await page.waitForTimeout(100);   // well inside the gap, however slow the machine
      await page.waitForTimeout(300);
      record('a change after a quiet while is read at once (' + (state.fullReads - opened) + ')', still > 0 && state.fullReads - opened === 1);
      const before = state.fullReads;
      state.rows = [row('p_burst_a'), urgent('p_burst_b')];
      for (let i = 0; i < 10; i++) { await page.evaluate(() => window.__rts['kasper-cal']({})); await page.clock.fastForward(400); }
      await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('focus')); });
      await page.clock.fastForward(1000);
      record('a burst of changes inside the gap makes no read (' + (state.fullReads - before) + ')', state.fullReads === before);
      await page.clock.fastForward(30000);
      const came = await inUrgent(page, 'p_burst_b');
      record('after the gap one catch-up read brings the card in (' + (state.fullReads - before) + ' read)', came && state.fullReads - before === 1);
      await context.close();
    }
    /* 3. A trial version sent to him while his page is open. The card's own status says nothing (another version is still In
          Progress), so the board's own read does not find it: only the trial versions name it. First the change comes with
          another card's change, about 11 s after the board opened; then the trial change is all there is to hear. */
    for (const [how, channel, message] of [['another card\'s change soon after opening', 'kasper-cal', {}], ['a trial change alone', 'trial-reels', { payload: { h: '0123456789ab' } }]]) {
      const version = (letter, waits) => ({ id: 'v' + letter, letter, status: 'waiting', revision: 0, frame_url: 'https://example.invalid/' + letter, smm_ok_at: '2026-09-30T10:00:00Z', place: waits ? 'kasper' : 'smm', waits: { smm: !waits, kasper: waits, client: false }, parts: {} });
      const trials = waits => ({ sidneylaruel: { p_trial: { enabled: true, rules: 'v2', winner_letter: null, versions: [version('A', false), version('B', waits)] } } });
      const { context, page, state } = await openBoard(browser, server, { rows: [row('p_trial_other')], off: [row('p_trial', { status: 'In Progress', video_status: 'In Progress', caption_status: 'In Progress' })], trials: trials(false) });
      await page.waitForFunction(name => typeof (window.__rts && window.__rts[name]) === 'function', channel, { timeout: 15000 });
      const before = await onBoard(page, 'p_trial_other') && !await page.evaluate(stageHas, CHIP('p_trial'));
      const since = await quiet(page);   // about 11 s: the versions read at the opening are younger than the 30 s they may be used again for
      const asked = state.trialReads;
      state.trials = trials(true);
      await page.evaluate(([name, msg]) => window.__rts[name](msg), [channel, message]);
      await page.clock.fastForward(1600);
      record(how + ' brings in a card whose version was just sent to him', before && since > 0 && since < 25000 && await onBoard(page, 'p_trial') && state.trialReads === asked + 1, (state.trialReads - asked) + ' trial read, ' + Math.round(since / 1000) + ' s after the last one');
      await context.close();
    }
    /* 2. An unsent draft must not freeze the live refresh. */
    {
      const { context, page, state } = await openBoard(browser, server, { rows: [row('p_draft_a')] });
      // The note box of the card on the stage (the only card, so the one shown).
      const ta = page.locator('#svReviewStage').locator('#ta');
      await ta.first().waitFor({ timeout: 12000 });
      await ta.first().fill('a note I have not sent yet');
      await page.mouse.click(5, 5);   // leave the box: the draft stays, the focus goes
      await page.waitForFunction(() => typeof (window.__rts && window.__rts['kasper-cal']) === 'function', null, { timeout: 15000 });
      // Two cards become urgent while the page is open; the realtime channel tells the page.
      state.rows = [row('p_draft_a'), urgent('p_draft_b'), urgent('p_draft_c')];
      await page.evaluate(() => window.__rts['kasper-cal']({}));
      await page.clock.fastForward(50000);
      const arrived = await inUrgent(page, 'p_draft_b') && await inUrgent(page, 'p_draft_c');
      record('with an unsent draft on the board, cards that turn urgent still arrive', arrived);
      // The stage may now show an urgent card first; the draft is kept with its own card.
      await page.locator('#svReviewStage').locator(CHIP('p_draft_a')).first().click().catch(() => {});
      await page.waitForTimeout(600);
      const draftKept = await page.evaluate(() => { const ta = document.getElementById('svReviewStage').shadowRoot.querySelector('#ta'); return !!ta && ta.value === 'a note I have not sent yet'; });
      record('and the unsent draft is still in its box', draftKept);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  const bad = results.filter(r => !r.ok);
  if (bad.length) { console.error('\n' + bad.length + ' check(s) failed: ' + bad.map(r => r.label).join(' | ')); process.exit(1); }
  console.log('\nkasper-board-browser: urgent cards at Kasper Approval reach his screen ✅');
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
