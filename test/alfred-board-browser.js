'use strict';
/*
 * The Alfred review board (the Review Session at /kasper?board=alfred) in a REAL page: it lists only the parts
 * waiting at Alfred Review, shows no other tabs, and its Approve hands a part to Kasper.
 *
 * Run:  node test/alfred-board-browser.js
 *
 * Fully offline: a verified admin identity, the rows the test client would return (the
 * paged read of calendar_posts answered locally), a stand-in for supabase-js whose realtime
 * callback the test fires, everything else answered empty. Nothing reaches a live backend.
 */
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };

function row(id, over) {
  return Object.assign({
    id, client: 'sidneylaruel', name: 'Fixture ' + id, status: 'Alfred Review',
    video_status: 'Alfred Review', graphic_status: 'Client Approval', caption_status: 'Alfred Review', title_status: null,
    asset_url: 'https://example.invalid/v.mp4', thumbnail_url: 'https://example.invalid/t.jpg', caption: 'A caption',
    scheduled_date: '2026-10-05', video_deliverable_id: 'del_v_' + id, graphic_deliverable_id: 'del_g_' + id,
    video_tweaks: '', graphic_tweaks: '', caption_tweaks: '', title_tweaks: '',
    video_status_at: '2026-09-30 19:38:51.555501+00', caption_status_at: '2026-09-30 19:38:52+00', updated_at: '2026-10-01T15:00:00.000Z', order_index: '1',
    kasper_finished_at: null, kasper_closed_at: null,
  }, over || {});
}
const FAKE_SUPABASE = "window.__rts={};window.supabase={createClient:function(){return{channel:function(name){var ch={on:function(t,f,cb){window.__rts[name]=cb;return ch;},subscribe:function(){return ch;}};return ch;},removeChannel:function(){}};}};";

async function openBoard(browser, server, { rows, query, wait }) {
  const writes = [];
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const req = route.request();
    const url = req.url();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/supabase-js/.test(url)) return route.fulfill({ status: 200, contentType: 'application/javascript', headers: cors, body: FAKE_SUPABASE });
    if (/syncview_runtime_flags\?select=value&key=eq\.prod_authority/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify([{ value: { video: 'syncview', graphics: 'syncview' } }]) });
    if (/\/rest\/v1\/calendar_posts\?/.test(url) && !/id\.gt\./.test(url) && req.method() === 'GET') {
      const body = /client=eq\./.test(url) && !/client=eq\.sidneylaruel/.test(url) ? [] : rows;
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    }
    const empty = /\/rest\/v1\//.test(url) ? '[]' : '{}';
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: empty });
  });
  await seedStaffIdentity(context, ADMIN);
  await context.route('**/functions/v1/key-verify', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: 'admin', member: ADMIN }) });
  });
  const page = await context.newPage();
  page.on('request', r => { if (r.method() !== 'GET' && r.method() !== 'OPTIONS') writes.push({ url: r.url(), method: r.method(), body: r.postData() || '' }); });
  await page.goto(`http://127.0.0.1:${server.address().port}/?Kasper=1${query || ''}#kasper`, { waitUntil: 'domcontentloaded' });
  if (!wait) await page.waitForSelector('#kasperReviewBody .kcard, #kasperReviewBody .kasper-empty', { timeout: 20000 });
  return { context, page, writes };
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const results = [];
  const record = (label, ok, note) => { results.push({ label, ok, note }); console.log((ok ? 'ok  ' : 'FAIL') + ' - ' + label + (note ? ' (' + note + ')' : '')); };
  try {
    const rows = [row('p_alfred'), row('p_kasper', { status: 'Kasper Approval', video_status: 'Kasper Approval', caption_status: 'Kasper Approval' }), row('p_tweaks', { status: 'Tweaks Needed', video_status: 'Tweaks Needed', caption_status: 'Tweaks Needed', video_tweaks: JSON.stringify([{ id: 'c1', role: 'kasper', is_tweak: true, round: 1, body: 'Fix', author: 'Kasper', created_at: '2026-10-01T10:00:00Z', done: false }]) })];
    /* Control: Kasper's own board lists his cards, not Alfred's. Since 15 Dec 2026 his tab is always the review page
       (the review_stage_kasper_* switches are permanent), so the list is read from the review page, as the Alfred board's is. */
    {
      const { context, page } = await openBoard(browser, server, { rows, wait: true });
      const ok = await page.locator('button.b-ok').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
      const text = (await page.locator('#rsApp').allInnerTexts()).join('\n');
      record('control: Kasper\'s board lists his card and not the one at Alfred Review', ok && /Fixture p_kasper/.test(text) && !/Fixture p_alfred/.test(text), ok ? '' : 'review page not drawn');
      record('control: Kasper\'s board offers no Approve to Kasper', !/Approve to Kasper/.test(text));
      await context.close();
    }
    /* The Alfred board: Kasper's review page, listing only the cards at Alfred Review. */
    {
      const { context, page, writes } = await openBoard(browser, server, { rows, query: '&board=alfred', wait: true });
      const ok = await page.locator('button.b-ok', { hasText: 'Approve to Kasper' }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
      record('the Alfred board opens Kasper\'s review page with Approve to Kasper', ok);
      const text = (await page.locator('#rsApp').allInnerTexts()).join('\n');
      record('it lists the card at Alfred Review and not Kasper\'s cards', /Fixture p_alfred/.test(text) && !/Fixture p_kasper/.test(text) && !/Fixture p_tweaks/.test(text));
      record('it offers no Approve after tweaks', !/Approve after tweaks/.test(text));
      const drawn = await page.waitForFunction(() => { const r = document.getElementById('svReviewStage').shadowRoot; const i = r.getElementById('poster'); return !!(i && i.complete && i.getAttribute('src') && !i.getBoundingClientRect().width); }, null, { timeout: 8000 }).then(() => true, () => false);
      record('a still that cannot load shows no broken-picture mark', drawn);
      record('the heading carries the whole name for a pointer', await page.locator('#svReviewStage .sd-t h2[data-tip="Fixture p_alfred"]').count() === 1);
      await page.locator('button.b-ok', { hasText: 'Approve to Kasper' }).first().click();
      await page.waitForTimeout(2500);
      const sent = writes.map(w => w.body).join('\n');
      record('Approve writes the part to Kasper Approval, never to the client', /"status":"kasper_approval"/.test(sent) && !/client_approval/.test(sent));
      record('Approve does not stamp Kasper\'s own sign-off', !/"kasper_approved_at":"20/.test(sent));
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
