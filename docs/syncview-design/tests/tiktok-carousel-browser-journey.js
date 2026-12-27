'use strict';
require('../../../test/helpers/closed-browser');
/*
 * TikTok Upload — Photo carousel BROWSER journey (Codex round-2 Finding A,
 * PR #1355). test/tiktok-carousel-transport.js proves the transport's
 * *source* is shaped correctly (target snapshotting, n8n Code node logic)
 * with static regex/extraction checks — it never runs a browser and never
 * executes _tkSubmitPhotoCarousel. That leaves a real risk unguarded: a
 * runtime break in the three-stage save (mint -> PUT -> final POST) — wrong
 * fetch order, a dropped signal, a response shape the UI doesn't expect —
 * could pass every static check while being broken end to end.
 *
 * This suite drives the actual page in a real headless browser, with the
 * network fully mocked (page.route()), the same pattern prod-write-gateway-
 * browser.js uses for the Calendar/Production surfaces. It proves, against
 * the running _tkSubmitPhotoCarousel/_tkFinishPhotoSubmit code:
 *   1. Happy path — three images mint and PUT in strict order, each with the
 *      correct per-image Content-Type (including the empty-File.type
 *      extension-fallback case), and the final tiktok-upload-direct POST
 *      carries all three media_urls (in order) in the `mediaUrls` field —
 *      never the legacy singular `mediaUrl`, and the legacy in-band
 *      tiktok-upload webhook is never touched.
 *   2. Cancel mid-upload (after image 1 lands, mid-flight on image 2) aborts
 *      cleanly: no further image is minted, and the final POST never fires.
 *   3. A storage PUT failure on one image surfaces a specific error and
 *      likewise never reaches the final POST — no partial/corrupt submit.
 *   4. A 200 response carrying ok:false (n8n's Wrap Response node sets this
 *      when Post For Me rejects the post, without a non-2xx status — Respond
 *      JSON never sets one) surfaces the real error and preserves the draft,
 *      instead of clearing it and reporting "Upload queued".
 *   5. Reordering or removing a photo re-renders the whole form, which used
 *      to drop keyboard focus to <body>; focus now follows the moved image
 *      or lands on a neighbor, so a keyboard user isn't forced to re-tab
 *      through the form after every step. Includes the two boundary cases
 *      (moved to the first or last slot, where that direction's own button
 *      is disabled) that the first version of this fix missed.
 *
 * Run standalone:  node docs/syncview-design/tests/tiktok-carousel-browser-journey.js
 * Wired into CI via .github/workflows/tiktok-carousel-browser-journey.yml
 * (path-filtered, not an npm script — package.json is fingerprinted by
 * test/leave-evidence-fingerprint-coupling.js for an unrelated feature).
 * Fully offline/hermetic — every external host is stubbed, including a
 * catch-all for anything this file doesn't explicitly expect, so a stray
 * fetch fails loudly here rather than reaching the real internet.
 *
 * Deliberately NOT wired into package.json's "scripts" despite the sibling
 * probes in this directory each having one: test/leave-evidence-fingerprint-
 * coupling.js hashes the whole of package.json (not just PTO-related lines,
 * unlike its index.html handling) into the published PTO lifecycle evidence
 * packet's fingerprint, so any edit to package.json — however unrelated —
 * goes stale for that packet and forces an expensive human re-review of 101
 * screenshots. Confirmed by adding a "test:tiktok-carousel-journey" entry
 * here and watching that exact suite fail, then reverting it and watching
 * it pass again.
 */
const fs = require('fs');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..', '..', '..');

// One synthetic client, never the real roster. The repo and its CI logs are
// public, and a Playwright failure prints the element it was waiting on --
// including its data-tk-client-pick name -- so a real roster name must never
// reach the picker in this suite. The page's built-in list is replaced with
// this name after load (see useSyntheticRoster), and the mocked Clients Info
// sheet grants the test account to it alone.
const SYNTHETIC_CLIENT = 'Carousel Test Client';

const TEST_ACCOUNT_ID = 'spc_test_carousel_journey';

function csvField(v) { return '"' + String(v).replace(/"/g, '""') + '"'; }
function clientsInfoCSV() {
  const lines = ['client_name,postforme_account_id'];
  lines.push(`${csvField(SYNTHETIC_CLIENT)},${csvField(TEST_ACCOUNT_ID)}`);
  return lines.join('\r\n') + '\r\n';
}
const EMPTY_SHEET_CSV = 'col\r\n'; // header-only -> parseCSV() returns [] (rows.length < 2)

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    file = path.normalize(file).replace(/^([.][\\/])+/, '');
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
// photo-two.png ships an empty mimeType on purpose -- some browsers/OSes
// leave File.type blank, and _tkImageMimeFor's extension fallback is what's
// supposed to catch that (see index.html's own comment on that function).
const TEST_IMAGES = [
  { name: 'photo-one.jpg', mimeType: 'image/jpeg', buffer: PNG_1PX },
  { name: 'photo-two.png', mimeType: '', buffer: PNG_1PX },
  { name: 'photo-three.webp', mimeType: 'image/webp', buffer: PNG_1PX },
];

function multipartField(body, name) {
  const re = new RegExp('name="' + name + '"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--');
  const m = re.exec(body || '');
  return m ? m[1] : null;
}

let failures = 0;
function check(label, got, want) {
  const gotStr = JSON.stringify(got), wantStr = JSON.stringify(want);
  const passed = gotStr === wantStr;
  if (!passed) failures++;
  console.log(`${passed ? '✓' : '✗ FAIL'}  ${label}` + (passed ? '' : `  (got ${gotStr}, want ${wantStr})`));
}
function ok(label, cond) {
  if (!cond) failures++;
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${label}`);
}

/*
 * Registers every network mock this app's boot sequence and the carousel
 * transport touch, against one page, and returns the call logs the
 * scenarios assert on. `holdMintAt` holds that image's mint (1-based) until
 * the test calls `calls.releaseMint()`, so a cancel lands mid-loop on every
 * machine (a fixed delay did not: on a slow runner the click came after it
 * ran out, OPEN_REPAIRS 677); `putFailAtIndex`
 * makes one image's storage PUT fail (1-based); `directResponse` overrides
 * the final tiktok-upload-direct response body (a logical-failure test needs
 * HTTP 200 with `ok:false` in the body, not a transport-level failure).
 */
async function mockNetwork(page, { holdMintAt = null, putFailAtIndex = null, directResponse = null } = {}) {
  let releaseHeld = () => {};
  const held = new Promise(r => { releaseHeld = r; });
  const calls = { mint: [], put: [], direct: [], legacy: [], list: 0, releaseMint: () => releaseHeld() };

  // Lowest priority: nothing this app talks to should reach the real
  // internet. Registered first -- Playwright matches the most-recently
  // -added route first, so every specific mock below wins over this one.
  await page.route('https://**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));

  // This journey drives the n8n transport. Answer the tiktok_upload_source
  // switch here so the live setting (now "supabase") never picks the path.
  await page.route('**/rest/v1/syncview_runtime_flags?*tiktok_upload_source*', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ value: { source: 'n8n' } }]) }));

  await page.route('**/gviz/tq**', route => {
    const url = new URL(route.request().url());
    const sheet = url.searchParams.get('sheet') || '';
    route.fulfill({ status: 200, contentType: 'text/csv', body: sheet === 'Clients Info' ? clientsInfoCSV() : EMPTY_SHEET_CSV });
  });

  await page.route('**/webhook/tiktok-uploads-list**', route => {
    calls.list++;
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [] }) });
  });
  await page.route('**/webhook/tiktok-upload-status**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }));
  await page.route('**/webhook/tiktok-upload-cancel**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }));
  // The legacy in-band ≤100MB video webhook. No scenario here should ever
  // reach it -- photo carousels always take the direct-to-storage lane.
  await page.route('**/webhook/tiktok-upload', route => {
    calls.legacy.push(route.request().url());
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await page.route('**/webhook/tiktok-upload-url**', async route => {
    const n = calls.mint.length + 1;
    calls.mint.push(n);
    if (holdMintAt === n) await held;
    // A held mint may have been cancelled by the page meanwhile; answering it then is a no-op.
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, upload_url: `https://storage.postforme.test/upload-${n}`, media_url: `https://media.postforme.test/img-${n}.jpg` }),
    }).catch(() => {});
  });

  await page.route('**/storage.postforme.test/**', async route => {
    const n = Number(/upload-(\d+)/.exec(route.request().url())?.[1] || 0);
    const headers = await route.request().allHeaders();
    const bodyLen = (route.request().postDataBuffer() || Buffer.alloc(0)).length;
    calls.put.push({ n, contentType: headers['content-type'] || '', bodyLen });
    if (putFailAtIndex && n === putFailAtIndex) {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'mock storage failure' });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }
  });

  await page.route('**/webhook/tiktok-upload-direct', async route => {
    const headers = await route.request().allHeaders();
    calls.direct.push({ body: route.request().postData() || '', contentType: headers['content-type'] || '' });
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(directResponse || { ok: true, id: 'row-journey-1', status: 'scheduled' }),
    });
  });

  return calls;
}

// Replace the page's client list with the one synthetic client, in place
// (WL_CLIENT_NAMES is a const array), then redraw the form so the search
// reads the new list.
async function useSyntheticRoster(page) {
  await page.evaluate((name) => {
    WL_CLIENT_NAMES.length = 0;
    WL_CLIENT_NAMES.push(name);
    if (typeof WL_CLIENT_CANONICAL !== 'undefined') { WL_CLIENT_CANONICAL.clear(); WL_CLIENT_CANONICAL.set(wlNormalizeClient(name), name); }
    if (typeof _tkRenderForm === 'function') _tkRenderForm();
  }, SYNTHETIC_CLIENT);
}

async function bootToTiktokUpload(browser, port, mockOpts) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.stack || e.message));
  await seedStaffGate(page);
  const calls = await mockNetwork(page, mockOpts);
  await page.goto(`http://127.0.0.1:${port}/#tiktok-upload`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#tkClientInput');
  await useSyntheticRoster(page);
  // The client is chosen through the Analytics-style client search: type the
  // start of the name, check the suggestion is offered, pick it with Enter.
  // The form redraws when the Clients Info sheet lands, which can replace the
  // input mid-pick (a mouse click then hit a detached option), so each
  // attempt re-reads the current input and the pick is confirmed by value.
  let picked = null;
  for (let attempt = 0; attempt < 4 && !picked; attempt++) {
    const input = page.locator('#tkClientInput');
    await input.fill(SYNTHETIC_CLIENT.slice(0, 3));
    const offered = await page.locator('#tkClientResults [data-tk-client-pick]').first()
      .getAttribute('data-tk-client-pick', { timeout: 5000 }).catch(() => null);
    if (offered !== SYNTHETIC_CLIENT) continue;
    await input.press('Enter').catch(() => {});
    picked = await page.waitForFunction(n => document.getElementById('tkClientInput')?.value === n, SYNTHETIC_CLIENT, { timeout: 5000 })
      .then(() => SYNTHETIC_CLIENT).catch(() => null);
  }
  if (!picked) throw new Error('could not pick the synthetic client in the TikTok client search');
  // The form can redraw right after the client pick; wait for the choice to be on screen.
  // The same redraw can replace the choice between finding it and pressing it
  // ("Element is not visible" on CI, 2026-10-17), so like the client pick above
  // it re-reads the current input and is confirmed by the photo picker showing.
  const photoType = page.locator('input[name=tkMediaType][value=photo]');
  let photo = false;
  for (let attempt = 0; attempt < 4 && !photo; attempt++) {
    await photoType.waitFor({ state: 'visible', timeout: 10000 });
    await photoType.check({ force: true, timeout: 5000 }).catch(() => {});
    photo = await page.waitForSelector('#tkPhotoFile', { timeout: 5000 }).then(() => true).catch(() => false);
  }
  if (!photo) throw new Error('could not switch the TikTok form to photos');
  return { page, calls, pageErrors, clientName: picked };
}

// Node-side poll for a condition on the mock's call log.
async function waitUntil(cond, what, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await new Promise(r => setTimeout(r, 20));
  }
}

// What the form holds, for a wait that ran out (OPEN_REPAIRS 677: on CI the
// Submit button twice stayed disabled after the photos and caption were in,
// and the log said only "Timeout"). Counts and yes/no only; the client and
// caption here are the test's own fictional ones. Pass/fail is unchanged:
// the wait still throws.
async function formState(page) {
  return page.evaluate(() => {
    const s = (typeof tkState !== 'undefined') ? tkState : {};
    const map = (typeof clientMap !== 'undefined') ? clientMap : {};
    const input = document.getElementById('tkPhotoFile');
    const submit = document.getElementById('tkSubmit');
    return {
      client_set: !!s.client, client_in_client_map: !!(s.client && map[s.client]), client_map_size: Object.keys(map).length,
      account_id_set: !!s.profile, account_source: s.profileSource || null,
      media_type: s.mediaType || null, photos_in_state: (s.photos || []).length,
      photo_items_on_screen: document.querySelectorAll('.tk-photo-item').length, photo_input_files: input && input.files ? input.files.length : null,
      caption_length_state: (s.title || '').length, caption_length_box: (document.getElementById('tkTitle') || {}).value?.length ?? null,
      submitting: !!s.submitting, submit_disabled: submit ? submit.disabled : null, form_error: s.error || null,
    };
  }).catch(e => ({ unreadable: String(e && e.message || e) }));
}
async function waitOrExplain(page, what, fn) {
  try { await page.waitForFunction(fn); }
  catch (e) { console.log(`DIAG ${what}: ${JSON.stringify(await formState(page))}`); throw e; }
}

async function attachThreeImagesAndCaption(page, caption) {
  await page.setInputFiles('#tkPhotoFile', TEST_IMAGES);
  await waitOrExplain(page, 'three photos on screen', () => document.querySelectorAll('.tk-photo-item').length === 3);
  await page.fill('#tkTitle', caption);
  await waitOrExplain(page, 'Submit enabled', () => !document.getElementById('tkSubmit').disabled);
}

(async () => {
  const server = await serve();
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    /* ---------------------------------------------------------------- *
     * 1. Happy path: a 3-image carousel mints, PUTs and posts in order *
     * ---------------------------------------------------------------- */
    {
      const { page, calls, pageErrors, clientName } = await bootToTiktokUpload(browser, port, {});
      ok('client search offers and picks the synthetic client', clientName === SYNTHETIC_CLIENT);
      await attachThreeImagesAndCaption(page, 'Hermetic journey test caption');

      const [directResp] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/webhook/tiktok-upload-direct')),
        page.click('#tkSubmit'),
      ]);
      ok('the final POST resolved 200', directResp.status() === 200);
      await page.waitForFunction(() => document.getElementById('tkTitle').value === '');

      check('all 3 images were minted, strictly in order', calls.mint, [1, 2, 3]);
      check('all 3 images were PUT to storage, strictly in order', calls.put.map(p => p.n), [1, 2, 3]);
      ok('each PUT carried the real image body, not an empty request', calls.put.every(p => p.bodyLen === PNG_1PX.length));
      check('PUT #1 (.jpg, explicit type) kept image/jpeg', calls.put[0].contentType, 'image/jpeg');
      check('PUT #2 (empty File.type, .png name) resolved via the extension fallback', calls.put[1].contentType, 'image/png');
      check('PUT #3 (.webp, explicit type) kept image/webp', calls.put[2].contentType, 'image/webp');
      ok('exactly one tiktok-upload-direct call was made', calls.direct.length === 1);
      ok('the final POST used multipart/form-data', /multipart\/form-data/.test(calls.direct[0].contentType));
      const mediaUrls = JSON.parse(multipartField(calls.direct[0].body, 'mediaUrls') || 'null');
      check('the final POST carried all 3 media_urls, in mint order', mediaUrls, [
        'https://media.postforme.test/img-1.jpg', 'https://media.postforme.test/img-2.jpg', 'https://media.postforme.test/img-3.jpg',
      ]);
      check('the final POST used mediaUrls (plural), never the legacy singular mediaUrl field',
        multipartField(calls.direct[0].body, 'mediaUrl'), null);
      check('the final POST carried the resolved Post For Me account id',
        multipartField(calls.direct[0].body, 'socialAccountId'), TEST_ACCOUNT_ID);
      ok('the legacy in-band tiktok-upload webhook was never touched by a carousel submit', calls.legacy.length === 0);
      ok('no page errors during the happy path', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 2. Cancel mid-upload leaves no partial submission                *
     * ---------------------------------------------------------------- */
    {
      const { page, calls, pageErrors } = await bootToTiktokUpload(browser, port, { holdMintAt: 2 });
      await attachThreeImagesAndCaption(page, 'Cancel journey test caption');

      await page.click('#tkSubmit');
      // Image 1 has landed and image 2's mint is held open by the mock, so
      // cancelling now proves the abort works mid-loop, not just before the
      // first image or only after the whole loop finishes, however slow the machine.
      await waitUntil(() => calls.put.length === 1 && calls.mint.length === 2, 'image 1 stored and image 2 being prepared');
      await Promise.all([
        page.waitForSelector('.tk-error'),
        page.click('.tk-submit-bar button.tk-mini-btn'),
      ]);
      calls.releaseMint();
      const errorText = await page.$eval('.tk-error', el => el.textContent);
      check('the form reports the cancellation', errorText, 'Upload cancelled.');
      ok('image 3 was never minted', !calls.mint.includes(3));
      ok('the aborted loop never reached the final POST', calls.direct.length === 0);
      ok('Submit is enabled again after cancelling so the user can retry', await page.$eval('#tkSubmit', el => !el.disabled));
      ok('no page errors during cancellation', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 2b. Cancel while an image's answer is still being read            *
     * ---------------------------------------------------------------- */
    // OPEN_REPAIRS 677: a Cancel that landed after image 2's answer arrived
    // but before its body was read made the read fail with the cancellation,
    // which the page ignored, so it showed "Could not prepare image 2 - no
    // upload url returned." (and logged a failed save) instead of "Upload
    // cancelled.". Here image 2's body never finishes until the page cancels.
    {
      const { page, calls, pageErrors } = await bootToTiktokUpload(browser, port, {});
      await attachThreeImagesAndCaption(page, 'Cancel while reading journey test caption');
      await page.evaluate(() => {
        const realFetch = window.fetch;
        let mints = 0;
        window.__tkSecondMintReading = false;
        window.fetch = function (url, opts) {
          if (String(url).includes('/webhook/tiktok-upload-url') && ++mints === 2) {
            const signal = opts && opts.signal;
            window.__tkSecondMintReading = true;
            return Promise.resolve({ ok: true, status: 200, json: () => new Promise((resolve, reject) => {
              const cancelled = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
              if (!signal) return;
              if (signal.aborted) cancelled(); else signal.addEventListener('abort', cancelled);
            }) });
          }
          return realFetch.apply(this, arguments);
        };
      });
      await page.click('#tkSubmit');
      await page.waitForFunction(() => window.__tkSecondMintReading === true);
      await Promise.all([
        page.waitForSelector('.tk-error'),
        page.click('.tk-submit-bar button.tk-mini-btn'),
      ]);
      const errorText = await page.$eval('.tk-error', el => el.textContent);
      check('a cancel while an answer is being read reports the cancellation', errorText, 'Upload cancelled.');
      ok('image 3 was never prepared after that cancel', calls.mint.length === 1);
      ok('that cancel never reached the final POST', calls.direct.length === 0);
      ok('Submit is enabled again after that cancel', await page.$eval('#tkSubmit', el => !el.disabled));
      ok('no page errors during that cancel', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 3. A storage PUT failure surfaces an error, not a partial submit *
     * ---------------------------------------------------------------- */
    {
      const { page, calls, pageErrors } = await bootToTiktokUpload(browser, port, { putFailAtIndex: 2 });
      await attachThreeImagesAndCaption(page, 'PUT failure journey test caption');

      await Promise.all([
        page.waitForSelector('.tk-error'),
        page.click('#tkSubmit'),
      ]);
      const errorText = await page.$eval('.tk-error', el => el.textContent);
      check('the error names the failed image and the HTTP status', errorText, 'Image 2 upload to storage failed (HTTP 500).');
      check('image 3 was never minted once image 2 failed', calls.mint, [1, 2]);
      ok('the failed loop never reached the final POST', calls.direct.length === 0);
      ok('Submit is enabled again so the user can retry', await page.$eval('#tkSubmit', el => !el.disabled));
      ok('no page errors during the storage failure', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 4. A 200 response carrying ok:false is a failure, not a success  *
     * ---------------------------------------------------------------- */
    {
      const { page, calls, pageErrors } = await bootToTiktokUpload(browser, port, {
        directResponse: { ok: false, status: 'failed', error: 'TikTok rejected this post' },
      });
      await attachThreeImagesAndCaption(page, 'Logical failure journey test caption');

      await Promise.all([
        page.waitForSelector('.tk-error'),
        page.click('#tkSubmit'),
      ]);
      const errorText = await page.$eval('.tk-error', el => el.textContent);
      check('the form surfaces the backend-reported error, not "Upload queued"', errorText, 'Upload failed: TikTok rejected this post');
      ok('exactly one tiktok-upload-direct call was made (no retry loop)', calls.direct.length === 1);
      ok('the draft is preserved -- images are not cleared on a logical failure', await page.$$eval('.tk-photo-item', els => els.length === 3));
      ok('the caption is preserved -- not cleared on a logical failure', await page.$eval('#tkTitle', el => el.value.length > 0));
      ok('Submit is enabled again so the user can retry', await page.$eval('#tkSubmit', el => !el.disabled));
      ok('no page errors on a logical failure', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 4b. A remount right after typing keeps the caption (OPEN_REPAIRS 700) *
     * ---------------------------------------------------------------- */
    // The caption box saves the draft 400 ms after the last key, and the mount reads the draft back into the form. A
    // remount inside those 400 ms read the draft from before the caption and emptied it, with the photos still there:
    // exactly the CI miss of attachThreeImagesAndCaption on #2599 (photos 3/3, caption 0 in state and box). The
    // remount here goes through the page's own navigation, the path every mount of this tab takes.
    {
      const { page, pageErrors } = await bootToTiktokUpload(browser, port, {});
      await page.setInputFiles('#tkPhotoFile', TEST_IMAGES);
      await page.waitForFunction(() => document.querySelectorAll('.tk-photo-item').length === 3);
      // Submit needs the client's TikTok profile, which comes from the Clients Info sheet. The boot only waits for the
      // client pick, so on a slow runner the remount below could land before the sheet and leave Submit off for that
      // reason alone (#2639's first run). Wait for the profile first; the caption is still typed and remounted at once.
      await waitOrExplain(page, 'the client profile from Clients Info', () => !!tkState.profile);
      await page.fill('#tkTitle', 'Remount journey test caption');
      const lengths = await page.evaluate(() => { const before = tkState.title.length; navTo('tiktok-upload', false); return { before, after: tkState.title.length }; });
      ok('the caption was typed before the remount (' + lengths.before + ' characters)', lengths.before === 'Remount journey test caption'.length);
      check('a remount within 400 ms of typing keeps the caption in the form state', lengths.after, lengths.before);
      await page.waitForSelector('#tkTitle');
      check('the caption box shows it after the remount', await page.$eval('#tkTitle', el => el.value), 'Remount journey test caption');
      ok('the three photos are still there after the remount', await page.$$eval('.tk-photo-item', els => els.length === 3));
      ok('Submit is enabled after the remount', await page.$eval('#tkSubmit', el => !el.disabled));
      ok('no page errors around the remount', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 5. Reorder/remove keep keyboard focus usable, not dropped to body *
     * ---------------------------------------------------------------- */
    {
      const { page, pageErrors } = await bootToTiktokUpload(browser, port, {});
      await page.setInputFiles('#tkPhotoFile', TEST_IMAGES);
      await page.waitForFunction(() => document.querySelectorAll('.tk-photo-item').length === 3);
      const focused = () => page.evaluate(() => {
        const el = document.activeElement;
        return el ? { idx: el.getAttribute('data-photo-idx'), action: el.getAttribute('data-action'), id: el.id || null } : null;
      });

      // Move image 0 later (-> index 1). Re-rendering the whole form must not
      // drop focus to <body>; it should land on the SAME image's "move later"
      // button at its new slot, so repeated presses keep moving it.
      await page.click('.tk-photo-btn[data-photo-idx="0"][data-action="move-later"]');
      check('after moving an image later, focus follows it to its new index', await focused(), { idx: '1', action: 'move-later', id: null });

      // OPEN_REPAIRS 718: the runtime-switch read can land right after that press and redraw the whole form (it fires
      // sv-review-stage-switch once it is in). Focus must survive that redraw too, on the same control.
      await page.evaluate(() => window.dispatchEvent(new Event('sv-review-stage-switch')));
      check('a switch redraw right after the move keeps focus on that image\'s "move later"', await focused(), { idx: '1', action: 'move-later', id: null });

      // Round 4 boundary case: moving the image now at index 1 EARLIER lands
      // it at index 0, where "move earlier" is disabled -- there's nowhere
      // further to go. Focus must fall back to "move later" at index 0
      // instead of dropping to <body>.
      await page.click('.tk-photo-btn[data-photo-idx="1"][data-action="move-earlier"]');
      check('moving an image to the FIRST slot falls back to "move later" (its own direction is disabled)',
        await focused(), { idx: '0', action: 'move-later', id: null });

      // Round 4 boundary case: with 3 images, index 1 is penultimate --
      // moving it LATER lands it at the last index, where "move later" is
      // disabled. Focus must fall back to "move earlier" at that index.
      await page.click('.tk-photo-btn[data-photo-idx="1"][data-action="move-later"]');
      check('moving an image to the LAST slot falls back to "move earlier" (its own direction is disabled)',
        await focused(), { idx: '2', action: 'move-earlier', id: null });

      // Remove the image now at index 0. Focus should land on a neighboring
      // image's remove button (the one that slid into slot 0), not <body>.
      await page.click('.tk-photo-btn[data-photo-idx="0"][data-action="remove"]');
      check('after removing an image, focus lands on the neighboring remove button', await focused(), { idx: '0', action: 'remove', id: null });
      ok('exactly 2 images remain after one removal', await page.$$eval('.tk-photo-item', els => els.length === 2));

      // Remove down to the last image, then remove it too -- once the grid is
      // empty there is no neighboring button to land on.
      await page.click('.tk-photo-btn[data-photo-idx="1"][data-action="remove"]');
      await page.click('.tk-photo-btn[data-photo-idx="0"][data-action="remove"]');
      ok('the grid is empty after removing every image', await page.$$eval('.tk-photo-item', els => els.length === 0));
      check('with no photos left, focus falls back to the file input rather than <body>', await focused(), { idx: null, action: null, id: 'tkPhotoFile' });
      // OPEN_REPAIRS 718: the same redraw while the caption box has the caret keeps it there, at the same place.
      await page.fill('#tkTitle', 'Focus survives a redraw');
      await page.waitForTimeout(500);
      await page.$eval('#tkTitle', el => { el.focus(); el.setSelectionRange(5, 5); });
      await page.evaluate(() => window.dispatchEvent(new Event('sv-review-stage-switch')));
      check('a switch redraw while typing the caption keeps the caret in it', await page.evaluate(() => {
        const el = document.activeElement;
        return { id: el && el.id, at: el && el.selectionStart, value: el && el.value };
      }), { id: 'tkTitle', at: 5, value: 'Focus survives a redraw' });
      ok('no page errors during reorder/remove focus handling', pageErrors.length === 0);
      await page.close();
    }

    /* ---------------------------------------------------------------- *
     * 6. Cached queue paints first, read-only, then goes live           *
     * ---------------------------------------------------------------- */
    {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(e.stack || e.message));
      await seedStaffGate(page);
      await mockNetwork(page, {});
      const row = { id: 'row-cached-1', client: 'Client A', status: 'scheduled', scheduled_for: '2099-01-01T10:00:00Z', title: 'cached row' };
      await page.addInitScript(r => {
        try { localStorage.setItem('syncview_tiktokQueueCache_v1', JSON.stringify({ at: Date.now(), rows: [r] })); } catch (e) {}
      }, row);
      let releaseList;
      const listHeld = new Promise(resolve => { releaseList = resolve; });
      await page.route('**/webhook/tiktok-uploads-list**', async route => {
        await listHeld;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [row] }) });
      });
      await page.goto(`http://127.0.0.1:${port}/#tiktok-upload`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.tk-queue-item');
      ok('the cached row paints before the live list answers', await page.$$eval('.tk-queue-item', els => els.length === 1));
      ok('a cached row offers no Cancel/Retry/Dismiss until confirmed live',
        await page.$$eval('.tk-queue-item button', els => els.length === 0));
      releaseList();
      await page.waitForSelector('.tk-queue-item button');
      ok('once the live list confirms the row, Cancel becomes available',
        await page.$$eval('.tk-queue-item button', els => els.some(b => b.textContent.trim() === 'Cancel')));
      ok('no page errors across the cached-to-live transition', pageErrors.length === 0);
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }

  if (failures) { console.error(`\n${failures} check(s) failed.`); process.exit(1); }
  console.log('\nAll tiktok-carousel-browser-journey checks passed.');
})().catch(error => {
  console.error(error && error.stack || error);
  process.exit(1);
});
