'use strict';
// A caption keeps its exact shape from the Calendar card to the request the Post tab sends (the owner, 19 Nov:
// "when my social media managers copy a caption and put it in the Post tab, it uses the exact same format: spaces
// and lines"). Opens the real page offline with every backend answer local and proves, with one awkward caption
// (blank lines, two blank lines in a row, two spaces, a space at the end of a line, a tab, an emoji made of several
// code points, a line holding only the invisible U+2800 that managers use to hold a gap open):
//   1. copied out of the Calendar card's caption box, the clipboard holds it exactly;
//   2. pasted into the TikTok box with Windows line endings (the managers are on Windows Chrome), the box and the
//      photo carousel's create request hold it exactly, with no carriage return left in;
//   3. the same on the Instagram side;
//   4. "From Content Calendar": the card's caption fills the box and leaves in the create request exactly, both sides;
//   5. a draft kept across a reload comes back exactly;
//   6. (OPEN_REPAIRS 731) a TikTok photo post whose caption has line breaks says, under the box, that TikTok can
//      show it as one paragraph and that drafts keep the lines; a video, a one-line caption and a draft say nothing.
// Nothing is ever posted for real: every function is answered here.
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
const CLIENTS_CSV = ['client_name,postforme_account_id,postforme_instagram_account_id,postforme_facebook_account_id',
  `${csv(TEST_CLIENT)},${csv('spc_fixtureTikTok0001')},${csv('spc_fixtureInstagram01')},`].join('\r\n') + '\r\n';

const CAPTION = [
  'First line  with two spaces ✨',
  '',
  'Second paragraph, a space at the end ',
  '',
  '',
  'After two blank lines \u{1F469}‍\u{1F469}‍\u{1F467} #fixture',
  '⠀',
  'Last line\twith a tab',
].join('\n');
const WINDOWS = CAPTION.replace(/\n/g, '\r\n');
// A caption's shape, for a failure message: every run of other characters is one x.
const shape = (s) => JSON.stringify(String(s).replace(/[^\r\n \t⠀]+/g, 'x'));
const same = (got, what) => assert.equal(got, CAPTION, what + ': got ' + shape(got) + ', wanted ' + shape(CAPTION));

const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const POSTS = [{ id: 'p_card_fmt', name: 'Video 15', scheduled_date: iso(0), order_index: 1, asset_url: 'https://f.io/cardFmt', caption: CAPTION,
  video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' }];
// Three tiny valid PNGs (1x1), named in order.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const IMAGES = [1, 2, 3].map(n => ({ name: `photo_${n}.png`, mimeType: 'image/png', buffer: PNG }));

async function newPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const log = { creates: [] };
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const req = route.request(); const url = req.url();
    const reply = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/key-verify/.test(url)) return reply(200, { ok: true, role: 'admin', member: ADMIN });
    if (/\/gviz\/tq/.test(url)) {
      const sheet = new URL(url).searchParams.get('sheet') || '';
      return route.fulfill({ status: 200, contentType: 'text/csv', headers: cors, body: sheet === 'Clients Info' ? CLIENTS_CSV : 'col\r\n' });
    }
    if (/\/rest\/v1\/syncview_runtime_flags/.test(url)) {
      const rows = [];
      if (/tiktok_upload_source/.test(url)) rows.push({ key: 'tiktok_upload_source', value: { source: 'supabase' } });
      if (/post_sources_v1/.test(url)) rows.push({ key: 'post_sources_v1', value: { all: true } });
      return reply(200, rows);
    }
    if (/functions\/v1\/post-source\b/.test(url)) {
      return reply(200, { ok: true, media_url: 'https://data.postforme.dev/v/1', file_name: 'video_15_final.mp4', rendition: 'original', fell_back_from_original: false,
        bytes: 28291416, width: 1080, height: 1920, duration_seconds: 57.28, thumb_url: 'https://data.postforme.dev/t/1', thumb_note: '', metadata_fields: [], took_ms: 4875 });
    }
    if (/functions\/v1\/frameio-view\b/.test(url)) return reply(200, { ok: true, video: { url: 'https://frame.example.test/small.mp4', renditions: {} } });
    if (/functions\/v1\/(instagram-upload|tiktok-upload)\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      if (body.action === 'mint') return reply(200, { ok: true, upload_url: 'https://storage.postforme.test/put/' + Math.random().toString(36).slice(2), media_url: 'https://data.postforme.dev/up/' + Math.random().toString(36).slice(2) + '.png' });
      if (body.action === 'create') {
        log.creates.push(Object.assign({ fn: /instagram/.test(url) ? 'instagram' : 'tiktok' }, body));
        return reply(200, { ok: true, id: 'row_' + log.creates.length, status: 'scheduled', row: { id: 'row_' + log.creates.length, status: 'scheduled', client_name: body.clientName, title: body.title, created_at: new Date().toISOString() } });
      }
      return reply(200, { ok: true, rows: [] });
    }
    if (/write-diagnostics/.test(url)) return reply(200, { ok: true });
    if (req.method() === 'PUT') return route.fulfill({ status: 200, headers: cors, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) || /tiktok-uploads-list/.test(url) ? '[]' : '{}' });
  });
  await seedStaffIdentity(context, ADMIN);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, log, errors };
}
async function openTikTok(page, base) {
  await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
  await page.evaluate(({ client, posts }) => { calState.client = client; calState.posts = posts; }, { client: TEST_CLIENT, posts: POSTS });
  if (!(await page.locator('[data-tk-picked-client]').count())) {
    await page.fill('#tkClientInput', TEST_CLIENT);
    await page.press('#tkClientInput', 'Enter');
  }
  await page.waitForSelector('[data-tk-picked-client]');
}
async function toInstagram(page) {
  await page.click('#tkPlatInstagram');
  await page.waitForSelector('#igFormCol:not([hidden])');
  if (!(await page.locator('#igFormCol .tk-profile-line').count())) {
    await page.click('#igClientBtn');
    await page.click(`#igClientMenu [data-sv-select-option][data-value=${JSON.stringify(TEST_CLIENT)}]`);
  }
  await page.waitForSelector('#igFormCol .tk-profile-line');
}
async function pickSv(page, id, value) {
  await page.click(`#${id}Btn`);
  await page.click(`#${id}Menu [data-sv-select-option][data-value=${JSON.stringify(value)}]`);
}
// A real paste: the text goes on the clipboard and Ctrl+V lands it in the focused box.
async function paste(page, selector, text) {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.click(selector);
  await page.keyboard.press('Control+V');
}

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  try {
    // ---- 1. out of the Calendar card's caption box
    {
      const { context, page, errors } = await newPage(browser);
      await openTikTok(page, base);
      await page.evaluate((caption) => {
        const host = document.createElement('div');
        host.id = 'fmtCardHost';
        host.style.cssText = 'position:fixed;left:0;top:0;width:480px;z-index:99999;background:#fff';
        host.innerHTML = _calCapBlockHtml('p_card_fmt', { id: 'p_card_fmt', caption }, true, false);
        document.body.appendChild(host);
      }, CAPTION);
      same(await page.inputValue('#fmtCardHost textarea[data-fld="caption"]'), 'the card\'s caption box'); checks++;
      await page.focus('#fmtCardHost textarea[data-fld="caption"]');
      await page.keyboard.press('Control+A');
      await page.keyboard.press('Control+C');
      same((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'), 'copied out of the card'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 2. pasted into the TikTok box with Windows line endings, sent as a photo carousel
    {
      const { context, page, log, errors } = await newPage(browser);
      await openTikTok(page, base);
      const photoType = page.locator('input[name=tkMediaType][value=photo]');
      await photoType.waitFor({ state: 'visible' });
      await photoType.check({ force: true });
      if (await page.locator('input[name="tkSrcMode"]').count()) await page.click('label:has(input[name="tkSrcMode"][value="files"])').catch(() => {});
      await page.waitForSelector('#tkPhotoFile', { state: 'attached' });
      await page.setInputFiles('#tkPhotoFile', IMAGES);
      await page.waitForFunction(() => document.querySelectorAll('.tk-photo-item').length === 3);
      await paste(page, '#tkTitle', WINDOWS);
      await page.waitForFunction(() => tkState.title.length > 0);
      same(await page.inputValue('#tkTitle'), 'TikTok box after a Windows paste'); checks++;
      same(await page.evaluate(() => tkState.title), 'TikTok form after a Windows paste'); checks++;
      // ---- 6. the note: a photo post with line breaks, posted directly
      assert.ok(await page.isVisible('#tkCapLines'), 'a photo post with line breaks says TikTok can show one paragraph'); checks++;
      assert.match(await page.textContent('#tkCapLines'), /one paragraph.*Send to TikTok drafts/); checks++;
      await page.$eval('input[name="tkPostMode"][value="MEDIA_UPLOAD"]', el => el.click());   // inside the folded settings
      await page.waitForFunction(() => tkState.options.post_mode === 'MEDIA_UPLOAD');
      assert.ok(await page.isHidden('#tkCapLines'), 'going to drafts, the note is gone'); checks++;
      await page.$eval('input[name="tkPostMode"][value="DIRECT_POST"]', el => el.click());   // inside the folded settings
      await page.waitForFunction(() => tkState.options.post_mode === 'DIRECT_POST');
      await page.fill('#tkTitle', 'One line only');
      assert.ok(await page.isHidden('#tkCapLines'), 'a one-line caption has no note'); checks++;
      await page.fill('#tkTitle', '');
      await paste(page, '#tkTitle', WINDOWS);
      await page.waitForFunction(() => tkState.title.length > 0);
      assert.ok(await page.isVisible('#tkCapLines'), 'the note is back with the lines'); checks++;
      // ---- 5. the draft comes back exactly after a reload
      await page.waitForTimeout(700);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#tkTitle', { timeout: 20000 });
      await page.waitForFunction(() => tkState.title.length > 0);
      same(await page.inputValue('#tkTitle'), 'TikTok draft after a reload'); checks++;
      // Photos are not kept across a reload: put them back and send.
      await page.waitForSelector('#tkPhotoFile', { state: 'attached' });
      await page.setInputFiles('#tkPhotoFile', IMAGES);
      await page.waitForFunction(() => document.querySelectorAll('.tk-photo-item').length === 3 && !document.getElementById('tkSubmit').disabled);
      await page.click('#tkSubmit');
      const end = Date.now() + 20000;
      while (!log.creates.length && Date.now() < end) await page.waitForTimeout(50);
      assert.equal(log.creates.length, 1, 'one TikTok create was sent'); checks++;
      assert.equal([].concat(typeof log.creates[0].mediaUrls === 'string' ? JSON.parse(log.creates[0].mediaUrls) : (log.creates[0].mediaUrls || [])).length, 3, 'it is the photo carousel'); checks++;
      same(log.creates[0].title, 'TikTok photo carousel request'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 3. pasted into the Instagram box with Windows line endings
    {
      const { context, page, errors } = await newPage(browser);
      await openTikTok(page, base);
      await toInstagram(page);
      await paste(page, '#igTitle', WINDOWS);
      await page.waitForFunction(() => igState.title.length > 0);
      same(await page.inputValue('#igTitle'), 'Instagram box after a Windows paste'); checks++;
      same(await page.evaluate(() => igState.title), 'Instagram form after a Windows paste'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 4. From Content Calendar, TikTok
    {
      const { context, page, log, errors } = await newPage(browser);
      await openTikTok(page, base);
      await page.waitForSelector('input[name="tkSrcMode"]');
      await page.click('label:has(input[name="tkSrcMode"][value="card"])');
      await pickSv(page, 'tkSrcCard', 'p_card_fmt');
      await page.waitForSelector('#tkSrcReady');
      same(await page.inputValue('#tkTitle'), 'TikTok box filled from the card'); checks++;
      assert.ok(await page.isHidden('#tkCapLines'), 'a video keeps its line breaks on TikTok: no note'); checks++;
      await page.click('#tkSubmit');
      await page.waitForFunction(() => !tkState.submitting && !tkState.error && !tkState.source.cardId);
      same(log.creates[0] && log.creates[0].title, 'TikTok request from the card'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    // ---- 4. From Content Calendar, Instagram
    {
      const { context, page, log, errors } = await newPage(browser);
      await openTikTok(page, base);
      await toInstagram(page);
      await page.waitForSelector('input[name="igSrcMode"]');
      await page.click('label:has(input[name="igSrcMode"][value="card"])');
      await pickSv(page, 'igSrcCard', 'p_card_fmt');
      await page.waitForSelector('#igSrcReady');
      same(await page.inputValue('#igTitle'), 'Instagram box filled from the card'); checks++;
      await page.click('#igSubmit');
      await page.waitForFunction(() => !igState.submitting && igState.uploads.some(r => r.id === 'row_1'));
      same(log.creates[0] && log.creates[0].title, 'Instagram request from the card'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    console.log(`post-caption-format-browser: ${checks} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
