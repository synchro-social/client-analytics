'use strict';
// A card is picked on the Post tab, then its caption is changed in the Calendar (27 Dec 2026). Until then the form kept the
// first words with nothing said, and posted them. Opens the real page offline with every answer local; on both sides:
//   1. coming back to the Post tab shows the card's new caption;
//   2. a caption changed while the form is open is caught at the press: the new words come in, the form says so, and
//      nothing is sent;
//   3. words a person changed on the Post tab stay as they are;
//   4. a caption emptied in the Calendar leaves the words in the box.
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
const CLIENTS_CSV = ['client_name,postforme_account_id,postforme_instagram_account_id',
  `${csv(TEST_CLIENT)},${csv('spc_fixtureTikTok0001')},${csv('spc_fixtureInstagram01')}`].join('\r\n') + '\r\n';
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const POSTS = [{ id: 'p_card_a', name: 'Video 15', scheduled_date: iso(3), order_index: 1, asset_url: 'https://f.io/a', caption: 'First words', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' }];

async function newPage(browser, opts) {
  const o = Object.assign({ flag: true, viewport: { width: 1440, height: 1000 } }, opts || {});
  const context = await browser.newContext({ viewport: o.viewport });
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
      if (o.flag && /post_sources_v1/.test(url)) rows.push({ key: 'post_sources_v1', value: { clients: ['sidneylaruel'] } });
      return reply(200, rows);
    }
    if (/functions\/v1\/post-source/.test(url)) return reply(200, { ok: true, media_url: 'https://data.postforme.test/m/1', file_name: 'clip.mp4', width: 1080, height: 1920, bytes: 1000000, rendition: 'original' });
    if (/functions\/v1\//.test(url)) return reply(200, { ok: true, rows: [] });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) || /tiktok-uploads-list/.test(url) ? '[]' : '{}' });
  });
  await seedStaffIdentity(context, ADMIN);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { context, page, errors };
}
async function openTikTok(page, base, posts) {
  await page.goto(base + '/post', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.tk-page #tkPlatTiktok', { timeout: 20000 });
  await page.evaluate(({ client, posts }) => { calState.client = client; calState.posts = posts; }, { client: TEST_CLIENT, posts: posts || POSTS });
  await page.fill('#tkClientInput', TEST_CLIENT);
  await page.press('#tkClientInput', 'Enter');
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
const setCaption = (page, text) => page.evaluate((text) => { calState.posts = calState.posts.map(p => Object.assign({}, p, { caption: text })); }, text);

(async () => {
  const server = await serveStatic();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let checks = 0;
  const eq = (a, b, what) => { assert.equal(a, b, what); checks++; };
  try {
    await Promise.all(['tk', 'ig'].map(async (side) => {
      const name = side === 'tk' ? 'TikTok' : 'Instagram';
      const { context, page, errors } = await newPage(browser);
      const sent = [];
      page.on('request', r => { if (r.method() === 'POST' && /tiktok-upload|instagram-upload/.test(r.url()) && /idempotency|media_url/.test(r.postData() || '')) sent.push(r.url()); });
      await openTikTok(page, base);
      if (side === 'ig') await toInstagram(page);
      const words = () => page.inputValue(`#${side}Title`);
      const redraw = () => page.evaluate(() => window.dispatchEvent(new Event('sv-post-cards')));
      await page.waitForSelector(`#${side}SrcCard`, { state: 'attached' });
      await page.evaluate((id) => { const s = document.getElementById(id); s.value = 'p_card_a'; s.dispatchEvent(new Event('change', { bubbles: true })); }, side + 'SrcCard');
      await page.waitForSelector(`#${side}SrcReady`);
      eq(await words(), 'First words', name + ': the card fills its caption');

      // 1. changed in the Calendar, then back to this page
      await setCaption(page, 'Second words'); await redraw();
      eq(await words(), 'Second words', name + ': the form follows the card');

      // 2. changed while the form stands open: caught at the press
      const press = `#${side}Submit`;
      await setCaption(page, 'Third words');
      await page.click(press);
      await page.waitForFunction(({ id }) => document.getElementById(id).value === 'Third words', { id: side + 'Title' });
      eq(await page.locator(`#${side}FormCol`).getByText('caption was just changed in the Calendar').count(), 1, name + ': the form says the caption changed');
      await page.waitForTimeout(300);
      eq(sent.length, 0, name + ': nothing was sent');

      // 4. emptied in the Calendar: the words stay
      await setCaption(page, ''); await redraw();
      eq(await words(), 'Third words', name + ': an emptied caption does not empty the box');

      // 3. a person's own words stay
      await page.fill(`#${side}Title`, 'My own words');
      await setCaption(page, 'Fourth words'); await redraw();
      eq(await words(), 'My own words', name + ': words changed here stay');
      eq(errors.join(' | '), '', name + ': no page errors');
      await context.close();
    }));
    console.log(`post-card-caption-follows-browser: ${checks} checks passed`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
