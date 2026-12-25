'use strict';
// Trial version card, step 9 (plan docs/plans/2026-11-trial-version-card/plan.md, 3.3, 6 and S3), on the real page offline
// with every backend answer local (nothing is ever posted: every function is answered here):
//   1. Post tab, Instagram, "From a card": a v2 trial card with a winner picked is an ordinary post of the winner (the
//      card's own fields): with Trial reel on, no version rows and no "No version of this card is approved yet"; one
//      press makes one trial reel of the card, no letter; the other versions are never offered;
//   2. Today (SMM): the quiet line "N trials running: pick a winner" counts the v2 cards with a version on trial and no
//      winner (a card with a winner, or with nothing on trial, is not counted), and is a note, not a ping;
//   3. at 390 wide nothing scrolls sideways; no page errors.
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
  `${csv(TEST_CLIENT)},${csv('spc_fixtureTikTok0001')},${csv('spc_fixtureInstagram01')},${csv('spc_fixtureFacebook001')}`].join('\r\n') + '\r\n';
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const approved = { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' };
const POSTS = [
  Object.assign({ id: 'p_trial', name: 'Video 16', scheduled_date: iso(0), order_index: 1, asset_url: 'https://f.io/b', caption: 'Card caption' }, approved),
  Object.assign({ id: 'p_plain', name: 'Video 17', scheduled_date: iso(0), order_index: 2, asset_url: 'https://f.io/plain', caption: 'Plain caption' }, approved),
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
      if (/trial_versions_v2/.test(url)) rows.push({ key: 'trial_versions_v2', value: { clients: ['sidneylaruel'] } });
      return reply(200, rows);
    }
    if (/functions\/v1\/trial-reels\b/.test(url)) {
      const body = JSON.parse(req.postData() || '{}');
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
const trialOn = (page) => page.click('label:has(#igTrial)');
const textOf = (page, sel) => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const notice = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#igFormCol .tk-submit-bar')?.textContent || ''), re.source);

const WINNER = { enabled: true, rules: 'v2', winner_letter: 'B', card_letter: 'B', versions: [v('A', 'lost'), v('B', 'winner', { on_card: true }), v('C', 'lost')] };
const RUNNING = { enabled: true, rules: 'v2', winner_letter: null, card_letter: 'A', versions: [v('A', 'on trial', { on_card: true }), v('B', 'on trial')] };
const IDLE = { enabled: true, rules: 'v2', winner_letter: null, card_letter: 'A', versions: [v('A', 'waiting', { on_card: true }), v('B', 'waiting')] };

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const ok = (cond, what) => { assert.ok(cond, what); checks++; console.log('  ok  ' + what); };
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      const w = viewport.width + 'px';
      // ---- 1. a card with a winner posts as an ordinary post of the winner
      {
        const { context, page, log, errors } = await newPage(browser, { viewport, cards: { p_trial: WINNER } });
        await openCard(page, base, 'p_trial');
        await trialOn(page);
        await page.waitForTimeout(800);
        ok(await page.locator('[data-ig-trv-row]').count() === 0, `${w}: a card with a winner: no version rows (the others are never offered)`);
        const bar = await page.$eval('#igFormCol .tk-submit-bar', (el) => el.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');
        ok(!/No version of this card is approved yet/.test(bar), `${w}: no "No version ... approved yet" (${bar.slice(0, 80)})`);
        assert.equal(await textOf(page, '#igSubmit'), 'Post to Instagram'); checks++;
        await page.click('#igSubmit');
        await page.waitForFunction(() => /Sent to Instagram/.test(document.querySelector('#igFormCol .tk-submit-bar')?.textContent || ''));
        ok(log.creates.length === 1 && log.creates[0].options.trial_reel_type === 'manual' && !/_[A-G]$/.test(log.creates[0].idempotencyKey) && !log.copies.some((c) => c.letter),
          `${w}: one press makes one trial reel of the card (the winner), no letter`);
        ok(await noSideScroll(page), `${w}: no sideways scroll`);
        ok(!errors.length, `${w}: no page errors (${errors.join(' | ')})`);
        await context.close();
      }
      // ---- 2. Today's quiet line
      {
        const { context, page, errors } = await newPage(browser, { viewport, cards: { p_run: RUNNING, p_run2: Object.assign({}, RUNNING), p_won: WINNER, p_idle: IDLE } });
        await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => typeof _tdyTrialsRunning === 'function' && typeof svRsFlagsReady === 'function', null, { timeout: 20000 });
        await page.evaluate(() => Promise.race([Promise.resolve(svRsFlagsReady()), new Promise((r) => setTimeout(r, 3000))]));
        const n = await page.evaluate(() => _tdyTrialsRunning(['sidneylaruel']));
        ok(n === 2, `${w}: Today counts the trials running with no winner (2; a winner's card and one with nothing on trial are not counted) (${n})`);
        const html = await page.evaluate((k) => { try { return _tdySmmHtml({ first: 'Sam', editor: false }, { names: {}, mine: null, open: [], posts: [], capTweaks: [], upload: {}, done: [], urgent: [], trials: k }, 'Rings'); } catch (e) { return 'threw ' + e.message; } }, n);
        ok(/<p class="tdy-note tdy-trials" role="note">2 trials running: pick a winner<\/p>/.test(html), `${w}: the quiet line reads "2 trials running: pick a winner", a note (${html.slice(0, 120)})`);
        const one = await page.evaluate(() => _tdySmmHtml({ first: 'Sam', editor: false }, { names: {}, mine: null, open: [], posts: [], capTweaks: [], upload: {}, done: [], urgent: [], trials: 1 }, 'Rings'));
        const none = await page.evaluate(() => _tdySmmHtml({ first: 'Sam', editor: false }, { names: {}, mine: null, open: [], posts: [], capTweaks: [], upload: {}, done: [], urgent: [], trials: 0 }, 'Rings'));
        ok(/1 trial running: pick a winner/.test(one) && !/trials? running/.test(none), `${w}: "1 trial running", and no line with none`);
        ok(!errors.length, `${w}: Today: no page errors (${errors.join(' | ')})`);
        await context.close();
      }
    }
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { await browser.close(); server.close(); }
  console.log('trial-step9-post-today-browser: ' + checks + ' checks' + (process.exitCode ? ', FAILED' : ' passed'));
})();
