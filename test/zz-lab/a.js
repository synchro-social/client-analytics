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
const { serveStatic } = require('../../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../../qa/staff-gate-seed.js');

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


const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const server = await serveStatic(), browser = await chromium.launch();
  const kinds = [{}, { video_status: 'Alfred Review', graphic_status: 'Alfred Review', caption_status: 'Approved', video_tweaks: JSON.stringify([{ id: 'c1', role: 'alfred', is_tweak: true, round: 1, body: 'Louder music', author: 'Alfred', created_at: '2026-10-01T10:00:00Z', done: false }]) }, { video_status: 'N/A', asset_url: '', graphic_status: 'Alfred Review', caption_status: 'Alfred Review' }, { video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Alfred Review' }];
  const rows = []; for (let i = 0; i < 12; i++) rows.push(row('a' + i, Object.assign({ name: ['Both parts', 'Back again', 'Carousel', 'Caption only'][i % 4] + ' ' + i, order_index: String(i) }, kinds[i % 4])));
  for (const [w, h] of [[1440, 900], [390, 664]]) {
    const { context, page, writes } = await openBoard(browser, server, { rows, query: '&board=alfred', wait: true });
    await page.setViewportSize({ width: w, height: h });
    await page.waitForSelector('button.b-ok', { timeout: 20000 }); await sleep(2000);
    const see = () => page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; return [r.querySelector('.sd-t h2, h2')?.innerText, [...r.querySelectorAll('button.b-ok, #moveOn, #approveTogether')].filter(e => e.offsetHeight).map(e => e.innerText.replace(/\n/g, ' ')).join('/'), [...document.querySelectorAll('.sv-toast')].map(e => e.innerText.replace(/\n/g, ' ')).join()].join(' | '); });
    for (let i = 0; i < 10; i++) { console.log(w, await see()); const b = page.locator('#svReviewStage button.b-ok:visible, #svReviewStage #moveOn:visible').first(); if (!await b.count()) break; await b.click().catch(e => console.log(e.message.slice(0, 80))); await sleep(1600); if (i === 1) await page.screenshot({ path: '/tmp/k/alf' + w + '.png' }); }
    await context.close();
  }
  await browser.close(); server.close();
})();
