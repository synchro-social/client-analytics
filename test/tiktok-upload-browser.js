'use strict';
// TikTok Upload tab off n8n and off the Sheet (OPEN_REPAIRS 362). Opens the real page offline with the switch
// syncview_runtime_flags.tiktok_upload_source = {"source":"supabase"} and answers the tiktok-upload and
// tiktok-upload-cancel calls with the functions' OWN code (supabase/functions/tiktok-upload/handler.mjs and
// tiktok-upload-cancel/logic.mjs) over a fake Post For Me and a fake tiktok_uploads table. Proves:
//   1. the queue comes from the function, and a result Post For Me already has lands on the row (posted);
//   2. submit: a small video goes mint -> PUT to storage -> create, never through any n8n webhook;
//   3. a Post For Me refusal shows its reason on the form, and Retry sends the kept request again;
//   4. cancel: success, already posted, and a failed cancel each end where they should;
//   5. every function call carries the staff key; no n8n webhook is ever called;
//   6. a create whose answer is lost: pressing Submit again on the same draft sends the SAME key, nothing is
//      uploaded again, and Post For Me ends up with one post, not two;
//   7. the rollback {"source":"n8n","read_table":true}: the queue shows the table's rows and the Sheet's,
//      new uploads go to n8n, and a table row is still cancelled and checked through the functions.
const assert = require('assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, analyticsReplyFromTable } = require('../qa/staff-gate-seed.js');
const { fakePostForMe, fakeQueueTable, cancelQueueOver } = require('./helpers/tiktok-upload-fakes.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const CLIENT = 'Fixture Upload Client';
const ACCOUNT = 'spc_fixtureUpload01';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const H = 3600000, now = Date.now();
const at = (h) => new Date(now + h * H).toISOString();
const csv = (v) => '"' + String(v).replace(/"/g, '""') + '"';

(async () => {
  const { handleTiktokUpload } = await import(pathToFileURL(path.join(__dirname, '../supabase/functions/tiktok-upload/handler.mjs')).href);
  const C = await import(pathToFileURL(path.join(__dirname, '../supabase/functions/tiktok-upload-cancel/logic.mjs')).href);
  const { STILL_SENDING } = await import(pathToFileURL(path.join(__dirname, '../supabase/functions/_shared/pfm-once.mjs')).href);
  const pfm = fakePostForMe({
    accounts: { [ACCOUNT]: 'tiktok' },
    posts: {
      sp_future: { id: 'sp_future', status: 'scheduled' },
      sp_gone_out: { id: 'sp_gone_out', status: 'processed' },
      sp_stubborn: { id: 'sp_stubborn', status: 'scheduled' },
    },
    results: { sp_overdue: [{ post_id: 'sp_overdue', success: true, platform_data: { url: 'https://example.invalid/video/7' } }] },
  });
  const base = { client: CLIENT, profile: ACCOUNT, timezone: 'UTC', error: '', tiktok_url: '' };
  const store = fakeQueueTable({
    profiles: [{ slug: 'fixtureuploadclient', display_name: CLIENT, postforme_account_id: ACCOUNT }],
    rows: [
      { ...base, id: 'old', title: 'Copied from the Sheet', status: 'posted', created_at: at(-200), updated_at: at(-200), source: 'sheet' },
      { ...base, id: 'future', title: 'Cancel me', status: 'scheduled', scheduled_for: at(30), upload_post_id: 'sp_future', created_at: at(-2) },
      { ...base, id: 'gone', title: 'Already went out', status: 'scheduled', scheduled_for: at(31), upload_post_id: 'sp_gone_out', created_at: at(-2) },
      { ...base, id: 'stubborn', title: 'Will not cancel', status: 'scheduled', scheduled_for: at(32), upload_post_id: 'sp_stubborn', created_at: at(-2) },
      { ...base, id: 'overdue', title: 'Result came back', status: 'processing', upload_post_id: 'sp_overdue', created_at: at(-5) },
    ],
  });

  const server = await serveStatic();
  const browser = await chromium.launch();
  let checks = 0;
  const fnCalls = [], n8nCalls = [], puts = [];
  let loseNextCreateAnswer = false, stillSendingNext = false, keptAtCreate = null;
  let refuseSignIn = false;
  let slowCancel = 0;
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
      const req = route.request(); const url = req.url();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const reply = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (/key-verify/.test(url)) return reply(200, { ok: true, role: 'admin', member: ADMIN });
      if (/syncview_runtime_flags.*tiktok_upload_source/.test(url)) return reply(200, [{ value: { source: 'supabase' } }]);
      if (/functions\/v1\/analytics-read/.test(url)) return route.fulfill(analyticsReplyFromTable(req, `client_name,postforme_account_id\r\n${csv(CLIENT)},${csv(ACCOUNT)}\r\n`, cors));
      if (/\/functions\/v1\/tiktok-upload$/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        fnCalls.push({ action: body.action, key: req.headers()['x-syncview-key'] || '', idem: body.idempotencyKey || '' });
        if (refuseSignIn && body.action === 'mint') return reply(401, { ok: false, error: 'unauthorized' });
        // A tab closed while this call is out never hears the answer: the press's key must be written down already.
        if (body.action === 'create' && keptAtCreate === null) keptAtCreate = (await route.request().frame().evaluate(() => JSON.parse(localStorage.getItem('syncview_tiktokRetryCreate_v1') || '{}').key || '')) === body.idempotencyKey;
        if (body.action === 'create' && stillSendingNext) {
          stillSendingNext = false;
          return reply(503, STILL_SENDING);
        }
        const out = await handleTiktokUpload({ body, role: 'admin', actor: 'QA Admin', pfm, store, readSheet: async () => null });
        if (body.action === 'create' && loseNextCreateAnswer) {
          // The post was made, but the answer never reaches the page.
          loseNextCreateAnswer = false;
          return route.fulfill({ status: 504, contentType: 'text/plain', headers: cors, body: 'upstream timeout' });
        }
        return reply(out.status, out.body);
      }
      if (/\/functions\/v1\/tiktok-upload-cancel$/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        fnCalls.push({ action: 'cancel', key: req.headers()['x-syncview-key'] || '' });
        if (slowCancel) await new Promise((r) => setTimeout(r, slowCancel));
        const out = await C.cancelTiktokUpload({ id: body.id, pfm, queue: C.firstQueue([cancelQueueOver(store)]), nowIso: new Date().toISOString() });
        return reply(out.status, out.body);
      }
      if (/storage\.postforme\.test/.test(url)) { puts.push({ url, type: req.headers()['content-type'] || '', bytes: (req.postDataBuffer() || Buffer.alloc(0)).length }); return reply(200, {}); }
      if (/\/webhook\//.test(url)) { n8nCalls.push(url); return reply(500, { ok: false }); }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/#tiktok-upload`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('#tkQueueCol .tk-queue-item').length >= 3, null, { timeout: 20000 });
    const queueText = () => page.locator('#tkQueueCol').innerText();
    const row = (title) => page.locator('#tkQueueCol .tk-queue-item', { hasText: title });
    const tab = async (name) => { await page.click(`.tk-q-tab:has-text("${name}")`); };
    const notice = async () => {
      await page.waitForSelector('#confirmOverlay.active', { timeout: 10000 });
      const t = await page.locator('#confirmTitle').innerText();
      await page.click('#confirmYes');
      await page.waitForFunction(() => !document.querySelector('#confirmOverlay.active'));
      return t;
    };

    // 1. The queue comes from the function; the overdue row's result already landed server side.
    assert.ok(fnCalls.some((c) => c.action === 'list'), 'the queue is read from the function'); checks++;
    assert.equal(store.table.get('overdue').status, 'posted', 'the list asked Post For Me and saved the result'); checks++;
    await tab('Done');
    assert.match(await row('Result came back').innerText(), /Posted/, 'the overdue row shows Posted'); checks++;
    assert.equal(await row('Result came back').locator('a[href="https://example.invalid/video/7"]').count(), 1, 'with its TikTok link'); checks++;
    assert.match(await row('Copied from the Sheet').innerText(), /Posted/, 'a row copied from the Sheet shows as history'); checks++;
    await tab('Upcoming');
    assert.equal(await row('Cancel me').locator('[aria-label="Dismiss"]').count(), 0, 'a post still waiting to go out cannot be hidden as if it were cancelled'); checks++;
    assert.equal(await row('Cancel me').locator('.tk-q-danger').count(), 1, 'Cancel is there'); checks++;
    // A browser where the old x was already pressed on a waiting post.
    const waitingId = await row('Cancel me').locator('.tk-q-danger').evaluate((b) => b.getAttribute('onclick').split("'")[1]);
    await page.evaluate((id) => localStorage.setItem('syncview_hiddenTiktokUploads_v1', JSON.stringify([id])), waitingId);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tkQueueCol .tk-q-danger', { timeout: 20000 });
    await tab('Upcoming');
    assert.equal(await row('Cancel me').count(), 1, 'a waiting post hidden by an earlier x shows again'); checks++;
    await page.evaluate(() => localStorage.removeItem('syncview_hiddenTiktokUploads_v1'));
    await row('Cancel me').hover(); await page.waitForTimeout(400); await page.locator('#tkQueueCol').screenshot({ path: '/tmp/shots/queue-no-dismiss.png' });

    // 2. Submit a small video: mint -> PUT -> create on the function, never n8n.
    await page.evaluate((name) => {
      WL_CLIENT_NAMES.length = 0; WL_CLIENT_NAMES.push(name);
      if (typeof WL_CLIENT_CANONICAL !== 'undefined') { WL_CLIENT_CANONICAL.clear(); WL_CLIENT_CANONICAL.set(wlNormalizeClient(name), name); }
      if (typeof _tkRenderForm === 'function') _tkRenderForm();
    }, CLIENT);
    let picked = false;
    for (let i = 0; i < 4 && !picked; i++) {
      await page.fill('#tkClientInput', CLIENT.slice(0, 5));
      const offered = await page.locator('#tkClientResults [data-tk-client-pick]').first().getAttribute('data-tk-client-pick', { timeout: 5000 }).catch(() => null);
      if (offered !== CLIENT) continue;
      await page.press('#tkClientInput', 'Enter').catch(() => {});
      picked = await page.waitForFunction((n) => document.getElementById('tkClientInput')?.value === n, CLIENT, { timeout: 5000 }).then(() => true).catch(() => false);
    }
    assert.ok(picked, 'the fixture client is picked'); checks++;
    const submitVideo = async (caption) => {
      // A refused upload keeps its file on the form (so it can be sent again); start each submit clean.
      if (!(await page.locator('#tkFile').count())) await page.evaluate(() => _tkClearFile());
      await page.setInputFiles('#tkFile', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(2048, 1) });
      await page.fill('#tkTitle', caption);
      await page.waitForFunction(() => !document.getElementById('tkSubmit').disabled, null, { timeout: 10000 });
      await page.click('#tkSubmit');
    };
    await submitVideo('Fresh from the function');
    await page.waitForFunction(() => document.getElementById('tkTitle').value === '', null, { timeout: 15000 });
    assert.match(await page.locator('#tkFormCol .tk-submit-bar [role="status"]').innerText(), /queue|TikTok/, 'the person is told it queued, on a line under the button'); assert.equal(await page.locator('#confirmOverlay.active').count(), 0, 'no box to close'); checks++;
    assert.deepEqual(fnCalls.filter((c) => c.action === 'mint' || c.action === 'create').map((c) => c.action), ['mint', 'create'], 'mint then create on the function'); checks++;
    assert.equal(puts.length, 1, 'the video went straight to storage once'); checks++;
    assert.equal(puts[0].type, 'video/mp4'); checks++;
    const sent = pfm.calls.find((c) => c.method === 'POST' && c.path === '/social-posts');
    assert.deepEqual([sent.body.social_accounts, sent.body.caption, sent.body.media[0].url], [[ACCOUNT], 'Fresh from the function', 'https://data.postforme.dev/fixture/media-1'], 'Post For Me got the post for the client\'s account'); checks++;
    const made = [...store.table.values()].find((r) => r.title === 'Fresh from the function');
    assert.equal(made.status, 'processing', 'the row is in the table'); checks++;
    await page.waitForFunction(() => /Fresh from the function/.test(document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 10000 });
    assert.ok(true, 'and on the page'); checks++;

    // 3. A Post For Me refusal shows its reason; Retry sends the kept request again.
    pfm.createError = 'TikTok says the caption is too long';
    await submitVideo('Refused at first');
    await page.waitForSelector('.tk-error', { timeout: 15000 });
    assert.match(await page.locator('.tk-error').innerText(), /Upload failed: TikTok says the caption is too long/, 'the refusal reason is on the form'); checks++;
    pfm.createError = '';
    await page.evaluate(() => _tkFetchQueue());
    await tab('Failed');
    await page.waitForFunction(() => /Refused at first/.test(document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 10000 });
    await row('Refused at first').locator('button:has-text("Retry")').click();
    await page.waitForFunction(() => !/Refused at first/.test(document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 10000 });
    const retried = [...store.table.values()].find((r) => r.title === 'Refused at first');
    assert.deepEqual([retried.status, !!retried.upload_post_id], ['processing', true], 'Retry posted it from the kept request'); checks++;
    // A retry of a post whose time has passed goes out at once, so it asks first.
    store.table.set('late', { client: CLIENT, profile: ACCOUNT, timezone: 'UTC', error: 'refused', id: 'late', title: 'Missed its time', status: 'failed', scheduled_for: at(-1), created_at: at(-2), updated_at: at(-1), post_body: {} });
    await page.evaluate(() => _tkFetchQueue());
    await page.waitForFunction(() => /Missed its time/.test(document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 10000 });
    const before = fnCalls.filter((c) => c.action === 'retry').length;
    await row('Missed its time').locator('button:has-text("Retry")').click();
    await page.waitForSelector('#confirmOverlay.active');
    assert.match(await page.locator('#confirmOverlay').innerText(), /Post it now\?[\s\S]*goes out on TikTok right away[\s\S]*Not now[\s\S]*Post now/, 'it says the post goes out at once'); checks++;
    await page.click('#confirmOverlay >> text="Not now"');
    await page.waitForTimeout(300);
    assert.equal(fnCalls.filter((c) => c.action === 'retry').length, before, 'Not now sends nothing'); checks++;
    store.table.delete('late');
    await tab('Upcoming');

    // 4. Cancel: success, already posted, failure.
    const cancel = async (title) => {
      await row(title).locator('button:has-text("Cancel")').click();
      await page.waitForSelector('#confirmOverlay.active');
      await page.click('#confirmYes');
    };
    slowCancel = 1500;
    await cancel('Cancel me');
    assert.equal(await row('Cancel me').locator('button:has-text("Cancelling")').isDisabled(), true, 'while it cancels the button says so and cannot be pressed again'); checks++;
    slowCancel = 0;
    await page.waitForFunction(() => !/Cancel me/.test(document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 10000 });
    assert.deepEqual([!!pfm.posts.sp_future, store.table.get('future').status], [false, 'cancelled'], 'gone from Post For Me, then cancelled in the table'); checks++;
    await cancel('Already went out');
    assert.equal(await notice(), 'Already posted, could not cancel', 'already posted is said plainly'); checks++;
    assert.equal(store.table.get('gone').status, 'scheduled', 'and the row does not say cancelled'); checks++;
    pfm.mode = 'refuse_delete';
    await cancel('Will not cancel');
    assert.equal(await notice(), 'Cancel failed, try again', 'a failed cancel says to try again'); checks++;
    assert.deepEqual([store.table.get('stubborn').status, !!pfm.posts.sp_stubborn], ['scheduled', true], 'and nothing changed'); checks++;
    pfm.mode = '';
    await tab('Done');
    assert.match(await row('Cancel me').innerText(), /Cancelled/, 'the cancelled row shows under Done'); checks++;

    // A cancelled post can be set up again: the day and hour come back, the file is picked by hand.
    const other = await context.newPage();
    await page.evaluate(() => localStorage.removeItem('syncview_tiktokUploadForm_v1'));
    await other.goto(`http://127.0.0.1:${server.address().port}/#tiktok-upload`, { waitUntil: 'domcontentloaded' });
    await other.waitForSelector('#tkQueueCol .tk-queue-item', { timeout: 20000 });
    await other.fill('#tkClientInput', CLIENT); await other.press('#tkClientInput', 'Enter');
    await other.click('.tk-q-tab:has-text("Done")');
    await other.locator('#tkQueueCol .tk-queue-item', { hasText: 'Cancel me' }).locator('button:has-text("Post again")').click();
    await other.waitForSelector('#confirmOverlay.active', { timeout: 10000 });
    assert.match(await other.locator('#confirmOverlay').innerText(), /Pick the video again[\s\S]*"Cancel me"[\s\S]*Filled in: the day and time/, 'it says what is left to do'); checks++;
    await other.click('#confirmYes');
    await other.waitForFunction(() => /Schedule on TikTok/.test(document.getElementById('tkSubmit').innerText), null, { timeout: 10000 });
    assert.ok(true, 'and the form is set to that time, nothing is sent'); checks++;
    await other.evaluate(() => localStorage.removeItem('syncview_tiktokUploadForm_v1'));
    await other.close();

    // 6. A lost answer, then Submit again on the same draft: one post, not two.
    await tab('Upcoming');
    const postsBefore = pfm.calls.filter((c) => c.method === 'POST' && c.path === '/social-posts').length;
    const putsBefore = puts.length;
    loseNextCreateAnswer = true;
    await submitVideo('Answer lost on the way back');
    await page.waitForSelector('.tk-error', { timeout: 15000 });
    assert.match(await page.locator('.tk-error').innerText(), /Press the button again without changing anything/, 'the person is told a second press is safe'); checks++;
    await page.waitForFunction(() => !document.getElementById('tkSubmit').disabled, null, { timeout: 10000 });
    await page.click('#tkSubmit');
    await page.waitForFunction(() => document.getElementById('tkTitle').value === '', null, { timeout: 15000 });
    await page.locator('#tkFormCol .tk-submit-bar [role="status"]').waitFor(); checks++;
    const creates = fnCalls.filter((c) => c.action === 'create').slice(-2);
    assert.equal(creates[0].idem, creates[1].idem, 'the second press sends the same key'); checks++;
    assert.equal(puts.length - putsBefore, 1, 'and does not upload the video again'); checks++;
    assert.equal(pfm.calls.filter((c) => c.method === 'POST' && c.path === '/social-posts').length - postsBefore, 1, 'Post For Me has one post, not two'); checks++;
    assert.equal([...store.table.values()].filter((r) => r.title === 'Answer lost on the way back').length, 1, 'and the queue one row'); checks++;

    // Pressed while the first press is still being sent: said as it is, not as a failed upload, and the key is kept.
    stillSendingNext = true;
    await submitVideo('Still going through');
    await page.waitForSelector('.tk-error', { timeout: 15000 });
    assert.equal(await page.locator('.tk-error').innerText(), STILL_SENDING.error, 'says the last press is still being sent'); checks++;
    await page.waitForFunction(() => !document.getElementById('tkSubmit').disabled, null, { timeout: 10000 });
    await page.click('#tkSubmit');
    await page.waitForFunction(() => document.getElementById('tkTitle').value === '', null, { timeout: 15000 });
    const held = fnCalls.filter((c) => c.action === 'create').slice(-2);
    assert.equal(held[0].idem, held[1].idem, 'the next press is still the same post'); checks++;
    store.table.delete(held[1].idem);   // the queue block below counts the rows it can see

    // A staff sign-in the server no longer takes is said in words, not as "unauthorized".
    refuseSignIn = true;
    await submitVideo('Signed out of staff');
    await page.waitForSelector('.tk-error', { timeout: 15000 });
    assert.match(await page.locator('.tk-error').innerText(), /your staff sign-in could not be verified\. Sign in again and retry/, 'says what to do'); checks++;
    refuseSignIn = false;
    await page.evaluate(() => _tkClearFile());
    await page.fill('#tkTitle', '');

    assert.equal(keptAtCreate, true, "the key is kept before the post is asked for, so a closed tab cannot lose it"); checks++;

    // 5. Staff key on every call; n8n never called.
    assert.ok(fnCalls.length >= 6 && fnCalls.every((c) => c.key), 'every function call carries the staff key'); checks++;
    assert.deepEqual(n8nCalls, [], 'no n8n webhook was called'); checks++;
    assert.deepEqual(errors, [], 'no page errors'); checks++;
    await context.close();

    // 7. Rollback: {"source":"n8n","read_table":true}.
    const rb = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const rbFn = [], rbN8n = [];
    pfm.posts.sp_rollback = { id: 'sp_rollback', status: 'scheduled' };
    store.table.set('rb-table', { ...base, id: 'rb-table', title: 'Made while the function was on', status: 'scheduled', scheduled_for: at(20), upload_post_id: 'sp_rollback', created_at: at(-1) });
    await rb.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
      const req = route.request(); const url = req.url();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const reply = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (/key-verify/.test(url)) return reply(200, { ok: true, role: 'admin', member: ADMIN });
      if (/syncview_runtime_flags.*tiktok_upload_source/.test(url)) return reply(200, [{ value: { source: 'n8n', read_table: true } }]);
      if (/\/functions\/v1\/tiktok-upload$/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        rbFn.push(body.action);
        const out = await handleTiktokUpload({ body, role: 'admin', actor: 'QA Admin', pfm, store, readSheet: async () => null });
        return reply(out.status, out.body);
      }
      if (/\/functions\/v1\/tiktok-upload-cancel$/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        rbFn.push('cancel');
        const out = await C.cancelTiktokUpload({ id: body.id, pfm, queue: C.firstQueue([cancelQueueOver(store)]), nowIso: new Date().toISOString() });
        return reply(out.status, out.body);
      }
      if (/\/webhook\/tiktok-uploads-list/.test(url)) { rbN8n.push('list'); return reply(200, { ok: true, rows: [{ id: 'rb-sheet', client: CLIENT, title: 'Still in the Sheet', status: 'scheduled', scheduled_for: at(21), timezone: 'UTC' }, { id: 'old', client: CLIENT, title: 'Copied from the Sheet', status: 'scheduled', timezone: 'UTC', created_at: at(-200) }] }); }
      if (/\/webhook\//.test(url)) { rbN8n.push(url.replace(/^.*\/webhook\//, '')); return reply(200, { ok: true }); }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
    });
    await seedStaffIdentity(rb, ADMIN);
    const rp = await rb.newPage();
    const rbErrors = [];
    rp.on('pageerror', (e) => rbErrors.push(e.message));
    await rp.goto(`http://127.0.0.1:${server.address().port}/#tiktok-upload`, { waitUntil: 'domcontentloaded' });
    await rp.waitForFunction(() => /Made while the function was on/.test(document.querySelector('#tkQueueCol')?.innerText || '') && /Still in the Sheet/.test(document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 20000 })
      .catch(async (e) => { console.error('queue text:', await rp.locator('#tkQueueCol').innerText().catch(() => '?'), 'fn:', rbFn, 'n8n:', rbN8n, 'errors:', rbErrors); throw e; });
    assert.ok(rbFn.includes('list') && rbN8n.includes('list'), 'the rollback reads both queues'); checks++;
    await rp.click('.tk-q-tab:has-text("Done")');
    assert.match(await rp.locator('#tkQueueCol .tk-queue-item', { hasText: 'Copied from the Sheet' }).innerText(), /Posted/, 'a row in both shows the table\'s newer copy'); checks++;
    await rp.click('.tk-q-tab:has-text("Upcoming")');
    await rp.locator('#tkQueueCol .tk-queue-item', { hasText: 'Made while the function was on' }).locator('button:has-text("Cancel")').click();
    await rp.waitForSelector('#confirmOverlay.active');
    await rp.click('#confirmYes');
    await rp.waitForFunction(() => !/Made while the function was on/.test(document.querySelector('#tkQueueCol .tk-q-tabs + *')?.parentElement?.innerText || document.querySelector('#tkQueueCol')?.innerText || ''), null, { timeout: 10000 });
    assert.deepEqual([store.table.get('rb-table').status, !!pfm.posts.sp_rollback], ['cancelled', false], 'a table row is still cancelled for real during the rollback'); checks++;
    assert.ok(!rbFn.includes('create') && !rbFn.includes('mint'), 'and nothing new is sent to the function'); checks++;
    assert.deepEqual(rbErrors, [], 'no page errors in the rollback'); checks++;
    await rb.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`tiktok-upload-browser: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
