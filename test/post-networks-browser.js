'use strict';
// YouTube and LinkedIn as their own sides of the Post tab (OPEN_REPAIRS 687, the owner on 3 Nov; plan row P3 page half
// first built as ticks, OPEN_REPAIRS 655), behind post_networks_v1. Opens the real page offline with every backend
// answer local and proves:
//   1. switch on: the platform switch has YouTube and LinkedIn; the Instagram side has no Instagram tick, only
//      "Also post to Facebook", on by default with a connected Page and hidden with none;
//   2. the YouTube side: its account, its own card (title from the caption's first line, following it until typed
//      into; Short by default; Public; made for kids from the profile), no carousel, no trial, no Facebook; the post
//      sends instagram:false, no Instagram account, and YouTube's profile id, title and format through the same create;
//   3. a landscape card cannot go as a Short; Regular video can;
//   4. the LinkedIn side: no cover; the post sends instagram:false and LinkedIn's profile id;
//   4b. the Facebook side (28 Dec): the client's Page, a video only, no cover; the post names the Page alone;
//   5. no YouTube, LinkedIn or Facebook account: each side says so with Open Post for Me, and Post stays off;
//   6. each side's queue lists its own network's posts, under its own heading;
//   7. switch off: no YouTube or LinkedIn button, the Facebook card as before (also with no Page), today's body;
//   8. at 390 wide the switch and the YouTube side fit with no sideways scroll.
// Nothing is ever posted for real: every function is answered here.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, analyticsReplyFromTable } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const TEST_CLIENT = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '070-core-client-names.js.part'), 'utf8').match(/'[^']+'/g) || [])
  .map(q => q.slice(1, -1)).find(n => n.toLowerCase().replace(/[^a-z]/g, '') === 'sidneylaruel');
assert.ok(TEST_CLIENT, 'the test client is on the roster');
const csv = (v) => '"' + String(v).replace(/"/g, '""') + '"';
const IDS = { tiktok: 'spc_fixtureTikTok0001', instagram: 'spc_fixtureInstagram01', facebook: 'spc_fixtureFacebook001', youtube: 'spc_fixtureYouTube0001', linkedin: 'spc_fixtureLinkedIn001' };
const clientsCsv = (ids, kids) => ['client_name,postforme_account_id,postforme_instagram_account_id,postforme_facebook_account_id,postforme_youtube_account_id,postforme_linkedin_account_id,youtube_made_for_kids',
  [TEST_CLIENT, ids.tiktok, ids.instagram || '', ids.facebook || '', ids.youtube || '', ids.linkedin || '', kids ? 'true' : ''].map(csv).join(',')].join('\r\n') + '\r\n';
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const POSTS = [Object.assign({ id: 'p_card_a', name: 'Video 15', scheduled_date: iso(0), order_index: 1, asset_url: 'https://f.io/cardA', caption: 'Card caption line\nmore' },
  { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' })];
const QUEUE = [
  { id: 'row_multi', client: 'Fixture', title: 'Three networks', status: 'scheduled', scheduled_for: new Date(Date.now() + 5 * 86400000).toISOString(), timezone: 'America/New_York', instagram_url: '', error: '', kind: 'reel', items: 1, trial: false,
    facebook: null, network: 'instagram', networks: { youtube: { status: 'scheduled', url: '', error: '' }, linkedin: { status: 'failed', url: '', error: 'LinkedIn refused it' } }, youtube: { title: 'Three', format: 'short', made_for_kids: false } },
  { id: 'row_yt', client: 'Fixture', title: 'YouTube only', status: 'posted', posted_at: new Date(Date.now() - 86400000).toISOString(), instagram_url: 'https://youtube.com/shorts/x', error: '', kind: 'reel', items: 1, trial: false,
    facebook: null, network: 'youtube', networks: null, youtube: { title: 'YouTube only', format: 'short', made_for_kids: false } },
  { id: 'row_fb', client: 'Fixture', title: 'Facebook only', status: 'posted', posted_at: new Date(Date.now() - 86400000).toISOString(), instagram_url: 'https://facebook.com/reel/x', error: '', kind: 'reel', items: 1, trial: false,
    facebook: null, network: 'facebook', networks: null },
];

async function newPage(browser, opts) {
  const o = Object.assign({ flag: true, sources: false, ids: IDS, kids: false, viewport: { width: 1440, height: 1000 }, card: { width: 1080, height: 1920, duration_seconds: 57.28 } }, opts || {});
  const context = await browser.newContext({ viewport: o.viewport });
  const log = { creates: [], puts: [] };
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const req = route.request(); const url = req.url();
    const reply = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/key-verify/.test(url)) return reply(200, { ok: true, role: 'admin', member: ADMIN });
    if (/functions\/v1\/analytics-read/.test(url)) return route.fulfill(analyticsReplyFromTable(req, clientsCsv(o.ids, o.kids), cors));
    if (/\/rest\/v1\/syncview_runtime_flags/.test(url)) {
      const rows = [];
      if (/tiktok_upload_source/.test(url)) rows.push({ key: 'tiktok_upload_source', value: { source: 'supabase' } });
      if (o.flag && /post_networks_v1/.test(url)) rows.push({ key: 'post_networks_v1', value: { clients: ['sidneylaruel'] } });
      if (o.sources && /post_sources_v1/.test(url)) rows.push({ key: 'post_sources_v1', value: { clients: ['sidneylaruel'] } });
      return reply(200, rows);
    }
    if (/functions\/v1\/post-source\b/.test(url)) {
      return reply(200, Object.assign({ ok: true, media_url: 'https://data.postforme.dev/v/1', file_name: 'video_15.mp4', rendition: 'original', fell_back_from_original: false, bytes: 28291416, thumb_url: '', thumb_note: '', metadata_fields: [], took_ms: 10 }, o.card));
    }
    if (/functions\/v1\/frameio-view\b/.test(url)) return reply(200, { ok: true, video: { url: 'https://frame.example.test/s.mp4', renditions: {} } });
    if (/functions\/v1\/instagram-upload\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      if (body.action === 'mint') return reply(200, { ok: true, upload_url: 'https://storage.postforme.test/put', media_url: 'https://data.postforme.dev/up' });
      if (body.action === 'create') { log.creates.push(body); return reply(200, { ok: true, row: { id: 'row_new', status: 'scheduled', client: body.clientName, title: body.title, kind: 'reel', network: 'instagram', created_at: new Date().toISOString() } }); }
      if (body.action === 'list') return reply(200, { ok: true, rows: o.queue || [] });
      return reply(200, { ok: true, rows: [] });
    }
    if (/functions\/v1\//.test(url)) return reply(200, { ok: true, rows: [] });
    if (req.method() === 'PUT') { log.puts.push(url); return route.fulfill({ status: 200, headers: cors, body: '' }); }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) || /tiktok-uploads-list/.test(url) ? '[]' : '{}' });
  });
  await seedStaffIdentity(context, ADMIN);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, log, errors };
}
async function openSide(page, base, side) {
  await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
  await page.evaluate(({ client, posts }) => { calState.client = client; calState.posts = posts; }, { client: TEST_CLIENT, posts: POSTS });
  await page.fill('#tkClientInput', TEST_CLIENT);
  await page.press('#tkClientInput', 'Enter');
  await page.waitForSelector('[data-tk-picked-client]');
  const btn = { instagram: '#tkPlatInstagram', facebook: '#tkPlatFacebook', youtube: '#tkPlatYoutube', linkedin: '#tkPlatLinkedin' }[side || 'instagram'];
  await page.waitForSelector(btn + ':not([hidden])');
  await page.click(btn);
  await page.waitForSelector('#igFormCol:not([hidden])');
  if (!(await page.locator('#igFormCol .tk-profile-line').count())) {
    await page.click('#igClientBtn');
    await page.click(`#igClientMenu [data-sv-select-option][data-value=${JSON.stringify(TEST_CLIENT)}]`);
  }
  await page.waitForSelector('#igFormCol .tk-profile-line');
}
const openInstagram = (page, base) => openSide(page, base, 'instagram');
const attachVideo = (page) => page.setInputFiles('#igFile', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not really a video') });
const textOf = (page, sel) => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const disabled = (page, sel) => page.$eval(sel, el => el.disabled);
const checked = (page, sel) => page.$eval(sel, el => el.checked);
// The toggles draw their own track over the box, so a person (and this test) clicks the label.
async function toggle(page, sel, on) {
  if ((await checked(page, sel)) !== on) await page.click(`label:has(${sel})`);
  await page.waitForFunction(({ sel, on }) => document.querySelector(sel) && document.querySelector(sel).checked === on, { sel, on });
}

const sent = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#igFormCol .tk-submit-bar')?.textContent || ''), re.source);

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const ok = (cond, what) => { assert.ok(cond, what); checks++; };
  try {
    // ---- 1. the switch and the Instagram side
    {
      const { context, page, log, errors } = await newPage(browser);
      await openInstagram(page, base);
      ok(await page.isVisible('#tkPlatYoutube') && await page.isVisible('#tkPlatLinkedin'), 'switch on: YouTube and LinkedIn are on the platform switch');
      ok(await page.locator('#igNetInstagram, #igNetworksCard, #igNetYoutube, #igNetLinkedin').count() === 0, 'the Instagram side has no Instagram, YouTube or LinkedIn tick');
      await page.waitForSelector('#igFacebookCard');
      ok(await checked(page, '#igFacebook'), 'Also post to Facebook is on by default with a connected Page');
      await attachVideo(page);
      await page.fill('#igTitle', 'To Instagram');
      assert.equal(await textOf(page, '#igSubmit'), 'Post to Instagram'); checks++;
      await page.click('#igSubmit');
      await sent(page, /Sent to Instagram and Facebook/);
      const b = log.creates[0];
      ok(b.socialAccountId === IDS.instagram && b.alsoFacebook === true && !('instagram' in b) && !b.youtube && !b.linkedin, 'the Instagram side posts to Instagram and Facebook, as before');
      ok(!errors.length, 'Instagram side: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 2. the YouTube side
    {
      const { context, page, log, errors } = await newPage(browser);
      await openSide(page, base, 'youtube');
      ok(/Posting to the client's YouTube/.test(await textOf(page, '#tkPlatformSub')), 'the header names YouTube');
      ok(/spc_fixtureYouTube0001/.test(await textOf(page, '#igFormCol .tk-profile-line')), 'the YouTube side shows the YouTube account');
      ok(await page.locator('input[name="igKind"], #igFacebookCard, #igTrial').count() === 0, 'no carousel, no Facebook, no trial on the YouTube side');
      ok(/Posts to YouTube as soon as you press Post to YouTube/.test(await textOf(page, '#igFormCol')), 'the scheduling note names YouTube');
      await attachVideo(page);
      await page.fill('#igTitle', '  First line here\nand the rest of the caption');
      await page.waitForSelector('#igYoutubeCard #igYtTitle');
      assert.equal(await page.inputValue('#igYtTitle'), 'First line here'); checks++;
      ok(await page.isChecked('input[name="igYtFormat"][value="short"]'), 'Short by default');
      ok(/Public\. Made for kids: No \(set on the client's profile\)\./.test(await textOf(page, '#igYtNote')), 'Public, and made for kids from the profile');
      await page.fill('#igTitle', 'A new first line <b>\nrest');
      assert.equal(await page.inputValue('#igYtTitle'), 'A new first line b'); checks++;
      await page.fill('#igYtTitle', '');
      ok(await disabled(page, '#igSubmit'), 'an empty YouTube title keeps Post off');
      await page.fill('#igYtTitle', 'My own title');
      await page.fill('#igTitle', 'Changed\nrest');
      assert.equal(await page.inputValue('#igYtTitle'), 'My own title'); checks++;
      assert.equal(await textOf(page, '#igSubmit'), 'Post to YouTube'); checks++;
      await page.click('#igSubmit');
      await sent(page, /Sent to YouTube\. It will show as Posted here once YouTube confirms\./);
      const body = log.creates[0];
      assert.equal(body.instagram, false); checks++;
      assert.equal(body.socialAccountId, ''); checks++;
      assert.deepEqual(body.youtube, { accountId: IDS.youtube, title: 'My own title', format: 'short' }); checks++;
      ok(!body.alsoFacebook && !body.linkedin, 'nothing for Facebook or LinkedIn');
      assert.equal(await textOf(page, '#igQueueCol h3'), 'YouTube uploads'); checks++;
      ok(!errors.length, 'YouTube side: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 3. a landscape card cannot go as a Short
    {
      const { context, page, log, errors } = await newPage(browser, { sources: true, card: { width: 1920, height: 1080, duration_seconds: 57 } });
      await openSide(page, base, 'youtube');
      await page.waitForSelector('input[name="igSrcMode"]');
      ok(await page.isChecked('input[name="igSrcMode"][value="card"]'), 'the YouTube side starts on From Content Calendar');
      await page.click('#igSrcCardBtn');
      await page.click('#igSrcCardMenu [data-sv-select-option][data-value="p_card_a"]');
      await page.waitForSelector('#igSrcReady');
      await page.waitForSelector('#igYtProblem');
      assert.equal(await textOf(page, '#igYtProblem'), 'A Short is a vertical video; this one is 1920×1080. Post it as a regular video.'); checks++;
      ok(await disabled(page, '#igSubmit'), 'a landscape Short keeps Post off');
      await page.click('label:has(input[name="igYtFormat"][value="regular"])');
      await page.waitForFunction(() => !document.getElementById('igYtProblem'));
      await page.click('#igSubmit');
      await sent(page, /Sent to YouTube/);
      assert.deepEqual(log.creates[0].youtube, { accountId: IDS.youtube, title: 'Card caption line', format: 'regular', durationSeconds: 57, width: 1920, height: 1080 }); checks++;
      ok(!errors.length, 'landscape: no page errors');
      await context.close();
    }
    // ---- 4. the LinkedIn side
    {
      const { context, page, log, errors } = await newPage(browser);
      await openSide(page, base, 'linkedin');
      ok(await page.locator('#igCoverDrop, #igCoverRemote').count() === 1 && await page.locator('#igYoutubeCard, #igFacebookCard').count() === 0, 'LinkedIn: takes a cover (since 24 Nov), no YouTube card, no Facebook');
      await attachVideo(page);
      await page.fill('#igTitle', 'To LinkedIn');
      assert.equal(await textOf(page, '#igSubmit'), 'Post to LinkedIn'); checks++;
      await page.click('#igSubmit');
      await sent(page, /Sent to LinkedIn/);
      const body = log.creates[0];
      ok(body.instagram === false && body.socialAccountId === '' && body.linkedin && body.linkedin.accountId === IDS.linkedin && !body.youtube && !body.alsoFacebook, 'LinkedIn: the body names LinkedIn only');
      ok(!errors.length, 'LinkedIn side: no page errors');
      await context.close();
    }
    // ---- 4b. the Facebook side
    {
      const { context, page, log, errors } = await newPage(browser);
      await openSide(page, base, 'facebook');
      ok(/Posting to the client's Facebook/.test(await textOf(page, '#tkPlatformSub')), 'the header names Facebook');
      ok(/spc_fixtureFacebook001/.test(await textOf(page, '#igFormCol .tk-profile-line')), 'the Facebook side shows the Page');
      ok(await page.locator('input[name="igKind"], #igFacebookCard, #igTrial, #igYoutubeCard, #igCoverDrop, #igCoverRemote').count() === 0, 'Facebook side: no carousel, trial, YouTube card, second Facebook tick or cover');
      await attachVideo(page);
      await page.fill('#igTitle', 'To Facebook');
      assert.equal(await textOf(page, '#igSubmit'), 'Post to Facebook'); checks++;
      await page.click('#igSubmit');
      await sent(page, /Sent to Facebook\. It will show as Posted here once Facebook confirms\./);
      const body = log.creates[0];
      ok(body.instagram === false && body.socialAccountId === '' && body.alsoFacebook === true && body.facebookAccountId === IDS.facebook && !body.youtube && !body.linkedin && !body.coverUrl, 'Facebook: the body names the Page only');
      assert.equal(await textOf(page, '#igQueueCol h3'), 'Facebook uploads'); checks++;
      ok(!errors.length, 'Facebook side: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 4c. a look at another side keeps the Instagram side's Trial reel and Carousel
    {
      const { context, page, errors } = await newPage(browser);
      await openInstagram(page, base);
      await attachVideo(page);
      await page.fill('#igTitle', 'Trial');
      await toggle(page, '#igTrial', true);
      await page.click('#tkPlatFacebook');
      await page.waitForSelector('#igTrial', { state: 'detached' });
      await page.click('#tkPlatYoutube');
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igTrial');
      ok(await checked(page, '#igTrial'), 'Trial reel is still on after a look at Facebook and YouTube');
      // A refresh while another side shows keeps it too.
      await page.click('#tkPlatFacebook');
      await page.waitForSelector('#igTrial', { state: 'detached' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.tk-page[data-platform="facebook"] #tkPlatInstagram:not([hidden])', { timeout: 20000 });
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igTrial');
      ok(await checked(page, '#igTrial'), 'Trial reel is still on after a refresh on the Facebook side');
      await page.click('label:has(input[name="igKind"][value="carousel"])');
      await page.click('#tkPlatLinkedin');
      await page.waitForSelector('input[name="igKind"]', { state: 'detached' });
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('input[name="igKind"]');
      ok(await page.isChecked('input[name="igKind"][value="carousel"]'), 'Carousel is still picked after a look at LinkedIn');
      ok(!errors.length, 'side switch: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 5. no accounts
    {
      const { context, page, errors } = await newPage(browser, { ids: { tiktok: IDS.tiktok, instagram: IDS.instagram } });
      await openSide(page, base, 'youtube');
      assert.equal(await textOf(page, '#igFormCol .tk-profile-line'), '⚠ No YouTube account Connect it in Post for Me: it links itself here within the hour. Open Post for Me'); checks++;
      await attachVideo(page);
      await page.fill('#igTitle', 'Caption');
      ok(await disabled(page, '#igSubmit'), 'no YouTube account: Post stays off');
      await page.click('#tkPlatLinkedin');
      await page.waitForFunction(() => /No LinkedIn account/.test(document.querySelector('#igFormCol .tk-profile-line')?.textContent || ''));
      ok(/Connect it in Post for Me, then ask Sidney to link it\./.test(await textOf(page, '#igFormCol .tk-profile-line')), 'LinkedIn: ask Sidney to link it');
      ok(await page.locator('#igFormCol .tk-profile-line a[href="https://www.postforme.dev"]').count() === 1, 'LinkedIn: Open Post for Me');
      ok(await page.$eval('#igFormCol .tk-warn-chip', el => el.getBoundingClientRect().height < 26), 'LinkedIn: the label stays on one line');
      await page.click('#tkPlatFacebook');
      await page.waitForFunction(() => /No Facebook Page/.test(document.querySelector('#igFormCol .tk-profile-line')?.textContent || ''));
      ok(/Connect it in Post for Me, then ask Sidney to link it\./.test(await textOf(page, '#igFormCol .tk-profile-line')), 'Facebook: ask Sidney to link it');
      ok(await disabled(page, '#igSubmit'), 'no Facebook Page: Post stays off');
      // The Instagram side with no Facebook Page: no Facebook card at all.
      await page.click('#tkPlatInstagram');
      await page.waitForFunction(() => /spc_fixtureInstagram01/.test(document.querySelector('#igFormCol .tk-profile-line')?.textContent || ''));
      ok(await page.locator('#igFacebookCard').count() === 0, 'no Facebook Page: the Facebook card is hidden');
      ok(!errors.length, 'no accounts: no page errors');
      await context.close();
    }
    // ---- "Post again" on a cancelled post: what was typed comes back, and it says what did not
    {
      const due = new Date(Date.now() + 3 * 86400000).toISOString();
      const { context, page, errors } = await newPage(browser, { queue: [{ id: 'row_gone', client: TEST_CLIENT, title: 'Made again', status: 'cancelled', scheduled_for: due, timezone: 'America/New_York', instagram_url: '', error: '', kind: 'reel', items: 1, trial: false, network: 'instagram', collabs: ['made.up'], facebook: null, networks: { youtube: { status: 'cancelled', url: '', error: '' } } }] });
      await openSide(page, base, 'instagram');
      await page.click('#igQueueCol [data-ig-tab="done"]');
      await page.click('#igQueueCol [data-ig-again]', { force: true });
      await page.waitForSelector('#confirmOverlay.active', { timeout: 15000 });
      const said = await textOf(page, '#confirmOverlay');
      ok(/Filled in: the day and time and collabs\./.test(said) && /Not filled in: YouTube/.test(said), 'Post again says what it filled and what it did not (' + said + ')');
      ok(!errors.length, 'Post again: no page errors');
      await context.close();
    }
    // ---- people already typed count as a form started: Post again must not send them with another post
    {
      const due = new Date(Date.now() + 3 * 86400000).toISOString();
      const { context, page, errors } = await newPage(browser, { queue: [{ id: 'row_plain', client: TEST_CLIENT, title: 'Made again', status: 'cancelled', scheduled_for: due, timezone: 'America/New_York', instagram_url: '', error: '', kind: 'reel', items: 1, trial: false, network: 'instagram', collabs: [], tags: [], facebook: null }] });
      await openSide(page, base, 'instagram');
      await page.evaluate(() => { igState.collabs = 'someone.typed'; });
      await page.click('#igQueueCol [data-ig-tab="done"]');
      await page.click('#igQueueCol [data-ig-again]', { force: true });
      await page.waitForTimeout(800);
      const after = await page.evaluate(() => ({ collabs: igState.collabs, title: igState.title }));
      ok(after.collabs === 'someone.typed' && !after.title, 'Post again leaves a form with typed people as it is (' + JSON.stringify(after) + ')');
      ok(!errors.length, 'typed people: no page errors');
      await context.close();
    }
    // ---- 6. each side's queue
    {
      const { context, page, errors } = await newPage(browser, { queue: QUEUE });
      await openSide(page, base, 'youtube');
      await page.click('#igQueueCol [data-ig-tab="failed"]');
      assert.equal(await textOf(page, '#igQueueCol .tk-queue-item .tk-q-meta'), 'Reel', 'a post on several networks: the short line, since each network is named below it (the long one was cut off)'); checks++;
      await page.click('#igQueueCol [data-ig-tab="done"]');
      await page.waitForSelector('#igQueueCol .tk-queue-item');
      ok(/YouTube only/.test(await textOf(page, '#igQueueCol')), 'the YouTube side lists the YouTube-only post');
      await page.click('#tkPlatFacebook');
      await page.waitForFunction(() => /Facebook uploads/.test(document.querySelector('#igQueueCol h3')?.textContent || ''));
      await page.click('#igQueueCol [data-ig-tab="done"]');
      await page.waitForSelector('#igQueueCol .tk-queue-item');
      ok(/Facebook only/.test(await textOf(page, '#igQueueCol')) && !/YouTube only/.test(await textOf(page, '#igQueueCol')), 'the Facebook side lists the Facebook post and not the YouTube one');
      await page.click('#tkPlatInstagram');
      await page.waitForFunction(() => /Instagram uploads/.test(document.querySelector('#igQueueCol h3')?.textContent || ''));
      await page.click('#igQueueCol [data-ig-tab="done"]');
      await page.waitForTimeout(200);
      ok(!/Facebook only/.test(await textOf(page, '#igQueueCol')), 'the Instagram side does not list the Facebook-only post');
      await page.click('#tkPlatLinkedin');
      await page.waitForFunction(() => /LinkedIn uploads/.test(document.querySelector('#igQueueCol h3')?.textContent || ''));
      await page.click('#igQueueCol [data-ig-tab="done"]');
      await page.waitForTimeout(200);
      ok(!/YouTube only/.test(await textOf(page, '#igQueueCol')), 'the LinkedIn side does not list the YouTube-only post');
      await page.click('#igQueueCol [data-ig-tab="failed"]');
      await page.waitForSelector('#igQueueCol .tk-queue-item');
      ok(/LinkedIn refused it/.test(await textOf(page, '#igQueueCol')), 'the LinkedIn side lists the post with LinkedIn\'s own result');
      ok(!errors.length, 'queues: no page errors');
      await context.close();
    }
    // ---- 7. switch off
    {
      const { context, page, log, errors } = await newPage(browser, { flag: false });
      await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
      await page.waitForTimeout(600);
      ok(!(await page.isVisible('#tkPlatFacebook')) && !(await page.isVisible('#tkPlatYoutube')) && !(await page.isVisible('#tkPlatLinkedin')), 'switch off: no Facebook, YouTube or LinkedIn button');
      await page.fill('#tkClientInput', TEST_CLIENT);
      await page.press('#tkClientInput', 'Enter');
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFacebookCard');
      await attachVideo(page);
      await page.fill('#igTitle', 'Off');
      await page.click('#igSubmit');
      await sent(page, /Sent to Instagram and Facebook/);
      ok(!('youtube' in log.creates[0]) && !('linkedin' in log.creates[0]) && !('instagram' in log.creates[0]), 'switch off: today\'s body');
      ok(!errors.length, 'switch off: no page errors');
      await context.close();
    }
    // (Codex on PR 2580) a browser that last used YouTube, with the switch now off: the Instagram side, whether the switch
    // read lands after the tab opens or was already in when the tab is opened again.
    {
      const { context, page, errors } = await newPage(browser, { flag: false });
      await context.addInitScript(() => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('syncview_uploadPlatform_v1', 'youtube'); sessionStorage.setItem('seeded', '1'); } } catch (e) {} });
      await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.querySelector('.tk-page')?.getAttribute('data-platform') === 'instagram', null, { timeout: 20000 });
      ok(true, 'switch off: a remembered YouTube side opens as Instagram once the switch read is in');
      // Away and back after the read is in: still Instagram.
      await page.evaluate(() => { try { localStorage.setItem('syncview_uploadPlatform_v1', 'youtube'); } catch (e) {} navTo('today'); });
      await page.waitForFunction(() => !document.querySelector('.tk-page'));
      await page.evaluate(() => navTo('tiktok-upload'));
      await page.waitForSelector('.tk-page');
      assert.equal(await page.getAttribute('.tk-page', 'data-platform'), 'instagram'); checks++;
      ok(!(await page.isVisible('#tkPlatYoutube')), 'and no YouTube button');
      ok(!errors.length, 'remembered side: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    {
      const { context, page, errors } = await newPage(browser, { flag: false, ids: { tiktok: IDS.tiktok, instagram: IDS.instagram } });
      await openInstagram(page, base);
      await page.waitForSelector('#igFacebookCard');
      ok(/No Facebook Page/.test(await textOf(page, '#igFacebookCard')), 'switch off, no Page: the Facebook card still says why, as before');
      ok(!errors.length, 'switch off, no Page: no page errors');
      await context.close();
    }
    // ---- 8. 390 wide
    {
      const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } });
      await openSide(page, base, 'youtube');
      await attachVideo(page);
      await page.fill('#igTitle', 'Phone');
      await page.waitForSelector('#igYtTitle');
      ok(await page.evaluate(() => document.querySelector('.tk-platform-switch').scrollWidth <= document.querySelector('.tk-platform-switch').clientWidth + 1), '390: the five platform buttons fit');
      ok(await noSideScroll(page), '390: the YouTube side fits with no sideways scroll');
      ok(!errors.length, '390: no page errors');
      await context.close();
    }
    console.log(`post-networks-browser: ${checks} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
