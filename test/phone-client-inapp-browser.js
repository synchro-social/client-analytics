'use strict';
/*
 * THE CLIENT'S PHONE PAGE INSIDE ANOTHER APP'S OWN BROWSER (a chat or mail app), which may refuse to keep anything:
 * every localStorage and sessionStorage call throws, and cookies stay empty.
 *   - the switch naming this client does not make the page open itself again for ever;
 *   - ?phone=next shows the preview look, and still does after a reload;
 *   - a browser that does keep things gets nothing new written into its tab.
 * Real browser, fully offline, the shared mocked backend (one fictional client). PHONE_NEW_ENGINE=webkit runs it in WebKit.
 * Run: node test/phone-client-inapp-browser.js
 */
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { open, sleep, CLIENT, TOKEN } = require('./fixtures/review-stage-fixture.js');

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const NOTHING_KEPT = () => {
  const boom = () => { throw new DOMException('no', 'SecurityError'); };
  for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { configurable: true, get: boom });
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: () => {} });
};

async function client(browser, origin, query, blocked) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true }, flagValues: { phone_ui_v1: { all: true } } });
  t.page.setDefaultTimeout(15000);
  t.loads = 0;
  t.page.on('load', () => t.loads++);
  if (blocked) await t.page.addInitScript(NOTHING_KEPT);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + (query ? '&phone=' + query : ''), { waitUntil: 'domcontentloaded' });
  await sleep(9000);
  return t;
}
const look = t => t.page.evaluate(() => ({ phone: !!window.svPhoneNew?.(), next: document.documentElement.classList.contains('sv-client-next'), tab: window.name, page: !!document.querySelector('#svp .svp-c-card, #svp .svp-rvc') })).catch(e => ({ error: e.message }));

async function main(browser, origin) {
  let t = await client(browser, origin, '', true);
  let m = await look(t);
  ok(t.loads <= 3 && m.phone && m.page, `nothing kept, and the switch names this client: the page settles, it does not open itself for ever (opened ${t.loads} times, ${JSON.stringify(m)})`);
  await t.ctx.close();

  t = await client(browser, origin, 'next', true);
  m = await look(t);
  ok(m.phone && m.next && m.page, `nothing kept: ?phone=next still shows the preview look (${JSON.stringify(m)})`);
  await t.page.reload({ waitUntil: 'domcontentloaded' }); await sleep(6000);
  m = await look(t);
  ok(m.next && m.page && !/phone=/.test(t.page.url()), `and still after the app reloads the page (${JSON.stringify(m)}, ${t.page.url().replace(/t=[^&]+/, 't=..')})`);
  await t.ctx.close();

  t = await client(browser, origin, 'next', false);
  m = await look(t);
  ok(m.phone && m.next && m.tab === '', `a browser that keeps things: the same look, and nothing written into the tab (${JSON.stringify(m)})`);
  await t.ctx.close();
}

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[process.env.PHONE_NEW_ENGINE === 'webkit' ? 'webkit' : 'chromium'].launch();
  try { await main(browser, origin); }
  finally { await browser.close(); server.close(); }
  console.log(`\n${checks - failures.length}/${checks} checks pass`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
