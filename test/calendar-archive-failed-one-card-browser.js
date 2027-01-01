'use strict';
// An archive that fails brings back its own card only, not a second card archived while it was being tried.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet, cards } = require('../qa/calendar-scroll-perf/measure.js');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    let letGo; const held = new Promise(r => { letGo = r; });
    const data = cards(5).map(c => ({ ...c, client: 'testclient' }));
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 5, {
      cards: data, flags: { calendar_upsert_ef_clients: { clients: ['testclient'] } },
      before: async p => {
        await p.route('**/functions/v1/calendar-upsert', async r => {
          if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
          const post = r.request().postDataJSON().post;
          if (post.id === 'c2') { await held; return r.fulfill({ status: 500, headers: CORS, contentType: 'application/json', body: '{"ok":false,"error":"lost"}' }); }
          Object.assign(data.find(x => x.id === post.id), post);
          return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, post }) });
        });
        await p.route('**/rest/v1/calendar_posts*', r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS })
          : r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(data.filter(c => c.status !== 'Archived')) }));
      } });
    const ids = () => page.locator('#calStrip .cal-card[data-pid]').evaluateAll(els => els.map(e => e.dataset.pid));
    const archive = async id => {
      await page.evaluate(i => archiveCalPost(i), id);
      await page.locator('#confirmYes').click();
    };
    await archive('c2');
    await archive('c4');
    await page.waitForTimeout(800);
    assert.deepEqual(await ids(), ['c1', 'c3', 'c5']);
    // Hold the reload that follows a failure, so what is on screen is the page's own doing.
    await page.route('**/rest/v1/calendar_posts*', () => {});
    letGo();
    await page.waitForFunction(() => document.querySelector('#calStrip .cal-card[data-pid="c2"]'), null, { timeout: 10000 });
    assert.deepEqual(await ids(), ['c1', 'c2', 'c3', 'c5'], 'the failed one is back in its place, the archived one stays away');
    // With no connection the message says so, not the browser's "Failed to fetch".
    await page.locator('#confirmOverlay button:visible').last().click();
    await page.route('**/functions/v1/calendar-upsert', r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.abort('internetdisconnected'));
    await archive('c5');
    await page.waitForFunction(() => /Archive failed/.test(document.body.innerText), null, { timeout: 15000 });
    const said = await page.locator('#confirmMsg').innerText();
    assert.match(said, /No internet connection\. The card was not archived/);
    assert.deepEqual(errors, []);
    console.log('PASS: a failed archive brings back its own card only');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
