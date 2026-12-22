'use strict';
/*
 * Saves on the Alfred board that must not read as "Not saved" when they were saved, and must not be refused for
 * the wrong reason (3 Dec 2026).
 *
 *   1. Approve to Kasper on a video or thumbnail commits the part's status natively first (the database puts it on the
 *      Calendar card at once). When only the card save after it fails, the approval stands: no error on the part, the
 *      part stays at Kasper Approval, no NOT saved alert. A caption approval has no native status, so a failed card
 *      save there is still a failure (control).
 *   2. The refused save re-check judges a part against the status it waits at on this board: Alfred Review on Alfred's
 *      board, Kasper Approval on Kasper's. Alfred's change request on a card that moved meanwhile was refused as
 *      "it was not at Kasper Approval".
 *
 * Run:  node test/alfred-board-saves-browser.js
 *
 * Fully offline: a verified admin identity, the fictional test client's rows answered locally, the write functions
 * answered locally. Nothing reaches a live backend.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
const FAKE_SUPABASE = "window.__rts={};window.supabase={createClient:function(){return{channel:function(name){var ch={on:function(t,f,cb){window.__rts[name]=cb;return ch;},subscribe:function(){return ch;}};return ch;},removeChannel:function(){}};}};";
const DISPLAY = { kasper_approval: 'Kasper Approval', tweak: 'Tweaks Needed', client_approval: 'Client Approval', alfred_review: 'Alfred Review' };

function row(id) {
  return {
    id, client: 'sidneylaruel', name: 'Fixture ' + id, status: 'Alfred Review',
    video_status: 'Alfred Review', graphic_status: 'Alfred Review', caption_status: 'Alfred Review', title_status: null,
    asset_url: 'https://example.invalid/v.mp4', thumbnail_url: 'https://example.invalid/t.jpg', caption: 'A caption',
    scheduled_date: '2026-12-14', video_deliverable_id: 'del_v_' + id, graphic_deliverable_id: 'del_g_' + id,
    video_tweaks: '', graphic_tweaks: '', caption_tweaks: '', title_tweaks: '',
    video_status_at: '2026-12-03 19:38:51+00', graphic_status_at: '2026-12-03 19:38:51+00', caption_status_at: '2026-12-03 19:38:52+00',
    updated_at: '2026-12-03T15:00:00.000Z', order_index: '1', kasper_finished_at: null, kasper_closed_at: null,
  };
}

async function openBoard(browser, server, { cardSaveFails }) {
  const rows = [row('p_a')];
  const writes = [];
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const json = (route, body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const req = route.request(); const url = req.url();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/supabase-js/.test(url)) return route.fulfill({ status: 200, contentType: 'application/javascript', headers: cors, body: FAKE_SUPABASE });
    if (/syncview_runtime_flags/.test(url)) {
      if (/prod_authority/.test(url)) return json(route, [{ value: { video: 'syncview', graphics: 'syncview' } }]);
      if (/calendar_upsert_ef_clients/.test(url)) return json(route, [{ key: 'calendar_upsert_ef_clients', value: { clients: ['sidneylaruel'] } }]);
      if (/calendar_card_write_clients/.test(url)) return json(route, [{ key: 'calendar_card_write_clients', value: { all: true } }]);
      return json(route, []);
    }
    if (/functions\/v1\/production-write/.test(url)) {
      const b = JSON.parse(req.postData() || '{}');
      writes.push({ kind: 'status', body: b });
      // The database's own bridge puts a committed status on the Calendar card at once.
      rows[0][(/^del_g_/.test(b.id) ? 'graphic' : 'video') + '_status'] = DISPLAY[b.status] || b.status;
      rows[0].updated_at = new Date().toISOString();
      return json(route, { ok: true, native_committed: true, row: { id: b.id, status: b.status } });
    }
    if (/functions\/v1\/(calendar-card-write|calendar-upsert)/.test(url)) {
      const b = JSON.parse(req.postData() || '{}');
      writes.push({ kind: 'card', body: b.post });
      if (cardSaveFails) return json(route, { ok: false, error: 'Card save failed in the fixture.' }, 400);   // refused: a 500 is tried again for a minute (864)
      Object.assign(rows[0], b.post, { updated_at: new Date().toISOString() });
      return json(route, { ok: true, post: Object.assign({}, rows[0]) });
    }
    if (/\/rest\/v1\/calendar_posts\?/.test(url) && req.method() === 'GET') {
      return json(route, /client=eq\./.test(url) && !/client=eq\.sidneylaruel/.test(url) ? [] : rows);
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
  });
  markProductionWriteMocked(context);
  await seedStaffIdentity(context, ADMIN);
  await context.route('**/functions/v1/key-verify', r => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: cors })
    : json(r, { ok: true, role: 'admin', member: ADMIN }));
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/?Kasper=1&board=alfred#kasper`, { waitUntil: 'domcontentloaded' });
  await page.locator('button.b-ok').first().waitFor({ timeout: 25000 });
  return { context, page, rows, writes };
}

async function approve(page, part) {
  const { pickReviewPart } = require('./fixtures/review-stage-fixture.js');
  await pickReviewPart(page, part);
  await page.locator(`button.b-ok[data-ok="${part}"]`).first().click();
  await page.waitForFunction(p => { const it = _kasperState.items.find(x => x.post.id === 'p_a'); return !it || !it._saving || !it._saving[p]; }, part, { timeout: 30000 });
  await page.waitForTimeout(500);
  return page.evaluate(p => {
    const it = _kasperState.items.find(x => x.post.id === 'p_a');
    const alerts = Object.keys(_kasperState.saveAlerts || {}).length;
    return { error: it && it._errors ? it._errors[p] : null, status: it ? it.post[p + '_status'] : null, alerts };
  }, part);
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const results = [];
  const record = (label, ok, note) => { results.push({ label, ok }); console.log((ok ? 'ok  ' : 'FAIL') + ' - ' + label + (note ? ' (' + note + ')' : '')); };
  try {
    {
      const { context, page, rows, writes } = await openBoard(browser, server, { cardSaveFails: true });
      const r = await approve(page, 'graphic');
      record('thumbnail approval sent the native status', writes.some(w => w.kind === 'status' && w.body.status === 'kasper_approval' && /^del_g_/.test(w.body.id)));
      record('the card save after it failed in the fixture', writes.some(w => w.kind === 'card'));
      record('a committed thumbnail approval is not shown as Not saved', !r.error, JSON.stringify(r));
      record('the part stays at Kasper Approval on screen and on the server', r.status === 'Kasper Approval' && rows[0].graphic_status === 'Kasper Approval');
      record('no NOT saved alert for it', r.alerts === 0);
      const c = await approve(page, 'caption');
      record('control: a caption approval whose card save failed is still shown as failed', !!c.error && c.alerts >= 1, JSON.stringify(c));
      await context.close();
    }
    {
      const { context, page } = await openBoard(browser, server, { cardSaveFails: false });
      const r = await approve(page, 'video');
      record('control: a video approval that saves cleanly shows no error', !r.error && r.status === 'Kasper Approval', JSON.stringify(r));
      const judge = await page.evaluate(() => {
        const wire = { id: 'p_a', caption_status: 'Tweaks Needed' };
        const base = { caption_status: 'Alfred Review' };
        const fresh = { caption_status: 'Alfred Review', updated_at: '2026-12-03T23:14:13Z' };
        const alfred = _kasperJudgeConflict(wire, base, fresh);
        window.__svAlfredBoard = false;
        const kasper = _kasperJudgeConflict(wire, base, fresh);
        const sentence = _kasperConflictSentence([{ field: 'caption_status', mine: 'Tweaks Needed', theirs: 'Tweaks Needed', was: 'Kasper Approval' }]);
        window.__svAlfredBoard = true;
        const alfredSentence = _kasperConflictSentence([{ field: 'caption_status', mine: 'Tweaks Needed', theirs: 'Client Approval', was: 'Kasper Approval' }]);
        return { alfred, kasper, sentence, alfredSentence };
      });
      record('Alfred board: a change request on a part still at Alfred Review is sent on the re-check', judge.alfred.send.includes('caption_status') && !judge.alfred.conflicts.length, JSON.stringify(judge.alfred));
      record('Kasper board: the same part not at Kasper Approval is still refused', judge.kasper.conflicts.length === 1, JSON.stringify(judge.kasper));
      record('the refusal names the board\'s own status', /not at Alfred Review/.test(judge.alfredSentence) && !/not at Kasper Approval/.test(judge.sentence), judge.alfredSentence);
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter(r => !r.ok);
  if (failed.length) { console.error(failed.length + ' of ' + results.length + ' checks failed'); process.exit(1); }
  console.log('all ' + results.length + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
