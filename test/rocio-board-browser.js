'use strict';
/*
 * The two bot boards (the Review Session at /graphics_review and /video_review) in a REAL page. The graphics one lists
 * only GRAPHIC parts waiting at Rocio Approval, the video one only VIDEO parts at Video Review; Approve on either hands
 * that part on to For SMM Approval, and anyone on the team may open them. &board=rocio, the first form, still works.
 *
 * Run:  node test/rocio-board-browser.js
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

async function openBoard(browser, server, { rows, query, wait, who }) {
  const ME = who || ADMIN;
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
  await seedStaffIdentity(context, ME);
  await context.route('**/functions/v1/key-verify', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: ME.role, member: ME }) });
  });
  const page = await context.newPage();
  page.on('request', r => { if (r.method() !== 'GET' && r.method() !== 'OPTIONS') writes.push({ url: r.url(), method: r.method(), body: r.postData() || '' }); });
  await page.goto(`http://127.0.0.1:${server.address().port}/?Kasper=1${query || ''}#kasper`, { waitUntil: 'domcontentloaded' });
  if (!wait) await page.waitForSelector('#kasperReviewBody .kcard, #kasperReviewBody .kasper-empty', { timeout: 20000 });
  return { context, page, writes };
}
const there = (page, id) => page.waitForFunction(i => !!document.querySelector('.kcard[data-kasper-pid="' + i + '"]'), id, { timeout: 12000 }).then(() => true, () => false);
const ids = page => page.$$eval('.kcard[data-kasper-pid]', els => els.map(e => e.getAttribute('data-kasper-pid')));

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const results = [];
  const record = (label, ok, note) => { results.push({ label, ok, note }); console.log((ok ? 'ok  ' : 'FAIL') + ' - ' + label + (note ? ' (' + note + ')' : '')); };
  try {
    const rows = [
      row('p_rocio', { status: 'Rocio Approval', video_status: 'Approved', graphic_status: 'Rocio Approval', caption_status: 'Approved', graphic_url: 'https://example.invalid/g.png' }),
      row('p_alfred'),
      row('p_botvideo', { status: 'Video Review', video_status: 'Video Review', graphic_status: 'Approved', caption_status: 'Approved' }),
      row('p_vidonly', { status: 'Rocio Approval', video_status: 'Rocio Approval', graphic_status: 'Approved', caption_status: 'Approved' }),
    ];
    const { context, page, writes } = await openBoard(browser, server, { rows, query: '&board=rocio', wait: true });
    const ok = await page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
    record('the Rocio board opens the review page with Approve to SMM', ok);
    const text = (await page.locator('#rsApp').allInnerTexts()).join('\n');
    record('it lists the graphic waiting at Rocio Approval', /Fixture p_rocio/.test(text));
    record('it does not list Alfred cards or non-graphic parts', !/Fixture p_alfred/.test(text) && !/Fixture p_vidonly|Fixture p_botvideo/.test(text));
    record('it offers no Approve after tweaks', !/Approve after tweaks/.test(text));
    await page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().click();
    await page.waitForTimeout(2500);
    const sent = writes.map(w => w.body).join('\n');
    record('Approve writes the graphic to SMM approval, never on to Kasper or the client', /smm_approval|For SMM Approval/.test(sent) && !/kasper_approval|client_approval/.test(sent), sent.slice(0, 200));
    await context.close();
    {
      const v = await openBoard(browser, server, { rows, query: '&board=video', wait: true });
      const up = await v.page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
      const said = (await v.page.locator('#rsApp').allInnerTexts()).join('\n');
      record('the video board lists the edit bot\'s video at Video Review and nothing else', up && /Fixture p_botvideo/.test(said) && !/Fixture p_(rocio|alfred|vidonly)/.test(said));
      record('it offers no Approve after tweaks either', !/Approve after tweaks/.test(said));
      await v.page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().click();
      await v.page.waitForTimeout(2500);
      const out = v.writes.map(w => w.body).join('\n');
      record('its Approve writes the video to SMM approval, never on to Kasper or the client', /smm_approval|For SMM Approval/.test(out) && !/kasper_approval|client_approval/.test(out), out.slice(0, 200));
      await v.context.close();
    }
    {
      // A video the board sent back once and that is back: it says so, "Message the team" stays after the answer, and with nothing else waiting no "Next post" is offered.
      const back = rows.map(r => r.id !== 'p_botvideo' ? r : Object.assign({}, r, { video_tweaks: JSON.stringify([{ id: 'n1', body: 'Shorter start, please.', role: 'smm', author: 'QA Smm', is_tweak: true, done: true, audience: 'internal', created_at: '2026-09-29T10:00:00.000Z' }]) }));
      const v = await openBoard(browser, server, { rows: back, query: '&board=video', wait: true });
      await v.page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().waitFor({ timeout: 20000 });
      const said = (await v.page.locator('#rsApp').allInnerTexts()).join('\n');
      record('a video that came back after a change says so, not "First review"', /Back after tweaks, round 2/.test(said) && !/First review/.test(said), (said.match(/Back after[^\n]*|First review/) || [''])[0]);
      const box = () => v.page.locator('#rsApp textarea#ta').getAttribute('placeholder', { timeout: 4000 }).catch(() => '');
      const before = await box();
      await v.page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().click();
      await v.page.waitForTimeout(1500);
      const after = await box(), words = (await v.page.locator('#rsApp').allInnerTexts()).join('\n');
      record('the message box keeps its name after the answer', before === 'Message the team' && (!after || after === before), before + ' / ' + after);
      record('with nothing else waiting there is no "Next post"', !/Next post/.test(words));
      await v.context.close();
    }
    for (const who of [{ id: 'qa_smm', name: 'QA Smm', role: 'smm', team: null }, { id: 'qa_editor', name: 'QA Editor', role: 'creative', team: 'video' }, { id: 'qa_designer', name: 'QA Designer', role: 'creative', team: 'graphics' }]) {
      for (const board of ['graphics', 'video']) {
        const d = await openBoard(browser, server, { rows, query: '&board=' + board, wait: true, who });
        const opened = await d.page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
        record(who.name + ' can open the ' + board + ' board', opened);
        await d.context.close();
      }
    }
    /* A designer (not an admin) opens Rocio's board, but not Kasper's page or Alfred's board. */
    const DESIGNER = { id: 'qa_designer', name: 'QA Designer', role: 'creative', team: 'graphics' };
    {
      const d = await openBoard(browser, server, { rows, query: '&board=rocio', wait: true, who: DESIGNER });
      const opened = await d.page.locator('button.b-ok', { hasText: 'Approve to SMM' }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
      record('a designer can open Rocio\'s board', opened);
      await d.context.close();
      for (const q of ['&board=alfred', '']) {
        const k = await openBoard(browser, server, { rows, query: q, wait: true, who: DESIGNER });
        await k.page.waitForTimeout(4000);
        const onKasper = await k.page.evaluate(() => /kasper/.test(location.hash) && !!document.querySelector('#kasperContent .kcard, #rsApp button.b-ok'));
        record('a designer cannot open ' + (q || 'Kasper\'s page'), !onKasper);
        await k.context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter(r => !r.ok);
  if (failed.length) { console.error(failed.length + ' of ' + results.length + ' checks failed'); process.exit(1); }
  console.log('all ' + results.length + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
