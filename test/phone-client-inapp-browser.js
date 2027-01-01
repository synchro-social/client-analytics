'use strict';
/*
 * THE CLIENT'S PHONE PAGE INSIDE ANOTHER APP'S OWN BROWSER (a chat or mail app), which may refuse to keep anything:
 * every localStorage and sessionStorage call throws, and cookies stay empty.
 *   - the switch naming this client does not make the page open itself again for ever;
 *   - ?phone=next shows the preview look, and still does after a reload;
 *   - a browser that does keep things gets nothing new written into its tab;
 *   - a video it silently fails to open elsewhere is not counted as watched, and the link can be copied;
 *   - without internet it never says an answer is kept on the phone when it lives only in the open page.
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

async function client(browser, origin, query, blocked, only, more = {}) {
  const t = await open(browser, origin, { stage: 'client', linkedParts: true, width: 390, height: 664, context: { isMobile: true, hasTouch: true }, flagValues: { phone_ui_v1: { all: true } } });
  t.page.setDefaultTimeout(15000);
  if (only) t.state.cards = t.state.cards.filter(c => c.id === only);
  if (more.change) t.state.cards.forEach(more.change);
  if (more.init) await t.page.addInitScript(more.init);
  t.loads = 0;
  t.page.on('load', () => t.loads++);
  if (blocked) await t.page.addInitScript(NOTHING_KEPT);
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', t: TOKEN }) + (query ? '&phone=' + query : ''), { waitUntil: 'domcontentloaded' });
  await sleep(9000);
  return t;
}
const look = t => t.page.evaluate(() => ({ phone: !!window.svPhoneNew?.(), next: document.documentElement.classList.contains('sv-client-next'), tab: window.name, page: !!document.querySelector('#svp .svp-c-card, #svp .svp-rvc') })).catch(e => ({ error: e.message }));

const CARD = '#svp .svp-rv.is-post .svp-rvc:not([inert]) ';
// Approving needs the post seen first: the video played past its start, the caption read to its end. The internet goes
// just before they press Approve.
async function approve(t) {
  await t.page.locator('#svp .svp-c-card .svp-main1').first().tap(); await sleep(1800);
  const play = t.page.locator(CARD + '.svp-rvp'), more = t.page.locator(CARD + '.svp-rvmore');
  const rate = r => t.page.evaluate(([q, r]) => { const v = document.querySelector(q + 'video'); if (v) v.playbackRate = r; }, [CARD, r]);
  if (await play.isVisible()) { await play.tap(); await sleep(500); await rate(4); await sleep(1600); await rate(1); await t.page.evaluate(q => document.querySelector(q + 'video')?.pause(), CARD); await sleep(400); }
  if (await more.isVisible() && await more.innerText() === 'more') { await more.tap(); await sleep(400); await t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'); n.scrollTop = n.scrollHeight; }, CARD); await sleep(300); }
  t.state.writeOffline = true; await t.ctx.setOffline(true);
  await t.page.locator(CARD + '[data-r=yes]').tap(); await sleep(3500);
}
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

  for (const blocked of [true, false]) {
    t = await client(browser, origin, 'next', blocked, 'rs1');
    await approve(t);
    const says = await t.page.evaluate(() => document.querySelector('#svp').innerText.replace(/\s+/g, ' '));
    if (blocked) ok(/Not sent yet/.test(says) && /only while this page is open/.test(says) && !/open your link again|kept on this phone/.test(says), `nothing kept, no internet: the finish says the answers live only in the open page (${says.slice(0, 260)})`);
    else ok(/kept on this phone/.test(says) && /open your link again later/.test(says), `a browser that keeps things says they are kept on the phone (${says.slice(0, 260)})`);
    await t.ctx.close();
  }

  // A video with only a page elsewhere, in a browser that ignores window.open without a word: not counted as watched.
  for (const ignored of [true, false]) {
    t = await client(browser, origin, 'next', false, 'rs1', { change: c => { c.asset_url = 'https://videos.example.com/clip'; }, init: ignored ? () => { window.open = () => null; } : undefined });
    await t.page.locator('#svp .svp-c-card .svp-main1').first().tap(); await sleep(1800);
    await t.page.locator(CARD + '.svp-rvn button').tap(); await sleep(2500);
    const said = await t.page.evaluate(() => [...document.querySelectorAll('.sv-toast')].map(n => n.innerText.replace(/\s+/g, ' ')).join(' | '));
    const more = t.page.locator(CARD + '.svp-rvmore');
    if (await more.isVisible() && await more.innerText() === 'more') { await more.tap(); await sleep(400); await t.page.evaluate(q => { const n = document.querySelector(q + '.svp-rvct'); n.scrollTop = n.scrollHeight; }, CARD); await sleep(300); }
    await t.page.locator(CARD + '[data-r=yes]').tap(); await sleep(3000);      // the first shows the cover, as for any video
    await t.page.locator(CARD + '[data-r=yes]').tap({ timeout: 3000 }).catch(() => {}); await sleep(3500);
    const now = t.state.cards[0].video_status;
    if (ignored) ok(/did not open/.test(said) && /Copy the link/.test(said) && now === 'Client Approval', `a browser that ignores the new window says so, offers the link, and the video is not taken as watched (${said} | ${now})`);
    else ok(!/did not open/.test(said) && now === 'Approved', `where the video opens elsewhere, it counts and Approve approves (${said} | ${now})`);
    await t.ctx.close();
  }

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
