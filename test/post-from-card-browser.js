'use strict';
// "From a card" on the Post tab, both sides (plan row P1, part P1b, OPEN_REPAIRS 651), behind post_sources_v1.
// Opens the real page offline with every backend answer local and proves:
//   1. switch on, TikTok: "From a card" lists only the client's Approved or Scheduled cards from today on; picking one
//      asks post-source (client, card id, side tiktok), shows "Copying…", then the file name, its size, length and
//      which Frame file went, and a plain <video> on Frame's small copy; the card's TikTok caption fills the empty
//      caption box; the post carries the copied address: no storage address is asked for and no file is uploaded;
//   2. switch on, Instagram: the same, side instagram; the card's thumbnail (copied server side) is the cover, and
//      the post carries both copied addresses;
//   3. a failed copy shows the server's reason and Try again; Post stays off; Try again copies;
//   4. a copy older than 20 hours is made again at the press, and the post keeps the SAME key as the press before
//      it (an answer lost on the first press can never become a second post);
//   5. switch off (or unreadable): no "From a card" anywhere; each side shows today's drop zone;
//   6. at 390 wide the picker fits with no sideways scroll;
//   9. (OPEN_REPAIRS 719) the Calendar never opened in this browser: the picker reads the cards itself (loading,
//      then the list; a failed read says so and tries again on its own), Instagram reuses the read, and the redraw
//      when the cards land keeps the caret in the caption box;
//   8. (session Postsrcstaff, 9 Nov) { "staff": [...] }: a listed staff member (by name or id) gets "From a card" on a
//      client the switch does not list; a staff member not listed does not; "clients" alone and { "all": true } as before;
//  10. (OPEN_REPAIRS 908, 23 Dec) another card, no card or From files: the caption, thumbnail and YouTube title the card
//      before filled in leave with it at the press, on both sides and after a refresh; words a person typed stay, and
//      a line says so with the new card's own caption one press away; what is posted is the second card's;
//  12. (23 Dec, repairs/2026-12-23-hidden-posts-old-files-warnings.md) an Instagram that is signed out is said when the client
//      is chosen and nothing can be scheduled to it; "I reconnected it" or a good answer opens the form again; TikTok and a
//      check that gets no answer are not in the way;
//  13. (24 Dec, repairs/2026-12-24-approved-to-published.md) a card that already has a post is not sent again without asking:
//      Instagram went out and Facebook did not, so the press offers Facebook only; TikTok asks "Post it again"; Cancel in
//      that box sends nothing. A scheduled post cancelled in either queue sends its card back;
//  15. (29 Dec, repairs/2026-12-29-find-posted-cards-in-post) the list has a search box, on both sides: it finds a card by any part
//      of its name, also one already Posted (it says so) or whose day is over, never one still in the works; the posted card can
//      be sent, and nothing about it changes;
//   7. (Codex on #2555) a copy still on its way when the person goes back to "From files" never fills the caption or
//      cover; Cancel while an old copy is made again creates nothing; a TikTok retry after a lost answer copies an old
//      card again, under the same key.
// Nothing is ever posted for real: every function is answered here.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, analyticsReplyFromTable } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
// The test client's display name, read from the page's own roster (the only client this check uses).
const TEST_CLIENT = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '070-core-client-names.js.part'), 'utf8').match(/'[^']+'/g) || [])
  .map(q => q.slice(1, -1)).find(n => n.toLowerCase().replace(/[^a-z]/g, '') === 'sidneylaruel');
assert.ok(TEST_CLIENT, 'the test client is on the roster');
// What the page sends to post-source: the client's calendar id, which is what calendar_posts.client holds, not its
// display name (OPEN_REPAIRS 725, 16 Nov; the display name made every copy answer "That card was not found").
const TEST_CLIENT_ID = 'sidneylaruel';
const csv = (v) => '"' + String(v).replace(/"/g, '""') + '"';
const CLIENTS_CSV = ['client_name,postforme_account_id,postforme_instagram_account_id,postforme_facebook_account_id',
  `${csv(TEST_CLIENT)},${csv('spc_fixtureTikTok0001')},${csv('spc_fixtureInstagram01')},`].join('\r\n') + '\r\n';
const SMALL = 'https://frame.example.test/small-copy.mp4';
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const approved = { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' };
// Dated relative to today, so no month change ever moves them out of range.
const POSTS = [
  Object.assign({ id: 'p_card_a', name: 'Video 15', scheduled_date: iso(0), order_index: 1, asset_url: 'https://f.io/cardA', caption: 'The Instagram caption', caption_alt: 'The TikTok caption', caption_alt_platform: 'tiktok' }, approved),
  Object.assign({ id: 'p_card_old', name: 'Video 9', scheduled_date: iso(-3), order_index: 2, asset_url: 'https://f.io/old', caption: 'old' }, approved),
  { id: 'p_card_wip', name: 'Video 16', scheduled_date: iso(4), order_index: 3, asset_url: 'https://f.io/wip', caption: 'wip', video_status: 'In Progress', graphic_status: 'Approved', caption_status: 'Approved' },
];

// Three cards that can go out: two with their own words, one with neither caption nor thumbnail.
const THREE = [POSTS[0],
  Object.assign({ id: 'p_card_b', name: 'Video 20', scheduled_date: iso(0), order_index: 4, asset_url: 'https://f.io/cardB', caption: 'Words of the second card', youtube_title: '' }, approved),
  Object.assign({ id: 'p_card_c', name: 'Video 21', scheduled_date: iso(0), order_index: 5, asset_url: 'https://f.io/cardC', caption: '' }, approved)];

async function newPage(browser, opts) {
  const o = Object.assign({ flag: true, viewport: { width: 1440, height: 1000 }, copyFails: 0 }, opts || {});
  const context = await browser.newContext({ viewport: o.viewport });
  const log = { sent: [], copies: [], previews: [], creates: [], mints: 0, puts: [], calendarReads: [] };
  let copyNo = 0;
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const req = route.request(); const url = req.url();
    const reply = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (/key-verify/.test(url)) return reply(200, { ok: true, role: 'admin', member: ADMIN });
    if (/functions\/v1\/analytics-read/.test(url)) return route.fulfill(analyticsReplyFromTable(req, (o.facebook ? CLIENTS_CSV.replace(/,(\r\n)$/, ',"spc_fixtureFacebook01"$1') : CLIENTS_CSV), cors));
    if (/\/rest\/v1\/syncview_runtime_flags/.test(url)) {
      const rows = [];
      if (/tiktok_upload_source/.test(url)) rows.push({ key: 'tiktok_upload_source', value: { source: 'supabase' } });
      if (o.flag && /post_sources_v1/.test(url)) rows.push({ key: 'post_sources_v1', value: o.flag === true ? { clients: ['sidneylaruel'] } : o.flag });
      return reply(200, rows);
    }
    if (/functions\/v1\/post-source\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      log.copies.push(body);
      if (o.copyDelayMs) await new Promise((r) => setTimeout(r, o.copyDelayMs));
      if (copyNo++ < o.copyFails) return reply(409, { ok: false, error: 'no_link', message: 'This card has no Frame link yet.' });
      return reply(200, { ok: true, media_url: 'https://data.postforme.dev/v/' + copyNo, file_name: 'video_15_final.mp4', rendition: 'original', fell_back_from_original: false,
        bytes: 28291416, width: 1080, height: 1920, duration_seconds: 57.28, thumb_url: body.post_id === 'p_card_c' ? '' : 'https://data.postforme.dev/t/' + copyNo, thumb_note: '', metadata_fields: [], took_ms: 4875 });
    }
    if (/functions\/v1\/frameio-view\b/.test(url)) {
      log.previews.push(JSON.parse(req.postData() || '{}'));
      return reply(200, { ok: true, video: { url: SMALL, renditions: { efficient: SMALL, high_quality: SMALL + '?hq' } } });
    }
    if (/functions\/v1\/(instagram-upload|tiktok-upload)(\?|$)/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      if (body.action === 'card_posts') return reply(200, { ok: true, cards: log.cards || {} });
      if (body.action === 'card_scheduled') { log.sent.push([body.side, body.id].join(':')); return reply(200, { ok: true, moved: true }); }
      if (body.action === 'card_unscheduled') { log.sent.push(['back', body.side, body.id].join(':')); return reply(200, { ok: true, moved: true }); }
      if (body.action === 'list' && o.rows) return reply(200, { ok: true, rows: o.rows });
      if (body.action === 'cancel') return reply(200, { ok: true, row: { ...o.rows[0], status: 'cancelled' } });
      if (body.action === 'account_check') { log.checks = (log.checks || 0) + 1; return o.health ? reply(200, Object.assign({ ok: true, account: 'spc_fixtureInstagram01', state: '', at: '' }, o.health)) : reply(500, { ok: false }); }
      if (body.action === 'mint') { log.mints++; return reply(200, { ok: true, upload_url: 'https://storage.postforme.test/put', media_url: 'https://data.postforme.dev/up' }); }
      if (body.action === 'create') {
        log.creates.push(Object.assign({ fn: /instagram/.test(url) ? 'instagram' : 'tiktok' }, body));
        if (o.already && !body.again && body.instagram !== false) return reply(409, { ok: false, code: 'card_already_out', error: 'This card already has a post.', nets: [{ name: o.already, status: 'posted', posted: new Date().toISOString(), due: '', tz: 'UTC' }] });
        if (o.createFailsOnce && log.creates.length === 1) return reply(502, { ok: false, error: 'upstream' });
        return reply(200, { ok: true, row: { id: 'row_' + log.creates.length, status: 'scheduled', client_name: body.clientName, title: body.title, created_at: new Date().toISOString() } });
      }
      return reply(200, { ok: true, rows: [] });
    }
    // Only the one client's own card read (the app's cross-client lists keep the empty default answer).
    if (/\/rest\/v1\/calendar_posts\b/.test(url) && /[?&]client=eq\./.test(url) && o.calendarRead) {
      log.calendarReads.push(url);
      if (o.calendarRead.delayMs) await new Promise((r) => setTimeout(r, o.calendarRead.delayMs));
      if (o.calendarRead.fail) return reply(503, { message: 'unavailable' });
      // failForMs: every read fails until that long after the first one, then answers (a network that comes back).
      if (o.calendarRead.failForMs) {
        if (!log.firstCalendarReadAt) log.firstCalendarReadAt = Date.now();
        if (Date.now() - log.firstCalendarReadAt < o.calendarRead.failForMs) return reply(503, { message: 'unavailable' });
      }
      return reply(200, o.calendarRead.posts || POSTS);
    }
    if (/functions\/v1\/tiktok-upload-cancel\b/.test(url)) return reply(200, { ok: true, code: 'cancelled' });
    if (/write-diagnostics/.test(url)) return reply(200, { ok: true });
    if (req.method() === 'PUT') { log.puts.push(url); return route.fulfill({ status: 200, headers: cors, body: '' }); }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) || /tiktok-uploads-list/.test(url) ? '[]' : '{}' });
  });
  await seedStaffIdentity(context, ADMIN);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, log, errors };
}

async function openTikTok(page, base, opts) {
  await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
  // The client's Calendar, as if it had been open: the cards come from the page's own copy (nothing is fetched).
  // coldCalendar: the Calendar was never opened in this browser (the Post tab opened first, or on a phone).
  if (!(opts && opts.coldCalendar)) await page.evaluate(({ client, posts }) => { calState.client = client; calState.posts = posts; }, { client: TEST_CLIENT, posts: (opts && opts.posts) || POSTS });
  await page.fill('#tkClientInput', TEST_CLIENT);
  await page.press('#tkClientInput', 'Enter');
  await page.waitForSelector('[data-tk-picked-client]');
}
async function pickSv(page, id, value) {
  await page.click(`#${id}Btn`);
  await page.click(`#${id}Menu [data-sv-select-option][data-value=${JSON.stringify(value)}]`);
}
const options = (page, id) => page.$$eval(`#${id}Menu [data-sv-select-option]`, els => els.map(e => e.getAttribute('data-value')));
const textOf = (page, sel) => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const ok = (cond, what) => { assert.ok(cond, what); checks++; };
  try {
    // ---- 1. TikTok, from a card
    {
      const { context, page, log, errors } = await newPage(browser);
      await openTikTok(page, base);
      await page.waitForSelector('input[name="tkSrcMode"]');
      // OPEN_REPAIRS 687 (the owner, 3 Nov): "From Content Calendar" is the default; "From files" is the second choice.
      ok(await page.isChecked('input[name="tkSrcMode"][value="card"]') && await page.locator('#tkDrop').count() === 0, 'TikTok: "From Content Calendar" is the default, with no drop zone');
      await page.click('label:has(input[name="tkSrcMode"][value="card"])');
      await page.waitForSelector('#tkSrcCardBtn');
      await page.click('#tkSrcCardBtn');
      assert.deepEqual(await options(page, 'tkSrcCard'), ['p_card_a']); checks++;   // not a past card, not one in progress
      await page.click('#tkSrcCardMenu [data-sv-select-option][data-value="p_card_a"]');
      await page.waitForSelector('#tkSrcReady');
      assert.deepEqual(log.copies[0], { client: TEST_CLIENT_ID, post_id: 'p_card_a', side: 'tiktok' }); checks++;
      ok(log.previews.length === 1 && log.previews[0].link === 'https://f.io/cardA' && log.previews[0].part === 'video', 'the preview asks frameio-view for the card\'s own link');
      assert.equal(await textOf(page, '#tkSrcReady .tk-file-name'), 'video_15_final.mp4'); checks++;
      assert.equal(await textOf(page, '#tkSrcFacts'), '1080×1920 · 27 MB · 57 s · Frame\'s original file'); checks++;
      await page.waitForSelector('#tkSrcPreview');
      assert.equal(await page.getAttribute('#tkSrcPreview', 'src'), SMALL); checks++;
      await page.waitForSelector('#tkPreviewVideo');
      assert.equal(await page.getAttribute('#tkPreviewVideo', 'src'), SMALL); checks++;   // the phone preview plays it too
      assert.equal(await page.inputValue('#tkTitle'), 'The TikTok caption'); checks++;   // the card's caption written for TikTok
      await page.click('#tkSubmit');
      await page.waitForFunction(() => !tkState.submitting && !tkState.error && !tkState.source.cardId);
      const c = log.creates[0];
      ok(c && c.fn === 'tiktok' && c.mediaUrl === 'https://data.postforme.dev/v/1', 'the TikTok post carries the copied address');
      ok(c.options.card_id === 'p_card_a' && c.options.card_client === TEST_CLIENT_ID, 'the TikTok post carries its card');
      ok(log.sent.length === 1 && /^tiktok:./.test(log.sent[0]) && log.sent[0] === 'tiktok:' + c.idempotencyKey, 'and its card is moved to Scheduled, once (' + log.sent + ')');
      ok(log.mints === 0 && log.puts.length === 0, 'TikTok: no storage address asked for, nothing uploaded from the browser');
      ok(await page.evaluate(() => !tkState.source.cardId), 'after the post the card is cleared');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- the card's video is replaced while the Post page is open: the new one is copied and shown, and nothing goes yet
    {
      const read = {};
      const { context, page, log, errors } = await newPage(browser, { calendarRead: read });
      await openTikTok(page, base);
      await page.waitForSelector('#tkSrcCardBtn');
      await pickSv(page, 'tkSrcCard', 'p_card_a');
      await page.waitForSelector('#tkSrcReady');
      read.posts = POSTS.map(p => p.id === 'p_card_a' ? Object.assign({}, p, { asset_url: 'https://f.io/cardA-v2' }) : p);
      await page.click('#tkSubmit');
      await page.waitForFunction(() => !tkState.submitting && /just replaced/.test(tkState.error || ''));
      ok(!log.creates.length && log.copies.length === 2, 'nothing is posted, and the new video is copied (' + log.copies.length + ')');
      await page.click('#tkSubmit');
      await page.waitForFunction(() => !tkState.submitting && !tkState.error && !tkState.source.cardId);
      ok(log.creates.length === 1 && log.creates[0].mediaUrl === 'https://data.postforme.dev/v/2' && log.copies.length === 2, 'the next press posts the new video (' + (log.creates[0] || {}).mediaUrl + ')');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- a card already scheduled says so in the list
    {
      const { context, page, errors } = await newPage(browser);
      await openTikTok(page, base, { posts: POSTS.map(p => p.id === 'p_card_a' ? Object.assign({}, p, { video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled' }) : p) });
      await page.waitForSelector('#tkSrcCardBtn');
      await page.click('#tkSrcCardBtn');
      ok((await textOf(page, '#tkSrcCardMenu [data-sv-select-option][data-value="p_card_a"]')).includes('Scheduled'), 'a scheduled card says Scheduled');
      await page.screenshot({ path: '/tmp/shots/picker-scheduled.png' });
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    // Two cards that would read the same, and a card with a change nobody has done yet.
    {
      const card = POSTS[0];
      const { context, page } = await newPage(browser);
      await openTikTok(page, base, { posts: [Object.assign({}, card, { id: 'twin_a', name: 'Twin', caption: 'First of the two' }), Object.assign({}, card, { id: 'twin_b', name: 'Twin', caption: 'Second of the two' }),
        Object.assign({}, card, { id: 'asked', name: 'Asked', caption_tweaks: JSON.stringify([{ id: 'n', body: 'change the end', is_tweak: true, done: false, created_at: '2026-01-01T00:00:00Z' }]) })] });
      await page.waitForSelector('#tkSrcCardBtn');
      await page.click('#tkSrcCardBtn');
      const said = await textOf(page, '#tkSrcCardMenu');
      ok(said.includes('Twin ("First of the two…")') && said.includes('Twin ("Second of the two…")'), 'two cards with one name and day are told apart');
      ok(/Asked[^|]*a change is still open/.test(said), 'a card with a change still open says so (' + said + ')');
      await context.close();
    }

    // ---- a refresh with a video from files: back on "From files", which asks for it again
    {
      const { context, page, errors } = await newPage(browser);
      await openTikTok(page, base);
      await page.click('label:has(input[name="tkSrcMode"][value="files"])');
      await page.setInputFiles('#tkFile', { name: 'my clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('x') });
      await page.waitForTimeout(900);
      await page.reload(); await page.waitForSelector('#tkDrop', { timeout: 15000 });
      ok((await textOf(page, '#tkDrop')).includes('Choose the video again: my clip.mp4'), 'after a refresh the video is asked for again');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 2. Instagram, from a card: the thumbnail is the cover
    {
      const { context, page, log, errors } = await newPage(browser);
      await openTikTok(page, base);
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector('input[name="igSrcMode"]');
      await page.click('label:has(input[name="igSrcMode"][value="card"])');
      await page.waitForSelector('#igSrcCardBtn');
      await pickSv(page, 'igSrcCard', 'p_card_a');
      await page.waitForSelector('#igSrcReady');
      assert.deepEqual(log.copies[0], { client: TEST_CLIENT_ID, post_id: 'p_card_a', side: 'instagram' }); checks++;
      assert.equal(await page.inputValue('#igTitle'), 'The Instagram caption'); checks++;
      ok(await page.locator('#igCoverRemote').count() === 1, 'Instagram: the card\'s thumbnail is the cover');
      ok(await page.locator('#igCardBtn').count() === 0, 'Instagram: no second card picker in the cover card');
      assert.equal(await page.getAttribute('#igPreviewImg', 'src'), 'https://data.postforme.dev/t/1'); checks++;
      await page.click('#igSubmit');
      await page.waitForFunction(() => !igState.submitting && igState.uploads.some(r => r.id === 'row_1'));
      const c = log.creates[0];
      ok(c && c.fn === 'instagram' && c.mediaUrl === 'https://data.postforme.dev/v/1' && c.coverUrl === 'https://data.postforme.dev/t/1', 'the Instagram post carries the copied video and thumbnail');
      ok(c.cardId === 'p_card_a' && c.cardClient === TEST_CLIENT_ID && log.sent.join() === 'instagram:row_1', 'the Instagram post carries its card, which is moved to Scheduled once (' + log.sent + ')');
      ok(log.mints === 0 && log.puts.length === 0, 'Instagram: no storage address asked for, nothing uploaded from the browser');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 11. "Try again" on a card that did not go out (198-card-posts, 23 Dec): the side that failed, that card
    // picked although its day is over, nothing posted by itself; work already on the form stays
    for (const side of ['instagram', 'tiktok']) {
      const { context, page, log, errors } = await newPage(browser, { calendarRead: {} });
      // From the client's Calendar, once its cards and what the queues say about them are in.
      const again = async () => {
        await page.evaluate(() => navTo('calendar'));
        await page.waitForFunction(() => { const p = calState.posts.find(x => x.id === 'p_card_old'); return !!p && !!svCardPostState(p); }, null, { timeout: 10000 });
        await page.evaluate(() => svCardPostAgain('p_card_old'));
      };
      log.cards = { p_card_old: [{ name: side, side, status: 'failed', due: new Date(Date.now() - 3 * 86400000).toISOString(), tz: 'UTC', posted: '', error: 'x', made: '' }] };
      await openTikTok(page, base, { coldCalendar: true });
      await again();
      const st = side === 'instagram' ? 'igState' : 'tkState';
      await page.waitForFunction(k => { const s = (k === 'igState' ? igState : tkState).source; return s && s.cardId === 'p_card_old' && s.state === 'ready'; }, st, { timeout: 8000 });
      ok(await page.evaluate(() => tkState.platform) === side, side + ': Try again opens that side');
      ok(await page.evaluate(k => (k === 'igState' ? igState : tkState).title, st) === 'old', side + ': with the card and its caption');
      ok(log.copies.length === 1 && log.copies[0].side === side && !log.creates.length, side + ': one copy, on that side only, and nothing is posted by itself (' + JSON.stringify(log.copies) + ')');
      // Again, with somebody's own words on the form: they stay, and the page says what to do.
      await page.evaluate(k => { const s = k === 'igState' ? igState : tkState; svPostSourceClear(s.source); s.title = 'My own words'; s.titleFromCard = ''; s.captionFill = null; }, st);
      await again();
      await page.waitForFunction(() => /A post is already started here/.test(document.body.textContent), null, { timeout: 5000 });
      ok(await page.evaluate(k => { const s = k === 'igState' ? igState : tkState; return s.title === 'My own words' && !s.source.cardId; }, st), side + ': words already there stay, and it says so');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 10. another card: what the first one filled in leaves with it (both sides)
    for (const side of ['ig', 'tk']) {
      const ig = side === 'ig', title = ig ? '#igTitle' : '#tkTitle', first = ig ? 'The Instagram caption' : 'The TikTok caption';
      const { context, page, log, errors } = await newPage(browser, { copyDelayMs: 500 });
      await openTikTok(page, base, { posts: THREE });
      if (ig) {
        await page.click('#tkPlatInstagram');
        await page.waitForSelector('#igFormCol:not([hidden])');
        if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      }
      await page.waitForSelector(`#${side}SrcCardBtn`);
      const ready = name => page.waitForFunction(([s, n]) => { const src = (s === 'ig' ? igState : tkState).source; return src.state === 'ready' && src.cardName === n; }, [side, name]);
      const words = () => page.inputValue(title);
      const say = (what, got, want) => { assert.equal(got, want, `${side}: ${what}`); checks++; };
      const cover = () => page.evaluate(() => igState.cover.remoteUrl);

      await pickSv(page, side + 'SrcCard', 'p_card_a');
      await ready('Video 15');
      say('the first card fills its caption', await words(), first);
      await pickSv(page, side + 'SrcCard', 'p_card_b');
      say('the second card is picked: the first one\'s caption is gone at once, before the copy is in', await words(), '');
      if (ig) say('and so is its thumbnail', await cover(), '');
      await ready('Video 20');
      say('then the second card\'s own caption', await words(), 'Words of the second card');
      ok((await textOf(page, `#${side}CapFill`)).includes('Video 20'), side + ': the line names the second card');
      if (ig) ok((await page.textContent('#igPreviewCol, .ig-preview, body')).includes('Words of the second card') && await cover(), 'ig: the preview has the second card\'s words, and its thumbnail is the cover');

      // A card with neither: nothing of the one before stays.
      await pickSv(page, side + 'SrcCard', 'p_card_c');
      await ready('Video 21');
      say('a card without a caption leaves the box empty', await words(), '');
      if (ig) say('and without a thumbnail there is no cover', await cover(), '');

      // Remove, and From files, take the caption along; back on the card it is there again.
      await pickSv(page, side + 'SrcCard', 'p_card_a');
      await ready('Video 15');
      await page.click(`label:has(input[name="${side}SrcMode"][value="files"])`);
      say('From files: the card\'s caption leaves', await words(), '');
      await page.click(`label:has(input[name="${side}SrcMode"][value="card"])`);
      say('back on the card: its caption again', await words(), first);
      await page.click(`#${side}SrcRemove`);
      say('Remove: the caption leaves with the card', await words(), '');

      // Typed or changed words are the person's: they stay, and the line offers the new card's own.
      await pickSv(page, side + 'SrcCard', 'p_card_a');
      await ready('Video 15');
      await page.fill(title, 'My own words');
      await pickSv(page, side + 'SrcCard', 'p_card_b');
      await ready('Video 20');
      say('typed words stay', await words(), 'My own words');
      ok(/These words were here before you picked Video 20/.test(await textOf(page, `#${side}CapKept`)), side + ': and a line says so');
      await page.click(`#${side}CapKeptUse`);
      say('one press takes the card\'s own', await words(), 'Words of the second card');
      ok(await page.locator(`#${side}CapKept`).count() === 0, side + ': the line is gone');
      await pickSv(page, side + 'SrcCard', 'p_card_c');
      await ready('Video 21');
      say('and it leaves with that card like any other', await words(), '');

      if (!ig) {
        // TikTok's draft keeps the caption over a refresh: still known as the card's, so the next card replaces it.
        await pickSv(page, 'tkSrcCard', 'p_card_a');
        await ready('Video 15');
        await page.waitForTimeout(600);
        await openTikTok(page, base, { posts: THREE });
        say('after a refresh the draft is back', await words(), first);
      } else {
        // A title the first card gave the YouTube side leaves too.
        await page.evaluate(() => { Object.assign(igState.yt, { title: 'First card title', fromCard: 'First card title', edited: true }); });
      }
      await pickSv(page, side + 'SrcCard', 'p_card_b');
      await ready('Video 20');
      say('the second card\'s caption', await words(), 'Words of the second card');
      if (ig) say('no YouTube title of another card', await page.evaluate(() => igState.yt.title), '');
      await page.click(`#${side}Submit`);
      for (let i = 0; i < 50 && !log.creates.length; i++) await page.waitForTimeout(100);
      const sent = log.creates[0] || {};
      say('what is posted is the second card\'s caption', sent.caption || sent.title, 'Words of the second card');
      ok(!JSON.stringify(sent).includes(first), side + ': and nothing of the first one');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 10b. another client: a card's caption never goes along, typed words say for whom they were (both sides,
    //      over a refresh, and from a draft written before captions were remembered)
    for (const side of ['ig', 'tk']) {
      const ig = side === 'ig', title = ig ? '#igTitle' : '#tkTitle', kept = `#${side}CapKept`;
      const { context, page, errors } = await newPage(browser);
      await openTikTok(page, base, { posts: THREE });
      const other = await page.evaluate(mine => WL_CLIENT_NAMES.find(n => n !== mine), TEST_CLIENT);   // read, never written here
      const client = async name => {
        if (ig) await pickSv(page, 'igClient', name);
        else await page.evaluate(n => _tkPickClient(n), name);
        await page.waitForFunction(([s, n]) => (s === 'ig' ? igState : tkState).client === n, [side, name]);
      };
      const words = () => page.inputValue(title);
      const say = (what, got, want) => { assert.equal(got, want, `${side}: ${what}`); checks++; };
      const toSide = async () => {
        if (!ig) return;
        await page.click('#tkPlatInstagram');
        await page.waitForSelector('#igFormCol:not([hidden])');
      };
      await toSide();
      await client(TEST_CLIENT);
      await pickSv(page, side + 'SrcCard', 'p_card_a');
      await page.waitForSelector(`#${side}SrcReady`);
      ok((await words()).length > 0, side + ': the card\'s caption is in');
      await client(other);
      say('another client: the card\'s caption does not go along', await words(), '');
      ok(await page.locator(kept).count() === 0, side + ': and there is nothing to say about it');

      await client(TEST_CLIENT);
      await page.fill(title, 'Typed for the first client');
      ok(await page.locator(kept).count() === 0, side + ': no line while the client is the same');
      await client(other);
      say('typed words stay', await words(), 'Typed for the first client');
      say('and the line says for whom they were', (await textOf(page, kept)).startsWith(`These words were written for ${TEST_CLIENT}.`), true);
      await client(TEST_CLIENT);
      ok(await page.locator(kept).count() === 0, side + ': back on their own client there is no line');
      await client(other);
      await page.waitForTimeout(600);
      await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
      if (ig) { await page.waitForSelector('.tk-page'); if (!(await page.locator('#igFormCol:not([hidden])').count())) await toSide(); }
      await page.waitForSelector(kept);
      say('after a refresh the words are back', await words(), 'Typed for the first client');
      ok((await textOf(page, kept)).includes(TEST_CLIENT), side + ': and the line still says for whom they were');
      await page.click(kept + 'Use');
      say('Clear empties the box', await words(), '');
      ok(await page.locator(kept).count() === 0, side + ': and the line is gone');
      await client(TEST_CLIENT);
      await page.fill(title, 'More words');
      await client(other);
      await page.waitForSelector(kept);
      await page.type(title, '!');
      ok(await page.locator(kept).count() === 0, side + ': edited words are this client\'s, the line goes');

      if (!ig) {
        // A card's caption in the kept draft, then a refresh, then another client: gone too.
        await page.fill(title, '');
        await client(TEST_CLIENT);
        await page.evaluate(({ c, posts }) => { calState.client = c; calState.posts = posts; _tkRenderForm(); }, { c: TEST_CLIENT, posts: THREE });
        await pickSv(page, 'tkSrcCard', 'p_card_a');
        await page.waitForSelector('#tkSrcReady');
        await page.waitForTimeout(600);
        const again = async () => { await page.goto(base + '/post', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#tkTitle', { timeout: 20000 }); };
        await again();
        ok((await words()).length > 0, 'tk: the draft brings the card\'s caption back');
        await client(other);
        say('kept draft, another client: the card\'s caption is gone', await words(), '');
        // A draft from before this fix knows only the words and the client: the line says whose they were.
        await page.evaluate(c => { clearTimeout(_tkSaveTimer); localStorage.setItem(TIKTOK_FORM_KEY, JSON.stringify({ client: c, title: 'An old caption' })); }, TEST_CLIENT);
        await again();
        say('an older draft: its words are back', await words(), 'An old caption');
        await client(other);
        ok((await textOf(page, kept)).includes(TEST_CLIENT), 'tk: an older draft\'s words say for whom they were');
      }
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 3. a failed copy, then Try again
    {
      const { context, page, log, errors } = await newPage(browser, { copyFails: 1 });
      await openTikTok(page, base);
      await page.waitForSelector('input[name="tkSrcMode"]');
      await page.click('label:has(input[name="tkSrcMode"][value="card"])');
      await pickSv(page, 'tkSrcCard', 'p_card_a');
      await page.waitForSelector('#tkSrcRetry');
      assert.equal(await textOf(page, '#tkSrcStatus'), 'This card has no Frame link yet.'); checks++;
      ok(await page.isDisabled('#tkSubmit'), 'Post stays off while there is no copy');
      await page.click('#tkSrcRetry');
      await page.waitForSelector('#tkSrcReady');
      ok(log.copies.length === 2, 'Try again copies again');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 4. an old copy is made again at the press, under the same key
    {
      const { context, page, log, errors } = await newPage(browser, { createFailsOnce: true });
      await openTikTok(page, base);
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector('input[name="igSrcMode"]');
      await page.click('label:has(input[name="igSrcMode"][value="card"])');
      await pickSv(page, 'igSrcCard', 'p_card_a');
      await page.waitForSelector('#igSrcReady');
      await page.click('#igSubmit');
      await page.waitForFunction(() => !igState.submitting && !!igState.error);
      ok(log.creates.length === 1 && log.copies.length === 1, 'the first press: one create, its answer lost');
      await page.evaluate(() => { igState.source.copiedAt = Date.now() - 21 * 3600 * 1000; });
      await page.click('#igSubmit');
      await page.waitForFunction(() => !igState.submitting && igState.uploads.some(r => r.id === 'row_2'));
      ok(log.copies.length === 2, 'a copy older than 20 hours is made again before the post');
      ok(log.creates[1].mediaUrl === 'https://data.postforme.dev/v/2' && log.creates[1].coverUrl === 'https://data.postforme.dev/t/2', 'the post carries the new copy');
      assert.equal(log.creates[1].idempotencyKey, log.creates[0].idempotencyKey, 'the same key: the server adopts the first post if it was made'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 5. switch off: today's page
    {
      const { context, page, log, errors } = await newPage(browser, { flag: false });
      await openTikTok(page, base);
      await page.waitForSelector('#tkDrop');
      await page.waitForTimeout(300);
      ok(await page.locator('input[name="tkSrcMode"]').count() === 0, 'switch off: no "From a card" on TikTok');
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector('#igDrop');
      ok(await page.locator('input[name="igSrcMode"]').count() === 0, 'switch off: no "From a card" on Instagram');
      ok(log.copies.length === 0 && log.previews.length === 0, 'switch off: post-source and frameio-view are never asked');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 7a. back to files while a copy is on its way: the abandoned card fills nothing
    {
      const { context, page, log, errors } = await newPage(browser, { copyDelayMs: 1500 });
      await openTikTok(page, base);
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector('input[name="igSrcMode"]');
      await page.click('label:has(input[name="igSrcMode"][value="card"])');
      await pickSv(page, 'igSrcCard', 'p_card_a');
      await page.waitForSelector('#igSrcStatus');
      await page.click('label:has(input[name="igSrcMode"][value="files"])');
      await page.waitForTimeout(2200);
      ok(log.copies.length === 1, 'the copy was asked for');
      assert.equal(await page.inputValue('#igTitle'), ''); checks++;   // the abandoned card's caption never lands
      ok(await page.locator('#igCoverRemote').count() === 0 && await page.evaluate(() => !igState.cover.remoteUrl), 'nor its thumbnail as the cover');
      ok(await page.locator('#igDrop').count() === 1, 'the drop zone is back');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 7b. TikTok: Cancel while an old copy is made again creates nothing
    {
      const { context, page, log, errors } = await newPage(browser, { copyDelayMs: 1200 });
      await openTikTok(page, base);
      await page.waitForSelector('input[name="tkSrcMode"]');
      await page.click('label:has(input[name="tkSrcMode"][value="card"])');
      await pickSv(page, 'tkSrcCard', 'p_card_a');
      await page.waitForSelector('#tkSrcReady');
      await page.evaluate(() => { tkState.source.copiedAt = Date.now() - 21 * 3600 * 1000; });
      await page.click('#tkSubmit');
      await page.waitForSelector('#tkFormCol button:has-text("Cancel")');
      await page.click('#tkFormCol button:has-text("Cancel")');
      await page.waitForFunction(() => !tkState.submitting);
      await page.waitForTimeout(1500);
      ok(log.copies.length === 2, 'the old copy was being made again');
      ok(log.creates.length === 0, 'Cancel before the create: no post is created');
      assert.equal(await page.evaluate(() => tkState.error), 'Upload cancelled.'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 7c. TikTok: a retry after a lost answer copies an old card again, same key
    {
      const { context, page, log, errors } = await newPage(browser, { createFailsOnce: true });
      await openTikTok(page, base);
      await page.waitForSelector('input[name="tkSrcMode"]');
      await page.click('label:has(input[name="tkSrcMode"][value="card"])');
      await pickSv(page, 'tkSrcCard', 'p_card_a');
      await page.waitForSelector('#tkSrcReady');
      await page.click('#tkSubmit');
      await page.waitForFunction(() => !tkState.submitting && !!tkState.error);
      ok(log.creates.length === 1 && !!(await page.evaluate(() => tkState.retryCreate && tkState.retryCreate.key)), 'the first press: its answer lost, its key kept');
      await page.evaluate(() => { tkState.source.copiedAt = Date.now() - 21 * 3600 * 1000; });
      await page.click('#tkSubmit');
      await page.waitForFunction(() => !tkState.submitting && !tkState.error);
      ok(log.copies.length === 2, 'the old copy is made again before the retry');
      ok(log.creates.length === 2 && log.creates[1].mediaUrl === 'https://data.postforme.dev/v/2', 'the retry carries the new copy');
      assert.equal(log.creates[1].idempotencyKey, log.creates[0].idempotencyKey, 'under the same key'); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 8. the staff rule: a listed staff member gets it for every client; the client lists work as before
    for (const [label, flag, on] of [
      ['staff listed by name, client not listed', { staff: ['QA Admin'], clients: ['someotherclient'] }, true],
      ['staff listed by id, no client list', { staff: ['qa_admin'] }, true],
      ['another staff member listed, client not listed', { staff: ['somebody else'], clients: ['someotherclient'] }, false],
      ['only another client listed', { clients: ['someotherclient'] }, false],
      ['the test client listed', { clients: ['sidneylaruel'] }, true],
      ['all', { all: true }, true],
    ]) {
      const { context, page, log, errors } = await newPage(browser, { flag });
      await openTikTok(page, base);
      await page.waitForSelector(on ? 'input[name="tkSrcMode"]' : '#tkDrop');
      await page.waitForTimeout(300);
      ok((await page.locator('input[name="tkSrcMode"]').count() > 0) === on, label + ': "From a card" ' + (on ? 'shown' : 'hidden') + ' on TikTok');
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector(on ? 'input[name="igSrcMode"]' : '#igDrop');
      await page.waitForTimeout(300);
      ok((await page.locator('input[name="igSrcMode"]').count() > 0) === on, label + ': "From a card" ' + (on ? 'shown' : 'hidden') + ' on Instagram');
      if (!on) ok(log.copies.length === 0, label + ': post-source is never asked');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 9. (OPEN_REPAIRS 719) the Calendar never opened in this browser: the picker reads the client's cards itself,
    //      says it is loading meanwhile (not "no cards"), lists them once they are in, and picking one copies it.
    {
      const { context, page, log, errors } = await newPage(browser, { calendarRead: { delayMs: 1500 } });
      await openTikTok(page, base, { coldCalendar: true });
      await page.waitForSelector('#tkSrcLoading');
      ok(await page.locator('#tkSrcEmpty').count() === 0, 'cold Calendar: "Loading" while the cards are read, never "no cards"');
      await page.waitForSelector('#tkSrcCardBtn', { timeout: 10000 });
      ok(log.calendarReads.length === 1 && /client=eq\.sidneylaruel/.test(log.calendarReads[0]), 'cold Calendar: the client\'s cards are read once, by its slug');
      await page.click('#tkSrcCardBtn');
      assert.deepEqual(await options(page, 'tkSrcCard'), ['p_card_a']); checks++;   // the same rule as a warm Calendar
      await page.click('#tkSrcCardMenu [data-sv-select-option][data-value="p_card_a"]');
      await page.waitForSelector('#tkSrcReady');
      assert.deepEqual(log.copies[0], { client: TEST_CLIENT_ID, post_id: 'p_card_a', side: 'tiktok' }); checks++;
      // Instagram reuses the read: no second request for the same client.
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector('#igSrcCardBtn');
      ok(log.calendarReads.length === 1, 'cold Calendar: Instagram reuses the same read');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    // ---- 9b. a failed read says so, never "no cards"
    {
      const { context, page, log, errors } = await newPage(browser, { calendarRead: { fail: true } });
      await openTikTok(page, base, { coldCalendar: true });
      await page.waitForSelector('#tkSrcFailed', { timeout: 15000 });
      ok(await page.locator('#tkSrcEmpty').count() === 0 && /could not be read/i.test(await textOf(page, '#tkSrcFailed')), 'cold Calendar, failed read: it says the cards could not be read');
      ok(log.calendarReads.length >= 1, 'the read was tried');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 9c. (Codex P2 on #2641) a failed read is tried again on its own: nobody touches the page, and the cards come
    //      in once the network is back. The failed line only promises a retry while one is coming.
    {
      const { context, page, log, errors } = await newPage(browser, { calendarRead: { failForMs: 4000 } });
      await openTikTok(page, base, { coldCalendar: true });
      await page.waitForSelector('#tkSrcFailed', { timeout: 15000 });
      ok(/tries again on its own/i.test(await textOf(page, '#tkSrcFailed')), 'a failed read says it tries again on its own');
      await page.waitForSelector('#tkSrcCardBtn', { timeout: 40000 });
      ok(log.calendarReads.length >= 2, 'the read was made again with no click (' + log.calendarReads.length + ' requests)');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 9d. the redraw when the cards land keeps the caret where the person is typing (OPEN_REPAIRS 718/719)
    {
      const { context, page, errors } = await newPage(browser, { calendarRead: { delayMs: 2500 } });
      await openTikTok(page, base, { coldCalendar: true });
      await page.waitForSelector('#tkSrcLoading');
      await page.click('#tkTitle');
      await page.keyboard.type('Typed while the cards load');
      await page.$eval('#tkTitle', el => el.setSelectionRange(5, 5));
      await page.waitForSelector('#tkSrcCardBtn', { timeout: 10000 });
      const at = await page.evaluate(() => { const el = document.activeElement; return { id: el && el.id, caret: el && el.selectionStart, value: el && el.value }; });
      assert.deepEqual(at, { id: 'tkTitle', caret: 5, value: 'Typed while the cards load' }); checks++;
      await page.keyboard.type('X');
      ok(await page.$eval('#tkTitle', el => el.value) === 'TypedX while the cards load', 'typing after the redraw goes on at the same place');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 15. a posted card is found by its name
    for (const side of ['tk', 'ig']) {
      const { context, page, log, errors } = await newPage(browser);
      const posted = { id: 'p_card_out', name: 'Breathwork Reel 4', scheduled_date: iso(-6), order_index: 6, status: 'Posted', asset_url: 'https://f.io/out', caption: 'Words that went out', video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted' };
      await openTikTok(page, base, { posts: POSTS.concat(posted) });
      if (side === 'ig') { await page.click('#tkPlatInstagram'); await page.waitForSelector('#igFormCol:not([hidden])'); if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT); }
      const card = side + 'SrcCard';
      await page.waitForSelector(`#${card}Btn`);
      await page.click(`#${card}Btn`);
      assert.deepEqual(await options(page, card), ['p_card_a']); checks++;   // the list itself is as it was
      ok(await page.evaluate(id => document.activeElement && document.activeElement.id === id, card + 'Find'), side + ': the search box has the caret');
      await page.keyboard.type('video');
      assert.deepEqual(await options(page, card), ['p_card_a', 'p_card_old']); checks++;   // newest day first, not the one in progress
      await page.fill(`#${card}Find`, 'nothing like it');
      ok(/^No card with that name/.test(await textOf(page, `#${card}Rows`)), side + ': says when nothing has that name');
      await page.fill(`#${card}Find`, 'REEL breath');
      assert.deepEqual(await options(page, card), ['p_card_out']); checks++;
      ok(await textOf(page, `#${card}Rows .sv-option-tag`) === 'Posted', side + ': the found card says Posted');
      // A redraw nobody asked for keeps the search as it is.
      await page.evaluate(() => window.dispatchEvent(new Event('sv-post-cards')));
      ok(await page.evaluate(id => document.activeElement.id === id + 'Find' && document.activeElement.value === 'REEL breath' && document.getElementById(id + 'Wrap').classList.contains('open'), card), side + ': a redraw keeps the search open');
      assert.deepEqual(await options(page, card), ['p_card_out']); checks++;
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${side}-search.png` });
      await page.keyboard.press('Enter');
      await page.waitForSelector(`#${side}SrcReady`);
      ok(log.copies.length === 1 && log.copies[0].post_id === 'p_card_out', side + ': Enter picks it and copies its video');
      ok(/^Breathwork Reel 4/.test(await textOf(page, `#${card}Label`)) && await textOf(page, `#${card}Btn .sv-option-tag`) === 'Posted', side + ': picked, it still says Posted');
      ok(await page.inputValue(`#${side}Title`) === 'Words that went out', side + ': its caption fills the box');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${side}-picked.png` });
      await page.click(`#${card}Btn`);
      assert.deepEqual(await options(page, card), ['p_card_out', 'p_card_a']); checks++;
      await page.keyboard.press('Escape');
      await page.click(`#${side}Submit`);
      await page.waitForFunction(() => !tkState.submitting && !igState.submitting && !tkState.source?.cardId && !igState.source?.cardId);
      ok(log.creates.length === 1 && (log.creates[0].cardId || log.creates[0].options.card_id) === 'p_card_out', side + ': the post carries the posted card');
      assert.deepEqual(await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'p_card_out'); return p; }), posted); checks++;   // status, day and link as they were
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 12. an Instagram that is signed out
    for (const width of [1440, 390]) {
      const health = { state: 'signed_out', at: '2026-12-21T16:00:00Z' };
      const { context, page, log, errors } = await newPage(browser, { health, viewport: { width, height: 1000 } });
      await openTikTok(page, base);
      ok(await page.locator('#igHealth').count() === 0 && !log.checks, 'signed out: TikTok is not asked and not stopped');
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await page.waitForSelector('#igHealth');
      assert.match(await textOf(page, '#igHealth'), /^Reconnect this Instagram first ?The last post on Dec 21 failed because this Instagram is signed out\./); checks++;
      ok(await page.getAttribute('#igHealth a', 'href') === 'https://www.postforme.dev' && await noSideScroll(page), width + ' wide: the way to reconnect, no sideways scroll');
      await pickSv(page, 'igSrcCard', 'p_card_a');
      await page.waitForSelector('#igSrcReady');
      ok(await page.isDisabled('#igSubmit'), 'signed out: nothing can be scheduled');
      if (process.env.POST_HEALTH_SHOT_DIR) { await page.locator('#igHealth').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: path.join(process.env.POST_HEALTH_SHOT_DIR, 'post-' + width + '.png') }); }
      if (width === 390) {   // the person says it is done
        // More than five minutes later the form asks again by itself: the same answer must leave the button working.
        const asked = log.checks;
        await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 6 * 60000; });
        await page.click('#tkPlatTiktok'); await page.click('#tkPlatInstagram');
        await page.waitForSelector('#igHealthFixed');
        await page.waitForFunction(() => !document.getElementById('igHealthFixed').disabled, null, { timeout: 5000 });
        ok(log.checks > asked, 'asked again after a while, and the button still works (' + asked + ' then ' + log.checks + ')');
        await page.click('#igHealthFixed');
        await page.waitForFunction(() => !document.getElementById('igHealth'));
        ok(await page.isEnabled('#igSubmit'), 'the person reconnected it and says so: the form is open again');
      } else {               // Post for Me says it is not connected: only a good answer opens it, asked on coming back to the tab
        health.state = 'disconnected'; health.at = '';
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(() => /not connected in Post for Me/.test((document.getElementById('igHealth') || {}).textContent || ''));
        await page.click('#igHealthFixed');
        await page.waitForFunction(() => { const b = document.getElementById('igHealthFixed'); return b && !b.disabled; });
        ok(await page.isDisabled('#igSubmit') && await textOf(page, '#igHealthFixed') === 'Check again', 'not connected: a press alone does not open the form');
        health.state = '';
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(() => !document.getElementById('igHealth'));
        ok(await page.isEnabled('#igSubmit') && await page.inputValue('#igTitle') === 'The Instagram caption', 'connected again: open by itself, nothing on the form lost');
      }
      ok(log.creates.length === 0, 'and nothing was posted meanwhile');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 13. a card that already has a post, and a cancelled one
    const boxText = (page) => textOf(page, '#confirmMsg');
    {
      const { context, page, log, errors } = await newPage(browser, { already: 'instagram', facebook: true });
      await openTikTok(page, base);
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('#igFormCol:not([hidden])');
      if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
      await pickSv(page, 'igSrcCard', 'p_card_a');
      await page.waitForSelector('#igSrcReady');
      ok(await page.isChecked('#igFacebook'), 'Instagram and Facebook, as the client has them');
      await page.click('#igSubmit');
      await page.waitForSelector('#confirmOverlay.active');
      ok(/^It already has a post\. Instagram: posted today, \d+:\d\d [AP]M\.$/.test(await boxText(page)), 'Instagram went out before: it says so (' + await boxText(page) + ')');
      assert.equal(await textOf(page, '#confirmYes'), 'Send to Facebook only'); checks++;
      await page.keyboard.press('Escape');
      ok(log.creates.length === 1 && await page.isEnabled('#igSubmit') && await page.inputValue('#igTitle') === 'The Instagram caption', 'no: nothing sent, and the form is as it was');
      await page.click('#igSubmit');
      await page.waitForSelector('#confirmOverlay.active');
      await page.click('#confirmYes');
      await page.waitForFunction(() => /Sent to Facebook/.test((igState.notice || '')));
      const c = log.creates[2];
      ok(c.instagram === false && c.socialAccountId === '' && c.alsoFacebook === true && !c.again && c.cardId === 'p_card_a', 'yes: Facebook alone, still the card\'s own post');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
    {
      const row = { id: 'row_x', client: TEST_CLIENT, title: 't', status: 'scheduled', scheduled_for: new Date(Date.now() + 86400000).toISOString(), created_at: new Date().toISOString(), upload_post_id: 'sp_x' };
      const { context, page, log, errors } = await newPage(browser, { already: 'tiktok', rows: [row] });
      await openTikTok(page, base);
      await pickSv(page, 'tkSrcCard', 'p_card_a');
      await page.waitForSelector('#tkSrcReady');
      await page.click('#tkSubmit');
      await page.waitForSelector('#confirmOverlay.active');
      ok(/TikTok: posted today/.test(await boxText(page)) && await textOf(page, '#confirmYes') === 'Post it again', 'TikTok asks before it posts the card again');
      await page.click('#confirmYes');
      await page.waitForFunction(() => !tkState.submitting && !tkState.source.cardId);
      ok(log.creates.length === 2 && log.creates[1].again === true && log.creates[1].mediaUrl === log.creates[0].mediaUrl && log.copies.length === 1, 'yes: the same video, not copied again');
      if (await page.locator('#confirmOverlay.active').count()) await page.keyboard.press('Escape');
      log.sent.length = 0;
      await page.click('#tkQueueCol button:text-is("Cancel")');
      await page.click('#confirmYes');
      await page.waitForFunction(() => !document.querySelector('#confirmOverlay.active'));
      await page.waitForTimeout(400);
      assert.deepEqual(log.sent, ['back:tiktok:row_x']); checks++;
      await page.click('#tkPlatInstagram');
      await page.click('[data-ig-cancel="row_x"]');
      await page.click('#confirmYes');
      await page.waitForTimeout(400);
      assert.deepEqual(log.sent, ['back:tiktok:row_x', 'back:instagram:row_x']); checks++;
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- A failed Instagram post has a Try again that fills the form; one that reached a network does not
    {
      const base_ = { client: TEST_CLIENT, scheduled_for: new Date(Date.now() - 3600000).toISOString(), created_at: new Date().toISOString(), upload_post_id: 'sp_f' };
      const rows = [Object.assign({ id: 'row_f', title: 'Failed one', status: 'failed', error: 'x' }, base_),
        Object.assign({ id: 'row_p', title: 'Half one', status: 'posted', facebook: { status: 'failed', error: 'y' } }, base_)];
      const { context, page, log, errors } = await newPage(browser, { rows });
      await openTikTok(page, base);
      await page.click('#tkPlatInstagram');
      await page.click('[data-ig-tab="failed"]');
      await page.waitForSelector('[data-ig-retry="row_f"]');
      ok(await page.locator('[data-ig-retry="row_p"]').count() === 0, 'a post one network took is not offered again whole');
      await page.click('[data-ig-retry="row_f"]');
      await page.waitForSelector('#confirmOverlay.active, .cal-import-overlay.open, #notifyOverlay.active', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(600);
      ok(/Failed one/.test(await page.evaluate(() => document.body.innerText)) && log.creates.length === 0, 'Try again says what to do and sends nothing by itself');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }

    // ---- 14. The card's own day fills the schedule (Sidney, 24 Dec 2026)
    {
      const dayPosts = [
        Object.assign({ id: 'p_far', name: 'Video 30', scheduled_date: iso(3), order_index: 1, asset_url: 'https://f.io/far', caption: 'Far' }, approved),
        Object.assign({ id: 'p_near', name: 'Video 31', scheduled_date: iso(0), order_index: 2, asset_url: 'https://f.io/near', caption: 'Near' }, approved),
        Object.assign({ id: 'p_noday', name: 'Video 32', scheduled_date: '', order_index: 3, asset_url: 'https://f.io/noday', caption: 'No day' }, approved)];
      for (const [side, p] of [['TikTok', 'tk'], ['Instagram', 'ig']]) {
        const { context, page, log, errors } = await newPage(browser);
        await openTikTok(page, base, { posts: dayPosts });
        if (p === 'ig') await page.click('#tkPlatInstagram');
        await page.waitForSelector(`input[name="${p}SrcMode"]`);
        await page.click(`label:has(input[name="${p}SrcMode"][value="card"])`);
        const pickCard = async (id, words) => { await pickSv(page, p + 'SrcCard', id); await page.waitForFunction(([sel, w]) => document.querySelector(sel).value === w, ['#' + p + 'Title', words]); };
        // Read from the page: TikTok has the browser's own fields, Instagram the app's.
        const day = () => p === 'tk' ? page.inputValue('#tkScheduleDate') : page.evaluate(() => igState.schedule.date);
        const shown = () => page.evaluate((x) => x === 'tk' ? document.querySelector('#tkScheduleHour').selectedOptions[0].textContent : document.querySelector('#igHourBtn').textContent.trim(), p);
        const setHour = async () => { if (p === 'tk') return page.selectOption('#tkScheduleHour', '6'); await pickSv(page, 'igHour', '6'); await pickSv(page, 'igMin', '00'); };
        const setDay = (d) => p === 'tk' ? page.fill('#tkScheduleDate', d) : page.evaluate((v) => { const el = document.getElementById('igDate'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, d);
        const now = () => page.isChecked(`#${p}PostNow`);
        ok(await now(), side + ': the form starts on Post immediately');
        await pickCard('p_near', 'Near');
        ok(await now(), side + ': a card for today leaves Post immediately on');
        await pickCard('p_far', 'Far');
        ok(!(await now()) && await day() === iso(3), side + ": a card for later fills in its own day");
        const refused = async () => { await page.click(`#${p}Submit`); await page.waitForTimeout(300); return !log.creates.length && await page.evaluate((x) => !!(x === 'tk' ? tkState : igState).error, p); };
        ok(await shown() === 'Hour' && await refused(), side + ': the time is not made up, and nothing goes out without one');
        ok(/From the card/.test(await textOf(page, `#${p}CardDay`)), side + ': it says where the day came from');
        await setHour();
        ok(await page.isEnabled(`#${p}Submit`), side + ': with a time it can be scheduled');
        await pickCard('p_noday', 'No day');
        ok(await day() === '' && !(await now()) && await refused() && !(await page.locator(`#${p}CardDay`).count()), side + ': a card with no day never keeps the day of the card before it, and is not posted right away');
        await pickCard('p_far', 'Far');
        // A day the person chose is theirs.
        await setDay(iso(5));
        ok(!(await page.locator(`#${p}CardDay`).count()), side + ': another day chosen by hand: the line goes');
        await pickCard('p_noday', 'No day');
        ok(await day() === iso(5), side + ': and that day stays');
        await pickCard('p_far', 'Far');
        if (await shown() === 'Hour') await setHour();
        await page.waitForFunction((sel) => !document.querySelector(sel).disabled, `#${p}Submit`);
        await page.click(`#${p}Submit`);
        for (let i = 0; i < 50 && !log.creates.length; i++) await page.waitForTimeout(100);
        const due = Date.parse(log.creates[0].scheduledAtUTC || ''), want = Date.parse(iso(3) + 'T00:00:00Z');
        ok(due > want - 86400000 && due < want + 2 * 86400000, side + ': it is scheduled on the card\'s day (' + log.creates[0].scheduledAtUTC + ')');
        assert.deepEqual(errors, []); checks++;
        await context.close();
      }
    }

    // ---- 6. a phone
    {
      const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } });
      await openTikTok(page, base);
      await page.waitForSelector('input[name="tkSrcMode"]');
      await page.click('label:has(input[name="tkSrcMode"][value="card"])');
      await pickSv(page, 'tkSrcCard', 'p_card_a');
      await page.waitForSelector('#tkSrcReady');
      ok(await noSideScroll(page), '390 wide: no sideways scroll with a card picked');
      const box = await page.locator('#tkSrcReady').boundingBox();
      ok(box && box.x >= 0 && box.x + box.width <= 391, '390 wide: the picked card fits the screen');
      assert.deepEqual(errors, []); checks++;
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`post-from-card-browser: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
