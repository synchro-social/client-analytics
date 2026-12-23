'use strict';
// Posting a trial card's versions on the Post tab's Instagram side (plan row P4, decision D3, OPEN_REPAIRS 684),
// behind post_sources_v1 ("From a card"). Opens the real page offline with every backend answer local and proves:
//   1. a trial card picked "From a card" with Trial reel on lists its APPROVED versions only (a version waiting on a
//      change is left out), each ticked, with its own caption; the cover card is hidden and the caption box says it is
//      only a fallback; Facebook cannot be ticked; the button says how many trial reels go;
//   2. one press makes one Instagram trial reel per ticked version: the version on the card is copied as the card
//      (no letter), every other one by its letter; each post carries its own copied video, its own copied thumbnail
//      as the cover, its own caption, trial_reel_type manual, and its own key (the press key plus the letter); nothing
//      else is asked (no Facebook, no YouTube, no LinkedIn, no second post afterwards);
//   3. an unticked version is not posted;
//   4. after one version's post fails with an answer lost, a press again sends ONLY that version, under the same key,
//      and the ones that went are not sent again;
//   5. a version with no caption, and an empty caption box, keeps Post off until a caption is written;
//   6. a card that is not on trial posts as one Reel, as before; Trial reel off posts the card as before;
//   6b. (big check, 22 Dec, B4) picking a card that is a trial switches Trial reel on by itself, the picker tags it
//      (Trial, On trial, Trial ended), its versions sit under the picker with their pictures, and Post waits while the
//      trial list is on its way; a switch off by hand stays off;
//   7. at 390 wide the version rows fit with no sideways scroll;
//   8. (Codex on #2573) a change of ticks after a partial failure never sends a version that went, a dropped connection
//      gives the form back and keeps that version's key, and clearing the fallback caption keeps Post on.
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
// post-source finds the card by the calendar's slug, not the display name the picker shows.
const TEST_SLUG = String(TEST_CLIENT).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^dr\.?\s+/, '').replace(/\s+(?:and|&)\s+/g, '&').replace(/[^a-z0-9&]+/g, '');
assert.ok(TEST_CLIENT, 'the test client is on the roster');
const csv = (v) => '"' + String(v).replace(/"/g, '""') + '"';
const CLIENTS_CSV = ['client_name,postforme_account_id,postforme_instagram_account_id,postforme_facebook_account_id',
  `${csv(TEST_CLIENT)},${csv('spc_fixtureTikTok0001')},${csv('spc_fixtureInstagram01')},${csv('spc_fixtureFacebook001')}`].join('\r\n') + '\r\n';
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const approved = { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' };
const POSTS = [
  Object.assign({ id: 'p_trial', name: 'Video 16', scheduled_date: iso(3), order_index: 1, asset_url: 'https://f.io/b', caption: 'Card caption' }, approved),
  Object.assign({ id: 'p_plain', name: 'Video 17', scheduled_date: iso(4), order_index: 2, asset_url: 'https://f.io/plain', caption: 'Plain caption' }, approved),
];
const v = (letter, status, extra) => Object.assign({ id: 'v_' + letter, letter, status, revision: 1, on_card: false, frame_url: 'https://f.io/' + letter.toLowerCase(), effective: { thumbnail_url: 'https://img.example.test/' + letter + '.jpg', caption: 'Caption ' + letter } }, extra || {});
// The SMM put version B on the card, so A is posted by its letter and B as the card.
const TRIAL = { enabled: true, versions: [v('A', 'approved'), v('B', 'approved', { on_card: true }), v('C', 'change asked'), v('D', 'approved')] };

async function newPage(browser, opts) {
  const o = Object.assign({ viewport: { width: 1440, height: 1000 }, cards: { p_trial: TRIAL }, failCreate: {}, dropCreate: {} }, opts || {});
  const context = await browser.newContext({ viewport: o.viewport });
  const log = { copies: [], creates: [], lists: 0 };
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
      if (/post_sources_v1/.test(url)) rows.push({ key: 'post_sources_v1', value: { clients: ['sidneylaruel'] } });
      if (/trial_reels_pages/.test(url)) rows.push({ key: 'trial_reels_pages', value: { all: true } });
      return reply(200, rows);
    }
    if (/functions\/v1\/trial-reels\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      if (o.listFails) return reply(500, { ok: false, error: 'down' });
      if (o.listDelay) await new Promise(r => setTimeout(r, o.listDelay));
      if (body.action === 'list') { log.lists++; return reply(200, { ok: true, cards: o.cards }); }
      if (body.action === 'list_many') return reply(200, { ok: true, clients: { sidneylaruel: { cards: o.cards } } });
      return reply(200, { ok: true, cards: {} });
    }
    if (/functions\/v1\/post-source\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      log.copies.push(body);
      const tag = body.letter || 'card';
      return reply(200, { ok: true, media_url: 'https://data.postforme.dev/v/' + tag, thumb_url: 'https://data.postforme.dev/t/' + tag, file_name: tag + '.mp4', bytes: 1000, width: 1080, height: 1920, duration_seconds: 30 });
    }
    if (/functions\/v1\/frameio-view\b/.test(url)) return reply(200, { ok: true, video: { url: 'https://frame.example.test/s.mp4', renditions: {} } });
    if (/functions\/v1\/instagram-upload\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
      if (body.action === 'create') {
        log.creates.push(body);
        const letter = String(body.idempotencyKey || '').split('_').pop();
        if (o.failCreate[letter] > 0) { o.failCreate[letter]--; return reply(502, { ok: false, error: 'upstream' }); }
        // The connection drops before any answer (the page's call throws).
        if (o.dropCreate[letter] > 0) { o.dropCreate[letter]--; return route.abort('failed'); }
        return reply(200, { ok: true, row: { id: 'row_' + log.creates.length, status: 'scheduled', client: body.clientName, title: body.title, kind: 'reel', trial: true, network: 'instagram', created_at: new Date().toISOString() } });
      }
      return reply(200, { ok: true, rows: [] });
    }
    if (/functions\/v1\//.test(url)) return reply(200, { ok: true, rows: [] });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) || /tiktok-uploads-list/.test(url) ? '[]' : '{}' });
  });
  await seedStaffIdentity(context, ADMIN);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, log, errors };
}
async function pickSv(page, id, value) {
  await page.click(`#${id}Btn`);
  await page.click(`#${id}Menu [data-sv-select-option][data-value=${JSON.stringify(value)}]`);
}
async function openCard(page, base, cardId) {
  await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
  await page.evaluate(({ client, posts }) => { calState.client = client; calState.posts = posts; }, { client: TEST_CLIENT, posts: POSTS });
  await page.fill('#tkClientInput', TEST_CLIENT);
  await page.press('#tkClientInput', 'Enter');
  await page.waitForSelector('[data-tk-picked-client]');
  await page.click('#tkPlatInstagram');
  await page.waitForSelector('#igFormCol:not([hidden])');
  if (!(await page.locator('#igFormCol .tk-profile-line').count())) await pickSv(page, 'igClient', TEST_CLIENT);
  await page.waitForSelector('input[name="igSrcMode"]');
  await page.click('label:has(input[name="igSrcMode"][value="card"])');
  await page.waitForSelector('#igSrcCardBtn');
  await pickSv(page, 'igSrcCard', cardId);
  await page.waitForSelector('#igSrcReady');
}
// Picking a card that is a trial switches Trial reel on by itself (B4); on any other card it is switched on by hand.
const trialOn = async (page) => { if (!(await page.isChecked('#igTrial'))) await page.click('label:has(#igTrial)'); };
const textOf = (page, sel) => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const notice = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#igFormCol .tk-submit-bar')?.textContent || ''), re.source);

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const ok = (cond, what) => { assert.ok(cond, what); checks++; };
  try {
    // ---- 1, 2, 3 and 4
    {
      const { context, page, log, errors } = await newPage(browser, { failCreate: { D: 1 } });
      await openCard(page, base, 'p_trial');
      // A card that is a trial says so in the picker and lists its versions right under it, with nothing to switch on.
      ok(await page.isChecked('#igTrial'), 'a card that is a trial switches Trial reel on by itself');
      ok(await textOf(page, '#igSrcCardBtn .sv-option-tag') === 'Trial', 'the picked card carries the tag Trial');
      ok(await page.locator('#igSrcCardMenu .sv-option-tag').count() === 1, 'in the list only the trial has a tag, the ordinary card has none');
      ok(/This card is a trial\. Each version below posts as its own trial reel, not to the feed\./.test(await textOf(page, '#igTrialVersions')), 'one line says what the press does');
      ok(await page.evaluate(() => !!(document.getElementById('igTrialVersions').compareDocumentPosition(document.getElementById('igSrcReady')) & Node.DOCUMENT_POSITION_FOLLOWING)), 'the versions sit between the picker and the video');
      ok((await page.$$eval('.ig-trv-thumb', els => els.map(e => e.getAttribute('src')))).every(s => /^https:/.test(s || '')), 'every version shows its own small picture');
      await page.waitForSelector('#igTrialVersions [data-ig-trv-row]');
      assert.deepEqual(await page.$$eval('[data-ig-trv-row]', els => els.map(e => e.getAttribute('data-ig-trv-row'))), ['A', 'B', 'D']); checks++;
      ok(await page.$$eval('[data-ig-trv]', els => els.every(e => e.checked)), 'every approved version starts ticked');
      ok(/Caption B/.test(await textOf(page, '[data-ig-trv-row="B"]')), 'each row shows its own caption');
      ok(await page.locator('#igCoverRemote, #igCoverDrop').count() === 0, 'the cover card is hidden: each version has its own thumbnail');
      ok(await page.locator('#igTrialCapNote').count() === 1, 'the caption box says it is only a fallback');
      ok(await page.isDisabled('#igFacebook'), 'Facebook cannot be ticked');
      assert.equal(await textOf(page, '#igSubmit'), 'Post 3 trial reels'); checks++;
      // Untick A, then tick it again.
      await page.click('[data-ig-trv-row="A"]');
      await page.waitForFunction(() => /Post 2 trial reels/.test(document.getElementById('igSubmit').textContent));
      ok(true, 'unticking a version: Post 2 trial reels');
      await page.click('[data-ig-trv-row="A"]');
      await page.waitForFunction(() => /Post 3 trial reels/.test(document.getElementById('igSubmit').textContent));
      const copiesBefore = log.copies.length;
      await page.click('#igSubmit');
      await notice(page, /2 of 3 went\. Press again to send the rest/);
      const firstCopies = log.copies.slice(copiesBefore);
      assert.deepEqual(firstCopies, [
        { client: TEST_SLUG, post_id: 'p_trial', side: 'instagram', letter: 'A' },
        { client: TEST_SLUG, post_id: 'p_trial', side: 'instagram' },
        { client: TEST_SLUG, post_id: 'p_trial', side: 'instagram', letter: 'D' },
      ]); checks++;
      const [a, b, d] = log.creates;
      const base0 = a.idempotencyKey.slice(0, -2);
      ok(a.idempotencyKey === base0 + '_A' && b.idempotencyKey === base0 + '_B' && d.idempotencyKey === base0 + '_D', 'one press key, one key per version');
      ok(a.mediaUrl.endsWith('/v/A') && b.mediaUrl.endsWith('/v/card') && d.mediaUrl.endsWith('/v/D'), 'each post carries its own copied video');
      ok(a.coverUrl.endsWith('/t/A') && b.coverUrl.endsWith('/t/card'), 'each post carries its own copied thumbnail as the cover');
      ok(a.title === 'Caption A' && b.title === 'Caption B' && d.title === 'Caption D', 'each post carries its own caption');
      ok(log.creates.every(c => c.options && c.options.trial_reel_type === 'manual'), 'each is a trial reel');
      ok(log.creates.every(c => !c.alsoFacebook && !c.youtube && !c.linkedin && !('instagram' in c)), 'Instagram only: nothing for Facebook, YouTube or LinkedIn');
      ok(/Failed/.test(await textOf(page, '[data-ig-trv-row="D"]')), 'the version whose answer was lost says Failed');
      ok(/Sent/.test(await textOf(page, '[data-ig-trv-row="A"]')), 'a version that went says Sent');
      // A press again sends only D, under the same key.
      await page.click('#igSubmit');
      await notice(page, /Sent 3 trial reels/);
      const again = log.copies.slice(copiesBefore + 3);
      assert.deepEqual(again, [{ client: TEST_SLUG, post_id: 'p_trial', side: 'instagram', letter: 'D' }]); checks++;
      assert.equal(log.creates.length, 4); checks++;
      assert.equal(log.creates[3].idempotencyKey, base0 + '_D'); checks++;
      ok(await page.locator('#igTrialVersions').count() === 0, 'after the press the card and its versions are cleared');
      ok(!errors.length, 'trial versions: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 3b. an unticked version is not posted
    {
      const { context, page, log, errors } = await newPage(browser);
      await openCard(page, base, 'p_trial');
      await trialOn(page);
      await page.waitForSelector('[data-ig-trv-row="D"]');
      await page.click('[data-ig-trv-row="D"]');
      await page.waitForFunction(() => /Post 2 trial reels/.test(document.getElementById('igSubmit').textContent));
      await page.click('#igSubmit');
      await notice(page, /Sent 2 trial reels/);
      assert.deepEqual(log.creates.map(c => c.idempotencyKey.slice(-1)), ['A', 'B']); checks++;
      ok(!errors.length, 'unticked: no page errors');
      await context.close();
    }
    // ---- 4b. (Codex on #2573) a change of ticks after a partial failure never sends a version that went; a dropped
    //      connection gives the form back and keeps the version's key; clearing the fallback caption keeps Post on
    {
      const { context, page, log, errors } = await newPage(browser, { failCreate: { D: 1 }, dropCreate: { B: 1 } });
      await openCard(page, base, 'p_trial');
      await trialOn(page);
      await page.waitForSelector('[data-ig-trv-row="D"]');
      // Every version has its own caption: clearing the box (the fallback) leaves Post on.
      await page.fill('#igTitle', '');
      ok(!(await page.isDisabled('#igSubmit')), 'clearing the fallback caption keeps Post on when every version has its own');
      await page.click('#igSubmit');
      await notice(page, /1 of 3 went\. Press again/);
      ok(!(await page.isDisabled('#igSubmit')), 'a dropped connection gives the form back');
      const keyB = log.creates.find(c => c.idempotencyKey.endsWith('_B')).idempotencyKey;
      ok(await page.isDisabled('[data-ig-trv="A"]') && await page.isChecked('[data-ig-trv="A"]'), 'a version that went stays ticked and fixed');
      // Untick D, then press again: only B, under its first key; A is not sent again.
      await page.click('[data-ig-trv-row="D"]');
      await page.waitForFunction(() => !document.querySelector('[data-ig-trv="D"]').checked);
      const before = log.creates.length;
      await page.click('#igSubmit');
      await notice(page, /Sent 2 trial reels/);
      const after = log.creates.slice(before);
      assert.deepEqual(after.map(c => c.idempotencyKey), [keyB]); checks++;
      ok(!errors.length, 'retry with changed ticks: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 5. no caption anywhere keeps Post off
    {
      const bare = { enabled: true, versions: [v('A', 'approved', { on_card: true }), v('B', 'approved', { effective: { thumbnail_url: null, caption: null } })] };
      const { context, page, errors } = await newPage(browser, { cards: { p_trial: bare } });
      await openCard(page, base, 'p_trial');
      await page.fill('#igTitle', '');
      await trialOn(page);
      await page.waitForSelector('[data-ig-trv-row="B"]');
      ok(await page.isDisabled('#igSubmit'), 'a version with no caption and an empty box keeps Post off');
      ok(/No caption/.test(await textOf(page, '[data-ig-trv-row="B"]')), 'the row says it has no caption');
      await page.fill('#igTitle', 'Fallback caption');
      ok(/Fallback caption/.test(await textOf(page, '[data-ig-trv-row="B"]')), 'the row follows the box as it is typed');
      await page.waitForFunction(() => !document.getElementById('igSubmit').disabled);
      ok(true, 'a caption in the box lets the bare version go');
      ok(!errors.length, 'no caption: no page errors');
      await context.close();
    }
    // ---- 5b. step 3 (16.4): on a v2 card a version is offered when every part reads Approved (an inherited part follows
    // Version A's approval), never by its stored status alone
    {
      const W = (w) => ({ video: w[0], thumbnail: w[1], caption: w[2] });
      const v2 = (letter, status, words, extra) => v(letter, status, Object.assign({ parts: W(words), waits: { smm: false, kasper: false, client: false } }, extra || {}));
      const card = { enabled: true, rules: 'v2', versions: [
        v2('A', 'waiting', ['Approved', 'Approved', 'For SMM Approval'], { on_card: true }),
        v2('B', 'approved', ['Approved', 'Approved', 'For SMM Approval']),
        v2('C', 'waiting', ['Approved', 'Approved', 'Approved']) ] };
      const { context, page, errors } = await newPage(browser, { cards: { p_trial: card } });
      await openCard(page, base, 'p_trial');
      await trialOn(page);
      await page.waitForSelector('[data-ig-trv-row]');
      const rows = await page.locator('[data-ig-trv-row]').evaluateAll(els => els.map(e => e.getAttribute('data-ig-trv-row')));
      ok(rows.join() === 'C', 'v2: only the version whose three parts read Approved is offered, not B stored approved with an inherited caption reopened (' + rows.join() + ')');
      ok(!errors.length, 'v2 versions: no page errors (' + errors.join(' | ') + ')');
      await context.close();
    }
    // ---- 5c. step 4 (3.4, 16.6): an On-trial version stays on the Post tab while its three parts read Approved
    // (part_words under the lifecycle word); one an edit restarted is not offered until it is approved again
    {
      const W = (w) => ({ video: w[0], thumbnail: w[1], caption: w[2] });
      const life = { video: 'on trial', thumbnail: 'on trial', caption: 'on trial' };
      const tv = (letter, words, extra) => v(letter, 'on trial', Object.assign({ parts: life, part_words: W(words), waits: { smm: false, kasper: false, client: false } }, extra || {}));
      const card = { enabled: true, rules: 'v2', versions: [
        tv('A', ['Approved', 'Approved', 'Approved'], { on_card: true }),
        tv('B', ['Approved', 'Approved', 'For SMM Approval']),
        tv('C', ['Approved', 'Approved', 'Approved']) ] };
      for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
        const { context, page, errors } = await newPage(browser, { cards: { p_trial: card }, viewport });
        await openCard(page, base, 'p_trial');
        await trialOn(page);
        await page.waitForSelector('[data-ig-trv-row]');
        const rows = await page.locator('[data-ig-trv-row]').evaluateAll(els => els.map(e => e.getAttribute('data-ig-trv-row')));
        ok(rows.join() === 'A,C', viewport.width + ' step 4: the On-trial versions whose parts read Approved are offered, not B whose caption an edit restarted (' + rows.join() + ')');
        const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        ok(!wide && !errors.length, viewport.width + ' step 4: no sideways scroll, no page errors (' + errors.join(' | ') + ')');
        await context.close();
      }
    }
    // ---- 6. not a trial card, and Trial reel off: one post, as before
    {
      const { context, page, log, errors } = await newPage(browser);
      await openCard(page, base, 'p_plain');
      await trialOn(page);
      await page.waitForTimeout(400);
      ok(await page.locator('[data-ig-trv-row]').count() === 0, 'a card with no versions: no version rows');
      assert.equal(await textOf(page, '#igSubmit'), 'Post to Instagram'); checks++;
      await page.click('#igSubmit');
      await page.waitForFunction(() => /Sent to Instagram/.test(document.querySelector('#igFormCol .tk-submit-bar')?.textContent || ''));
      ok(log.creates.length === 1 && log.creates[0].options.trial_reel_type === 'manual' && !/_[A-G]$/.test(log.creates[0].idempotencyKey), 'one trial reel of the card, as before');
      ok(!errors.length, 'plain card: no page errors');
      await context.close();
    }
    {
      const { context, page, log, errors } = await newPage(browser);
      await openCard(page, base, 'p_trial');
      await page.click('label:has(#igTrial)');
      ok(await page.locator('[data-ig-trv-row]').count() === 0, 'Trial reel off: no version rows');
      ok(/would go to the feed/.test(await textOf(page, '#igTrialOff')), 'switched off by hand on a trial: a line says it would go to the feed');
      await page.evaluate(() => window.dispatchEvent(new Event('sv-post-cards')));
      ok(!(await page.isChecked('#igTrial')), 'a switch off by hand stays off when the form is drawn again');
      // Another card: the switch follows it.
      await pickSv(page, 'igSrcCard', 'p_plain');
      await page.waitForSelector('#igSrcReady');
      ok(!(await page.isChecked('#igTrial')) && await page.locator('#igSrcCardBtn .sv-option-tag').count() === 0, 'an ordinary card: no tag, Trial reel off');
      await pickSv(page, 'igSrcCard', 'p_trial');
      await page.waitForSelector('#igSrcReady');
      ok(await page.isChecked('#igTrial'), 'back on the trial: on again');
      await pickSv(page, 'igSrcCard', 'p_plain');
      await page.waitForSelector('#igSrcReady');
      ok(!(await page.isChecked('#igTrial')), 'what the trial switched on goes with it');
      await pickSv(page, 'igSrcCard', 'p_trial');
      await page.waitForSelector('#igSrcReady');
      await page.click('label:has(#igTrial)');
      await page.click('#igSubmit');
      await page.waitForFunction(() => /Sent to Instagram and Facebook/.test(document.querySelector('#igFormCol .tk-submit-bar')?.textContent || ''));
      ok(log.creates.length === 1 && !log.creates[0].options.trial_reel_type, 'Trial reel off: the card posts as an ordinary Reel');
      ok(!errors.length, 'trial off: no page errors');
      await context.close();
    }
    // ---- 6b. Trial only with one version, a trial that is out, one that already ran, and a list that is slow or lost
    {
      const only = (extra, status) => Object.assign({ enabled: true, trial_only: true, versions: [v('A', status || 'approved', { on_card: true })] }, extra || {});
      let t = await newPage(browser, { cards: { p_trial: only() } });
      await openCard(t.page, base, 'p_trial');
      assert.equal(await textOf(t.page, '#igSubmit'), 'Post 1 trial reel'); checks++;
      await t.page.click('#igSubmit');
      await notice(t.page, /Sent 1 trial reel\b/);
      ok(t.log.creates.length === 1 && t.log.creates[0].options.trial_reel_type === 'manual', 'Trial only with one version: one trial reel, never the feed');
      ok(!(await t.page.isChecked('#igTrial')), 'after it went, the switch is off for the next card');
      ok(!t.errors.length, 'trial only: no page errors (' + t.errors.join(' | ') + ')');
      await t.context.close();

      t = await newPage(browser, { cards: { p_trial: { enabled: true, versions: [v('A', 'on trial', { on_card: true }), v('B', 'approved')] } } });
      await openCard(t.page, base, 'p_trial');
      ok(await textOf(t.page, '#igSrcCardBtn .sv-option-tag') === 'On trial' && /^This card is on trial\./.test(await textOf(t.page, '#igTrialVersions')), 'a trial that is out: On trial');
      await t.context.close();

      t = await newPage(browser, { cards: { p_trial: only({ trial_closed: true, versions: [v('A', 'no clear winner', { on_card: true, waits: {}, parts: { video: 'no clear winner', thumbnail: 'no clear winner', caption: 'no clear winner' }, part_words: { video: 'Approved', thumbnail: 'Approved', caption: 'Approved' } })] }) } });
      await openCard(t.page, base, 'p_trial');
      ok(await textOf(t.page, '#igSrcCardBtn .sv-option-tag') === 'Trial ended' && /already ran/.test(await textOf(t.page, '#igTrialVersions')), 'a Trial only card that already ran says so');
      ok(!(await t.page.isChecked('[data-ig-trv="A"]')) && await t.page.isDisabled('#igSubmit'), 'and nothing is ticked, so it does not go out twice by itself');
      await t.page.check('[data-ig-trv="A"]');
      ok(await textOf(t.page, '#igSubmit') === 'Post 1 trial reel' && !(await t.page.isDisabled('#igSubmit')), 'its ended version can be ticked and posted again');
      await t.context.close();

      t = await newPage(browser, { listDelay: 2500 });
      await openCard(t.page, base, 'p_trial');
      ok(await t.page.isDisabled('#igSubmit') && !(await t.page.isChecked('#igTrial')), 'while the trial list is on its way Post waits');
      await t.page.waitForSelector('[data-ig-trv-row="D"]');
      ok(await t.page.isChecked('#igTrial') && /Post 3 trial reels/.test(await textOf(t.page, '#igSubmit')), 'once it is in, the trial is recognised');
      await t.context.close();

      t = await newPage(browser, { listFails: true });
      await openCard(t.page, base, 'p_trial');
      await t.page.waitForSelector('#igTrialUnread');
      ok(/could not check if this card is on trial/.test(await textOf(t.page, '#igTrialUnread')) && !(await t.page.isDisabled('#igSubmit')), 'the list could not be read: it says so, and Post is not blocked');
      ok(!t.errors.length, 'unread list: no page errors (' + t.errors.join(' | ') + ')');
      await t.context.close();
    }
    // ---- 7. 390 wide
    {
      const { context, page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 } });
      await openCard(page, base, 'p_trial');
      await trialOn(page);
      await page.waitForSelector('[data-ig-trv-row="D"]');
      ok(await noSideScroll(page), '390: the version rows fit with no sideways scroll');
      ok(!errors.length, '390: no page errors');
      await context.close();
    }
    console.log(`post-trial-versions-browser: ${checks} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
