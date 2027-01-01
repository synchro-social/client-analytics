'use strict';
/*
 * A CLIENT'S LINK INSIDE ANOTHER APP'S OWN BROWSER THAT KEEPS NOTHING (every localStorage and sessionStorage call throws,
 * cookies stay empty), with the phone switch naming the client: the page settles on the phone page and does not open itself
 * again for ever. A browser that keeps things gets nothing new written into its tab.
 * Real browser, fully offline, the shared mocked backend (one fictional client). PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/client-phone-nostore-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, CLIENT, TOKEN } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function run(browser, origin, blocked) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true }, flagValues: { phone_ui_v1: { all: true } } });
  let loads = 0;
  t.page.on('load', () => loads++);
  if (blocked) await t.page.addInitScript(() => {
    const boom = () => { throw new DOMException('no', 'SecurityError'); };
    for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { configurable: true, get: boom });
    Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: () => {} });
  });
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await sleep(10000);
  const m = await t.page.evaluate(() => ({ phone: !!window.svPhoneNew?.(), page: !!document.querySelector('#svp .svp-rvc'), tab: window.name })).catch(e => ({ error: e.message }));
  ok(loads <= 3 && m.phone && m.page, `${blocked ? 'nothing kept' : 'a normal browser'}: the phone page is there and stays (opened ${loads} times, ${JSON.stringify(m)})`);
  if (!blocked) ok(m.tab === '', `and nothing is written into the tab (${JSON.stringify(m.tab)})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE === 'webkit' ? 'webkit' : 'chromium'].launch();
  try { await run(browser, origin, true); await run(browser, origin, false); }
  finally { await browser.close(); server.close(); }
  console.log(`\n${checks - failures.length}/${checks} checks pass`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
