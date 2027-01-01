'use strict';
/* client-review-requests-unchanged-browser.js -- the failed-saves work (Priority 4,
 * 2026-09-29) touched code next to the client's approve and request-changes
 * buttons, and the owner's rule is that those requests must not change.
 *
 * This proves it two ways, fully offline, on both client review links
 * (Calendar and Samples):
 *
 *   1. REQUESTS. A client opens the review card, approves the video, then types
 *      a note and requests a change. Every write the page sends (method, path,
 *      the names of the headers it sets, and the body) is recorded, with
 *      timestamps, ids and other per-run values normalised, and compared with
 *      test/fixtures/client-review-requests.golden.json, which was recorded
 *      from `main` BEFORE this work (WRITE_GOLDEN=1 rewrites it; never do that
 *      from a build you are trying to check).
 *   2. CODE. The source of the approve / request-changes functions and of the
 *      transports they use hashes to the values recorded from `main`.
 *
 * OPEN_REPAIRS 860 (2026-12-22): only the _calReviewApprove and _calReviewRequestTweak hashes were re-pinned. On a trial
 * card an approve is its version's answer (test/client-trial-answers-browser.js), and a change asked with keepStatus is
 * no longer dropped by the guard for parts the client cannot answer. The requests on any other card are unchanged.
 *
 * OPEN_REPAIRS 874 (2026-12-22): only the _calReviewRequestTweak hash was re-pinned. The change is staff-only (it asks for
 * no client link): their words on a trial part with no work item are saved with the card. The client requests are unchanged.
 *
 * OPEN_REPAIRS 906 (2026-12-22): only the _sxrUpsertFetchGuarded hash was re-pinned. It is the staff save path (a client
 * link goes to _sxrUpsertFetchClientLink and never reaches it): a save made while the page is going away leaves at once.
 *
 * repairs/2026-12-24-client-first-month: only the _sxrReviewRequestTweak hash was re-pinned. After a change request is saved
 * the page drops its old reading of the notes, so a second one can be sent. The recorded client requests are unchanged.
 *
 * Step K (2026-10-01): the golden was re-recorded on purpose. A client link now always sends to the
 * function with its token; the two route lines and the four transport hashes are the only changes.
 *
 * OPEN_REPAIRS 414 (2026-10-13): only the _calReviewApprove hash was re-pinned. The change is in its
 * staff-only (smm) branch; the client requests above are unchanged.
 *
 * OPEN_REPAIRS 637 (2026-11-02): only the _calReviewApprove hash was re-pinned. The change is in its staff-only (smm)
 * branch: an approve first looks up the card's link to its work item when nothing has yet; the client requests above
 * are unchanged.
 *
 * OPEN_REPAIRS 639 (2026-11-02): the Calendar write-diagnostics REPORT's `env` gained `board: "client"` (a refusal from
 * a client link names its board; Samples names none); added to the golden by hand. The approve and request-changes requests, and every source
 * hash, are unchanged.
 *
 * OPEN_REPAIRS 674 (2026-11-02): both write-diagnostics REPORTS gained `automation: true` (the page says a test robot
 * drives it, so a test run's report is never counted as a person's); added to the golden by hand. The approve and
 * request-changes requests, and every source hash, are unchanged.
 *
 * 15 Dec 2026 (PR 4, bringing main's checks back after the gap): only the _calReviewApprove hash was re-pinned. The
 * change is in its staff-only (smm) branch: the block message now goes through _calNotifyReviewBlock and
 * _calSmmApproveTo also gets the card's status and the card; the client's approve and request-changes requests
 * above are unchanged. The Samples twin _sxrReviewApprove changed the same way (_sxrSmmApproveTo also gets the card's
 * status), in the staff-only branch. _writeUiGatewayPost only gained a fallback for a FAILED authority read (it uses
 * the last good answer from the past 30 minutes, 9 Dec 2026); the request it sends is unchanged.
 *
 * OPEN_REPAIRS 699 (2026-11-04): only the _calReviewRequestTweak hash was re-pinned. The change is in its conflict
 * branch only (a change request refused as "still being confirmed" is now reported to the refusal log, codes only);
 * the client's approve and request-changes requests above are unchanged.
 *
 * OPEN_REPAIRS 626 (2026-11-01): the two write-diagnostics REPORTS gained `env` (the browser store's fill, numbers
 * only), added to the golden by hand with the numbers normalised; the approve and request-changes requests, and every
 * source hash, are unchanged.
 *
 * Note outbox (2026-10-15): only the _calReviewRequestTweak hash was re-pinned. It now keeps the note
 * on screen, marked "Sending…", while the request is on its way (UI state only); the requests above
 * are unchanged.
 *
 * Post handoffs (2026-12-24): only the _calReviewRequestTweak hash (and its Samples twin) was re-pinned. A staff member's
 * change request now carries who asked; a client has no staff id, so the requests above are unchanged.
 *
 * repairs/2026-12-26-client-side-second-look: only the _calReviewRequestTweak hash was re-pinned. The change is in its
 * conflict branch only: a client's second request for a part whose first one is already with the team goes on as a note
 * through the client's own waiting line, instead of being dropped (test/client-second-look-browser.js). The recorded
 * client requests above are unchanged.
 *
 * calendar-card-write, retirement plan step 1 (2026-10-16): only the _calUpsertFetchGuarded hash was re-pinned.
 * It is the staff save path (a client link goes to _calUpsertFetchClientLink and never reaches it); it now sends a
 * staff save to calendar-card-write when calendar_card_write_clients lists the client. The requests above are unchanged.
 *
 * OPEN_REPAIRS 447 (2026-10-18): only the _calReviewApprove and _sxrReviewApprove hashes were re-pinned. The change is in
 * their staff-only (smm) branch (open change requests are marked done by the send instead of asking in a pop-up);
 * a client link never reaches it (_calCanResolveComment is SMM-only) and the recorded client requests are unchanged.
 *
 * OPEN_REPAIRS 429 (2026-10-17): only the _calReviewRequestTweak and _sxrReviewRequestTweak hashes were re-pinned.
 * A request-changes on a LINKED part now keeps its status push when the client-comment front door is unavailable
 * (it used to skip it, so the work item never moved). The fixture cards here take the front door or have no work
 * item, so the requests above are unchanged.
 *
 * OPEN_REPAIRS 587 (2026-10-29): only the _calReviewRequestTweak hash was re-pinned. It takes an opt-in `keepStatus`
 * that only a trial reels card passes (another version still waits for this reviewer): the note goes, the status stays.
 * Without it the function runs as before, and the recorded client requests above are unchanged.
 *
 * OPEN_REPAIRS 843 (2026-12-21): only the _calReviewRequestTweak hash was re-pinned. It gained one call to the staff
 * usage log, which returns at once on a client link; the recorded client requests above are unchanged.
 *
 * OPEN_REPAIRS 862 (2026-12-22): the _calReviewRequestTweak and _writeUiGatewayPost hashes were re-pinned. A change
 * request takes its round and time from the send queue's entry, so one that is sent again keeps its own, asks
 * _calSaveFailure whether its save failed, and puts its words on the row that is on the page when it saves. On a client link the gateway request goes out with keepalive (it survives a
 * closed tab) and uses an authority read of the last minutes. The requests above were compared with main's recording
 * before the pins moved: unchanged.
 *
 * No request leaves the machine; every backend answer is local.
 *
 * OPEN_REPAIRS 863 (2026-12-22): _calReviewRequestTweak, _sxrReviewRequestTweak and _writeUiGatewayPost were re-pinned.
 * Staff only: a change request waits for the internet, and is kept for its own client when another one was opened
 * before its card is saved. The client's requests above are unchanged.
 *
 * docs/ops/repairs/2026-12-23-calls-ask-permission-once.md: only the _writeUiGatewayPost hash was re-pinned. Its POST no
 * longer carries `cache: 'no-store'`, which made the browser ask its permission question before every save. The requests
 * above were compared with main's recording before the pin moved: unchanged.
 *
 * docs/ops/repairs/2026-12-24-quick-answers-and-sign-out.md: only the _calReviewRequestTweak hash was re-pinned. It now
 * asks _calSaveFailure about its own two fields. The requests above were compared with main's recording before the pin
 * moved: unchanged.
 *
 * docs/ops/repairs/2026-12-24-lists-read-side-by-side.md: only the _writeUiGatewayPost hash was re-pinned. The team's
 * saves now take the authority answer the page already has, as a client's do since 862. The requests above were compared
 * with main's recording before the pin moved: unchanged.
 *
 * docs/ops/repairs/2026-12-24-work-lost-at-bad-moments.md: only the _sxrReviewApprove hash was re-pinned. It hands on
 * which change requests it marked done, so a staff approval survives a refresh; a client link keeps nothing (137). The
 * requests above were compared with main's recording before the pin moved: unchanged.
 *
 * docs/ops/repairs/2026-12-25-client-sample-answers.md: only the _sxrReviewRequestTweak hash was re-pinned. A client's
 * change request on a sample is kept on their device until it is saved, and sent again after a lost line (292). The
 * requests above were compared with main's recording before the pin moved: unchanged.
 *
 * docs/ops/repairs/2026-12-24-new-phone-interface.md: only the _writeUiGatewayPost hash was re-pinned. It gained one line:
 * a status that names what it expects to replace sends that along, so the server refuses an Undo that comes after a newer
 * answer. Only Kasper's Undo and the sample saves of the new phone interface name it (off by a switch), never a client's
 * answer. The requests above were compared with main's recording before the pin moved: unchanged.
 *
 * 2027-01-01: only the _calReview* and _sxrReview* Approve and RequestTweak hashes were re-pinned. One message in
 * each lost its long dash ("Nothing was changed. The change requests...", "Change request sent. The team has been
 * told."); no code changed and the recorded client requests are unchanged.
 */
require('./helpers/single-file-index.js'); // split switch on: reads of index.html get the single-file page
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils');
const { extractFunction } = require('./helpers/extract-function');

const ROOT = path.resolve(__dirname, '..');
const GOLDEN = path.join(__dirname, 'fixtures', 'client-review-requests.golden.json');
const CLIENT = 'Review Fixture Client';
const SLUG = 'reviewfixtureclient';
const TOKEN = 'synthetic-review-token';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const SURFACES = {
  calendar: { card: 'p_review_fixture_1', query: { v: 'calendar' }, table: 'calendar_posts', tweakComp: 'caption' },
  samples: { card: 'sr_review_fixture_1', query: { v: 'sample-reviews', sxr: '1' }, table: 'sample_reviews', tweakComp: 'graphic' },
};
const FUNCTIONS = ['_calReviewApprove', '_calReviewRequestTweak', '_sxrReviewApprove', '_sxrReviewRequestTweak',
  '_writeUiGatewayPost', '_calUpsertFetch', '_calUpsertFetchClientLink', '_calUpsertFetchGuarded', '_calUpsertFetchPinned', '_sxrUpsertFetch', '_sxrUpsertFetchClientLink', '_sxrUpsertFetchGuarded', '_sxrUpsertFetchPinned'];
// n8n exit PR 4: _sxrUpsertFetch became a branch (client link -> _sxrUpsertFetchClientLink, whose body is the
// old _sxrUpsertFetch body verbatim; staff -> _sxrUpsertFetchGuarded). The recorded REQUESTS are unchanged; only
// these four source hashes were refreshed, exactly as PR 2 did for the Calendar twins.

// Per-run values (times, random ids) must not make two identical clicks differ.
function normalise(value, key) {
  if (Array.isArray(value)) return value.map(v => normalise(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = normalise(value[k], k);
    return out;
  }
  // The browser store's fill on a refusal report (OPEN_REPAIRS 626) depends on what this run's browser holds.
  if ((key === 'storage_kc' || key === 'storage_pct') && typeof value === 'number') return '<n>';
  if (typeof value === 'number' && value > 1e12) return '<ms>';
  if (typeof value !== 'string') return value;
  return value
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g, '<ts>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b(?:wr|cal|sxr|req|w|ui|rq)[-_][A-Za-z0-9_-]{8,}\b/g, '<id>')
    .replace(/\bc_[a-z0-9]{6,10}_[a-z0-9]{4,8}\b/g, '<comment-id>')
    .replace(/\b\d{13}\b/g, '<ms>');
}
function normaliseRequest(w) {
  let body = w.body;
  try { body = normalise(JSON.parse(w.body)); } catch (e) { body = normalise(w.body); }
  return { method: w.method, path: w.path, headers: w.headers, body };
}

/* Wait for the writes an action sets off to finish, not for a fixed time. A refused note's write-refusal report
   (write-diagnostics) goes out only after the legacy outbox has re-read the save to confirm it, with growing pauses of
   350, 700 and 1050 ms: about 2.2 s after the click, every run. A fixed 2.5 s wait left 0.2 s to spare, so on a busy
   machine the report sometimes arrived after the test had stopped listening. The page sent it every time; the test
   missed it. Now: at least the old 2.5 s, then until 1.5 s pass with no new write (at most 15 s). */
async function settle(page, writes, minMs = 2500, quietMs = 1500, maxMs = 15000) {
  const start = Date.now();
  await page.waitForTimeout(minMs);
  let seen = writes.length, quietSince = Date.now();
  while (Date.now() - start < maxMs) {
    await page.waitForTimeout(100);
    if (writes.length !== seen) { seen = writes.length; quietSince = Date.now(); }
    else if (Date.now() - quietSince >= quietMs) return;
  }
}

async function runSurface(browser, origin, name) {
  const { card: CARD, query, table, tweakComp } = SURFACES[name];
  const ROW = {
    id: CARD, client: SLUG, name: 'Review fixture post', status: 'In Progress', scheduled_date: null, order_index: 1,
    updated_at: '2026-09-20T12:00:00.000Z', asset_url: 'https://example.invalid/video.mp4', thumbnail_url: '',
    video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Client Approval',
    caption: 'Fixture caption', comments: [], graphic_comments: [], caption_comments: [],
  };
  const writes = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), async route => {
    const r = route.request(); const u = new URL(r.url());
    const json = body => route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (u.pathname === '/functions/v1/client-token-verify') {
      let body = {}; try { body = JSON.parse(r.postData() || '{}'); } catch (e) {}
      return json({ ok: true, valid: true, allowed: true, slug: SLUG, display_name: CLIENT, view: body.view, strict: true, active: true, protocol: 'syncview-client-entry-v1' });
    }
    if (r.method() !== 'GET' && r.method() !== 'HEAD') {
      const headers = Object.keys(r.headers()).filter(h => !/^(user-agent|origin|referer|accept|accept-|sec-|content-length|host|connection|pragma|cache-control|priority)/.test(h)).sort();
      writes.push({ method: r.method(), path: u.pathname, headers, body: r.postData() || '' });
      if (/\/rest\/v1\//.test(u.pathname)) return json([Object.assign({}, ROW)]);
      return json({ ok: true });
    }
    if (u.pathname === '/rest/v1/' + table) return json([ROW]);
    if (u.pathname === '/rest/v1/clients') return json([{ slug: SLUG, kind: 'client', active: true }]);
    if (u.pathname === '/rest/v1/syncview_runtime_flags' && /prod_authority/.test(u.search)) return json([{ value: { video: 'linear', graphics: 'linear' } }]);
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(u.pathname)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 160)));
  const q = new URLSearchParams(Object.assign({ c: CLIENT, t: TOKEN }, query));
  await page.goto(`${origin}/index.html?${q}`, { waitUntil: 'domcontentloaded' });
  const card = `.kcard[data-cal-review-pid="${CARD}"]`;
  await page.waitForSelector(card, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.click(`${card} .kcard-expand-btn`);
  await page.waitForSelector(`${card} .cal-review-body`, { timeout: 8000 });
  await page.waitForTimeout(500);

  const approve = `${card} .cal-review-panel[data-comp="video"] .cal-review-approve-btn`;
  const before = writes.length;
  await page.click(approve);
  await page.waitForTimeout(400);
  if (await page.$('#confirmOverlay.active')) await page.click('#confirmYes');
  await settle(page, writes);
  const loadMode = await page.evaluate(() => (self.__svLoad ? self.__svLoad.mode : 'single-file'));
  const approveWrites = writes.slice(before).map(normaliseRequest);

  const panel = `${card} .cal-review-panel[data-comp="${tweakComp}"]`;
  await page.click(`${panel} .cal-review-textarea`);
  await page.keyboard.type('Review fixture: please shorten the first line.');
  const before2 = writes.length;
  await page.click(`${panel} .cal-review-tweak-btn`);
  await settle(page, writes);
  const tweakWrites = writes.slice(before2).map(normaliseRequest);
  await ctx.close();
  return { approve: approveWrites, requestChanges: tweakWrites, errors, loadMode };
}

function functionHashes() {
  const source = require('fs').readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const out = {};
  for (const name of FUNCTIONS) {
    let text;
    try { text = extractFunction(source, name); } catch (e) { text = null; }
    if (text == null) { out[name] = null; continue; }
    out[name] = crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
  }
  return out;
}

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const result = { requests: {}, functions: functionHashes() };
  let pageErrors = [];
  const loadModes = {};
  try {
    for (const name of Object.keys(SURFACES)) {
      const r = await runSurface(browser, origin, name);
      result.requests[name] = { approve: r.approve, requestChanges: r.requestChanges };
      pageErrors = pageErrors.concat(r.errors);
      loadModes[name] = r.loadMode;
      console.log(`  ${name}: approve sent ${r.approve.length} write(s), request changes sent ${r.requestChanges.length} write(s)`);
    }
  } finally { await browser.close(); server.close(); }

  if (process.env.WRITE_GOLDEN === '1') {
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
    fs.writeFileSync(GOLDEN, JSON.stringify(result, null, 2) + '\n');
    console.log('client-review-requests-unchanged: golden written to ' + path.relative(ROOT, GOLDEN));
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  let passed = 0;
  const ok = (cond, message) => { assert.ok(cond, message); passed += 1; console.log('  ok  ' + message); };
  for (const name of Object.keys(SURFACES)) {
    for (const action of ['approve', 'requestChanges']) {
      const label = `${name} ${action === 'approve' ? 'Approve' : 'Request changes'}`;
      ok(golden.requests[name][action].length > 0, `${label}: the recorded run sent at least one write`);
      assert.deepStrictEqual(result.requests[name][action], golden.requests[name][action], `${label}: requests differ from main`);
      ok(true, `${label}: sends exactly the requests main sent (${result.requests[name][action].length} write(s): method, path, header names, body)`);
    }
  }
  for (const name of FUNCTIONS) {
    ok(golden.functions[name] !== null, `${name}: was found in the recorded source`);
    assert.strictEqual(result.functions[name], golden.functions[name], `${name} changed; the client approve / request-changes path must stay as main has it`);
    ok(true, `${name}: source is byte-identical to main`);
  }
  ok(pageErrors.length === 0, 'no page errors on either client review link');
  // Plan step 5: with split.json on and "clients" on, a client link is served in
  // parts. Prove the requests above were recorded on the code as it ships.
  const splitCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'index', 'split.json'), 'utf8'));
  const want = splitCfg.enabled && splitCfg.clients ? 'parts' : (splitCfg.enabled ? 'full' : 'single-file');
  for (const name of Object.keys(SURFACES)) ok(loadModes[name] === want, `${name}: the client link was served as "${want}" (got "${loadModes[name]}"), so these requests are the shipped code's`);
  console.log(`\nclient-review-requests-unchanged: ${passed} checks passed`);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
