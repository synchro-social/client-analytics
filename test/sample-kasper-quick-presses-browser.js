'use strict';
/*
 * KASPER'S ANSWERS ON A SAMPLE AT A BAD MOMENT (bug hunt, 24 Dec 2026). Real browser, fully offline, the shared
 * review-stage backend plus one fictional sample with two parts.
 *  quick    the thumbnail approved while the video's approval is still being saved: both land. FAILED BEFORE: the second
 *           was refused with "Reload before another action".
 *  leave    an approval, then a refresh before anything left: it lands once. FAILED BEFORE: gone without a word.
 *  changed  the same, and the part is somewhere else by then: nothing is approved.
 *  close    Close pressed, then a refresh: the sample stays closed.
 * One case: ONLY=quick
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { SLUG, CLIENT, FRAME, STAFF, open, inS, sleep } = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(60); } return false; }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const T = '2026-10-10T12:00:00.000Z';

async function goKasper(t) {
  await t.page.goto(t.origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
  await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
  await t.page.waitForFunction(() => { const r = (document.getElementById('svReviewStage') || {}).shadowRoot; return !!(r && r.querySelectorAll('#l2g .pn').length); }, null, { timeout: 30000 });
}
async function openSample(t) {
  await t.page.waitForFunction(() => { const r = document.getElementById('svReviewStage').shadowRoot; return [...r.querySelectorAll('[data-id], [data-pid], button, a')].some(e => /Fixture sample one/.test(e.textContent || '')); }, null, { timeout: 20000 });
  await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; [...r.querySelectorAll('[data-id], [data-pid], button, a')].find(e => /Fixture sample one/.test(e.textContent || '')).click(); });
  await inS(t.page, '[data-ok="video"]').first().waitFor({ timeout: 8000 });
}

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const run = async (name, fn) => {
    if (process.env.ONLY && process.env.ONLY !== name) return;
    console.log('--- ' + name + ' ---');
    const t = await open(browser, 'http://127.0.0.1:' + server.address().port, { stage: 'kasper', flags: 'on', staff: STAFF, layout2: true, samples: true, linkedParts: true, mergeComments: true, nativeReceipts: true });
    t.origin = 'http://127.0.0.1:' + server.address().port;
    const row = t.sample = { id: 'sx1', client: SLUG, name: 'Fixture sample one', status: 'Kasper Approval', order_index: 1, updated_at: T, video_status: 'Kasper Approval', graphic_status: 'Kasper Approval',
      asset_url: FRAME, thumbnail_url: FRAME, video_deliverable_id: 'del_sx1', graphic_deliverable_id: 'del_sx2', video_tweaks: '[]', graphic_tweaks: '[]', comments: [], graphic_comments: [] };
    t.slow = 0; t.cut = false; t.saves = [];
    for (const [id, team] of [['del_sx1', 'video'], ['del_sx2', 'graphics']]) t.state.nativeRows[id] = { id, card_id: 'sx1', client_slug: SLUG, team, status: 'kasper_approval', updated_at: T, status_at: T };
    const say = (route, body) => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    await t.page.route('**/rest/v1/sample_reviews**', async route => { const cut = t.cut; if (t.slow) await sleep(t.slow); return cut ? route.abort().catch(() => {}) : say(route, [row]); });
    await t.page.route('**/functions/v1/sample-review-upsert', async route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const sent = JSON.parse(route.request().postData() || '{}').sample || {}, cut = t.cut;
      if (t.slow) await sleep(t.slow);
      if (cut) return route.abort().catch(() => {});
      t.saves.push(sent);
      Object.assign(row, sent, { updated_at: new Date().toISOString() });
      return say(route, { ok: true, sample: row });
    });
    try {
      await goKasper(t); await openSample(t);
      await fn(t);
      expect(!t.errors.length, name + ': no page errors (' + t.errors.join(' | ') + ')');
    } catch (e) { expect(false, name + ' stopped: ' + String(e && e.message || e).split('\n')[0]); }
    finally { await t.ctx.close(); }
  };
  const press = (t, part) => inS(t.page, '[data-ok="' + part + '"]').first().click();
  const said = (t, re) => t.page.evaluate(src => new RegExp(src).test(document.body.innerText + document.getElementById('svReviewStage').shadowRoot.textContent), re.source);
  const statuses = t => t.state.gateway.map(b => { try { return JSON.parse(b); } catch (e) { return {}; } }).filter(b => b.operation === 'status' && !b.reconcile_only && /del_sx/.test(b.id));
  const cutOff = async (t, press) => { t.slow = 400; t.cut = true; await press(); await sleep(150); await t.page.goto('about:blank'); await sleep(500); t.slow = 0; t.cut = false; };
  try {
    await run('quick', async t => {
      t.slow = 700;
      await press(t, 'video'); await sleep(900); await press(t, 'graphic');
      const both = await until(() => t.sample.video_status === 'Client Approval' && t.sample.graphic_status === 'Client Approval', 12000);
      expect(both, 'quick: both parts land (video ' + t.sample.video_status + ', thumbnail ' + t.sample.graphic_status + ')');
      expect(!await said(t, /Reload before another action/), 'quick: nothing asks for a reload');
      await sleep(900);
      expect(t.sample.status === 'Client Approval' && statuses(t).length === 2, 'quick: each is saved once, and the sample as a whole follows (' + t.sample.status + ', ' + statuses(t).length + ')');
    });
    await run('leave', async t => {
      await cutOff(t, () => press(t, 'video'));
      expect(t.sample.video_status === 'Kasper Approval', 'leave: the page was gone before anything reached the server');
      await goKasper(t);
      expect(await until(() => t.sample.video_status === 'Client Approval', 12000), 'leave: the approval lands by itself (' + t.sample.video_status + ')');
      await sleep(1200);
      expect(statuses(t).length === 1 && t.sample.graphic_status === 'Kasper Approval', 'leave: once, and only that part (' + statuses(t).length + ')');
    });
    await run('changed', async t => {
      await cutOff(t, () => press(t, 'video'));
      t.sample.video_status = t.sample.status = 'Tweaks Needed'; t.sample.updated_at = new Date().toISOString(); t.state.nativeRows.del_sx1.status = 'tweak';
      await goKasper(t); await sleep(4000);
      expect(t.sample.video_status === 'Tweaks Needed' && !statuses(t).length, 'changed: a part that moved on is not approved');
    });
    await run('change', async t => {
      const ids = t => JSON.stringify([t.sample.comments, t.sample.video_tweaks]).split('Cut the pause').length - 1;
      await cutOff(t, async () => {
        await inS(t.page, '[data-chg="video"]').first().click();
        const box = inS(t.page, 'textarea:visible').last();
        await box.fill('Cut the pause'); await box.press('Control+Enter');
      });
      expect(t.sample.video_status === 'Kasper Approval' && !ids(t), 'change: it had not reached the server');
      await goKasper(t);
      expect(await until(() => t.sample.video_status === 'Tweaks Needed' && ids(t), 12000), 'change: the part is at Tweaks Needed with the words (' + t.sample.video_status + ', ' + ids(t) + ')');
      const n = ids(t); await sleep(1500);
      expect(ids(t) === n && statuses(t).length === 1, 'change: once (' + n + ', ' + statuses(t).length + ')');
    });
    await run('message', async t => {
      const times = () => JSON.stringify([t.sample.comments, t.sample.video_tweaks, t.sample.graphic_tweaks, t.sample.graphic_comments]).split('One question').length - 1;
      await cutOff(t, async () => { await inS(t.page, '#ta').first().click(); await t.page.keyboard.type('One question'); await t.page.keyboard.press('Enter'); });
      expect(!times(), 'message: it had not reached the server');
      await goKasper(t);
      expect(await until(times, 12000), 'message: it is on the sample');
      await sleep(1500);
      expect(times() === 1 && t.sample.video_status === 'Kasper Approval', 'message: once, and no part moved (' + times() + ', ' + t.sample.video_status + ')');
    });
    await run('close', async t => {
      await cutOff(t, async () => { await inS(t.page, '#closeBtn').first().click(); });
      expect(!t.sample.kasper_closed_at, 'close: it had not reached the server');
      await goKasper(t);
      expect(await until(() => !!t.sample.kasper_closed_at, 12000), 'close: the sample is closed after all');
    });
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });
