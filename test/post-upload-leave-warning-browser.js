'use strict';
// Leaving SyncView while the Post tab is still uploading (the owner, 29 Dec 2026). Opens the real page offline and proves,
// on the TikTok and on the Instagram side:
//   1. a video only picked does not make the browser ask, and neither does a post that has gone;
//   2. a refresh during the upload asks first; "stay" lets the post go out, once, as it was written;
//   3. another page of SyncView does not stop the upload: it still asks there, and the post goes out;
//   4. a new version of the site never reloads the tab over an upload, or over a post that did not go (350);
//   5. after Cancel and after a failed upload nothing asks any more.
// Every backend answer is local; nothing reaches Post for Me.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const TEST_CLIENT = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '070-core-client-names.js.part'), 'utf8').match(/'[^']+'/g) || [])
  .map(q => q.slice(1, -1)).find(n => n.toLowerCase().replace(/[^a-z]/g, '') === 'sidneylaruel');
assert.ok(TEST_CLIENT, 'the test client is on the roster');
const csv = (v) => '"' + String(v).replace(/"/g, '""') + '"';
const CLIENTS_CSV = ['client_name,postforme_account_id,postforme_instagram_account_id', [TEST_CLIENT, 'spc_fixtureTikTok0001', 'spc_fixtureInstagram01'].map(csv).join(',')].join('\r\n') + '\r\n';

const SIDES = [
  { name: 'TikTok', state: 'tkState', file: '#tkFile', title: '#tkTitle', submit: '#tkSubmit', cancel: '#tkFormCol .tk-submit-bar .tk-mini-btn' },
  { name: 'Instagram', state: 'igState', file: '#igFile', title: '#igTitle', submit: '#igSubmit', cancel: '#igAbort' },
];

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const ok = (v, what) => { assert.ok(v, what); checks++; };
  try {
    for (const side of SIDES) {
      const say = (what) => side.name + ': ' + what;
      const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
      const creates = [];
      let puts = [];      // uploads waiting for the test to let them end
      await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
        const req = route.request(); const url = req.url();
        const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(obj) });
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        if (req.resourceType() === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', headers: cors, body: '' });
        if (/key-verify/.test(url)) return json({ ok: true, role: 'admin', member: ADMIN });
        if (/\/gviz\/tq/.test(url)) return route.fulfill({ status: 200, contentType: 'text/csv', headers: cors, body: new URL(url).searchParams.get('sheet') === 'Clients Info' ? CLIENTS_CSV : 'col\r\n' });
        if (/syncview_runtime_flags/.test(url) && /tiktok/i.test(decodeURIComponent(url))) return json([{ value: { source: 'supabase' } }]);
        if (/functions\/v1\/(tiktok|instagram)-upload\b/.test(url)) {
          const body = JSON.parse(req.postData() || '{}');
          if (body.action === 'mint') return json({ ok: true, upload_url: 'https://storage.fixture.test/put/1', media_url: 'https://data.postforme.dev/m/1' });
          if (body.action === 'create') { creates.push(body); return json({ ok: true, id: body.idempotencyKey, status: 'processing', row: { id: body.idempotencyKey, client: body.clientName, title: body.title, status: 'processing', created_at: new Date().toISOString(), error: '' } }); }
          return json({ ok: true, rows: [] });
        }
        if (/storage\.fixture\.test/.test(url)) { puts.push((status) => route.fulfill({ status, headers: cors, body: '' }).catch(() => {})); return; }
        if (/n8n\.cloud/.test(url)) return json([]);
        return json(/\/rest\/v1\//.test(url) ? [] : { ok: true });
      });
      await seedStaffIdentity(context, ADMIN);
      const page = await context.newPage();
      const errors = [], asked = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => { asked.push(d.type()); d.dismiss(); });       // "stay on the page"
      const asks = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      const held = () => page.evaluate(() => window.svWouldLoseWork());
      const sending = () => page.evaluate(s => window.eval(s).submitting, side.state);
      const until = async (fn, what) => { const end = Date.now() + 15000; while (!await fn()) { if (Date.now() > end) throw new Error('never: ' + say(what)); await page.waitForTimeout(40); } };
      const closeNotice = async () => { if (await page.locator('#confirmOverlay.active').count()) { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('#confirmOverlay.active')); } };
      const attach = async (caption) => {      // a video that did not go is still there
        if (await page.locator(side.file).count()) await page.setInputFiles(side.file, { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not really a video ' + caption) });
        await page.fill(side.title, caption);
      };
      const start = async (caption) => { await attach(caption); puts = []; await page.click(side.submit); await until(() => puts.length, 'the upload starts'); };
      const end = async (status) => { puts.forEach(go => go(status)); await until(async () => !await sending(), 'the upload ends'); await closeNotice(); };

      await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
      if (side.name === 'TikTok') {
        await page.click('#tkPlatTiktok');
        await page.fill('#tkClientInput', TEST_CLIENT);
        await page.press('#tkClientInput', 'Enter');
        await page.waitForSelector('[data-tk-picked-client]');
      } else {
        await page.click('#tkPlatInstagram');
        await page.waitForSelector('#igFormCol:not([hidden])');
        await page.click('#igClientBtn');
        await page.click(`#igClientMenu [data-sv-select-option][data-value=${JSON.stringify(TEST_CLIENT)}]`);
      }

      // ---- 1 and 2
      await attach('Kept by staying');
      ok(!await asks(), say('a video only picked: leaving does not ask'));
      await start('Kept by staying');
      ok(await held(), say('a new version does not reload the tab during an upload'));
      await page.evaluate(() => { window.__same = true; setTimeout(() => location.reload(), 0); });
      await until(() => asked.length, 'the browser asks');
      ok(asked.join() === 'beforeunload', say('a refresh during the upload asks first'));
      await page.waitForTimeout(300);
      ok(await page.evaluate(() => window.__same === true) && await sending(), say('staying keeps the page and the upload'));
      await end(200);
      ok(creates.length === 1 && creates[0].title === 'Kept by staying', say('and the post goes out, once'));
      ok(!await asks(), say('once it has gone, leaving does not ask'));
      ok(!await held(), say('nor is the reload for a new version held'));

      // ---- 3
      await start('Finished elsewhere');
      await page.evaluate(() => navTo('calendar'));
      await page.waitForFunction(() => !document.querySelector('.tk-page'));
      ok(await sending() && await asks(), say('on another page of SyncView the upload goes on, and leaving asks'));
      ok(await held(), say('the tab does not reload itself there either'));
      await end(200);
      ok(creates.length === 2 && creates[1].title === 'Finished elsewhere' && creates[1].clientName === TEST_CLIENT, say('the post goes out from there, as it was written'));
      ok(!await asks(), say('and then leaving does not ask'));
      await page.evaluate(() => navTo('tiktok-upload'));
      await page.waitForSelector(side.submit);

      // ---- 5, and the second half of 4
      await start('Cancelled');
      await page.click(side.cancel);
      await until(async () => !await sending(), 'Cancel ends it');
      ok(!await asks(), say('after Cancel, leaving does not ask'));
      await start('Refused');
      await end(500);
      ok(!await asks(), say('after a failed upload, leaving does not ask'));
      ok(await held(), say('but the tab does not reload itself over the reason it failed'));
      ok(creates.length === 2, say('nothing else was posted'));
      assert.deepEqual(errors, [], say('no page errors')); checks++;
      await context.close();
    }
    console.log(`post-upload-leave-warning-browser: ${checks} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
